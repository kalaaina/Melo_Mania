// Noms des événements temps réel. À FUSIONNER dans shared/socketEvents.js du dépôt (dictionnaire unique).
export const SERVER_EVENTS = {
  PRELOAD_TRACK: 'PRELOAD_TRACK',       // { round, trackId, previewUrl } : précharger l'extrait
  START_ROUND: 'START_ROUND',           // { round, startAt, serverNow, listenMs, answerMs } : lancer l'audio à startAt
  OPEN_ANSWERS: 'OPEN_ANSWERS',         // vue PERSONNELLE : { choices[4], lives, effects, powerups, spectator, answerMs... }
  PLAYER_ANSWERED: 'PLAYER_ANSWERED',   // { playerId } (sans dire si c'est juste)
  SABOTAGED: 'SABOTAGED',               // envoyé à la cible : { effect: 'SCRAMBLE' | 'SLOW_AUDIO' }
  VIEW_UPDATE: 'VIEW_UPDATE',           // vue personnelle : envoyée au début de CHAQUE manche, puis à chaque bonus utilisé
  ROUND_RESULT: 'ROUND_RESULT',         // { round, correctLabel, results[], ranking[], you }
  PLAYER_ELIMINATED: 'PLAYER_ELIMINATED', // { playerId, round }
  PLAYER_LEFT: 'PLAYER_LEFT',           // { playerId }
  GAME_OVER: 'GAME_OVER',               // { winnerId, ranking[], summary }
};

export const CLIENT_EVENTS = {
  TRACK_READY: 'TRACK_READY',           // extrait préchargé  -> session.markReady(id)
  SUBMIT_ANSWER: 'SUBMIT_ANSWER',       // { answerIndex }    -> session.submitAnswer(id, index)
  USE_SHIELD: 'USE_SHIELD',             //                    -> session.useShield(id)
  USE_SABOTAGE: 'USE_SABOTAGE',         // { targetId }       -> session.useSabotage(id, targetId)
};
