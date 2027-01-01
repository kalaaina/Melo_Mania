import test from 'node:test';
import assert from 'node:assert/strict';
import { GenreVote, closeVoteAndBuildPlaylist, decideTopGenres, closeVote, pickTopGenres } from '../src/game/genreVote.js';
import { clearCache } from '../src/services/playlists.js';

const fake = async (artist) => {
  const all = Array.from({ length: 8 }, (_, i) => ({ id: `${artist}-${i}`, artist, title: `T${i} ${artist}`, previewUrl: 'u' }));
  return { all, withPreview: all };
};

test('chaque joueur choisit jusqu\'à 3 genres, le décompte est mis à jour', () => {
  const v = new GenreVote();
  assert.deepEqual(v.setChoices('p1', ['pop', 'rock', 'electro']).counts, { pop: 1, rock: 1, electro: 1 });
  assert.deepEqual(v.setChoices('p2', ['pop']).counts, { pop: 2, rock: 1, electro: 1 });
});

test('plus de 3 genres, genre inconnu ou format invalide : refusé', () => {
  const v = new GenreVote();
  assert.equal(v.setChoices('p1', ['pop', 'rock', 'electro', 'rap-fr']).error, 'too_many_genres');
  assert.equal(v.setChoices('p1', ['pop', 'zzz']).error, 'unknown_genre');
  assert.equal(v.setChoices('p1', 'pop').error, 'invalid_choices');
  assert.deepEqual(v.tally(), {});                                     // rien n'a été enregistré
});

test('les doublons ne comptent qu\'une fois, changer de choix remplace l\'ancien', () => {
  const v = new GenreVote();
  v.setChoices('p1', ['pop', 'pop', 'rock']);
  assert.deepEqual(v.tally(), { pop: 1, rock: 1 });
  v.setChoices('p1', ['electro']);
  assert.deepEqual(v.tally(), { electro: 1 });
  v.setChoices('p1', []);
  assert.deepEqual(v.tally(), {});
});

test('toggle coche et décoche, limite à 3', () => {
  const v = new GenreVote();
  v.toggle('p1', 'pop'); v.toggle('p1', 'rock'); v.toggle('p1', 'electro');
  assert.equal(v.toggle('p1', 'rap-fr').error, 'too_many_genres');
  v.toggle('p1', 'rock');
  assert.deepEqual(v.tally(), { pop: 1, electro: 1 });
});

test('un joueur qui quitte retire ses votes', () => {
  const v = new GenreVote();
  v.setChoices('p1', ['pop']); v.setChoices('p2', ['rock']);
  v.retract('p1');
  assert.deepEqual(v.tally(), { rock: 1 });
});

test('les 3 genres les plus votés sont retenus', () => {
  const v = new GenreVote();
  v.setChoices('p1', ['pop', 'rock', 'electro']);
  v.setChoices('p2', ['pop', 'rock', 'rap-fr']);
  v.setChoices('p3', ['pop', 'variete-fr', 'rap-fr']);
  const r = v.close();
  // pop 3 votes, rock 2, rap-fr 2, electro 1, variete-fr 1 -> pop, rock, rap-fr
  assert.deepEqual([...r.genres].sort(), ['pop', 'rap-fr', 'rock']);
  assert.equal(r.tie, false);
});

test('égalité à la frontière du top 3 : tirage au sort parmi les ex aequo', () => {
  const seen = new Set();
  for (let i = 0; i < 80; i++) {
    const v = new GenreVote();
    v.setChoices('p1', ['pop', 'rock', 'electro']);
    v.setChoices('p2', ['pop', 'rock', 'rap-fr']);
    // pop 2, rock 2, electro 1, rap-fr 1 : la 3e place se joue entre electro et rap-fr
    const r = v.close();
    assert.equal(r.tie, true);
    assert.deepEqual(r.tiedGenres.sort(), ['electro', 'rap-fr']);
    assert.ok(r.genres.includes('pop') && r.genres.includes('rock'));
    assert.equal(r.genres.length, 3);
    seen.add(r.genres[2]);
  }
  assert.equal(seen.size, 2);                                          // les deux sortent de temps en temps
});

test('moins de 3 genres votés : seuls ceux-là sont retenus', () => {
  const v = new GenreVote();
  v.setChoices('p1', ['pop']); v.setChoices('p2', ['pop', 'rock']);
  assert.deepEqual(v.close().genres.sort(), ['pop', 'rock']);
});

