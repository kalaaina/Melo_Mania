// Démo : simule une partie complète dans le terminal avec de VRAIS morceaux Deezer et 3 joueurs "robots".
// Usage : npm run demo
// Montre les règles du moteur : vies, séries de bonnes réponses, bonus gagnés, sabotage et bouclier.
import { pathToFileURL } from 'node:url';
import { GenreVote } from '../src/game/genreVote.js';
import { buildPlaylistFromVotes } from '../src/services/playlists.js';
import { generateQuestion } from '../src/services/qcm.js';
import { Game } from '../src/game/engine.js';

export async function runDemo({ fetchArtistTracks, rng = Math.random, log = console.log } = {}) {
  const vote = new GenreVote({ rng });
  vote.setChoices('p1', ['pop', 'rap-fr', 'rock']);
  vote.setChoices('p2', ['pop', 'rap-fr', 'electro']);
  vote.setChoices('p3', ['rap-fr', 'rock', 'variete-fr']);
  const decision = vote.close();
  log('Genres retenus :', decision.genres.join(', '));

  const { tracks, pool } = await buildPlaylistFromVotes(decision.genres, { size: 15, rng, ...(fetchArtistTracks ? { fetchArtistTracks } : {}) });
  const questions = tracks.map((t) => generateQuestion(t, pool, { rng }));

  // Pour la démo : bonus gagné dès 2 bonnes réponses d'affilée (en vrai : 5), et Bob commence avec un bouclier, Alice avec un sabotage.
  const game = new Game({
    players: [{ id: 'p1', name: 'Alice' }, { id: 'p2', name: 'Bob' }, { id: 'p3', name: 'Chloé' }],
    lives: 3, questions, rng, streakForBonus: 2,
  });
  game.players.get('p1').sabotages = 1;
  game.players.get('p2').shields = 1;
  const names = { p1: 'Alice', p2: 'Bob', p3: 'Chloé' };

  while (!game.finished) {
    const start = game.startRound();
    if (start.finished) break;
    log(`\n--- Manche ${start.round} (écoute ${start.timings.listenMs / 1000}s, réponse ${start.timings.answerMs / 1000}s) ---`);
    if (start.round === 1) {                                 // pendant l'écoute : Alice sabote Bob, qui a un bouclier
      const r = game.useSabotage('p1', 'p2', 'SLOW_AUDIO');
      log(`  Alice sabote Bob (${r.effect}) -> ${r.blocked ? 'BLOQUÉ par le bouclier de Bob' : 'effet appliqué'}`);
    }
    game.openAnswers();
    for (const id of game.aliveIds()) game.submitAnswer(id, Math.floor(rng() * 4)); // les robots répondent au hasard
    const r = game.closeRound();
    log(`Bonne réponse : ${r.correctLabel}`);
    for (const x of r.results) {
      const bonus = x.bonusEarned ? ` + bonus gagné : ${x.bonusEarned === 'shield' ? 'bouclier' : 'sabotage'}` : '';
      log(`  ${names[x.playerId]} : ${x.correct ? 'OK' : 'raté'} (série ${x.streak}) -> ${x.lives} vie(s)${x.eliminated ? ' ÉLIMINÉ' : ''}${bonus}`);
    }
  }
  log('\n=== Fin de partie ===');
  log('Gagnant :', names[game.winnerId]);
  log(game.getRanking());
  return game;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) runDemo();
