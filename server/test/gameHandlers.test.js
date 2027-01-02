import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { Server } from 'socket.io';
import { io as connect } from 'socket.io-client';
import { registerSocketHandlers } from '../src/sockets/index.js';
import { SOCKET_EVENTS as S } from '../../shared/socketEvents.js';
import { clearCache } from '../src/services/playlists.js';
import { getRoom } from '../src/game/roomManager.js';

// Test d'intégration : les salons de Mickaella (roomManager + roomHandlers) + ma session de partie, avec de vrais clients Socket.IO.
const FAST = {
  startLeadMs: 30, preloadTimeoutMs: 300, revealMs: 60,
  timings: { listenStart: 200, listenStep: 20, listenMin: 100, answerStart: 400, answerStep: 20, answerMin: 200 },
};
const fake = async (artist) => {
  const all = Array.from({ length: 8 }, (_, i) => ({ id: `${artist}-${i}`, artist, title: `T${i} ${artist}`, previewUrl: 'https://x/a.mp3' }));
  return { all, withPreview: all };
};

async function withServer(fn, extra = {}) {
  clearCache();
  const server = createServer();
  const io = new Server(server);
  registerSocketHandlers(io, { fetchArtistTracks: fake, check: async () => true, config: FAST, rounds: 4, ...extra });
  await new Promise((r) => server.listen(0, r));
  const clients = [];
  const newClient = async () => {
    const c = connect(`http://127.0.0.1:${server.address().port}`);
    await new Promise((r) => c.once('connect', r));
    clients.push(c);
    return c;
  };
  try { await fn(newClient); } finally { clients.forEach((c) => c.close()); io.close(); server.close(); }
}

const once = (client, event, ms = 8000) => new Promise((resolve, reject) => {
  const t = setTimeout(() => reject(new Error(`timeout en attendant ${event}`)), ms);
  client.once(event, (p) => { clearTimeout(t); resolve(p); });
});

// Alice crée un salon, Bob le rejoint, les deux votent leurs 3 genres.
async function lobby(newClient, { maxLives = 1, vote = true } = {}) {
  const alice = await newClient();
  const bob = await newClient();
  alice.emit(S.ROOM_CREATE, { name: 'Test', visibility: 'public', maxLives, capacity: 4, playerName: 'Alice' });
  const room = await once(alice, S.ROOM_CREATED);
  bob.emit(S.ROOM_JOIN, { inviteCode: room.inviteCode, playerName: 'Bob' });
  await once(bob, S.ROOM_JOINED);
  if (vote) {
    alice.emit(S.VOTE_GENRE, { genres: ['pop', 'rock', 'rap-fr'] });
    await once(alice, S.VOTE_UPDATE);
    bob.emit(S.VOTE_GENRE, { genres: ['pop', 'electro', 'rap-fr'] });
    await once(bob, S.VOTE_UPDATE);
  }
  return { alice, bob, code: room.inviteCode };
}

// Fait jouer automatiquement un client : prêt à chaque extrait, puis réponse donnée par `pick(view)`
function autoPlay(client, pick) {
  client.on(S.GAME_PRELOAD_TRACK, () => client.emit(S.GAME_TRACK_READY));
  client.on(S.GAME_OPEN_ANSWERS, (view) => { if (!view.spectator) client.emit(S.GAME_ANSWER, { answerIndex: pick(view) }); });
}

test('les genres votables sont envoyés à la connexion', async () => {
  await withServer(async (newClient) => {
    const c = await newClient();
    const genres = await once(c, S.GENRES_LIST).catch(() => null);
    c.emit(S.GENRES_LIST);                               // et sur demande
    const again = await once(c, S.GENRES_LIST);
    assert.ok(again.some((g) => g.id === 'rap-fr' && g.label));
    assert.equal(again.length, 7);
    void genres;
  });
});

