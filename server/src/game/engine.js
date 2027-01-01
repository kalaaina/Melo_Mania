// Moteur Battle Royale : vies, élimination, spectateur, séries de bonnes réponses, bonus (bouclier / sabotage).
// Logique PURE (pas de socket, pas de timer) : le serveur temps réel appelle ces méthodes et
// programme lui-même les timers avec getRoundTimings(). Le serveur reste la seule source de vérité.
//
// Cycle d'une manche :  startRound() -> openAnswers() -> (submitAnswer...) -> closeRound()
//
// Règles des bonus (2e réunion) :
//  - tous les 5 bonnes réponses CONSÉCUTIVES, le joueur gagne un bonus au hasard : bouclier ou sabotage ;
//  - sabotage : ralentit ou accélère l'extrait musical d'un adversaire (pendant l'écoute) ;
//  - bouclier : bloque automatiquement le prochain sabotage reçu ;
//  - les bonus ne vivent qu'en mémoire du serveur (jamais en base de données).
import { getRoundTimings, DEFAULT_TIMINGS } from './timings.js';

export const PHASE = { LISTENING: 'listening', ANSWERING: 'answering', REVEAL: 'reveal', FINISHED: 'finished' };
export const SABOTAGES = ['SLOW_AUDIO', 'FAST_AUDIO']; // le client applique playbackRate 0.75 / 1.25
export const BONUSES = ['shield', 'sabotage'];
const NB_CHOICES = 4;

const fail = (error) => ({ ok: false, error });
const ok = (extra = {}) => ({ ok: true, ...extra });

export class Game {
  /**
   * @param players   [{ id, name }]
   * @param lives     vies de départ (choisies par l'hôte)
   * @param questions tableau de questions issues de generateQuestion() (une par manche)
   * @param shields / sabotages  bonus de départ (0 par défaut : on les gagne en jouant)
   * @param streakForBonus       nombre de bonnes réponses d'affilée pour gagner un bonus (5)
   */
  constructor({ players, lives = 3, questions, shields = 0, sabotages = 0, streakForBonus = 5,
    rng = Math.random, now = Date.now, timingsCfg = DEFAULT_TIMINGS }) {
    if (!Array.isArray(players) || players.length < 2) throw new Error('Il faut au moins 2 joueurs');
    if (!Number.isInteger(lives) || lives < 1) throw new Error('lives doit être un entier >= 1');
    if (!Array.isArray(questions) || questions.length === 0) throw new Error('questions manquantes');
    if (!Number.isInteger(streakForBonus) || streakForBonus < 1) throw new Error('streakForBonus doit être un entier >= 1');

    this.rng = rng;
    this.now = now;
    this.timingsCfg = timingsCfg;
    this.streakForBonus = streakForBonus;
    this.questions = questions;
    this.players = new Map(players.map((p) => [p.id, {
      id: p.id, name: p.name, lives, status: 'alive', shields, sabotages,
      streak: 0, bestStreak: 0, correctAnswers: 0, totalCorrectTimeMs: 0, eliminatedAtRound: null,
    }]));
    this.round = -1;      // index de la manche en cours (0 = manche 1)
    this.phase = null;    // null = pas encore commencé
    this.current = null;
    this.winnerId = null;
  }

  // ---------- Lecture ----------
  get finished() { return this.phase === PHASE.FINISHED; }
  aliveIds() { return [...this.players.values()].filter((p) => p.status === 'alive').map((p) => p.id); }
  isSpectator(id) { return this.players.get(id)?.status === 'eliminated'; }

  /** Pour PRELOAD_TRACK : l'extrait de la prochaine manche (sans aucune info sur la réponse). */
  peekNextTrack() {
    const q = this.questions[this.round + 1];
    return q ? { trackId: q.trackId, previewUrl: q.previewUrl } : null;
  }

  /** Remplace la prochaine question (ex. extrait devenu injouable). Impossible pendant une manche. */
  replaceUpcomingQuestion(question) {
    if (this.phase === PHASE.LISTENING || this.phase === PHASE.ANSWERING || this.finished) return fail('wrong_phase');
    if (this.round + 1 >= this.questions.length) return fail('no_upcoming_question');
    this.questions[this.round + 1] = question;
    return ok();
  }

