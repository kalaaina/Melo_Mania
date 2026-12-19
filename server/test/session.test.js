import test from 'node:test';
import assert from 'node:assert/strict';
import { GameSession } from '../src/game/session.js';
import { GenreVote } from '../src/game/genreVote.js';
import { clearCache } from '../src/services/playlists.js';
import { SERVER_EVENTS as E } from '../src/game/events.js';

// ---- Horloge simulée : on avance le temps à la main, les timers se déclenchent dans l'ordre ----
function fakeClock() {
  let t = 0, seq = 0;
  const timers = new Map();
  const flush = async () => { for (let i = 0; i < 6; i++) await new Promise((r) => setImmediate(r)); };
  return {
    now: () => t,
    setTimeout(fn, ms) { const id = ++seq; timers.set(id, { at: t + ms, fn }); return id; },
    clearTimeout(id) { timers.delete(id); },
    flush,
    async advance(ms) {
      const target = t + ms;
      await flush();
      for (;;) {
        const due = [...timers.entries()].filter(([, x]) => x.at <= target).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        timers.delete(due[0]); t = due[1].at; due[1].fn(); await flush();
      }
      t = target; await flush();
    },
  };
}

const PLAYERS = [{ id: 'p1', name: 'Alice' }, { id: 'p2', name: 'Bob' }, { id: 'p3', name: 'Chloé' }];
const mkQuestions = (n = 6) => Array.from({ length: n }, (_, i) => ({
  trackId: `t${i}`, previewUrl: `https://x/${i}.mp3`, choices: ['A', 'B', 'C', 'D'], correctIndex: 1,
}));
const trackOf = (i) => ({ id: `s${i}`, artist: `Spare${i}`, title: `Spare title ${i}`, previewUrl: `https://x/s${i}.mp3` });

function setup({ lives = 2, questions = mkQuestions(), spare = [], check = async () => true, refresh = async () => null, config = {} } = {}) {
  const clock = fakeClock();
  const events = [];
  const session = new GameSession({
    players: PLAYERS, lives, questions, spareTracks: spare, pool: [...questions.map((q, i) => ({ id: q.trackId, artist: `Art${i}`, title: `Tit${i}`, previewUrl: q.previewUrl })), ...[1, 2, 3, 4].map(trackOf)],
    emit: (to, event, payload) => events.push({ to, event, payload }),
    scheduler: clock, check, refresh, config,
  });
  const of = (name) => events.filter((e) => e.event === name);
  const readyAll = () => PLAYERS.forEach((p) => session.markReady(p.id));
  const answerAll = (index) => PLAYERS.forEach((p) => session.submitAnswer(p.id, index));
  return { clock, events, session, of, readyAll, answerAll };
}

// Raccourci : lance la partie et amène la manche 1 jusqu'à la phase de réponse.
async function toAnswerPhase(ctx) {
  ctx.session.start();
  await ctx.clock.flush();
  ctx.readyAll(); await ctx.clock.flush();
  await ctx.clock.advance(800 + 15000);
}

test('une manche complète : préchargement, départ synchronisé, réponses, résultat', async () => {
  const ctx = setup();
  const { session, clock, of } = ctx;
  session.start(); await clock.flush();

  assert.equal(of(E.PRELOAD_TRACK).length, 1);
  assert.equal(of(E.PRELOAD_TRACK)[0].payload.trackId, 't0');
  assert.equal(of(E.START_ROUND).length, 0);         // on attend que tout le monde soit prêt

  ctx.readyAll(); await clock.flush();
  const start = of(E.START_ROUND)[0].payload;
  assert.equal(start.listenMs, 15000);
  assert.ok(start.startAt > start.serverNow);        // départ programmé dans le futur : tous démarrent ensemble

  await clock.advance(800 + 15000);                  // fin de l'écoute
  assert.equal(of(E.OPEN_ANSWERS).length, 3);        // une vue personnelle par joueur
  assert.deepEqual(of(E.OPEN_ANSWERS)[0].payload.choices, ['A', 'B', 'C', 'D']);

  ctx.answerAll(1); await clock.flush();             // tout le monde répond -> clôture anticipée
  assert.equal(of(E.PLAYER_ANSWERED).length, 3);
  assert.equal(of(E.ROUND_RESULT).length, 3);
  const res = of(E.ROUND_RESULT)[0].payload;
  assert.equal(res.correctLabel, 'B');
  assert.ok(res.results.every((r) => r.correct));

  await clock.advance(5000);                         // pause de révélation, puis manche suivante
  assert.equal(of(E.PRELOAD_TRACK).length, 2);
  assert.equal(of(E.PRELOAD_TRACK)[1].payload.trackId, 't1');
  session.stop();
});

