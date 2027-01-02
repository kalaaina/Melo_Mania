import test from 'node:test';
import assert from 'node:assert/strict';
import { Game, PHASE, BONUSES } from '../src/game/engine.js';
import { getRoundTimings } from '../src/game/timings.js';

// Questions fixes : la bonne réponse est toujours l'index 1 (choix "B").
const mkQuestions = (n = 12) => Array.from({ length: n }, (_, i) => ({
  trackId: `t${i}`, previewUrl: `https://x/${i}.mp3`, choices: ['A', 'B', 'C', 'D'], correctIndex: 1,
}));
const players = [{ id: 'p1', name: 'Alice' }, { id: 'p2', name: 'Bob' }, { id: 'p3', name: 'Chloé' }];
const clock = () => { let t = 1000; const f = () => t; f.advance = (ms) => { t += ms; }; return f; };

function newGame(opts = {}) {
  const now = clock();
  const game = new Game({ players, lives: 2, questions: mkQuestions(), now, ...opts });
  return { game, now };
}
const begin = (g) => { g.startRound(); g.openAnswers(); };
// Joue une manche : answers = { p1: 1, p2: 0 } (les absents ne répondent pas)
function playRound(g, answers) {
  begin(g);
  for (const [id, idx] of Object.entries(answers)) g.submitAnswer(id, idx);
  return g.closeRound();
}

test('mauvaise réponse ou absence de réponse = -1 vie, bonne réponse = rien', () => {
  const { game } = newGame();
  begin(game);
  game.submitAnswer('p1', 1); game.submitAnswer('p2', 0);       // p3 ne répond pas
  const r = game.closeRound();
  const by = Object.fromEntries(r.results.map((x) => [x.playerId, x]));
  assert.equal(by.p1.lives, 2);
  assert.equal(by.p2.lives, 1);
  assert.equal(by.p3.lives, 1);
  assert.equal(by.p3.answered, false);
  assert.equal(r.correctLabel, 'B');
  assert.equal(r.correctIndex, 1);
});

test('élimination à 0 vie -> spectateur, dernier survivant gagne', () => {
  const { game } = newGame({ lives: 1 });
  const r = playRound(game, { p1: 1 });
  assert.equal(r.finished, true);
  assert.equal(r.winnerId, 'p1');
  assert.equal(game.isSpectator('p2'), true);
  assert.equal(game.isSpectator('p1'), false);
  assert.equal(game.submitAnswer('p1', 1).ok, false);
});

test('les bonus ne se donnent pas au départ : on les gagne', () => {
  const { game } = newGame();
  assert.deepEqual(game.getView('p1').powerups, { shields: 0, sabotages: 0 });
});

test('5 bonnes réponses d\'affilée : un bonus au hasard (bouclier ou sabotage)', () => {
  for (const [rngValue, expected] of [[0, 'shield'], [0.99, 'sabotage']]) {
    const { game } = newGame({ lives: 3, rng: () => rngValue });
    for (let i = 1; i <= 4; i++) {
      const r = playRound(game, { p1: 1, p2: 1, p3: 1 });
      assert.equal(r.results[0].bonusEarned, null);              // pas encore
      assert.equal(r.results[0].streak, i);
    }
    const r5 = playRound(game, { p1: 1, p2: 1, p3: 1 });
    assert.equal(r5.results[0].bonusEarned, expected);
    assert.ok(BONUSES.includes(r5.results[0].bonusEarned));
    const view = game.getView('p1').powerups;
    assert.equal(view.shields, expected === 'shield' ? 1 : 0);
    assert.equal(view.sabotages, expected === 'sabotage' ? 1 : 0);
  }
});

test('une erreur ou un oubli remet la série à zéro', () => {
  const { game } = newGame({ lives: 5, streakForBonus: 3 });
  playRound(game, { p1: 1, p2: 1, p3: 1 });
  playRound(game, { p1: 1, p2: 1, p3: 1 });
  playRound(game, { p1: 0, p2: 1, p3: 1 });                      // p1 se trompe : série cassée
  const r = playRound(game, { p1: 1, p2: 1, p3: 1 });
  const by = Object.fromEntries(r.results.map((x) => [x.playerId, x]));
  assert.equal(by.p1.streak, 1);
  assert.equal(by.p1.bonusEarned, null);
  assert.equal(by.p2.streak, 4);                                 // p2 : 3e bonne réponse = bonus, la série continue
  const r2 = playRound(game, { p1: 1, p2: 1, p3: 1 });
  assert.equal(Object.fromEntries(r2.results.map((x) => [x.playerId, x])).p2.streak, 5);
  // p3 n'a pas répondu à la manche 3 mais seulement à... (p3 a répondu) : vérifions l'oubli ci-dessous
  const { game: g2 } = newGame({ lives: 5, streakForBonus: 3 });
  playRound(g2, { p1: 1 }); playRound(g2, { p1: 1 });
  const none = playRound(g2, {});                                // personne ne répond : séries à zéro
  assert.ok(none.results.every((x) => x.streak === 0));
});

