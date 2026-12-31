import prisma from '../lib/prisma.js';

// GET /api/stats/me (protégée)
export const getMyStats = async (req, res) => {
  try {
    const stats = await prisma.userStats.findUnique({
      where: { userId: req.user.userId },
      select: {
        userId: true,
        gamesPlayed: true,
        wins: true,
        top3Count: true,
        totalCorrectAnswers: true,
        bestStreak: true,
      },
    });

    if (!stats) {
      return res.status(404).json({ message: 'Statistiques introuvables.' });
    }

    return res.status(200).json({ stats });
  } catch (error) {
    console.error('GetMyStats error:', error);
    return res.status(500).json({ message: 'Erreur serveur.' });
  }
};

// GET /api/stats/leaderboard (publique)
export const getLeaderboard = async (req, res) => {
  try {
    const limit = Math.min(Number(req.query.limit) || 10, 50);

    const leaderboard = await prisma.userStats.findMany({
      take: limit,
      orderBy: [
        { wins: 'desc' },
        { totalCorrectAnswers: 'desc' },
        { bestStreak: 'desc' },
      ],
      select: {
        gamesPlayed: true,
        wins: true,
        top3Count: true,
        totalCorrectAnswers: true,
        bestStreak: true,
        user: {
          select: {
            id: true,
            username: true,
            avatarUrl: true,
            isGuest: true,
          },
        },
      },
    });

    return res.status(200).json({ leaderboard });
  } catch (error) {
    console.error('GetLeaderboard error:', error);
    return res.status(500).json({ message: 'Erreur serveur.' });
  }
};
