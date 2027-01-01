// Session de partie : relie le vote, la playlist, les QCM et le moteur, et enchaîne les manches avec les timers.
// Pas de Socket.IO ici : la session reçoit une fonction emit(to, event, payload) ('all' ou un playerId)
// et expose des méthodes (submitAnswer, useSabotage...) que le serveur appelle depuis ses événements.
//
// Cycle d'une manche : PRELOAD_TRACK -> (tous prêts ou délai) -> START_ROUND(startAt) -> écoute
//   -> OPEN_ANSWERS -> réponses (fin anticipée si tout le monde a répondu) -> ROUND_RESULT -> pause -> manche suivante
import { Game } from './engine.js';
import { DEFAULT_TIMINGS } from './timings.js';
import { SERVER_EVENTS as E } from './events.js';
import { closeVoteAndBuildPlaylist } from './genreVote.js';
import { generateQuestion } from '../services/qcm.js';
import { isPlayable } from '../services/candidates.js';
import { getFreshPreview } from '../services/deezer.js';

const realScheduler = {
  now: () => Date.now(),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (h) => clearTimeout(h),
};

export class GameSession {
  #waiter = null;          // { kind, resolve, handle } : l'attente en cours (une seule à la fois)
  #ready = new Set();
  #stopped = false;
  #overSent = false;

  constructor({
    players, lives = 3, questions, spareTracks = [], pool = [], emit,
    scheduler = realScheduler, check = isPlayable, refresh = getFreshPreview, rng = Math.random, config = {},
    gameOptions = {}, // options du moteur : bonus de départ (shields, sabotages), streakForBonus...
  }) {
    if (typeof emit !== 'function') throw new Error('emit(to, event, payload) est obligatoire');
    this.cfg = { startLeadMs: 800, preloadTimeoutMs: 4000, revealMs: 5000, timings: DEFAULT_TIMINGS, ...config };
    this.game = new Game({ players, lives, questions, rng, now: scheduler.now, timingsCfg: this.cfg.timings, ...gameOptions });
    this.emitFn = emit;
    this.sched = scheduler;
    this.check = check;
    this.refresh = refresh;
    this.rng = rng;
    this.spare = [...spareTracks];
    this.pool = pool;
    this.done = null;
  }

  /**
   * Construit une session à partir du vote des genres (chaque joueur a choisi jusqu'à 3 genres ; les 3 plus votés sont retenus).
   * @returns {{ ok, session, decision }} ou { ok:false, error } (ex. 'no_votes')
   */
  static async create({ players, lives = 3, vote, rounds = 20, spare = 5, fetchArtistTracks, rng = Math.random, ...rest }) {
    const decision = await closeVoteAndBuildPlaylist(vote, { size: rounds + spare, rng, ...(fetchArtistTracks ? { fetchArtistTracks } : {}) });
    if (!decision.ok) return decision;
    const { tracks, pool } = decision;
    const questions = tracks.slice(0, rounds).map((t) => generateQuestion(t, pool, { rng }));
    const session = new GameSession({ players, lives, questions, spareTracks: tracks.slice(rounds), pool, rng, ...rest });
    return { ok: true, session, decision: { genres: decision.genres, counts: decision.counts, tie: decision.tie, tiedGenres: decision.tiedGenres } };
  }

  /** Lance la partie (ne pas await dans un handler socket : la promesse se termine à la fin de la partie). */
  start() {
    this.done ??= this.#run();
    return this.done;
  }

