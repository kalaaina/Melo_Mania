// Temps dégressifs : plus la partie avance, plus l'écoute ET la réponse raccourcissent.
export const DEFAULT_TIMINGS = {
  listenStart: 15000, listenStep: 1000, listenMin: 3000,  // écoute : 15 s -> 3 s
  answerStart: 12000, answerStep: 500,  answerMin: 5000,  // réponse : 12 s -> 5 s
};

/** roundIndex commence à 0 (manche 1). */
export function getRoundTimings(roundIndex, cfg = DEFAULT_TIMINGS) {
  return {
    listenMs: Math.max(cfg.listenMin, cfg.listenStart - cfg.listenStep * roundIndex),
    answerMs: Math.max(cfg.answerMin, cfg.answerStart - cfg.answerStep * roundIndex),
  };
}
