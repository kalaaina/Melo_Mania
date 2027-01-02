// Temps dégressifs par PALIERS de 2 manches (décision de la 2e réunion) :
// écoute : 15 s (x2) -> 13 s (x2) -> 11 s (x2) -> 9 s (x2) -> 7 s (x2) -> 5 s (x2) -> 3 s (minimum)
// réponse : 12 s -> 5 s par paliers de 1 s toutes les 2 manches (non précisé en réunion : à confirmer).
export const DEFAULT_TIMINGS = {
  roundsPerStep: 2,
  listenStart: 15000, listenStep: 2000, listenMin: 3000,
  answerStart: 12000, answerStep: 1000, answerMin: 5000,
};

/** roundIndex commence à 0 (manche 1). */
export function getRoundTimings(roundIndex, cfg = DEFAULT_TIMINGS) {
  const step = Math.floor(roundIndex / (cfg.roundsPerStep ?? 2));
  return {
    listenMs: Math.max(cfg.listenMin, cfg.listenStart - cfg.listenStep * step),
    answerMs: Math.max(cfg.answerMin, cfg.answerStart - cfg.answerStep * step),
  };
}
