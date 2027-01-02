// Démo "bout en bout" : vote des genres -> playlist -> partie complète avec timers réels (accélérés) et 3 robots.
// Usage : npm run demo:session   (internet requis : Deezer)
import { pathToFileURL } from 'node:url';
import { GameSession } from '../src/game/session.js';
import { GenreVote } from '../src/game/genreVote.js';
import { SERVER_EVENTS as E } from '../src/game/events.js';

const FAST = {
  startLeadMs: 200, preloadTimeoutMs: 500, revealMs: 900,
  timings: { listenStart: 1500, listenStep: 200, listenMin: 600, answerStart: 2200, answerStep: 100, answerMin: 900 },
};
const NAMES = { p1: 'Alice', p2: 'Bob', p3: 'Chloé' };

export async function runSessionDemo({ fetchArtistTracks, check, log = console.log, config = FAST } = {}) {
  const vote = new GenreVote();
  vote.setChoices('p1', ['rap-fr', 'pop', 'rock']);
  vote.setChoices('p2', ['rap-fr', 'pop', 'electro']);
  vote.setChoices('p3', ['rap-fr', 'variete-fr', 'rock']);
  log('Votes :', JSON.stringify(vote.tally()));

  let session;
  const bots = (to, event, payload) => {
    const targets = to === 'all' ? Object.keys(NAMES) : [to];
    if (event === E.PRELOAD_TRACK) {
      log(`\n[PRELOAD] manche ${payload.round}`);
      if (to === 'all') for (const id of targets) setTimeout(() => session.markReady(id), 50);
    }
    if (event === E.START_ROUND) {
      log(`[START]   écoute ${payload.listenMs} ms, réponse ${payload.answerMs} ms`);
      if (payload.round === 1) {   // Alice a un sabotage de départ (démo) : elle le tente sur Bob, qui a un bouclier
        const r = session.useSabotage('p1', 'p2');
        log('  Alice sabote Bob :', r.ok ? `${r.effect} -> ${r.blocked ? 'BLOQUÉ par le bouclier de Bob' : 'appliqué'}` : `refusé (${r.error})`);
      }
    }
    if (event === E.OPEN_ANSWERS && !payload.spectator) {
      setTimeout(() => session.submitAnswer(to, Math.floor(Math.random() * payload.choices.length)), 100 + Math.random() * 600);
    }
    if (event === E.ROUND_RESULT && to === 'p1') {
      log(`[RÉSULTAT] bonne réponse : ${payload.correctLabel}`);
      for (const r of payload.results) {
        log(`  ${NAMES[r.playerId]} : ${r.correct ? 'OK' : 'raté'} (série ${r.streak}) -> ${r.lives} vie(s)${r.eliminated ? ' ÉLIMINÉ' : ''}`);
      }
      if (payload.you?.bonusEarned) {
        log(`  Alice gagne un bonus : ${payload.you.bonusEarned === 'shield' ? 'bouclier' : 'sabotage'}`);
      }
    }
    if (event === E.GAME_OVER) {
      log(`\n=== FIN === Gagnant : ${NAMES[payload.winnerId]}`);
      payload.ranking.forEach((r) => log(`  ${r.rank}. ${r.name} (${r.lives} vie(s))`));
    }
  };

  const created = await GameSession.create({
    players: Object.entries(NAMES).map(([id, name]) => ({ id, name })), lives: 2, vote, rounds: 12, spare: 3,
    emit: bots, config, fetchArtistTracks, ...(check ? { check } : {}),
    // Pour la démo : bonus gagné dès 2 bonnes réponses d'affilée (en vrai : 5), Alice a un sabotage et Bob un bouclier au départ.
    gameOptions: { streakForBonus: 2 },
  });
  if (!created.ok) throw new Error(created.error);
  session = created.session;
  session.game.players.get('p1').sabotages = 1;
  session.game.players.get('p2').shields = 1;
  log('Genres retenus :', created.decision.genres.join(', '), created.decision.tie ? '(égalité tirée au sort)' : '');
  await session.start();
  return session;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) runSessionDemo();
