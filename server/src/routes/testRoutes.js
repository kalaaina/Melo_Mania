// Routes de test pour que le front (Nour) et le serveur (Mickaella) puissent brancher le QCM
// sans attendre le moteur de jeu complet. À monter ainsi : app.use('/api/test', createTestRouter())
import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { GENRES, getGenrePool } from '../services/playlists.js';
import { getPlayableCandidate, isPlayable } from '../services/candidates.js';
import { generateQuestion, toPublicQuestion, isCorrect } from '../services/qcm.js';

const QUESTION_TTL_MS = 2 * 60 * 1000;

export function createTestRouter({ getPool = getGenrePool, check = isPlayable } = {}) {
  const router = Router();
  const pending = new Map(); // questionId -> { correctIndex, expiresAt } : reste CÔTÉ SERVEUR

  const purge = () => {
    const now = Date.now();
    for (const [id, q] of pending) if (q.expiresAt < now) pending.delete(id);
  };

  // Liste des genres votables dans le lobby
  router.get('/genres', (_req, res) => {
    res.json(Object.entries(GENRES).map(([id, g]) => ({ id, label: g.label })));
  });

  // Une question QCM : ?genres=pop,rap-fr (par défaut : pop)
  router.get('/question', async (req, res) => {
    try {
      const ids = String(req.query.genres ?? 'pop').split(',').filter(Boolean);
      const unknown = ids.filter((g) => !GENRES[g]);
      if (unknown.length) return res.status(400).json({ error: `Genre(s) inconnu(s) : ${unknown.join(', ')}` });

      // Morceau dont l'extrait est vérifié lisible (renouvelé ou remplacé s'il est expiré / indisponible)
      const { track, pool } = await getPlayableCandidate(ids, { getPool, check });
      const question = generateQuestion(track, pool);

      purge();
      const questionId = randomUUID();
      pending.set(questionId, { correctIndex: question.correctIndex, expiresAt: Date.now() + QUESTION_TTL_MS });

      // Le client reçoit les choix et l'extrait, JAMAIS la bonne réponse.
      res.json({ questionId, ...toPublicQuestion(question), previewUrl: question.previewUrl });
    } catch (e) {
      res.status(502).json({ error: e.message });
    }
  });

  // Vérification de la réponse (côté serveur uniquement)
  router.post('/answer', (req, res) => {
    const { questionId, answerIndex } = req.body ?? {};
    const q = pending.get(questionId);
    if (!q || q.expiresAt < Date.now()) return res.status(404).json({ error: 'Question inconnue ou expirée' });
    pending.delete(questionId);
    res.json({ correct: isCorrect(q, answerIndex), correctIndex: q.correctIndex });
  });

  return router;
}
