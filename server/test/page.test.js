import test from 'node:test';
import { JSDOM } from 'jsdom';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

// Fait tourner public/arena.html dans un faux navigateur et lui envoie la suite d'événements d'une partie.
test('page arena.html : une partie complète s\'affiche correctement', async () => {
  const html = fs.readFileSync(fileURLToPath(new URL('../public/arena.html', import.meta.url)), 'utf8')
    .replace('<script src="/socket.io/socket.io.js"></script>', '');
  const emitted = [];
  const handlers = {};
  let lastAudio = null;
  const dom = new JSDOM(html, {
    runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost:3000/arena.html',
    beforeParse(window) {
      window.io = () => ({ on: (e, f) => { handlers[e] = f; }, emit: (e, p) => emitted.push([e, p === undefined ? undefined : JSON.parse(JSON.stringify(p))]) });
      window.Audio = class {
        constructor() { this.listeners = {}; this.playbackRate = 1; lastAudio = this; }
        addEventListener(e, f) { this.listeners[e] = f; } pause() {} play() { return Promise.resolve(); } set src(v) { this._src = v; }
      };
      window.addEventListener('error', (e) => { throw e.error; });
    },
  });
  const d = dom.window.document;
  const fire = (e, p) => handlers[e](p);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const players = [{ id: 'me', name: 'Vous' }, { id: 'bot1', name: 'Bob' }, { id: 'bot2', name: 'Chloé' }];

  // --- Choix de 3 genres maximum ---
  fire('GENRES', [{ id: 'pop', label: 'Pop' }, { id: 'rock', label: 'Rock' }, { id: 'electro', label: 'Électro' }, { id: 'rap-fr', label: 'Rap français' }]);
  const genreButtons = [...d.querySelectorAll('#genres button')];
  assert.equal(genreButtons.length, 4);
  assert.equal(d.getElementById('start').disabled, true);               // rien de choisi
  genreButtons[0].click(); genreButtons[1].click(); genreButtons[2].click();
  assert.equal(d.getElementById('count').textContent, '3 / 3 genres');
  genreButtons[3].click();                                              // 4e genre : refusé
  assert.match(d.getElementById('lobby-msg').textContent, /3 genres/);
  assert.equal(d.querySelectorAll('#genres button.sel').length, 3);
  genreButtons[2].click();                                              // décocher puis recocher un autre
  genreButtons[3].click();
  assert.equal(d.querySelectorAll('#genres button.sel').length, 3);
  assert.equal(d.getElementById('start').disabled, false);
  d.getElementById('start').click();
  assert.deepEqual(emitted.at(-1), ['START_GAME', { genres: ['pop', 'rock', 'rap-fr'], lives: 3 }]);

  fire('VOTE_UPDATE', { counts: { pop: 2, rock: 1 } });
  assert.match(d.getElementById('lobby-msg').textContent, /Pop : 2/);

  // --- Début de partie ---
  fire('GAME_STARTED', { selfId: 'me', players, lives: 3, streakForBonus: 5, decision: { genres: ['pop', 'rock', 'rap-fr'], tie: false } });
  assert.equal(d.getElementById('screen-game').classList.contains('hidden'), false);
  assert.equal(d.querySelectorAll('#players .player').length, 3);
  assert.match(d.getElementById('genre').textContent, /Pop, Rock, Rap français/);
  assert.match(d.getElementById('streak').textContent, /0 \/ 5/);
  assert.match(d.getElementById('powerups').textContent, /Boucliers : 0/);   // aucun bonus au départ
  assert.ok([...d.querySelectorAll('#powerups button')].every((b) => b.disabled));

  fire('PRELOAD_TRACK', { round: 1, previewUrl: 'https://x/a.mp3' });
  await wait(10);
  fire('START_ROUND', { round: 1, startAt: Date.now() + 100, serverNow: Date.now(), listenMs: 500, answerMs: 800 });
  assert.match(d.getElementById('phase').textContent, /Écoute/);

  // --- Un sabotage disponible : boutons Ralentir / Accélérer pour chaque adversaire, pendant l'écoute ---
  fire('VIEW_UPDATE', { powerups: { shields: 0, sabotages: 1 }, effects: [], streak: 5, streakForBonus: 5, spectator: false });
  const sab = [...d.querySelectorAll('#powerups button')];
  assert.equal(sab.length, 4);
  assert.ok(sab.every((b) => !b.disabled));
  sab[0].click();
  assert.deepEqual(emitted.at(-1), ['USE_SABOTAGE', { targetId: 'bot1', effect: 'SLOW_AUDIO' }]);
  sab[3].click();
  assert.deepEqual(emitted.at(-1), ['USE_SABOTAGE', { targetId: 'bot2', effect: 'FAST_AUDIO' }]);

  // --- Je suis sabotée : l'audio est accéléré ; puis un sabotage est bloqué par mon bouclier ---
  fire('SABOTAGED', { effect: 'FAST_AUDIO' });
  assert.match(d.getElementById('banner').textContent, /accéléré/);
  assert.equal(lastAudio.playbackRate, 1.25);
  fire('SABOTAGED', { effect: 'SLOW_AUDIO' });
  assert.equal(lastAudio.playbackRate, 0.75);
  fire('SABOTAGE_BLOCKED', { role: 'target' });
  assert.match(d.getElementById('banner').textContent, /bouclier a bloqué/);
  fire('SABOTAGE_BLOCKED', { role: 'saboteur', targetId: 'bot1' });
  assert.match(d.getElementById('banner').textContent, /bloqué par un bouclier/);

  // --- Phase de réponse : le sabotage n'est plus possible, le texte du serveur n'est jamais interprété comme du HTML ---
  fire('OPEN_ANSWERS', { choices: ['A — a', 'B — b', '<img src=x onerror=alert(1)>', 'D — d'], spectator: false, answerMs: 800,
    powerups: { shields: 1, sabotages: 1 }, effects: [], streak: 5, streakForBonus: 5 });
  assert.ok([...d.querySelectorAll('#powerups button')].every((b) => b.disabled));
  assert.match(d.getElementById('powerups').textContent, /Boucliers : 1/);
  assert.match(d.getElementById('powerups').textContent, /bloquera automatiquement/);
  const btns = d.querySelectorAll('#choices button');
  assert.equal(btns.length, 4);
  assert.equal(d.querySelectorAll('#choices img').length, 0);
  btns[2].click();
  assert.deepEqual(emitted.at(-1), ['SUBMIT_ANSWER', { answerIndex: 2 }]);
  assert.ok([...btns].every((b) => b.disabled));

  fire('PLAYER_ANSWERED', { playerId: 'bot1' });
  assert.match(d.querySelector('#players').textContent, /a répondu/);

  // --- Résultat : mauvaise réponse, série cassée ---
  fire('ROUND_RESULT', {
    round: 1, correctIndex: 1, correctLabel: 'B — b', ranking: [],
    results: [{ playerId: 'me', correct: false, answered: true, lives: 2, eliminated: false, streak: 0 },
              { playerId: 'bot1', correct: true, lives: 3, eliminated: false, streak: 6 }, { playerId: 'bot2', correct: false, lives: 0, eliminated: true, streak: 0 }],
    you: { playerId: 'me', correct: false, answered: true, lives: 2, streak: 0, bonusEarned: null },
  });
  assert.ok(btns[1].classList.contains('ok'));
  assert.ok(btns[2].classList.contains('ko'));
  assert.match(d.getElementById('result').textContent, /B — b/);
  assert.match(d.getElementById('banner').textContent, /−1 vie/);
  assert.match(d.getElementById('streak').textContent, /0 \/ 5/);
  assert.equal(d.querySelectorAll('#players .hearts')[0].textContent, '❤❤♡');
  assert.equal(d.querySelectorAll('#players .player.out').length, 1);

  // --- Manche suivante : bonne réponse, 5e d'affilée -> bonus gagné ---
  fire('PRELOAD_TRACK', { round: 2, previewUrl: 'https://x/b.mp3' });
  fire('START_ROUND', { round: 2, startAt: Date.now() + 50, serverNow: Date.now(), listenMs: 400, answerMs: 600 });
  fire('OPEN_ANSWERS', { choices: ['A', 'B', 'C', 'D'], spectator: false, answerMs: 600, powerups: { shields: 0, sabotages: 0 }, effects: [], streak: 4, streakForBonus: 5 });
  d.querySelectorAll('#choices button')[1].click();
  fire('ROUND_RESULT', {
    round: 2, correctIndex: 1, correctLabel: 'B', ranking: [],
    results: [{ playerId: 'me', correct: true, answered: true, lives: 2, eliminated: false, streak: 5 }],
    you: { playerId: 'me', correct: true, answered: true, lives: 2, streak: 5, bonusEarned: 'shield' },
  });
  assert.match(d.getElementById('banner').textContent, /Bonne réponse/);
  assert.match(d.getElementById('banner').textContent, /un bouclier/);
  fire('VIEW_UPDATE', { powerups: { shields: 1, sabotages: 0 }, effects: [], streak: 5, streakForBonus: 5, spectator: false });
  assert.match(d.getElementById('powerups').textContent, /Boucliers : 1/);

  // --- Élimination, spectateur, podium ---
  fire('PLAYER_ELIMINATED', { playerId: 'me' });
  assert.match(d.getElementById('banner').textContent, /spectateur/);
  fire('OPEN_ANSWERS', { choices: undefined, spectator: true, answerMs: 500, powerups: { shields: 0, sabotages: 0 }, effects: [] });
  assert.match(d.getElementById('info').textContent, /spectateur/);

  fire('GAME_OVER', { winnerId: 'bot1', ranking: [{ rank: 1, id: 'bot1', name: 'Bob', lives: 3, correctAnswers: 4 }, { rank: 2, id: 'me', name: 'Vous', lives: 0, correctAnswers: 1 }] });
  assert.match(d.getElementById('winner').textContent, /Bob/);
  assert.equal(d.querySelectorAll('#podium li').length, 2);
  await wait(2600);
  assert.equal(d.getElementById('screen-over').classList.contains('hidden'), false);

  fire('ACTION_ERROR', { error: 'no_sabotage_left' });
  assert.match(d.getElementById('banner').textContent, /pas de sabotage/);
  dom.window.close();
});
