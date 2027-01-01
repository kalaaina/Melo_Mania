import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { Server } from 'socket.io';
import { io as connect } from 'socket.io-client';
import { attachArena } from '../src/arena.js';
import { clearCache } from '../src/services/playlists.js';

const FAST = {
  startLeadMs: 30, preloadTimeoutMs: 200, revealMs: 60,
  timings: { listenStart: 250, listenStep: 20, listenMin: 120, answerStart: 400, answerStep: 20, answerMin: 200 },
};
const fake = async (artist) => {
  const all = Array.from({ length: 8 }, (_, i) => ({ id: `${artist}-${i}`, artist, title: `T${i} ${artist}`, previewUrl: 'https://x/a.mp3' }));
  return { all, withPreview: all };
};

async function withArena(fn, extra = {}) {
  const server = createServer();
  const io = new Server(server);
  attachArena(io, { fetchArtistTracks: fake, check: async () => true, config: FAST, ...extra });
  await new Promise((r) => server.listen(0, r));
  const client = connect(`http://127.0.0.1:${server.address().port}`);
  try { await fn(client); } finally { client.close(); io.close(); server.close(); }
}

const once = (client, event, ms = 8000) => new Promise((resolve, reject) => {
  const t = setTimeout(() => reject(new Error(`timeout en attendant ${event}`)), ms);
  client.once(event, (p) => { clearTimeout(t); resolve(p); });
});

test('partie complète dans l\'arène : vote, manches, résultats, fin de partie', async () => {
  clearCache();
  await withArena(async (client) => {
    const log = [];
    for (const ev of ['VOTE_UPDATE', 'GAME_STARTED', 'PRELOAD_TRACK', 'START_ROUND', 'OPEN_ANSWERS', 'ROUND_RESULT', 'PLAYER_ELIMINATED']) {
      client.on(ev, (p) => log.push(ev));
    }
    client.on('PRELOAD_TRACK', () => client.emit('TRACK_READY'));
    client.on('OPEN_ANSWERS', (v) => { if (!v.spectator) client.emit('SUBMIT_ANSWER', { answerIndex: 0 }); });

    const genres = await once(client, 'GENRES');
    assert.ok(genres.length >= 7);

    const over = once(client, 'GAME_OVER', 25000);
    client.emit('START_GAME', { genres: ['rap-fr', 'rock', 'pop'], lives: 1, rounds: 5 });
    const end = await over;

    assert.ok(end.winnerId);
    assert.equal(end.ranking.length, 3);
    assert.equal(end.summary.participants.length, 3);
    assert.ok(log.includes('VOTE_UPDATE') && log.includes('GAME_STARTED'));
    assert.ok(log.includes('ROUND_RESULT'));
  });
});

test('le joueur ne reçoit jamais la bonne réponse avant le résultat de la manche', async () => {
  clearCache();
  await withArena(async (client) => {
    const seenBeforeResult = [];
    let resultSeen = false;
    for (const ev of ['PRELOAD_TRACK', 'START_ROUND', 'OPEN_ANSWERS', 'PLAYER_ANSWERED', 'VIEW_UPDATE', 'SABOTAGED']) {
      client.on(ev, (p) => { if (!resultSeen) seenBeforeResult.push(JSON.stringify(p)); });
    }
    client.on('PRELOAD_TRACK', () => client.emit('TRACK_READY'));
    const first = once(client, 'ROUND_RESULT', 15000);
    client.emit('START_GAME', { genres: ['pop'], lives: 3, rounds: 4 });
    await first; resultSeen = true;
    const all = seenBeforeResult.join('');
    assert.equal(all.includes('correctIndex'), false);
    assert.equal(all.includes('correctLabel'), false);
  });
});

test('actions invalides : refusées proprement, sans planter le serveur', async () => {
  clearCache();
  await withArena(async (client) => {
    client.emit('SUBMIT_ANSWER', { answerIndex: 0 });   // pas de partie en cours : ignoré
    client.emit('USE_SABOTAGE', { targetId: 42 });      // mauvais type
    client.emit('START_GAME', 'nimporte quoi');         // mauvaise donnée : valeurs par défaut
    const started = await once(client, 'GAME_STARTED');
    assert.equal(started.players.length, 3);
    client.on('PRELOAD_TRACK', () => client.emit('TRACK_READY'));
    client.emit('USE_SABOTAGE', { targetId: started.selfId });   // se cibler soi-même
    const err = await once(client, 'ACTION_ERROR');
    assert.ok(['cannot_target_self', 'wrong_phase', 'not_playing'].includes(err.error));
  });
});

test('vote sans genre valide : genre par défaut ; plus de 3 genres : seuls les 3 premiers comptent', async () => {
  clearCache();
  await withArena(async (client) => {
    client.emit('START_GAME', { genres: ['inconnu'] });
    const vote = await once(client, 'VOTE_UPDATE');
    assert.deepEqual(vote.yourChoices, ['pop']);
    client.emit('START_GAME', { genres: ['pop', 'rock', 'electro', 'rap-fr', 'rap-us'] });
    const vote2 = await once(client, 'VOTE_UPDATE');
    assert.deepEqual(vote2.yourChoices, ['pop', 'rock', 'electro']);
  });
});

test('un robot qui a un sabotage peut saboter le joueur : il reçoit l\'effet pendant l\'écoute', async () => {
  clearCache();
  // rng constant : les robots utilisent toujours leur sabotage (effet SLOW_AUDIO) et répondent juste
  await withArena(async (client) => {
    client.on('PRELOAD_TRACK', () => client.emit('TRACK_READY'));
    const sabotaged = once(client, 'SABOTAGED', 15000);
    client.emit('START_GAME', { genres: ['pop'], lives: 3, rounds: 4 });
    const s = await sabotaged;
    assert.equal(s.effect, 'SLOW_AUDIO');
  }, { rng: () => 0.1, gameOptions: { sabotages: 1 } });
});
