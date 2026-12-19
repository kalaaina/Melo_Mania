import test from 'node:test';
import assert from 'node:assert/strict';
import { GENRES, getGenrePool, countVotes, buildPlaylistFromVotes, clearCache } from '../src/services/playlists.js';

// Fausse source Deezer : 6 morceaux par artiste demandé.
const fakeSearch = async (artist) => {
  const all = Array.from({ length: 6 }, (_, i) => ({
    id: `${artist}-${i}`, artist, title: `Titre ${i} de ${artist}`, previewUrl: 'https://x/a.mp3', source: 'deezer',
  }));
  all.push({ id: `feat-${artist}`, artist: 'Un autre artiste', title: 'Feat', previewUrl: 'https://x/b.mp3' });
  return { all, withPreview: all };
};

test('getGenrePool garde uniquement les morceaux de l\'artiste et met en cache', async () => {
  clearCache();
  let calls = 0;
  const search = async (a, o) => { calls++; return fakeSearch(a, o); };
  const pool = await getGenrePool('pop', { fetchArtistTracks: search });
  assert.ok(pool.length >= 4);
  assert.ok(pool.every((t) => GENRES.pop.artists.includes(t.artist)));
  const before = calls;
  await getGenrePool('pop', { fetchArtistTracks: search });
  assert.equal(calls, before); // 2e appel servi par le cache
});

test('genre inconnu -> erreur', async () => {
  await assert.rejects(getGenrePool('jazz-fusion'), /Genre inconnu/);
});

test('countVotes ignore les genres inconnus', () => {
  assert.deepEqual(countVotes(['pop', 'pop', 'rock', 'nimporte']), { pop: 2, rock: 1 });
});

test('playlist proportionnelle aux votes, sans doublon', async () => {
  clearCache();
  const { tracks, pool } = await buildPlaylistFromVotes(['pop', 'pop', 'pop', 'rock'], { size: 20, fetchArtistTracks: fakeSearch });
  assert.equal(tracks.length, 20);
  assert.equal(new Set(tracks.map((t) => t.id)).size, 20);
  const nbPop = tracks.filter((t) => GENRES.pop.artists.includes(t.artist)).length;
  assert.ok(nbPop >= 13 && nbPop <= 17, `pop attendu ~15, obtenu ${nbPop}`);
  assert.ok(pool.length >= tracks.length);
});

test('aucun vote valide -> erreur', async () => {
  await assert.rejects(buildPlaylistFromVotes(['xxx'], { fetchArtistTracks: fakeSearch }), /Aucun vote valide/);
});
