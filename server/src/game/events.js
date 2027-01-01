// Noms des événements temps réel. À FUSIONNER dans shared/socketEvents.js du dépôt (dictionnaire unique).
export const SERVER_EVENTS = {
  PRELOAD_TRACK: 'PRELOAD_TRACK',       // { round, trackId, previewUrl } : précharger l'extrait
  START_ROUND: 'START_ROUND',           // { round, startAt, serverNow, listenMs, answerMs } : lancer l'audio à startAt
  OPEN_ANSWERS: 'OPEN_ANSWERS',         // vue PERSONNELLE : { choices[4], lives, streak, powerups, spectator, answerMs... }
  PLAYER_ANSWERED: 'PLAYER_ANSWERED',   // { playerId } (sans dire si c'est juste)
  SABOTAGED: 'SABOTAGED',               // envoyé à la cible : { effect: 'SLOW_AUDIO' | 'FAST_AUDIO' } -> audio.playbackRate 0.75 / 1.25
  SABOTAGE_BLOCKED: 'SABOTAGE_BLOCKED', // bouclier : { role: 'target' } (sabotage bloqué) ou { role: 'saboteur', targetId } (le vôtre a été bloqué)
  VIEW_UPDATE: 'VIEW_UPDATE',           // vue personnelle (bonus, série, effets) : début de chaque manche, bonus gagné/utilisé
  ROUND_RESULT: 'ROUND_RESULT',         // { round, correctIndex, correctLabel, results[], ranking[], you } ; you.bonusEarned = bonus gagné
  PLAYER_ELIMINATED: 'PLAYER_ELIMINATED', // { playerId, round }
  PLAYER_LEFT: 'PLAYER_LEFT',           // { playerId }
  GAME_OVER: 'GAME_OVER',               // { winnerId, ranking[], summary }
};

export const CLIENT_EVENTS = {
  TRACK_READY: 'TRACK_READY',           // extrait préchargé  -> session.markReady(id)
  SUBMIT_ANSWER: 'SUBMIT_ANSWER',       // { answerIndex }    -> session.submitAnswer(id, index)
  USE_SABOTAGE: 'USE_SABOTAGE',         // { targetId, effect? } -> session.useSabotage(id, targetId, effect)  (le bouclier est automatique)
};