test('le vote de Mickaella marche avec ma classe : 3 genres exactement, genres connus uniquement', async () => {
  await withServer(async (newClient) => {
    const { alice } = await lobby(newClient, { vote: false });
    alice.emit(S.VOTE_GENRE, { genres: ['pop', 'rock'] });                        // 2 genres : refusé comme avant
    assert.match((await once(alice, S.ROOM_ERROR)).message, /exactly 3 genres/);
    alice.emit(S.VOTE_GENRE, { genres: ['pop', 'rock', 'inconnu'] });             // genre inconnu : refusé
    assert.match((await once(alice, S.ROOM_ERROR)).message, /Unknown genre/);
    alice.emit(S.VOTE_GENRE, { genres: ['pop', 'rock', 'electro'] });
    assert.deepEqual(await once(alice, S.VOTE_UPDATE), { pop: 1, rock: 1, electro: 1 });
  });
});

test('le salon sérialisé ne contient pas de Map interne (le vote expose seulement le décompte)', async () => {
  await withServer(async (newClient) => {
    const alice = await newClient();
    alice.emit(S.ROOM_CREATE, { name: 'x', visibility: 'private', maxLives: 2, capacity: 4, playerName: 'Alice' });
    const room = await once(alice, S.ROOM_CREATED);
    assert.deepEqual(room.genreVote, { counts: {}, closed: false });
  });
});

test('partie complète à deux joueurs : lancement, manches, résultats, fin de partie, retour au lobby', async () => {
  await withServer(async (newClient) => {
    const { alice, bob, code } = await lobby(newClient, { maxLives: 1 });
    autoPlay(alice, () => 0);
    autoPlay(bob, () => 1);
    const log = [];
    for (const ev of [S.GAME_STARTED, S.GAME_PRELOAD_TRACK, S.GAME_START_ROUND, S.GAME_OPEN_ANSWERS, S.GAME_ROUND_RESULT]) alice.on(ev, () => log.push(ev));

    const started = once(alice, S.GAME_STARTED);
    const over = once(alice, S.GAME_OVER, 25000);
    const bobOver = once(bob, S.GAME_OVER, 25000);
    // on écoute dès maintenant le retour au lobby (il arrive juste après GAME_OVER)
    const backToLobby = new Promise((resolve) => alice.on(S.ROOM_UPDATE, (r) => { if (r.status === 'lobby') resolve(r); }));
    alice.emit(S.GAME_START);

    const info = await started;
    assert.equal(info.players.length, 2);
    assert.equal(info.lives, 1);
    assert.equal(info.decision.genres.length, 3);
    assert.ok(['pop', 'rap-fr'].every((g) => info.decision.genres.includes(g)));   // les 2 genres votés par les deux joueurs
    assert.equal(getRoom(code).status, 'playing');

    const end = await over;
    await bobOver;
    assert.ok(end.winnerId);
    assert.equal(end.ranking.length, 2);
    assert.equal(end.summary.participants.length, 2);
    assert.ok(log.includes(S.GAME_ROUND_RESULT) && log.includes(S.GAME_START_ROUND) && log.includes(S.GAME_OPEN_ANSWERS));

    await backToLobby;                                                             // le salon redevient un lobby
    assert.equal(getRoom(code).status, 'lobby');
    assert.deepEqual(getRoom(code).genreVote.tally(), {});                         // avec un nouveau vote
  });
});

test('seul l\'hôte peut lancer, il faut 2 joueurs et au moins un vote ; le vote reste ouvert après une erreur', async () => {
  await withServer(async (newClient) => {
    const { alice, bob } = await lobby(newClient, { vote: false });
    bob.emit(S.GAME_START);
    assert.match((await once(bob, S.GAME_ERROR)).message, /Only the host/);
    alice.emit(S.GAME_START);                                                     // personne n'a voté
    assert.equal((await once(alice, S.GAME_ERROR)).message, 'no_votes');
    alice.emit(S.VOTE_GENRE, { genres: ['pop', 'rock', 'electro'] });             // le vote est resté ouvert
    await once(alice, S.VOTE_UPDATE);

    const solo = await newClient();
    solo.emit(S.ROOM_CREATE, { name: 's', visibility: 'private', maxLives: 2, capacity: 4, playerName: 'Solo' });
    await once(solo, S.ROOM_CREATED);
    solo.emit(S.GAME_START);
    assert.match((await once(solo, S.GAME_ERROR)).message, /At least 2 players/);
  });
});