  // ---------- Déroulement ----------
  startRound() {
    if (this.finished) return fail('game_finished');
    if (this.phase === PHASE.LISTENING || this.phase === PHASE.ANSWERING) return fail('round_in_progress');
    if (this.round + 1 >= this.questions.length) { this.#finish(); return ok({ finished: true, winnerId: this.winnerId }); }

    this.round += 1;
    this.phase = PHASE.LISTENING;
    const participants = this.aliveIds();
    this.current = {
      question: this.questions[this.round],
      participants,
      answers: new Map(),                                         // playerId -> { index, at }
      effects: new Map(participants.map((id) => [id, new Set()])), // sabotages subis pendant CETTE manche
      answerOpenedAt: null,
    };
    return ok({ round: this.round + 1, timings: getRoundTimings(this.round, this.timingsCfg) });
  }

  openAnswers() {
    if (this.phase !== PHASE.LISTENING) return fail('wrong_phase');
    this.phase = PHASE.ANSWERING;
    this.current.answerOpenedAt = this.now();
    return ok();
  }

  submitAnswer(playerId, answerIndex) {
    if (this.phase !== PHASE.ANSWERING) return fail('wrong_phase');
    if (!this.#isParticipant(playerId)) return fail('not_playing');
    if (!Number.isInteger(answerIndex) || answerIndex < 0 || answerIndex >= NB_CHOICES) return fail('invalid_answer');
    if (this.current.answers.has(playerId)) return fail('already_answered');
    this.current.answers.set(playerId, { index: answerIndex, at: this.now() });
    return ok();
  }

  allAnswered() {
    return this.phase === PHASE.ANSWERING &&
      this.current.participants.every((id) => this.players.get(id).status !== 'alive' || this.current.answers.has(id));
  }

  /**
   * Sabotage : ralentit ou accélère l'extrait d'un adversaire. Uniquement PENDANT L'ÉCOUTE (c'est l'audio qui est visé).
   * Si la cible a un bouclier, il bloque le sabotage et est consommé ; le sabotage de l'attaquant est consommé aussi.
   * @returns {{ ok, effect, targetId, blocked }}
   */
  useSabotage(playerId, targetId, effect) {
    if (this.phase !== PHASE.LISTENING) return fail('wrong_phase');
    if (!this.#isParticipant(playerId)) return fail('not_playing');
    if (playerId === targetId) return fail('cannot_target_self');
    if (!this.#isParticipant(targetId)) return fail('invalid_target');
    const actor = this.players.get(playerId);
    if (actor.sabotages < 1) return fail('no_sabotage_left');

    const chosen = SABOTAGES.includes(effect) ? effect : SABOTAGES[Math.floor(this.rng() * SABOTAGES.length)];
    actor.sabotages -= 1;

    const target = this.players.get(targetId);
    if (target.shields > 0) {            // le bouclier bloque le sabotage reçu
      target.shields -= 1;
      return ok({ effect: chosen, targetId, blocked: true });
    }
    const effects = this.current.effects.get(targetId);
    effects.clear();                      // un seul effet de vitesse à la fois : le dernier remplace l'autre
    effects.add(chosen);
    return ok({ effect: chosen, targetId, blocked: false });
  }

  /** Clôture de la manche : vies, éliminations, séries, bonus gagnés ; révèle la bonne réponse. */
  closeRound() {
    if (this.phase !== PHASE.ANSWERING) return fail(this.finished ? 'game_finished' : 'wrong_phase');
    const { question, participants, answers, answerOpenedAt } = this.current;

    const results = [];
    for (const id of participants) {
      const p = this.players.get(id);
      if (p.status !== 'alive') continue; // déconnecté pendant la manche
      const answer = answers.get(id);
      const correct = answer?.index === question.correctIndex;
      let lostLife = false;
      let bonusEarned = null;

      if (correct) {
        p.correctAnswers += 1;
        p.totalCorrectTimeMs += answer.at - answerOpenedAt;
        p.streak += 1;
        p.bestStreak = Math.max(p.bestStreak, p.streak);
        if (p.streak % this.streakForBonus === 0) {   // 5, 10, 15... bonnes réponses d'affilée
          bonusEarned = BONUSES[Math.floor(this.rng() * BONUSES.length)];
          if (bonusEarned === 'shield') p.shields += 1; else p.sabotages += 1;
        }
      } else {
        p.streak = 0;                                  // une erreur ou une absence de réponse casse la série
        p.lives -= 1;
        lostLife = true;
        if (p.lives <= 0) { p.status = 'eliminated'; p.eliminatedAtRound = this.round + 1; }
      }
      results.push({
        playerId: id, answered: Boolean(answer), correct, lostLife, lives: p.lives,
        eliminated: p.status === 'eliminated', streak: p.streak, bonusEarned,
      });
    }

    this.phase = PHASE.REVEAL;
    if (this.aliveIds().length <= 1) this.#finish();

    return ok({
      round: this.round + 1,
      correctIndex: question.correctIndex,
      correctLabel: question.choices[question.correctIndex],
      results,
      ranking: this.getRanking(),
      finished: this.finished,
      winnerId: this.winnerId,
    });
  }

  /** Joueur déconnecté définitivement : éliminé tout de suite (la reconnexion se gère côté salon). */
  removePlayer(playerId) {
    const p = this.players.get(playerId);
    if (!p || p.status !== 'alive' || this.finished) return fail('nothing_to_remove');
    p.lives = 0;
    p.status = 'eliminated';
    p.eliminatedAtRound = Math.max(1, this.round + 1);
    if (this.aliveIds().length <= 1) this.#finish();
    return ok({ finished: this.finished, winnerId: this.winnerId });
  }

  // ---------- Vues envoyées aux clients (jamais la bonne réponse avant closeRound) ----------
  getView(playerId) {
    const p = this.players.get(playerId);
    if (!p) return null;
    const view = {
      phase: this.phase, round: this.round + 1, lives: p.lives, status: p.status,
      spectator: p.status === 'eliminated',
      streak: p.streak, streakForBonus: this.streakForBonus,
      powerups: { shields: p.shields, sabotages: p.sabotages },
      timings: this.round >= 0 ? getRoundTimings(this.round, this.timingsCfg) : null,
    };
    if (this.current && this.#isParticipant(playerId) && !this.finished) {
      const q = this.current.question;
      view.previewUrl = q.previewUrl;
      view.effects = [...this.current.effects.get(playerId)];
      view.hasAnswered = this.current.answers.has(playerId);
      if (this.phase === PHASE.ANSWERING) view.choices = [...q.choices];
    }
    return view;
  }

  /** Classement : joueurs en vie d'abord, puis éliminés (dernier éliminé = mieux classé). */
  getRanking() {
    const all = [...this.players.values()];
    const avg = (p) => (p.correctAnswers ? p.totalCorrectTimeMs / p.correctAnswers : Infinity);
    const byStats = (a, b) => b.correctAnswers - a.correctAnswers || avg(a) - avg(b);
    const alive = all.filter((p) => p.status === 'alive').sort((a, b) => b.lives - a.lives || byStats(a, b));
    const dead = all.filter((p) => p.status !== 'alive')
      .sort((a, b) => b.eliminatedAtRound - a.eliminatedAtRound || byStats(a, b));
    return [...alive, ...dead].map((p, i) => ({
      rank: i + 1, id: p.id, name: p.name, lives: p.lives, status: p.status, correctAnswers: p.correctAnswers,
    }));
  }

  /** Données prêtes pour la base (tables MatchHistory / MatchParticipant / UserStats de Sarah). Les bonus ne sont PAS inclus. */
  getMatchSummary() {
    const ranking = this.getRanking();
    return {
      winnerId: this.winnerId,
      rounds: this.round + 1,
      participants: ranking.map((r) => {
        const p = this.players.get(r.id);
        return {
          playerId: r.id, rank: r.rank, remainingLives: p.lives, eliminatedAtRound: p.eliminatedAtRound,
          correctAnswers: p.correctAnswers, bestStreak: p.bestStreak,
        };
      }),
    };
  }

  // ---------- Interne ----------
  #isParticipant(id) { return Boolean(this.current) && this.current.participants.includes(id) && this.players.get(id)?.status === 'alive'; }
  #finish() {
    this.phase = PHASE.FINISHED;
    this.winnerId = this.getRanking()[0]?.id ?? null;
  }
}