test('vote clos : plus de modification, pas de double clôture', () => {
  const v = new GenreVote();
  v.setChoices('p1', ['pop']);
  v.close();
  assert.equal(v.setChoices('p2', ['rock']).error, 'vote_closed');
  assert.equal(v.toggle('p2', 'rock').error, 'vote_closed');
  assert.equal(v.retract('p1').error, 'vote_closed');
  assert.equal(v.close().error, 'vote_closed');
});

test('personne n\'a voté : erreur explicite, le vote reste ouvert', () => {
  const v = new GenreVote();
  assert.equal(v.close().error, 'no_votes');
  assert.equal(v.setChoices('p1', ['pop']).ok, true);
});

test('clôture + playlist : les 3 genres retenus fournissent les morceaux, les autres sont exclus', async () => {
  clearCache();
  const v = new GenreVote();
  v.setChoices('p1', ['rap-fr', 'rock', 'pop']);
  v.setChoices('p2', ['rap-fr', 'rock', 'pop']);
  v.setChoices('p3', ['electro']);
  const r = await closeVoteAndBuildPlaylist(v, { size: 18, fetchArtistTracks: fake });
  assert.equal(r.ok, true);
  assert.equal(r.genres.length, 3);
  assert.equal(r.tracks.length, 18);
  const electro = ['David Guetta', 'Daft Punk', 'Calvin Harris', 'Avicii', 'Martin Garrix', 'Kygo', 'Swedish House Mafia', 'Alesso'];
  assert.ok(r.tracks.every((t) => !electro.includes(t.artist)));
  assert.equal(new Set(r.tracks.map((t) => t.id)).size, 18);
});

// --- Compatibilité avec la version de Mickaella (roomHandlers appelle cast / retract / tally) ---
test('cast : exactement 3 genres connus, sinon une erreur est levée (comme avant)', () => {
  const v = new GenreVote();
  assert.throws(() => v.cast('p1', ['pop', 'rock']), /exactly 3 genres/);
  assert.throws(() => v.cast('p1', ['pop', 'pop', 'rock']), /exactly 3 genres/);
  assert.throws(() => v.cast('p1', 'pop'), /exactly 3 genres/);
  assert.throws(() => v.cast('p1', ['pop', 'rock', 'inconnu']), /Unknown genre/);
  assert.deepEqual(v.tally(), {});
  v.cast('p1', ['pop', 'rock', 'electro']);
  assert.deepEqual(v.tally(), { pop: 1, rock: 1, electro: 1 });
  v.close();
  assert.throws(() => v.cast('p2', ['pop', 'rock', 'electro']), /closed/);
});

test('retract ne plante pas, même si le joueur n\'a pas voté', () => {
  const v = new GenreVote();
  v.retract('inconnu');
  v.cast('p1', ['pop', 'rock', 'electro']);
  v.retract('p1');
  assert.deepEqual(v.tally(), {});
});

test('decideTopGenres et closeVote : mêmes noms et mêmes résultats que l\'ancienne version', () => {
  assert.deepEqual(decideTopGenres({ pop: 3, rock: 2, 'rap-fr': 2, electro: 1 }), ['pop', 'rock', 'rap-fr']);
  assert.deepEqual(decideTopGenres({ pop: 3, rock: 2 }, 1), ['pop']);
  const v = new GenreVote();
  v.cast('p1', ['pop', 'rock', 'electro']); v.cast('p2', ['pop', 'rock', 'rap-fr']);
  const r = closeVote(v);                                  // ne clôture PAS le vote
  assert.deepEqual(Object.keys(r).sort(), ['counts', 'genres']);
  assert.equal(v.closed, false);
  assert.equal(r.genres.length, 3);
});

test('pickTopGenres : l\'égalité à la frontière est tirée au sort avec le rng fourni', () => {
  const counts = { pop: 2, rock: 2, electro: 1, 'rap-fr': 1 };
  assert.deepEqual(pickTopGenres(counts, () => 0).genres, ['pop', 'rock', 'electro']);
  assert.deepEqual(pickTopGenres(counts, () => 0.99).genres, ['pop', 'rock', 'rap-fr']);
});

test('le vote sérialisé n\'expose que le décompte et l\'état', () => {
  const v = new GenreVote();
  v.cast('p1', ['pop', 'rock', 'electro']);
  assert.deepEqual(JSON.parse(JSON.stringify(v)), { counts: { pop: 1, rock: 1, electro: 1 }, closed: false });
});
