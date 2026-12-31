import express from 'express';
import { getMyMatches, recordMatch } from '../controllers/matches.controller.js';
import { requireAuth } from '../middlewares/auth.middleware.js';

const router = express.Router();

router.get('/me', requireAuth, getMyMatches);
router.post('/', requireAuth, recordMatch);

export default router;