test('un bonus est gagné tous les 5 d\'affilée (5, 10...), la série continue', () => {
  const { game } = newGame({ lives: 3, streakForBonus: 2, rng: () => 0 });
  const earned = [];
  for (let i = 0; i < 6; i++) earned.push(playRound(game, { p1: 1, p2: 1, p3: 1 }).results[0].bonusEarned);
  assert.deepEqual(earned, [null, 'shield', null, 'shield', null, 'shield']);
  assert.equal(game.getView('p1').powerups.shields, 3);
});

test('sabotage : il faut en avoir un, et seulement pendant l\'écoute', () => {
  const { game: none } = newGame();                                      // aucun bonus au départ
  none.startRound();
  assert.equal(none.useSabotage('p1', 'p2').error, 'no_sabotage_left');

  const { game } = newGame({ sabotages: 1 });
  assert.equal(game.useSabotage('p1', 'p2').error, 'wrong_phase');       // avant la manche
  game.startRound();
  const r = game.useSabotage('p1', 'p2', 'FAST_AUDIO');
  assert.deepEqual([r.ok, r.effect, r.blocked], [true, 'FAST_AUDIO', false]);
  assert.deepEqual(game.getView('p2').effects, ['FAST_AUDIO']);
  assert.equal(game.getView('p1').powerups.sabotages, 0);                // consommé
  assert.equal(game.useSabotage('p1', 'p3').error, 'no_sabotage_left');
});

test('sabotage : pas pendant la phase de réponse (il vise l\'audio)', () => {
  const { game } = newGame({ sabotages: 1 });
  game.startRound(); game.openAnswers();
  assert.equal(game.useSabotage('p1', 'p2').error, 'wrong_phase');
});

test('sabotage : règles de validité de la cible', () => {
  const { game } = newGame({ sabotages: 2 });
  game.startRound();
  assert.equal(game.useSabotage('p1', 'p1').error, 'cannot_target_self');
  assert.equal(game.useSabotage('p1', 'inconnu').error, 'invalid_target');
  assert.equal(game.useSabotage('inconnu', 'p2').error, 'not_playing');
});

test('sabotage : effet ralentir ou accélérer, le dernier remplace le précédent, remis à zéro à la manche suivante', () => {
  const { game } = newGame({ sabotages: 1, lives: 3 });
  game.startRound();
  game.useSabotage('p1', 'p2', 'SLOW_AUDIO');
  assert.deepEqual(game.getView('p2').effects, ['SLOW_AUDIO']);
  assert.deepEqual(game.getView('p3').effects, []);                      // les autres ne sont pas touchés
  game.openAnswers(); game.submitAnswer('p1', 1); game.submitAnswer('p2', 1); game.submitAnswer('p3', 1); game.closeRound();
  game.startRound();
  assert.deepEqual(game.getView('p2').effects, []);
  // effet choisi au hasard si non précisé
  const { game: g2 } = newGame({ sabotages: 1, rng: () => 0.99 });
  g2.startRound();
  assert.equal(g2.useSabotage('p1', 'p2').effect, 'FAST_AUDIO');
});

test('bouclier : bloque le sabotage reçu, est consommé, et le sabotage de l\'attaquant l\'est aussi', () => {
  const { game } = newGame({ sabotages: 2, shields: 0 });
  // p2 reçoit un bouclier (gagné en cours de partie, simulé ici via un second jeu configuré)
  const g = new Game({ players, lives: 2, questions: mkQuestions(), shields: 1, sabotages: 2 });
  g.startRound();
  const blocked = g.useSabotage('p1', 'p2', 'SLOW_AUDIO');
  assert.deepEqual([blocked.ok, blocked.blocked], [true, true]);
  assert.deepEqual(g.getView('p2').effects, []);                         // aucun effet appliqué
  assert.equal(g.getView('p2').powerups.shields, 0);                     // bouclier consommé
  assert.equal(g.getView('p1').powerups.sabotages, 1);                   // sabotage consommé quand même
  const second = g.useSabotage('p1', 'p2', 'SLOW_AUDIO');                // plus de bouclier : ça passe
  assert.equal(second.blocked, false);
  assert.deepEqual(g.getView('p2').effects, ['SLOW_AUDIO']);
});

test('le bouclier ne protège PAS les vies : une erreur coûte toujours une vie', () => {
  const g = new Game({ players, lives: 2, questions: mkQuestions(), shields: 1 });
  begin(g);
  g.submitAnswer('p1', 0); g.submitAnswer('p2', 1); g.submitAnswer('p3', 1);
  const r = g.closeRound();
  assert.equal(r.results.find((x) => x.playerId === 'p1').lives, 1);
  assert.equal(g.getView('p1').powerups.shields, 1);                     // et il n'est pas consommé
});

