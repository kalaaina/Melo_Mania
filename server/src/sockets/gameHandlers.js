// Branche la session de partie (GameSession) sur les salons de roomManager / roomHandlers.
//   - l'hôte envoie GAME_START : le vote est clôturé, la playlist construite, la partie démarre ;
//   - les joueurs envoient leurs actions (prêt, réponse, sabotage) ;
//   - les événements de la session sont relayés à la salle sous les noms de shared/socketEvents.js.
// Les sessions sont gardées dans une Map à part (jamais dans l'objet `room`, qui est envoyé aux clients).
import { SOCKET_EVENTS as S } from '../../../shared/socketEvents.js';
import { SERVER_EVENTS as E } from '../game/events.js';
import { GameSession } from '../game/session.js';
import { GenreVote } from '../game/genreVote.js';
import { SABOTAGES } from '../game/engine.js';
import { GENRES } from '../services/playlists.js';
import { getRoom } from '../game/roomManager.js';

const sessions = new Map(); // inviteCode -> GameSession

// Nom interne d'un événement de la session -> nom du dictionnaire partagé
const OUT = {
  [E.PRELOAD_TRACK]: S.GAME_PRELOAD_TRACK,
  [E.START_ROUND]: S.GAME_START_ROUND,
  [E.OPEN_ANSWERS]: S.GAME_OPEN_ANSWERS,
  [E.PLAYER_ANSWERED]: S.GAME_PLAYER_ANSWERED,
  [E.SABOTAGED]: S.GAME_SABOTAGED,
  [E.SABOTAGE_BLOCKED]: S.GAME_SABOTAGE_BLOCKED,
  [E.VIEW_UPDATE]: S.GAME_VIEW_UPDATE,
  [E.ROUND_RESULT]: S.GAME_ROUND_RESULT,
  [E.PLAYER_ELIMINATED]: S.GAME_PLAYER_ELIMINATED,
  [E.PLAYER_LEFT]: S.GAME_PLAYER_LEFT,
  [E.GAME_OVER]: S.GAME_OVER,
};

const genreList = () => Object.entries(GENRES).map(([id, g]) => ({ id, label: g.label }));
const toLives = (v) => { const n = Number(v); return Number.isInteger(n) && n >= 1 && n <= 10 ? n : 3; };

/** Recrée un vote ouvert avec les choix d'un vote déjà clôturé (si le lancement de la partie échoue). */
function reopenVote(old) {
  const vote = new GenreVote();
  for (const [playerId, set] of old.choices) vote.setChoices(playerId, [...set]);
  return vote;
}

/**
 * @param deps réglages optionnels (tests) : { fetchArtistTracks, check, config, rng, gameOptions, rounds }
 */
export function registerGameHandlers(io, socket, deps = {}) {
  socket.emit(S.GENRES_LIST, genreList());
  socket.on(S.GENRES_LIST, () => socket.emit(S.GENRES_LIST, genreList()));

  const error = (message) => socket.emit(S.GAME_ERROR, { message });

  // ---------- L'hôte lance la partie ----------
  socket.on(S.GAME_START, async () => {
    const code = socket.data.inviteCode;
    const room = getRoom(code);
    if (!room) return error('Room not found');
    if (room.hostId !== socket.id) return error('Only the host can start the game');
    if (room.status !== 'lobby' || sessions.has(code)) return error('Game already started');
    if (room.players.length < 2) return error('At least 2 players are required');

    room.status = 'starting'; // empêche un double clic et les arrivées tardives pendant le chargement des morceaux
    const players = room.players.map(({ id, name }) => ({ id, name }));
    const emit = (to, event, payload) => {
      const name = OUT[event];
      if (!name) return;
      if (to === 'all') io.to(code).emit(name, payload); else io.to(to).emit(name, payload);
    };

    try {
      const created = await GameSession.create({
        players, lives: toLives(room.maxLives), vote: room.genreVote, rounds: deps.rounds ?? 20, emit,
        fetchArtistTracks: deps.fetchArtistTracks, check: deps.check, config: deps.config, rng: deps.rng, gameOptions: deps.gameOptions,
      });
      if (!created.ok) { room.status = 'lobby'; return error(created.error); } // ex. no_votes : le vote reste ouvert

      sessions.set(code, created.session);
      for (const p of players) { const s = io.sockets.sockets.get(p.id); if (s) s.data.gameCode = code; }
      room.status = 'playing';
      io.to(code).emit(S.ROOM_UPDATE, room);
      io.to(code).emit(S.GAME_STARTED, {
        players, lives: toLives(room.maxLives), decision: created.decision, streakForBonus: created.session.game.streakForBonus,
      });

      created.session.start()
        .catch((e) => io.to(code).emit(S.GAME_ERROR, { message: e.message }))
        .finally(() => {                 // fin de partie : le salon redevient un lobby, avec un nouveau vote
          sessions.delete(code);
          for (const p of players) { const s = io.sockets.sockets.get(p.id); if (s) s.data.gameCode = null; }
          const r = getRoom(code);
          if (r) { r.status = 'lobby'; r.genreVote = new GenreVote(); io.to(code).emit(S.ROOM_UPDATE, r); }
        });
    } catch (e) {
      room.genreVote = reopenVote(room.genreVote); // Deezer injoignable, etc. : on garde les votes et on peut réessayer
      room.status = 'lobby';
      error(e.message);
    }
  });

  // ---------- Actions des joueurs pendant la partie ----------
  const withSession = (fn) => (payload) => {
    const session = sessions.get(socket.data.gameCode);
    if (!session) return;
    const r = fn(session, payload ?? {});
    if (r && !r.ok) error(r.error);
  };
  socket.on(S.GAME_TRACK_READY, withSession((s) => s.markReady(socket.id)));
  socket.on(S.GAME_ANSWER, withSession((s, p) => s.submitAnswer(socket.id, p.answerIndex)));
  socket.on(S.GAME_SABOTAGE, withSession((s, p) => s.useSabotage(
    socket.id, typeof p.targetId === 'string' ? p.targetId : null, SABOTAGES.includes(p.effect) ? p.effect : undefined,
  )));
  socket.on(S.GAME_SNAPSHOT, withSession((s) => { socket.emit(S.GAME_STATE, s.getSnapshot(socket.id)); }));

  // ---------- Départ d'un joueur : éliminé de la partie en cours ----------
  const leaveGame = () => {
    const code = socket.data.gameCode;
    if (!code) return;
    socket.data.gameCode = null;
    sessions.get(code)?.leave(socket.id);
  };
  socket.on(S.ROOM_LEAVE, leaveGame);
  socket.on('disconnect', leaveGame);
}
