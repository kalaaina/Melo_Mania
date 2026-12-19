import test from 'node:test';
import assert from 'node:assert/strict';
import { Game, PHASE } from '../src/game/engine.js';
import { getRoundTimings } from '../src/game/timings.js';

// Questions fixes : la bonne réponse est toujours l'index 1 (choix "B").
const mkQuestions = (n = 10) => Array.from({ length: n }, (_, i) => ({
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

test('mauvaise réponse ou absence de réponse = -1 vie, bonne réponse = rien', () => {
  const { game } = newGame();
  begin(game);
  game.submitAnswer('p1', 1); // bonne
  game.submitAnswer('p2', 0); // mauvaise
  // p3 ne répond pas
  const r = game.closeRound();
  const by = Object.fromEntries(r.results.map((x) => [x.playerId, x]));
  assert.equal(by.p1.lives, 2);
  assert.equal(by.p2.lives, 1);
  assert.equal(by.p3.lives, 1);
  assert.equal(by.p3.answered, false);
  assert.equal(r.correctLabel, 'B');
});

test('élimination à 0 vie -> spectateur, dernier survivant gagne', () => {
  const { game } = newGame({ lives: 1 });
  begin(game);
  game.submitAnswer('p1', 1);
  const r = game.closeRound(); // p2 et p3 éliminés
  assert.equal(r.finished, true);
  assert.equal(r.winnerId, 'p1');
  assert.equal(game.isSpectator('p2'), true);
  assert.equal(game.isSpectator('p1'), false);
  assert.equal(game.submitAnswer('p1', 1).ok, false);
});

test('bouclier : annule la perte de vie, est consommé', () => {
  const { game } = newGame();
  game.startRound();
  assert.equal(game.useShield('p2').ok, true);
  game.openAnswers();
  game.submitAnswer('p1', 1); game.submitAnswer('p2', 0); game.submitAnswer('p3', 0);
  const r = game.closeRound();
  const by = Object.fromEntries(r.results.map((x) => [x.playerId, x]));
  assert.equal(by.p2.shieldSaved, true);
  assert.equal(by.p2.lives, 2);
  assert.equal(by.p3.lives, 1);
  // plus de bouclier à la manche suivante
  game.startRound();
  assert.equal(game.useShield('p2').error, 'no_shield_left');
});

test('sabotage SCRAMBLE : ordre brouillé pour la cible, réponse correctement remappée', () => {
  let seed = 7;
  const rng = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const { game } = newGame({ rng });
  game.startRound();
  const sab = game.useSabotage('p1', 'p2', 'SCRAMBLE');
  assert.equal(sab.ok, true);
  game.openAnswers();

  const view = game.getView('p2');
  assert.deepEqual(view.effects, ['SCRAMBLE']);
  assert.notDeepEqual(view.choices, ['A', 'B', 'C', 'D']);
  assert.deepEqual([...view.choices].sort(), ['A', 'B', 'C', 'D']);

  // p2 clique sur le bouton qui affiche "B" : c'est correct même si l'ordre est brouillé
  assert.deepEqual(game.getView('p1').choices, ['A', 'B', 'C', 'D']); // p1 n'est pas sabotée
  game.submitAnswer('p2', view.choices.indexOf('B'));
  game.submitAnswer('p1', 0); game.submitAnswer('p3', 0);
  const r = game.closeRound();
  const p2 = r.results.find((x) => x.playerId === 'p2');
  assert.equal(p2.correct, true);
  assert.equal(p2.correctViewIndex, view.choices.indexOf('B'));
});

test('sabotage : règles de validité', () => {
  const { game } = newGame();
  game.startRound();
  assert.equal(game.useSabotage('p1', 'p1').error, 'cannot_target_self');
  assert.equal(game.useSabotage('p1', 'inconnu').error, 'invalid_target');
  assert.equal(game.useSabotage('p1', 'p2', 'SLOW_AUDIO').ok, true);
  assert.deepEqual(game.getView('p2').effects, ['SLOW_AUDIO']);
  assert.equal(game.useSabotage('p1', 'p3').error, 'no_sabotage_left');
  game.openAnswers();
  game.submitAnswer('p3', 1);
  assert.equal(game.useSabotage('p2', 'p3').error, 'target_already_answered');
});

test('une seule réponse par manche, et seulement en phase de réponse', () => {
  const { game } = newGame();
  game.startRound();
  assert.equal(game.submitAnswer('p1', 1).error, 'wrong_phase'); // encore en écoute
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
  // Manche 1 : p1 bon (rapide), p2 bon (lent), p3 faux
  begin(game);
  now.advance(500); game.submitAnswer('p1', 1);
  now.advance(2000); game.submitAnswer('p2', 1);
  game.submitAnswer('p3', 0);
  game.closeRound();
  // Manche 2 : tout le monde se trompe -> p1, p2 à 1 vie, p3 à 0
  begin(game);
  game.closeRound();
  // Manche 3 : tout le monde se trompe -> p1 et p2 meurent ensemble
  begin(game);
  const r = game.closeRound();
  assert.equal(r.finished, true);
  assert.equal(r.winnerId, 'p1'); // même nombre de bonnes réponses, p1 plus rapide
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
  const now = clock();
  const game = new Game({ players, lives: 3, questions: mkQuestions(1), now });
  begin(game);
  game.submitAnswer('p1', 1);
  game.closeRound();
  const r = game.startRound();
  assert.equal(r.finished, true);
  assert.equal(game.winnerId, 'p1');
});

test('anti-triche : aucune vue client ne contient la bonne réponse avant la clôture', () => {
  const { game } = newGame();
  game.startRound();
  for (const phaseCheck of [() => {}, () => game.openAnswers()]) {
    phaseCheck();
    const dump = JSON.stringify(['p1', 'p2', 'p3'].map((id) => game.getView(id)));
    assert.equal(dump.includes('correctIndex'), false);
  }
  assert.equal(game.peekNextTrack().trackId, 't1');
  assert.equal('correctIndex' in game.peekNextTrack(), false);
});

test('vue du spectateur : pas de choix, pas de bonus', () => {
  const { game } = newGame({ lives: 1 });
  begin(game);
  game.submitAnswer('p1', 1); game.submitAnswer('p2', 1); // p3 éliminé
  game.closeRound();
  begin(game);
  const v = game.getView('p3');
  assert.equal(v.spectator, true);
  assert.equal(v.choices, undefined);
});

test('temps dégressifs avec planchers', () => {
  assert.deepEqual(getRoundTimings(0), { listenMs: 15000, answerMs: 12000 });
  assert.ok(getRoundTimings(5).listenMs < getRoundTimings(0).listenMs);
  assert.ok(getRoundTimings(5).answerMs < getRoundTimings(0).answerMs);
  assert.deepEqual(getRoundTimings(99), { listenMs: 3000, answerMs: 5000 });
});

test('résumé de partie au format base de données', () => {
  const { game } = newGame({ lives: 1 });
  begin(game);
  game.submitAnswer('p1', 1);
  game.closeRound();
  const s = game.getMatchSummary();
  assert.equal(s.winnerId, 'p1');
  assert.equal(s.participants[0].rank, 1);
  assert.equal(s.participants[1].eliminatedAtRound, 1);
  assert.deepEqual(Object.keys(s.participants[0]).sort(),
    ['correctAnswers', 'eliminatedAtRound', 'playerId', 'rank', 'remainingLives']);
});