test('une seule réponse par manche, et seulement en phase de réponse', () => {
  const { game } = newGame();
  game.startRound();
  assert.equal(game.submitAnswer('p1', 1).error, 'wrong_phase');         // encore en écoute
  game.openAnswers();
  assert.equal(game.submitAnswer('p1', 1).ok, true);
  assert.equal(game.submitAnswer('p1', 0).error, 'already_answered');
  assert.equal(game.submitAnswer('p2', 9).error, 'invalid_answer');
  assert.equal(game.submitAnswer('p2', '1').error, 'invalid_answer');
});

test('allAnswered permet de clore la manche en avance', () => {
  const { game } = newGame();
  begin(game);
  game.submitAnswer('p1', 1); game.submitAnswer('p2', 1);
  assert.equal(game.allAnswered(), false);
  game.submitAnswer('p3', 1);
  assert.equal(game.allAnswered(), true);
});

test('tous éliminés en même temps : départage par bonnes réponses puis rapidité', () => {
  const { game, now } = newGame({ lives: 2 });
  begin(game);
  now.advance(500); game.submitAnswer('p1', 1);
  now.advance(2000); game.submitAnswer('p2', 1);
  game.submitAnswer('p3', 0);
  game.closeRound();
  playRound(game, {});                                                   // tout le monde se trompe : p1, p2 à 1 vie, p3 à 0
  const r = playRound(game, {});                                         // p1 et p2 meurent ensemble
  assert.equal(r.finished, true);
  assert.equal(r.winnerId, 'p1');                                        // même nombre de bonnes réponses, p1 plus rapide
  assert.deepEqual(r.ranking.map((x) => x.id), ['p1', 'p2', 'p3']);
});

test('joueur déconnecté : éliminé, et la partie finit s\'il ne reste qu\'un joueur', () => {
  const { game } = newGame();
  begin(game);
  assert.equal(game.removePlayer('p2').finished, false);
  const res = game.removePlayer('p3');
  assert.equal(res.finished, true);
  assert.equal(res.winnerId, 'p1');
  assert.equal(game.phase, PHASE.FINISHED);
});

test('plus de questions : la partie se termine, classement aux vies', () => {
  const game = new Game({ players, lives: 3, questions: mkQuestions(1), now: clock() });
  playRound(game, { p1: 1 });
  const r = game.startRound();
  assert.equal(r.finished, true);
  assert.equal(game.winnerId, 'p1');
});

test('anti-triche : aucune vue client ne contient la bonne réponse avant la clôture', () => {
  const { game } = newGame({ sabotages: 1 });
  game.startRound();
  game.useSabotage('p1', 'p2');
  for (const step of [() => {}, () => game.openAnswers()]) {
    step();
    const dump = JSON.stringify(['p1', 'p2', 'p3'].map((id) => game.getView(id)));
    assert.equal(dump.includes('correctIndex'), false);
  }
  assert.equal(game.peekNextTrack().trackId, 't1');
  assert.equal('correctIndex' in game.peekNextTrack(), false);
});

test('vue du spectateur : pas de choix', () => {
  const { game } = newGame({ lives: 1 });
  begin(game);
  game.submitAnswer('p1', 1); game.submitAnswer('p2', 1);                // p3 éliminé
  game.closeRound();
  begin(game);
  const v = game.getView('p3');
  assert.equal(v.spectator, true);
  assert.equal(v.choices, undefined);
});

test('temps dégressifs par paliers de 2 manches : 15, 13, 11, 9, 7, 5 puis 3 s minimum', () => {
  const listen = (i) => getRoundTimings(i).listenMs / 1000;
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 50].map(listen),
    [15, 15, 13, 13, 11, 11, 9, 9, 7, 7, 5, 5, 3, 3, 3, 3]);
  const answer = (i) => getRoundTimings(i).answerMs;
  assert.equal(answer(0), 12000);
  assert.ok(answer(10) < answer(0));
  assert.equal(answer(99), 5000);
});

test('résumé de partie au format base de données (sans les bonus, qui restent en mémoire)', () => {
  const { game } = newGame({ lives: 1, shields: 2, sabotages: 2 });
  playRound(game, { p1: 1 });
  const s = game.getMatchSummary();
  assert.equal(s.winnerId, 'p1');
  assert.equal(s.participants[0].rank, 1);
  assert.equal(s.participants[1].eliminatedAtRound, 1);
  assert.deepEqual(Object.keys(s.participants[0]).sort(),
    ['bestStreak', 'correctAnswers', 'eliminatedAtRound', 'playerId', 'rank', 'remainingLives']);
  assert.equal(s.participants[0].bestStreak, 1);
  assert.equal(JSON.stringify(s).includes('shield'), false);
});
