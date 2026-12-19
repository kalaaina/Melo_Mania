import test from 'node:test';
import assert from 'node:assert/strict';
import { GenreVote, closeVoteAndBuildPlaylist } from '../src/game/genreVote.js';
import { clearCache } from '../src/services/playlists.js';

const fake = async (artist) => {
  const all = Array.from({ length: 6 }, (_, i) => ({ id: `${artist}-${i}`, artist, title: `T${i} ${artist}`, previewUrl: 'u' }));
  return { all, withPreview: all };
};

test('les joueurs votent, le décompte est mis à jour en direct', () => {
  const v = new GenreVote();
  assert.deepEqual(v.cast('p1', 'pop').counts, { pop: 1 });
  assert.deepEqual(v.cast('p2', 'pop').counts, { pop: 2 });
  assert.deepEqual(v.cast('p3', 'rock').counts, { pop: 2, rock: 1 });
});

test('un joueur qui change de vote ne compte qu\'une fois', () => {
  const v = new GenreVote();
  v.cast('p1', 'pop'); v.cast('p1', 'rock');
  assert.deepEqual(v.tally(), { rock: 1 });
});

test('un joueur qui quitte retire son vote', () => {
  const v = new GenreVote();
  v.cast('p1', 'pop'); v.cast('p2', 'rock');
  v.retract('p1');
  assert.deepEqual(v.tally(), { rock: 1 });
});

test('genre inconnu refusé', () => {
  assert.equal(new GenreVote().cast('p1', 'zzz').error, 'unknown_genre');
});

test('mode winner : le genre le plus voté gagne', () => {
  const v = new GenreVote();
  v.cast('p1', 'pop'); v.cast('p2', 'pop'); v.cast('p3', 'rap-fr');
  const r = v.close('winner');
  assert.deepEqual(r.genres, ['pop']);
  assert.equal(r.tie, false);
});

test('mode winner : égalité -> tirage au sort parmi les ex aequo', () => {
  const seen = new Set();
  for (let i = 0; i < 60; i++) {
    const v = new GenreVote();
    v.cast('p1', 'pop'); v.cast('p2', 'rock'); v.cast('p3', 'electro');
    const r = v.close('winner');
    assert.equal(r.tie, true);
    assert.deepEqual(r.tiedGenres.sort(), ['electro', 'pop', 'rock']);
    seen.add(r.genres[0]);
  }
  assert.ok(seen.size >= 2); // pas toujours le même
});

test('mode proportional : tous les genres votés sont gardés', () => {
  const v = new GenreVote();
  v.cast('p1', 'pop'); v.cast('p2', 'rock');
  assert.deepEqual(v.close('proportional').genres.sort(), ['pop', 'rock']);
});

test('vote clos : plus de modification, pas de double clôture', () => {
  const v = new GenreVote();
  v.cast('p1', 'pop');
  v.close();
  assert.equal(v.cast('p2', 'rock').error, 'vote_closed');
  assert.equal(v.retract('p1').error, 'vote_closed');
  assert.equal(v.close().error, 'vote_closed');
});

test('personne n\'a voté : erreur explicite, le vote reste ouvert', () => {
  const v = new GenreVote();
  assert.equal(v.close().error, 'no_votes');
  assert.equal(v.cast('p1', 'pop').ok, true);
});

test('mode invalide refusé', () => {
  const v = new GenreVote();
  v.cast('p1', 'pop');
  assert.equal(v.close('nimporte').error, 'invalid_mode');
});

test('clôture + playlist : winner ne joue que le genre gagnant', async () => {
  clearCache();
  const v = new GenreVote();
  v.cast('p1', 'rap-fr'); v.cast('p2', 'rap-fr'); v.cast('p3', 'rock');
  const r = await closeVoteAndBuildPlaylist(v, { mode: 'winner', size: 10, fetchArtistTracks: fake });
  assert.equal(r.ok, true);
  assert.equal(r.tracks.length, 10);
  const rockArtists = ['Queen', 'Nirvana', 'AC/DC', 'Linkin Park', 'Coldplay', 'Muse', 'Red Hot Chili Peppers', 'Imagine Dragons'];
  assert.ok(r.tracks.every((t) => !rockArtists.includes(t.artist)));
});

test('clôture + playlist : proportional mélange les genres votés', async () => {
  clearCache();
  const v = new GenreVote();
  v.cast('p1', 'rap-fr'); v.cast('p2', 'rock');
  const r = await closeVoteAndBuildPlaylist(v, { mode: 'proportional', size: 10, fetchArtistTracks: fake });
  const rock = ['Queen', 'Nirvana', 'AC/DC', 'Linkin Park', 'Coldplay', 'Muse', 'Red Hot Chili Peppers', 'Imagine Dragons'];
  assert.ok(r.tracks.some((t) => rock.includes(t.artist)));
  assert.ok(r.tracks.some((t) => !rock.includes(t.artist)));
});
