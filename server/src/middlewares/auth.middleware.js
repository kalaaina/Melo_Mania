import jwt from 'jsonwebtoken';

export const requireAuth = (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;

    // 1. Vérifier que le header existe et commence bien par "Bearer "
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ message: 'Token manquant ou format invalide.' });
    }

    // 2. Récupérer uniquement le token (après "Bearer ")
    const token = authHeader.split(' ')[1];

    // 3. Vérifier la signature et l'expiration du token
    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    // 4. Attacher les infos du user à la requête pour les prochains controllers
    req.user = {
      userId: decoded.userId,
      isGuest: decoded.isGuest,
    };

    // 5. Laisser passer la requête vers le controller !
    return next();
  } catch (error) {
    return res.status(401).json({ message: 'Token invalide ou expiré.' });
  }
};
