import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { createTestRouter } from '../src/routes/testRoutes.js';

const fakePool = Array.from({ length: 12 }, (_, i) => ({
  id: String(i), artist: `Artiste ${i % 5}`, title: `Titre ${i}`, previewUrl: `https://x/${i}.mp3`,
}));

async function withServer(fn) {
  const app = express();
  app.use(express.json());
  app.use('/api/test', createTestRouter({ getPool: async () => fakePool, check: async () => true }));
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}/api/test`;
  try { await fn(base); } finally { server.close(); }
}

test('GET /question ne révèle pas la bonne réponse', async () => {
  await withServer(async (base) => {
    const q = await (await fetch(`${base}/question?genres=pop`)).json();
    assert.equal(q.choices.length, 4);
    assert.ok(q.questionId && q.previewUrl);
    assert.equal('correctIndex' in q, false);
  });
});

test('POST /answer valide côté serveur, une seule fois', async () => {
  await withServer(async (base) => {
    const q = await (await fetch(`${base}/question`)).json();
    const post = (answerIndex) => fetch(`${base}/answer`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ questionId: q.questionId, answerIndex }),
    });
    const res = await post(0);
    const body = await res.json();
    assert.equal(typeof body.correct, 'boolean');
    assert.equal(body.correct, body.correctIndex === 0);
    assert.equal((await post(0)).status, 404); // la question est consommée
  });
});

test('genre inconnu -> 400', async () => {
  await withServer(async (base) => {
    assert.equal((await fetch(`${base}/question?genres=zzz`)).status, 400);
  });
});

test('GET /genres liste les genres', async () => {
  await withServer(async (base) => {
    const g = await (await fetch(`${base}/genres`)).json();
    assert.ok(g.some((x) => x.id === 'rap-fr'));
  });
});
