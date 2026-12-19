import test from 'node:test';
import assert from 'node:assert/strict';
import { generateQuestion, toPublicQuestion, isCorrect, normalize } from '../src/services/qcm.js';

const mk = (id, artist, title) => ({ id, artist, title, previewUrl: `https://x/${id}.mp3` });
const pool = [
  mk('1', 'Daft Punk', 'Get Lucky'),
  mk('2', 'Daft Punk', 'One More Time'),
  mk('3', 'Daft Punk', 'Get Lucky - Radio Edit'),
  mk('4', 'Stromae', 'Papaoutai'),
  mk('5', 'Aya Nakamura', 'Djadja'),
  mk('6', 'Angèle', 'Balance ton quoi'),
];

test('normalize ignore accents, feat et remaster', () => {
  assert.equal(normalize('Angèle'), 'angele');
  assert.equal(normalize('Song (feat. X)'), 'song');
  assert.equal(normalize('Song - Remastered 2011'), 'song');
});

test('4 choix, un seul bon, sans doublon', () => {
  for (let i = 0; i < 50; i++) {
    const q = generateQuestion(pool[0], pool);
    assert.equal(q.choices.length, 4);
    assert.equal(new Set(q.choices).size, 4);
    assert.equal(q.choices[q.correctIndex], 'Daft Punk — Get Lucky');
  }
});

test('piège : un leurre du même artiste, mais jamais une autre version du bon titre', () => {
  for (let i = 0; i < 50; i++) {
    const q = generateQuestion(pool[0], pool);
    assert.ok(q.choices.includes('Daft Punk — One More Time'));
    assert.ok(!q.choices.includes('Daft Punk — Get Lucky - Radio Edit'));
  }
});

test('la version publique ne contient pas la bonne réponse', () => {
  const q = generateQuestion(pool[0], pool);
  const pub = toPublicQuestion(q);
  assert.equal('correctIndex' in pub, false);
  assert.equal('previewUrl' in pub, false); // l'URL est envoyée par l'événement PRELOAD_TRACK, pas ici
});

test('isCorrect valide uniquement le bon index', () => {
  const q = generateQuestion(pool[0], pool);
  assert.equal(isCorrect(q, q.correctIndex), true);
  assert.equal(isCorrect(q, (q.correctIndex + 1) % 4), false);
  assert.equal(isCorrect(q, '2'), false);
  assert.equal(isCorrect(q, undefined), false);
});

test('pool trop petit -> erreur claire', () => {
  assert.throws(() => generateQuestion(pool[0], pool.slice(0, 3)), /Pool trop petit/);
});
