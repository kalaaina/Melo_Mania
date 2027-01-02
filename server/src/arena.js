// Arène de test : une partie complète jouable dans le navigateur (1 humain + 2 robots) via Socket.IO.
// Sert de démonstration ET d'exemple de branchement pour le vrai serveur (Mickaella) :
// chaque événement de la session est simplement relayé au joueur, et ses actions sont transmises à la session.
import { GENRES } from './services/playlists.js';
import { GenreVote, MAX_GENRES_PER_PLAYER } from './game/genreVote.js';
import { GameSession } from './game/session.js';
import { SABOTAGES } from './game/engine.js';
import { SERVER_EVENTS as E, CLIENT_EVENTS as C } from './game/events.js';

const BOTS = [{ id: 'bot1', name: 'Bob' }, { id: 'bot2', name: 'Chloé' }];

export function attachArena(io, { fetchArtistTracks, check, config, gameOptions, botAccuracy = 0.6, rng = Math.random } = {}) {
  const pick = (arr) => arr[Math.floor(rng() * arr.length)];

  io.on('connection', (socket) => {
    let session = null;
    socket.emit('GENRES', Object.entries(GENRES).map(([id, g]) => ({ id, label: g.label })));

    const stopCurrent = () => { session?.stop(); session = null; };

    // --- Réactions des robots : ils jouent comme des joueurs (ils n'envoient que des actions valides) ---
    const botReact = (mine, bot, event, payload) => {
      const alive = () => session === mine;
      const later = (ms, fn) => setTimeout(() => { if (alive()) fn(); }, ms);
      if (event === E.PRELOAD_TRACK) later(100 + rng() * 400, () => mine.markReady(bot.id));
      if (event === E.START_ROUND) {
        // Un robot qui a un sabotage en stock peut l'utiliser sur le joueur pendant l'écoute.
        const me = mine.game.players.get(bot.id);
        if (me.sabotages > 0 && rng() < 0.5) later(rng() * payload.listenMs * 0.6, () => mine.useSabotage(bot.id, socket.id, pick(SABOTAGES)));
      }
      if (event === E.OPEN_ANSWERS && !payload.spectator) {
        // Dans cette démo seulement, les robots "connaissent" la bonne réponse avec une précision réglable.
        const q = mine.game.current.question;
        const others = payload.choices.map((_, i) => i).filter((i) => i !== q.correctIndex);
        const idx = rng() < botAccuracy ? q.correctIndex : pick(others);
        later(payload.answerMs * (0.15 + rng() * 0.6), () => mine.submitAnswer(bot.id, idx));
      }
    };

    socket.on('START_GAME', async (opts = {}) => {
      stopCurrent();
      const wanted = Array.isArray(opts.genres) ? opts.genres.filter((g) => GENRES[g]) : [];
      const genres = [...new Set(wanted)].slice(0, MAX_GENRES_PER_PLAYER);
      const lives = [1, 2, 3, 5].includes(opts.lives) ? opts.lives : 3;
      const rounds = Number.isInteger(opts.rounds) ? Math.min(Math.max(opts.rounds, 3), 30) : 12;

      // Vote : chaque joueur choisit 3 genres, les robots aussi (au hasard) ; les 3 plus votés sont retenus.
      const vote = new GenreVote({ rng });
      const genreIds = Object.keys(GENRES);
      vote.setChoices(socket.id, genres.length ? genres : ['pop']);
      for (const b of BOTS) {
        const shuffled = [...genreIds].sort(() => rng() - 0.5);
        vote.setChoices(b.id, shuffled.slice(0, MAX_GENRES_PER_PLAYER));
      }
      socket.emit('VOTE_UPDATE', { counts: vote.tally(), yourChoices: genres.length ? genres : ['pop'] });

      const players = [{ id: socket.id, name: 'Vous' }, ...BOTS];
      let mine = null;
      const emit = (to, event, payload) => {
        if (to === 'all' || to === socket.id) socket.emit(event, payload);
        for (const bot of BOTS) if (mine && (to === 'all' || to === bot.id)) botReact(mine, bot, event, payload);
      };

      try {
        const created = await GameSession.create({
          players, lives, vote, rounds, emit, rng,
          ...(fetchArtistTracks ? { fetchArtistTracks } : {}), ...(check ? { check } : {}),
          ...(config ? { config } : {}), ...(gameOptions ? { gameOptions } : {}),
        });
        if (!created.ok) return socket.emit('ERROR_MESSAGE', { error: created.error });
        mine = session = created.session;
        socket.emit('GAME_STARTED', {
          selfId: socket.id, players, lives, decision: created.decision,
          streakForBonus: mine.game.streakForBonus,
        });
        mine.start().catch((e) => socket.emit('ERROR_MESSAGE', { error: e.message }));
      } catch (e) {
        socket.emit('ERROR_MESSAGE', { error: e.message });
      }
    });

    // --- Actions du joueur -> session (avec validation des données reçues) ---
    const act = (fn) => (payload) => {
      if (!session) return;
      const r = fn(payload ?? {});
      if (r && !r.ok) socket.emit('ACTION_ERROR', { error: r.error });
    };
    socket.on(C.TRACK_READY, act(() => session.markReady(socket.id)));
    socket.on(C.SUBMIT_ANSWER, act((p) => session.submitAnswer(socket.id, p.answerIndex)));
    socket.on(C.USE_SABOTAGE, act((p) => session.useSabotage(
      socket.id, typeof p.targetId === 'string' ? p.targetId : null, SABOTAGES.includes(p.effect) ? p.effect : undefined,
    )));

    socket.on('disconnect', stopCurrent);
  });
}
