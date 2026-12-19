// Démo : simule une partie complète dans le terminal avec de VRAIS morceaux Deezer et 3 joueurs "robots".
// Usage : npm run demo
// Montre à Mickaella comment enchaîner les appels du moteur (les timers sont simulés ici).
import { pathToFileURL } from 'node:url';
import { buildPlaylistFromVotes } from '../src/services/playlists.js';
import { generateQuestion } from '../src/services/qcm.js';
import { Game } from '../src/game/engine.js';

export async function runDemo({ fetchArtistTracks, votes = ['pop', 'pop', 'rap-fr'], rng = Math.random, log = console.log } = {}) {
  const { tracks, pool } = await buildPlaylistFromVotes(votes, { size: 15, rng, ...(fetchArtistTracks ? { fetchArtistTracks } : {}) });
  const questions = tracks.map((t) => generateQuestion(t, pool, { rng }));

  const game = new Game({
    players: [{ id: 'p1', name: 'Alice' }, { id: 'p2', name: 'Bob' }, { id: 'p3', name: 'Chloé' }],
    lives: 3, questions, rng,
  });

  while (!game.finished) {
    const start = game.startRound();
    if (start.finished) break;
    log(`\n--- Manche ${start.round} (écoute ${start.timings.listenMs / 1000}s, réponse ${start.timings.answerMs / 1000}s) ---`);
    if (start.round === 2) game.useSabotage('p1', 'p2');   // Alice sabote Bob
    if (start.round === 3) game.useShield('p3');           // Chloé active son bouclier
    game.openAnswers();
    for (const id of game.aliveIds()) {                     // les robots répondent au hasard
      const view = game.getView(id);
      game.submitAnswer(id, Math.floor(rng() * view.choices.length));
    }
    const r = game.closeRound();
    log(`Bonne réponse : ${r.correctLabel}`);
    for (const x of r.results) {
      const flag = x.correct ? 'OK' : x.shieldSaved ? 'bouclier !' : 'raté';
      log(`  ${x.playerId} : ${flag} -> ${x.lives} vie(s)${x.eliminated ? ' ÉLIMINÉ' : ''}`);
    }
  }
  log('\n=== Fin de partie ===');
  log('Gagnant :', game.winnerId);
  log(game.getRanking());
  return game;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await runDemo();
