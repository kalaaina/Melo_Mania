import test from 'node:test';
import assert from 'node:assert/strict';
import { searchTracks, fetchArtistTracks, getFreshPreview } from '../src/services/deezer.js';
import { getGenrePool, clearCache } from '../src/services/playlists.js';

const json = (body) => ({ ok: true, status: 200, json: async () => body });
const quota = { error: { type: 'Exception', message: 'Quota limit exceeded', code: 4 } };
const trackOf = (id, artist, title = 'T') => ({ id, title, artist: { name: artist }, preview: `https://x/${id}.mp3`, album: {} });

test('quota Deezer : réessaie puis réussit', async () => {
  let calls = 0;
  const fetchFn = async () => json(++calls < 3 ? quota : { data: [trackOf(1, 'A')] });
  const r = await searchTracks('x', { fetchFn, retryDelayMs: 1 });
  assert.equal(calls, 3);
  assert.equal(r.withPreview.length, 1);
});

test('quota persistant : erreur claire (pas un résultat vide)', async () => {
  const fetchFn = async () => json(quota);
  await assert.rejects(searchTracks('x', { fetchFn, retries: 1, retryDelayMs: 1 }), /Quota limit exceeded/);
});

test('fetchArtistTracks : trouve l\'artiste puis prend son top', async () => {
  const urls = [];
  const fetchFn = async (url) => {
    urls.push(url);
    if (url.includes('/search/artist')) return json({ data: [{ id: 111, name: 'Dua Lipa' }] });
    if (url.includes('/artist/111/top')) return json({ data: [trackOf(1, 'Dua Lipa', 'Levitating'), trackOf(2, 'Dua Lipa', 'Houdini')] });
    throw new Error('url inattendue ' + url);
  };
  const r = await fetchArtistTracks('Dua Lipa', { fetchFn });
  assert.equal(r.withPreview.length, 2);
  assert.equal(r.withPreview[0].artist, 'Dua Lipa');
  assert.equal(urls.length, 2);
});

test('fetchArtistTracks : ignore un artiste sans rapport (cas réel : résultats hors sujet)', async () => {
  const fetchFn = async () => json({ data: [{ id: 9, name: 'A Boogie Wit da Hoodie' }, { id: 8, name: 'Batista Lima' }] });
  const r = await fetchArtistTracks('Dua Lipa', { fetchFn });
  assert.deepEqual(r.all, []);
});

test('getFreshPreview renvoie la nouvelle URL', async () => {
  const fetchFn = async () => json({ id: 5, preview: 'https://x/fresh.mp3' });
  assert.equal(await getFreshPreview(5, { fetchFn }), 'https://x/fresh.mp3');
});

test('getGenrePool remonte la vraie cause quand tout échoue', async () => {
  clearCache();
  const fetchArtistTracks_ = async () => { throw new Error('Deezer : Quota limit exceeded (code 4)'); };
  await assert.rejects(getGenrePool('pop', { fetchArtistTracks: fetchArtistTracks_ }), /cause : Deezer : Quota limit exceeded/);
});

test('getGenrePool : message clair quand Deezer ne renvoie rien d\'exploitable', async () => {
  clearCache();
  const empty = async () => ({ all: [], withPreview: [] });
  await assert.rejects(getGenrePool('pop', { fetchArtistTracks: empty }), /Deezer n'a rien renvoyé/);
});

test('getGenrePool limite le nombre de requêtes simultanées', async () => {
  clearCache();
  let running = 0, maxRunning = 0;
  const fake = async (artist) => {
    running++; maxRunning = Math.max(maxRunning, running);
    await new Promise((r) => setTimeout(r, 5));
    running--;
    const all = Array.from({ length: 5 }, (_, i) => ({ id: `${artist}${i}`, artist, title: `T${i} ${artist}`, previewUrl: 'u' }));
    return { all, withPreview: all };
  };
  await getGenrePool('pop', { fetchArtistTracks: fake, concurrency: 3 });
  assert.ok(maxRunning <= 3, `max simultané : ${maxRunning}`);
});

test('GIMS / Maître GIMS acceptés, Jul ≠ Julien Doré', async () => {
  clearCache();
  const fake = async (artist) => {
    const names = artist === 'GIMS' ? ['Maître GIMS'] : artist === 'Jul' ? ['Julien Doré', 'Jul'] : [artist];
    const all = names.flatMap((n) => Array.from({ length: 3 }, (_, i) => ({ id: `${n}${i}`, artist: n, title: `T${i} ${n}`, previewUrl: 'u' })));
    return { all, withPreview: all };
  };
  const pool = await getGenrePool('variete-fr', { fetchArtistTracks: fake });
  assert.ok(pool.some((t) => t.artist === 'Maître GIMS'));
  const rap = await getGenrePool('rap-fr', { fetchArtistTracks: fake });
  assert.ok(!rap.some((t) => t.artist === 'Julien Doré'));
  assert.ok(rap.some((t) => t.artist === 'Jul'));
});
