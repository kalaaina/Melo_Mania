import test from 'node:test';
import { JSDOM } from 'jsdom';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

// Fait tourner public/arena.html dans un faux navigateur et lui envoie la suite d'événements d'une partie.
test('page arena.html : une partie complète s\'affiche correctement', async () => {

const html = fs.readFileSync(fileURLToPath(new URL('../public/arena.html', import.meta.url)), 'utf8').replace('<script src="/socket.io/socket.io.js"></script>', '');
const emitted = [];
const handlers = {};
const dom = new JSDOM(html, {
  runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost:3000/arena.html',
  beforeParse(window) {
    window.io = () => ({ on: (e, f) => { handlers[e] = f; }, emit: (e, p) => emitted.push([e, p === undefined ? undefined : JSON.parse(JSON.stringify(p))]) });
    window.Audio = class { constructor() { this.listeners = {}; this.playbackRate = 1; }
      addEventListener(e, f) { this.listeners[e] = f; } pause() {} play() { return Promise.resolve(); } set src(v) { this._src = v; } };
    window.addEventListener('error', (e) => { throw e.error; });
  },
});
const d = dom.window.document;
const fire = (e, p) => handlers[e](p);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const players = [{ id: 'me', name: 'Vous' }, { id: 'bot1', name: 'Bob' }, { id: 'bot2', name: 'Chloé' }];

fire('GENRES', [{ id: 'pop', label: 'Pop' }, { id: 'rock', label: 'Rock' }]);
assert.equal(d.querySelectorAll('#genres button').length, 2);
d.querySelector('#genres button').click();
assert.equal(d.getElementById('start').disabled, false);
d.getElementById('start').click();
assert.deepEqual(emitted.at(-1), ['START_GAME', { genre: 'pop', lives: 3 }]);

fire('VOTE_UPDATE', { counts: { pop: 2, rock: 1 } });
assert.match(d.getElementById('lobby-msg').textContent, /Pop : 2/);

fire('GAME_STARTED', { selfId: 'me', players, lives: 3, decision: { genres: ['pop'], tie: false } });
assert.equal(d.getElementById('screen-game').classList.contains('hidden'), false);
assert.equal(d.querySelectorAll('#players .player').length, 3);
assert.match(d.getElementById('genre').textContent, /Pop/);

fire('PRELOAD_TRACK', { round: 1, previewUrl: 'https://x/a.mp3' });
await wait(10);
fire('START_ROUND', { round: 1, startAt: Date.now() + 100, serverNow: Date.now(), listenMs: 500, answerMs: 800 });
fire('VIEW_UPDATE', { powerups: { shields: 1, sabotages: 1 }, effects: [], shieldActive: false, spectator: false });
assert.match(d.getElementById('phase').textContent, /Écoute/);
assert.equal([...d.querySelectorAll('#powerups button')].length, 3);   // bouclier + 2 sabotages

d.querySelectorAll('#powerups button')[1].click();                     // saboter Bob
assert.deepEqual(emitted.at(-1), ['USE_SABOTAGE', { targetId: 'bot1' }]);

fire('SABOTAGED', { effect: 'SCRAMBLE' });
assert.match(d.getElementById('banner').textContent, /brouillés/);

fire('OPEN_ANSWERS', { choices: ['A — a', 'B — b', '<img src=x onerror=alert(1)>', 'D — d'], spectator: false, answerMs: 800, powerups: { shields: 1, sabotages: 0 }, effects: ['SCRAMBLE'] });
const btns = d.querySelectorAll('#choices button');
assert.equal(btns.length, 4);
assert.equal(d.querySelectorAll('#choices img').length, 0);            // le texte venant du serveur n'est jamais interprété comme du HTML
btns[2].click();
assert.deepEqual(emitted.at(-1), ['SUBMIT_ANSWER', { answerIndex: 2 }]);
assert.ok([...btns].every((b) => b.disabled));

fire('PLAYER_ANSWERED', { playerId: 'bot1' });
assert.match(d.querySelector('#players').textContent, /a répondu/);

fire('ROUND_RESULT', {
  round: 1, correctLabel: 'B — b', ranking: [],
  results: [{ playerId: 'me', correct: false, answered: true, lives: 2, eliminated: false, shieldSaved: false },
            { playerId: 'bot1', correct: true, lives: 3, eliminated: false }, { playerId: 'bot2', correct: false, lives: 0, eliminated: true }],
  you: { playerId: 'me', correct: false, answered: true, lives: 2, correctViewIndex: 1 },
});
assert.ok(btns[1].classList.contains('ok'));
assert.ok(btns[2].classList.contains('ko'));
assert.match(d.getElementById('result').textContent, /B — b/);
assert.match(d.getElementById('banner').textContent, /−1 vie/);
assert.equal(d.querySelectorAll('#players .hearts')[0].textContent, '❤❤♡');
assert.equal(d.querySelectorAll('#players .player.out').length, 1);

fire('PLAYER_ELIMINATED', { playerId: 'me' });
assert.match(d.getElementById('banner').textContent, /spectateur/);

fire('OPEN_ANSWERS', { choices: undefined, spectator: true, answerMs: 500, powerups: { shields: 0, sabotages: 0 }, effects: [] });
assert.match(d.getElementById('info').textContent, /spectateur/);

fire('GAME_OVER', { winnerId: 'bot1', ranking: [{ rank: 1, id: 'bot1', name: 'Bob', lives: 3, correctAnswers: 4 }, { rank: 2, id: 'me', name: 'Vous', lives: 0, correctAnswers: 1 }] });
assert.match(d.getElementById('winner').textContent, /Bob/);
assert.equal(d.querySelectorAll('#podium li').length, 2);
await wait(2600);
assert.equal(d.getElementById('screen-over').classList.contains('hidden'), false);

fire('ACTION_ERROR', { error: 'no_shield_left' });
assert.match(d.getElementById('banner').textContent, /Plus de bouclier/);
dom.window.close();
});
