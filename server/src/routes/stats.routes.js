import express from 'express';
import { getMyStats, getLeaderboard } from '../controllers/stats.controller.js';
import { requireAuth } from '../middlewares/auth.middleware.js';

const router = express.Router();

router.get('/me', requireAuth, getMyStats);
router.get('/leaderboard', getLeaderboard);

export default router;