test('pas de réponse dans le temps imparti : -1 vie (chronomètre serveur)', async () => {
  const ctx = setup();
  await toAnswerPhase(ctx);
  ctx.session.submitAnswer('p1', 1);
  await ctx.clock.advance(11999);
  assert.equal(ctx.of(E.ROUND_RESULT).length, 0);
  await ctx.clock.advance(1);                        // 12 s écoulées
  const you = (id) => ctx.of(E.ROUND_RESULT).find((e) => e.to === id).payload.you;
  assert.equal(you('p1').lives, 2);
  assert.equal(you('p2').lives, 1);
  assert.equal(you('p2').answered, false);
  ctx.session.stop();
});

test('anti-triche : rien de ce qui est envoyé avant le résultat ne révèle la bonne réponse', async () => {
  const ctx = setup();
  await toAnswerPhase(ctx);
  const beforeResult = JSON.stringify(ctx.events);
  assert.equal(beforeResult.includes('correctIndex'), false);
  assert.equal(beforeResult.includes('correctLabel'), false);
  assert.equal(beforeResult.includes('correctViewIndex'), false);
  ctx.session.stop();
});

test('élimination, spectateur et fin de partie avec gagnant et résumé', async () => {
  const ctx = setup({ lives: 1 });
  await toAnswerPhase(ctx);
  ctx.session.submitAnswer('p1', 1); ctx.session.submitAnswer('p2', 0); ctx.session.submitAnswer('p3', 2);
  await ctx.clock.flush();

  const elim = ctx.of(E.PLAYER_ELIMINATED).map((e) => e.payload.playerId).sort();
  assert.deepEqual(elim, ['p2', 'p3']);
  const over = ctx.of(E.GAME_OVER)[0].payload;
  assert.equal(over.winnerId, 'p1');
  assert.equal(over.summary.participants.length, 3);
  assert.equal(ctx.session.game.isSpectator('p2'), true);
  await ctx.session.done;                            // la boucle de jeu est bien terminée
});

test('bouclier de bout en bout : la vie n\'est pas perdue', async () => {
  const ctx = setup();
  ctx.session.start(); await ctx.clock.flush();
  ctx.readyAll(); await ctx.clock.flush();           // phase d'écoute : on peut déjà activer un bonus
  assert.equal(ctx.session.useShield('p2').ok, true);
  const views = ctx.of(E.VIEW_UPDATE).filter((e) => e.to === 'p2');
  assert.equal(views[0].payload.powerups.shields, 1);           // vue envoyée au début de la manche : les bonus sont connus pendant l'écoute
  assert.equal(views.at(-1).payload.shieldActive, true);        // puis mise à jour à l'activation
  await ctx.clock.advance(800 + 15000);
  ctx.session.submitAnswer('p1', 1); ctx.session.submitAnswer('p2', 0); ctx.session.submitAnswer('p3', 1);
  await ctx.clock.flush();
  const p2 = ctx.of(E.ROUND_RESULT).find((e) => e.to === 'p2').payload.you;
  assert.equal(p2.shieldSaved, true);
  assert.equal(p2.lives, 2);
  ctx.session.stop();
});

test('sabotage de bout en bout : seule la cible est prévenue, sa réponse reste bien comptée', async () => {
  const ctx = setup();
  ctx.session.start(); await ctx.clock.flush();
  ctx.readyAll(); await ctx.clock.flush();
  assert.equal(ctx.session.useSabotage('p1', 'p2', 'SCRAMBLE').ok, true);
  const sab = ctx.of(E.SABOTAGED);
  assert.equal(sab.length, 1);
  assert.equal(sab[0].to, 'p2');                     // ni p1 ni p3 ne reçoivent l'événement
  await ctx.clock.advance(800 + 15000);

  const v2 = ctx.of(E.OPEN_ANSWERS).find((e) => e.to === 'p2').payload;
  const v3 = ctx.of(E.OPEN_ANSWERS).find((e) => e.to === 'p3').payload;
  assert.notDeepEqual(v2.choices, ['A', 'B', 'C', 'D']);   // boutons brouillés pour la cible
  assert.deepEqual(v3.choices, ['A', 'B', 'C', 'D']);      // inchangés pour les autres
  ctx.session.submitAnswer('p2', v2.choices.indexOf('B'));
  ctx.session.submitAnswer('p1', 1); ctx.session.submitAnswer('p3', 1);
  await ctx.clock.flush();
  const you = ctx.of(E.ROUND_RESULT).find((e) => e.to === 'p2').payload.you;
  assert.equal(you.correct, true);
  assert.equal(you.correctViewIndex, v2.choices.indexOf('B'));
  ctx.session.stop();
});

