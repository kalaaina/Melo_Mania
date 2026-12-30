import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import prisma from '../lib/prisma.js';

// Helper pour créer le badge JWT
const generateToken = (user) => {
  return jwt.sign(
    { userId: user.id, isGuest: user.isGuest },
    process.env.JWT_SECRET,
    { expiresIn: '7d' }
  );
};

// POST /api/auth/register
export const register = async (req, res) => {
  try {
    const { username, email, password } = req.body;

    // 1. Vérifier que les champs essentiels sont là
    if (!username || !email || !password) {
      return res.status(400).json({ message: 'username, email et password sont requis.' });
    }

    // 2. Vérifier si l'email ou le username existe déjà
    const existingUser = await prisma.user.findFirst({
      where: { OR: [{ email }, { username }] },
    });
    if (existingUser) {
      return res.status(409).json({ message: 'Email ou username déjà utilisé.' });
    }

    // 3. Hasher le mot de passe (jamais stocké en clair !)
    const passwordHash = await bcrypt.hash(password, 10);

    // 4. Créer l'utilisateur + ses stats initiales
    const user = await prisma.user.create({
      data: {
        username,
        email,
        passwordHash,
        isGuest: false,
        stats: { create: {} },
      },
      select: { id: true, username: true, email: true, isGuest: true, avatarUrl: true },
    });

    const token = generateToken(user);
    return res.status(201).json({ user, token });
  } catch (error) {
    console.error('Register error:', error);
    return res.status(500).json({ message: 'Erreur serveur lors de l’inscription.' });
  }
};

// POST /api/auth/login
export const login = async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ message: 'Email et password sont requis.' });
    }

    // 1. Chercher l'utilisateur par email
    const user = await prisma.user.findUnique({ where: { email } });
    if (!user || !user.passwordHash) {
      return res.status(401).json({ message: 'Identifiants invalides.' });
    }

    // 2. Comparer le mot de passe saisi avec le hash en base
    const isPasswordValid = await bcrypt.compare(password, user.passwordHash);
    if (!isPasswordValid) {
      return res.status(401).json({ message: 'Identifiants invalides.' });
    }

    const token = generateToken(user);
    return res.status(200).json({
      user: {
        id: user.id,
        username: user.username,
        email: user.email,
        isGuest: user.isGuest,
        avatarUrl: user.avatarUrl,
      },
      token,
    });
  } catch (error) {
    console.error('Login error:', error);
    return res.status(500).json({ message: 'Erreur serveur lors de la connexion.' });
  }
};

// POST /api/auth/guest
export const guest = async (req, res) => {
  try {
    const { username } = req.body;

    if (!username) {
      return res.status(400).json({ message: 'Un pseudo (username) est requis.' });
    }

    // Créer un utilisateur invité avec un suffixe aléatoire pour éviter les doublons
    const guestUsername = `${username}_${Math.floor(1000 + Math.random() * 9000)}`;

    const user = await prisma.user.create({
      data: {
        username: guestUsername,
        isGuest: true,
        stats: { create: {} },
      },
      select: { id: true, username: true, isGuest: true, avatarUrl: true },
    });

    const token = generateToken(user);
    return res.status(201).json({ user, token });
  } catch (error) {
    console.error('Guest error:', error);
    return res.status(500).json({ message: 'Erreur serveur lors de la création invité.' });
  }
};

export const getMe = async (req, res) => {
  try {
    // req.user is attached by your requireAuth middleware (usually req.user.userId or req.user.id)
    const userId = req.user.userId ?? req.user.id;

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        username: true,
        email: true,
        isGuest: true,
        createdAt: true,
      },
    });

    if (!user) {
      return res.status(404).json({ error: "User not found" });
    }

    return res.status(200).json({ user });
  } catch (error) {
    console.error("Error in getMe:", error);
    return res.status(500).json({ error: "Internal server error" });
  }
};
