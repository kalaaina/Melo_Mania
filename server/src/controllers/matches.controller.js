import prisma from '../lib/prisma.js';

// GET /api/matches/me (protégée)
export const getMyMatches = async (req, res) => {
  try {
    const limit = Math.min(Number(req.query.limit) || 20, 50);

    const entries = await prisma.matchParticipant.findMany({
      where: { userId: req.user.userId },
      take: limit,
      orderBy: {
        match: { playedAt: 'desc' },
      },
      select: {
        rank: true,
        remainingLives: true,
        eliminatedAtRound: true,
        match: {
          select: {
            id: true,
            roomName: true,
            playedAt: true,
            votedGenres: true,
            playerCount: true,
            durationSeconds: true,
            winner: {
              select: {
                id: true,
                username: true,
                avatarUrl: true,
              },
            },
          },
        },
      },
    });

    return res.status(200).json({ matches: entries });
  } catch (error) {
    console.error('GetMyMatches error:', error);
    return res.status(500).json({ message: 'Erreur serveur.' });
  }
};

// POST /api/matches (protégée)
export const recordMatch = async (req, res) => {
  try {
    const {
      roomName,
      votedGenres = [],
      durationSeconds,
      winnerId = null,
      participants,
    } = req.body;

    if (
      !roomName ||
      typeof durationSeconds !== 'number' ||
      !Array.isArray(participants) ||
      participants.length === 0
    ) {
      return res.status(400).json({
        message: 'roomName, durationSeconds et participants (non vide) sont requis.',
      });
    }

    const match = await prisma.$transaction(async (tx) => {
      // 1. Créer l'historique du match + ses participants
      const createdMatch = await tx.matchHistory.create({
        data: {
          roomName,
          votedGenres,
          playerCount: participants.length,
          durationSeconds,
          winnerId,
          participants: {
            create: participants.map((p) => ({
              userId: p.userId,
              rank: p.rank,
              remainingLives: p.remainingLives,
              eliminatedAtRound: p.eliminatedAtRound ?? null,
            })),
          },
        },
        include: {
          participants: {
            select: {
              userId: true,
              rank: true,
              remainingLives: true,
              eliminatedAtRound: true,
            },
          },
        },
      });

      // 2. Mettre à jour les stats de chaque participant
      for (const p of participants) {
        const currentStats = await tx.userStats.findUnique({
          where: { userId: p.userId },
          select: { bestStreak: true },
        });

        const correctAnswers = Number(p.correctAnswers) || 0;
        const streak = Number(p.bestStreak) || 0;

        await tx.userStats.upsert({
          where: { userId: p.userId },
          create: {
            userId: p.userId,
            gamesPlayed: 1,
            wins: p.rank === 1 ? 1 : 0,
            top3Count: p.rank <= 3 ? 1 : 0,
            totalCorrectAnswers: correctAnswers,
            bestStreak: streak,
          },
          update: {
            gamesPlayed: { increment: 1 },
            wins: { increment: p.rank === 1 ? 1 : 0 },
            top3Count: { increment: p.rank <= 3 ? 1 : 0 },
            totalCorrectAnswers: { increment: correctAnswers },
            bestStreak: Math.max(currentStats?.bestStreak ?? 0, streak),
          },
        });
      }

      return createdMatch;
    });

    return res.status(201).json({ match });
  } catch (error) {
    console.error('RecordMatch error:', error);
    return res.status(500).json({ message: 'Erreur serveur lors de l’enregistrement du match.' });
  }
};