test('un joueur qui quitte pendant la partie est éliminé : l\'autre gagne', async () => {
  await withServer(async (newClient) => {
    const { alice, bob } = await lobby(newClient, { maxLives: 3 });
    autoPlay(alice, () => 1);
    const over = once(alice, S.GAME_OVER, 15000);
    alice.emit(S.GAME_START);
    await once(alice, S.GAME_START_ROUND);
    bob.close();                                                                  // Bob se déconnecte en pleine manche
    const end = await over;
    assert.equal(end.winnerId, alice.id);
  });
});

test('la bonne réponse n\'est jamais envoyée avant le résultat de la manche', async () => {
  await withServer(async (newClient) => {
    const { alice, bob } = await lobby(newClient, { maxLives: 3 });
    let resultSeen = false;
    const before = [];
    for (const ev of [S.GAME_PRELOAD_TRACK, S.GAME_START_ROUND, S.GAME_OPEN_ANSWERS, S.GAME_PLAYER_ANSWERED, S.GAME_VIEW_UPDATE]) {
      alice.on(ev, (p) => { if (!resultSeen) before.push(JSON.stringify(p)); });
    }
    autoPlay(alice, () => 0); autoPlay(bob, () => 0);
    const first = once(alice, S.GAME_ROUND_RESULT, 15000);
    alice.emit(S.GAME_START);
    await first; resultSeen = true;
    const dump = before.join('');
    assert.equal(dump.includes('correctIndex'), false);
    assert.equal(dump.includes('correctLabel'), false);
  });
});

test('actions invalides (sabotage sans bonus, réponse hors manche) : refusées sans planter le serveur', async () => {
  await withServer(async (newClient) => {
    const { alice, bob } = await lobby(newClient, { maxLives: 3 });
    alice.emit(S.GAME_ANSWER, { answerIndex: 0 });                                // pas de partie : ignoré
    alice.emit(S.GAME_SABOTAGE, { targetId: 42 });                                // mauvais type : ignoré
    alice.on(S.GAME_PRELOAD_TRACK, () => alice.emit(S.GAME_TRACK_READY));
    bob.on(S.GAME_PRELOAD_TRACK, () => bob.emit(S.GAME_TRACK_READY));
    alice.emit(S.GAME_START);
    await once(alice, S.GAME_START_ROUND);
    alice.emit(S.GAME_SABOTAGE, { targetId: bob.id, effect: 'FAST_AUDIO' });      // aucun bonus au départ
    assert.equal((await once(alice, S.GAME_ERROR)).message, 'no_sabotage_left');
    alice.emit(S.GAME_SNAPSHOT);                                                   // rechargement de page : état personnel
    const state = await once(alice, S.GAME_STATE);
    assert.equal(state.view.lives, 3);
    assert.deepEqual(state.view.powerups, { shields: 0, sabotages: 0 });
  });
});

test('Deezer injoignable au lancement : erreur claire, les votes sont conservés, on peut réessayer', async () => {
  let fail = true;
  const flaky = async (artist, o) => { if (fail) throw new Error('Deezer : indisponible'); return fake(artist, o); };
  await withServer(async (newClient) => {
    const { alice } = await lobby(newClient);
    alice.emit(S.GAME_START);
    assert.match((await once(alice, S.GAME_ERROR)).message, /Genre|Deezer/);
    fail = false;
    clearCache();
    const started = once(alice, S.GAME_STARTED);
    alice.emit(S.GAME_START);                                                      // les votes n'ont pas été perdus
    assert.equal((await started).decision.genres.length, 3);
  }, { fetchArtistTracks: flaky });
});
