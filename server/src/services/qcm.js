// Générateur de QCM à 4 choix (1 bonne réponse + 3 leurres).
// Règle anti-triche : l'index de la bonne réponse reste CÔTÉ SERVEUR (voir toPublicQuestion).

const NB_CHOICES = 4;

/** Normalise un texte pour comparer : minuscules, sans accents, sans "(feat. ...)" ni "- Remastered". */
export function normalize(text) {
  return text
    .toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/\(.*?\)|\[.*?\]/g, ' ')
    .replace(/\s-\s.*$/, ' ')
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export const label = (t) => `${t.artist} — ${t.title}`;

export function shuffle(array, rng = Math.random) {
  const a = [...array];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Construit une question pour `track` en piochant les leurres dans `pool`.
 * Piège demandé par le cahier des charges : on met d'abord, si possible, UN leurre du même artiste
 * avec un autre titre, puis des leurres d'autres artistes.
 * @returns {{ trackId, previewUrl, choices: string[], correctIndex: number }}
 */
export function generateQuestion(track, pool, { rng = Math.random } = {}) {
  const goodTitle = normalize(track.title);
  const goodArtist = normalize(track.artist);

  // Candidats valides : autre morceau, pas un doublon de titre, pas la même version du bon titre.
  const seenLabels = new Set([normalize(label(track))]);
  const candidates = shuffle(pool, rng).filter((t) => {
    const key = normalize(label(t));
    if (t.id === track.id || normalize(t.title) === goodTitle || seenLabels.has(key)) return false;
    seenLabels.add(key);
    return true;
  });

  const sameArtist = candidates.filter((t) => normalize(t.artist) === goodArtist);
  const others = candidates.filter((t) => normalize(t.artist) !== goodArtist);

  const decoys = [...sameArtist.slice(0, 1), ...others].slice(0, NB_CHOICES - 1);
  // Complète avec d'autres leurres du même artiste si pas assez d'artistes différents.
  for (const t of sameArtist.slice(1)) {
    if (decoys.length >= NB_CHOICES - 1) break;
    decoys.push(t);
  }
  if (decoys.length < NB_CHOICES - 1) {
    throw new Error(`Pool trop petit : ${decoys.length} leurre(s) trouvé(s), 3 nécessaires`);
  }

  const choices = shuffle([track, ...decoys], rng);
  return {
    trackId: track.id,
    previewUrl: track.previewUrl,
    choices: choices.map(label),
    correctIndex: choices.findIndex((t) => t.id === track.id),
  };
}

/** Version envoyée aux clients : PAS de correctIndex avant la clôture de la manche. */
export function toPublicQuestion({ trackId, choices }) {
  return { trackId, choices };
}

/** Vérifie la réponse d'un joueur (index 0..3). */
export function isCorrect(question, answerIndex) {
  return Number.isInteger(answerIndex) && answerIndex === question.correctIndex;
}

/** Même artiste ? Tolère "GIMS" / "Maître GIMS", mais pas "Jul" / "Julien Doré". */
export function sameArtist(a, b) {
  const x = normalize(a), y = normalize(b);
  return x === y || ` ${x} `.includes(` ${y} `) || ` ${y} `.includes(` ${x} `);
}