  stop() { this.#stopped = true; this.#wake('force'); }

  // ---------- Actions des joueurs (à appeler depuis les événements socket) ----------
  markReady(playerId) {
    this.#ready.add(playerId);
    this.#checkAllReady();
    return { ok: true };
  }

  submitAnswer(playerId, answerIndex) {
    const r = this.game.submitAnswer(playerId, answerIndex);
    if (r.ok) {
      this.#emit('all', E.PLAYER_ANSWERED, { playerId });
      if (this.game.allAnswered()) this.#wake('answers');
    }
    return r;
  }

  /** Sabotage (pendant l'écoute) : ralentit ou accélère l'audio d'un adversaire, sauf s'il a un bouclier. */
  useSabotage(playerId, targetId, effect) {
    const r = this.game.useSabotage(playerId, targetId, effect);
    if (!r.ok) return r;
    if (r.blocked) {
      this.#emit(targetId, E.SABOTAGE_BLOCKED, { role: 'target' });             // « votre bouclier a bloqué un sabotage »
      this.#emit(playerId, E.SABOTAGE_BLOCKED, { role: 'saboteur', targetId }); // « votre sabotage a été bloqué »
    } else {
      this.#emit(targetId, E.SABOTAGED, { effect: r.effect });                  // la cible applique l'effet sur son audio
    }
    this.#emit(targetId, E.VIEW_UPDATE, this.game.getView(targetId));
    this.#emit(playerId, E.VIEW_UPDATE, this.game.getView(playerId));
    return r;
  }

  /** Déconnexion définitive d'un joueur. */
  leave(playerId) {
    const r = this.game.removePlayer(playerId);
    if (r.ok) {
      this.#emit('all', E.PLAYER_LEFT, { playerId });
      if (this.game.finished) this.#wake('force'); else this.#checkAllReady();
    }
    return r;
  }

  /** État complet pour un joueur qui (re)charge la page. */
  getSnapshot(playerId) {
    return { view: this.game.getView(playerId), ranking: this.game.getRanking(), round: this.game.round + 1 };
  }

  // ---------- Boucle de jeu ----------
  async #run() {
    const { game, cfg } = this;
    while (!this.#stopped && !game.finished) {
      await this.#ensureNextPlayable();
      const next = game.peekNextTrack();
      if (!next) { game.startRound(); break; }          // plus de morceaux : le moteur termine la partie

      this.#ready.clear();
      this.#emit('all', E.PRELOAD_TRACK, { round: game.round + 2, ...next });
      if (!this.#allReady()) await this.#sleep(cfg.preloadTimeoutMs, 'ready');
      if (this.#stopped || game.finished) break;

      const start = game.startRound();
      if (!start.ok || start.finished) break;
      const { listenMs, answerMs } = start.timings;
      const serverNow = this.sched.now();
      this.#emit('all', E.START_ROUND, { round: start.round, startAt: serverNow + cfg.startLeadMs, serverNow, listenMs, answerMs });
      this.#emitEach(E.VIEW_UPDATE, (id) => game.getView(id));   // bonus restants, effets remis à zéro : utilisables dès l'écoute
      await this.#sleep(cfg.startLeadMs + listenMs, 'listen');
      if (this.#stopped || game.finished) break;

      game.openAnswers();
      this.#emitEach(E.OPEN_ANSWERS, (id) => ({ ...game.getView(id), answerMs }));
      await this.#sleep(answerMs, 'answers');
      if (this.#stopped || game.finished) break;

      this.#publishResult(game.closeRound());
      if (game.finished) break;
      await this.#sleep(cfg.revealMs, 'reveal');
    }
    this.#gameOver();
  }

  /** Avant chaque manche : l'extrait doit être lisible (sinon renouvelé, sinon remplacé par un morceau de réserve). */
  async #ensureNextPlayable() {
    const { game } = this;
    const q = game.questions[game.round + 1];
    if (!q) return;
    if (await this.check(q.previewUrl)) return;
    try {
      const fresh = await this.refresh(q.trackId);
      if (fresh && await this.check(fresh)) { q.previewUrl = fresh; return; }
    } catch { /* on tente un morceau de réserve */ }
    while (this.spare.length) {
      const track = this.spare.shift();
      if (await this.check(track.previewUrl)) {
        game.replaceUpcomingQuestion(generateQuestion(track, this.pool, { rng: this.rng }));
        return;
      }
    }
  }

  #publishResult(r) {
    if (!r.ok) return;
    // Liste publique : on ne révèle pas les bonus gagnés par les autres joueurs.
    const results = r.results.map(({ bonusEarned, ...publicPart }) => publicPart);
    for (const id of this.game.players.keys()) {
      const you = r.results.find((x) => x.playerId === id) ?? null;
      this.#emit(id, E.ROUND_RESULT, {
        round: r.round, correctIndex: r.correctIndex, correctLabel: r.correctLabel, results, ranking: r.ranking, you,
      });
      if (you?.bonusEarned) this.#emit(id, E.VIEW_UPDATE, this.game.getView(id)); // nouveau bonus : inventaire à jour tout de suite
    }
    for (const x of r.results.filter((y) => y.eliminated)) this.#emit('all', E.PLAYER_ELIMINATED, { playerId: x.playerId, round: r.round });
  }

  #gameOver() {
    if (this.#overSent) return;
    this.#overSent = true;
    this.#emit('all', E.GAME_OVER, {
      winnerId: this.game.winnerId, ranking: this.game.getRanking(), summary: this.game.getMatchSummary(),
    });
  }

  // ---------- Utilitaires ----------
  #emit(to, event, payload) { this.emitFn(to, event, payload); }
  #emitEach(event, build) { for (const id of this.game.players.keys()) this.#emit(id, event, build(id)); }
  #allReady() { return this.game.aliveIds().every((id) => this.#ready.has(id)); }
  #checkAllReady() { if (this.#allReady()) this.#wake('ready'); }

  #sleep(ms, kind) {
    return new Promise((resolve) => {
      const handle = this.sched.setTimeout(() => { this.#waiter = null; resolve(); }, ms);
      this.#waiter = { kind, resolve, handle };
    });
  }

  /** Réveille l'attente en cours si elle est du bon type ('force' réveille toujours). */
  #wake(kind) {
    const w = this.#waiter;
    if (!w || (kind !== 'force' && w.kind !== kind)) return;
    this.sched.clearTimeout(w.handle);
    this.#waiter = null;
    w.resolve();
  }
}
