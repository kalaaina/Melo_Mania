export const SOCKET_EVENTS = {
	ROOM_CREATE: "room:create",
	ROOM_CREATED: "room:created",
	ROOM_JOIN: "room:join",
	ROOM_JOINED: "room:joined",
	ROOM_UPDATE: "room:update",
	ROOM_ERROR: "room:error",
	ROOM_LEAVE: "room:leave",
	VOTE_GENRE: "vote:genre",
	VOTE_UPDATE: "vote:update",

	// --- Liste des genres votables (envoyée à la connexion, ou sur demande) ---
	GENRES_LIST: "genres:list", // serveur -> client : [{ id, label }]

	// --- Partie : client -> serveur ---
	GAME_START: "game:start", // l'hôte lance la partie
	GAME_TRACK_READY: "game:track-ready", // l'extrait est préchargé
	GAME_ANSWER: "game:answer", // { answerIndex } (0 à 3)
	GAME_SABOTAGE: "game:sabotage", // { targetId, effect? } effect : SLOW_AUDIO | FAST_AUDIO
	GAME_SNAPSHOT: "game:snapshot", // demande l'état courant (rechargement de page)

	// --- Partie : serveur -> client ---
	GAME_STARTED: "game:started", // { players, lives, decision: { genres, counts, tie }, streakForBonus }
	GAME_PRELOAD_TRACK: "game:preload-track", // { round, trackId, previewUrl }
	GAME_START_ROUND: "game:start-round", // { round, startAt, serverNow, listenMs, answerMs }
	GAME_OPEN_ANSWERS: "game:open-answers", // vue personnelle : { choices[4], lives, streak, powerups, spectator, answerMs }
	GAME_PLAYER_ANSWERED: "game:player-answered", // { playerId }
	GAME_SABOTAGED: "game:sabotaged", // { effect } -> audio.playbackRate 0.75 (SLOW_AUDIO) ou 1.25 (FAST_AUDIO)
	GAME_SABOTAGE_BLOCKED: "game:sabotage-blocked", // { role: "target" | "saboteur", targetId? }
	GAME_VIEW_UPDATE: "game:view-update", // vue personnelle (bonus, série, effets)
	GAME_ROUND_RESULT: "game:round-result", // { round, correctIndex, correctLabel, results[], ranking[], you }
	GAME_PLAYER_ELIMINATED: "game:player-eliminated", // { playerId, round }
	GAME_PLAYER_LEFT: "game:player-left", // { playerId }
	GAME_OVER: "game:over", // { winnerId, ranking[], summary }
	GAME_STATE: "game:state", // réponse à GAME_SNAPSHOT : { view, ranking, round }
	GAME_ERROR: "game:error", // { message } (code d'erreur, ex. "wrong_phase")
};