test('un client jamais prêt ne bloque pas la partie (délai de préchargement)', async () => {
  const ctx = setup();
  ctx.session.start(); await ctx.clock.flush();
  ctx.session.markReady('p1'); ctx.session.markReady('p2');   // p3 ne répond pas
  await ctx.clock.advance(3999);
  assert.equal(ctx.of(E.START_ROUND).length, 0);
  await ctx.clock.advance(1);
  assert.equal(ctx.of(E.START_ROUND).length, 1);
  ctx.session.stop();
});

test('un joueur qui part pendant la manche : la partie se termine s\'il ne reste qu\'un joueur', async () => {
  const ctx = setup();
  await toAnswerPhase(ctx);
  ctx.session.leave('p2');
  assert.equal(ctx.of(E.GAME_OVER).length, 0);
  ctx.session.leave('p3'); await ctx.clock.flush();
  assert.equal(ctx.of(E.PLAYER_LEFT).length, 2);
  assert.equal(ctx.of(E.GAME_OVER)[0].payload.winnerId, 'p1');
  await ctx.session.done;
});

test('extrait injouable : renouvelé, sinon remplacé par un morceau de réserve', async () => {
  // 1) renouvelé
  let ctx = setup({ check: async (u) => u.includes('fresh'), refresh: async (id) => `https://x/fresh-${id}.mp3` });
  ctx.session.start(); await ctx.clock.flush();
  assert.match(ctx.of(E.PRELOAD_TRACK)[0].payload.previewUrl, /fresh-t0/);
  ctx.session.stop();

  // 2) remplacé par la réserve (le premier extrait est cassé, la réserve est lisible)
  ctx = setup({ spare: [trackOf(9)], check: async (u) => u !== 'https://x/0.mp3', refresh: async () => null });
  ctx.session.start(); await ctx.clock.flush();
  assert.equal(ctx.of(E.PRELOAD_TRACK)[0].payload.previewUrl, 'https://x/s9.mp3');
  ctx.session.stop();
});

test('plus de morceaux : la partie se termine proprement', async () => {
  const ctx = setup({ questions: mkQuestions(1) });
  await toAnswerPhase(ctx);
  ctx.answerAll(1); await ctx.clock.flush();
  await ctx.clock.advance(5000);
  assert.equal(ctx.of(E.GAME_OVER).length, 1);
  await ctx.session.done;
});

test('les temps raccourcissent d\'une manche à l\'autre', async () => {
  const ctx = setup();
  await toAnswerPhase(ctx);
  ctx.answerAll(1); await ctx.clock.flush();
  await ctx.clock.advance(5000); ctx.readyAll(); await ctx.clock.flush();
  const starts = ctx.of(E.START_ROUND).map((e) => e.payload);
  assert.equal(starts.length, 2);
  assert.ok(starts[1].listenMs < starts[0].listenMs);
  assert.ok(starts[1].answerMs < starts[0].answerMs);
  ctx.session.stop();
});

test('GameSession.create : vote -> playlist -> session prête (mode winner)', async () => {
  clearCache();
  const fake = async (artist) => {
    const all = Array.from({ length: 8 }, (_, i) => ({ id: `${artist}-${i}`, artist, title: `T${i} ${artist}`, previewUrl: 'https://x/a.mp3' }));
    return { all, withPreview: all };
  };
  const vote = new GenreVote();
  vote.cast('p1', 'rap-fr'); vote.cast('p2', 'rap-fr'); vote.cast('p3', 'rock');
  const clock = fakeClock();
  const r = await GameSession.create({ players: PLAYERS, vote, rounds: 5, spare: 2, fetchArtistTracks: fake, emit: () => {}, scheduler: clock, check: async () => true });
  assert.equal(r.ok, true);
  assert.deepEqual(r.decision.genres, ['rap-fr']);
  assert.equal(r.session.game.questions.length, 5);
  assert.equal(r.session.spare.length, 2);
});

test('GameSession.create sans aucun vote : erreur explicite', async () => {
  const r = await GameSession.create({ players: PLAYERS, vote: new GenreVote(), emit: () => {} });
  assert.equal(r.ok, false);
  assert.equal(r.error, 'no_votes');
});
