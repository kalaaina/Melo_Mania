import test from 'node:test';
import assert from 'node:assert/strict';
import { getPlayableCandidate, isPlayable } from '../src/services/candidates.js';

const pool = Array.from({ length: 10 }, (_, i) => ({ id: `t${i}`, artist: `A${i}`, title: `T${i}`, previewUrl: `https://x/${i}.mp3` }));
const getPool = async () => pool;
const resp = (ok, type) => ({ ok, headers: { get: () => type } });

test('renvoie un candidat avec métadonnées et URL lisible', async () => {
  const { track } = await getPlayableCandidate('pop', { getPool, check: async () => true });
  assert.ok(track.id && track.title && track.artist && track.previewUrl);
});

test('saute les extraits indisponibles', async () => {
  const bad = new Set(['https://x/0.mp3', 'https://x/1.mp3', 'https://x/2.mp3', 'https://x/3.mp3']);
  for (let i = 0; i < 20; i++) {
    const { track } = await getPlayableCandidate('pop', {
      getPool, check: async (u) => !bad.has(u), refresh: async () => null,
    });
    assert.ok(!bad.has(track.previewUrl));
  }
});

test('URL expirée : utilise l\'URL renouvelée du même morceau', async () => {
  const { track } = await getPlayableCandidate('pop', {
    getPool,
    check: async (u) => u.includes('fresh'),
    refresh: async (id) => `https://x/fresh-${id}.mp3`,
  });
  assert.match(track.previewUrl, /fresh-/);
});

test('aucun extrait lisible : erreur claire', async () => {
  await assert.rejects(
    getPlayableCandidate('pop', { getPool, check: async () => false, refresh: async () => null, maxAttempts: 3 }),
    /Aucun extrait lisible/,
  );
});

test('un renouvellement qui plante ne casse pas la recherche', async () => {
  const { track } = await getPlayableCandidate('pop', {
    getPool, check: async (u) => u === 'https://x/5.mp3', refresh: async () => { throw new Error('réseau'); }, maxAttempts: 10,
  });
  assert.equal(track.id, 't5');
});

test('exclut les morceaux déjà joués', async () => {
  const exclude = new Set(pool.slice(1).map((t) => t.id));
  const { track } = await getPlayableCandidate('pop', { getPool, check: async () => true, exclude });
  assert.equal(track.id, 't0');
});

test('isPlayable : audio OK, sinon faux', async () => {
  assert.equal(await isPlayable('u', { fetchFn: async () => resp(true, 'audio/mpeg') }), true);
  assert.equal(await isPlayable('u', { fetchFn: async () => resp(false, 'audio/mpeg') }), false);   // 404 / 403
  assert.equal(await isPlayable('u', { fetchFn: async () => resp(true, 'text/html') }), false);      // page d'erreur
  assert.equal(await isPlayable('u', { fetchFn: async () => { throw new Error('réseau'); } }), false);
  assert.equal(await isPlayable(null), false);
});
