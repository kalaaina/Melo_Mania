# Moteur QCM — Membre 2 (Nouhaila)

Source audio : **Deezer** (extraits de 30 s, sans clé). Spotify est refusé (403 : Premium requis pour le propriétaire de l'app).

## Lancer
    npm install
    npm test                 # 15 tests, sans internet
    npm run check:previews   # vérifie Deezer en vrai
    npm run dev              # serveur de test sur http://localhost:3000

## Routes de test (`/api/test`)
- `GET  /genres` : genres votables
- `GET  /question?genres=pop,rap-fr` : `{ questionId, choices[4], previewUrl }` (jamais la bonne réponse)
- `POST /answer` `{ questionId, answerIndex }` : `{ correct, correctIndex }`

## Brancher dans le vrai serveur (Mickaella)
    import { createTestRouter } from './routes/testRoutes.js';
    app.use('/api/test', createTestRouter());

## Pour le moteur de partie
    import { buildPlaylistFromVotes } from './services/playlists.js';
    import { generateQuestion, toPublicQuestion, isCorrect } from './services/qcm.js';
    const { tracks, pool } = await buildPlaylistFromVotes(['pop','pop','rock'], { size: 20 });
    const q = generateQuestion(tracks[0], pool); // q.correctIndex reste côté serveur

## Moteur de jeu (`src/game/engine.js`)
Logique pure : le serveur temps réel appelle le moteur et programme les timers avec `getRoundTimings(round)`.

    const game = new Game({ players:[{id,name}], lives, questions });   // questions = generateQuestion(...) x N
    game.peekNextTrack()          // -> PRELOAD_TRACK (trackId + previewUrl, sans réponse)
    game.startRound()             // -> { round, timings:{listenMs, answerMs} }   [phase écoute]
    game.openAnswers()            // après listenMs                              [phase réponse]
    game.submitAnswer(id, index)  // événement "réponse" du joueur
    game.useShield(id) / game.useSabotage(id, targetId)
    game.closeRound()             // après answerMs ou si game.allAnswered()
                                  // -> { correctLabel, results[], ranking[], finished, winnerId }
    game.getView(id)              // état PERSONNEL à envoyer à chaque joueur (jamais la bonne réponse)
    game.removePlayer(id)         // déconnexion définitive
    game.getMatchSummary()        // -> à enregistrer en base (Sarah)

Chaque méthode d'action renvoie `{ ok: true, ... }` ou `{ ok: false, error: 'code' }` (jamais d'exception).

### Règles choisies (à valider avec l'équipe)
- Chaque joueur démarre avec 1 bouclier et 1 sabotage. Le bouclier est consommé à l'activation, même s'il n'était pas nécessaire.
- Sabotages : `SCRAMBLE` (l'ordre des 4 boutons de la cible est brouillé) ou `SLOW_AUDIO` (le client ralentit l'audio).
- Égalité d'élimination : plus de bonnes réponses, puis temps de réponse moyen le plus court.
- Si les questions s'épuisent, la partie s'arrête et le classement se fait aux vies.

## Démo
    npm run demo   # simule une partie complète avec de vrais morceaux Deezer

## Attention : les URL d'extraits Deezer expirent
Chaque `previewUrl` contient une date d'expiration (`hdnea=exp=...`). Les morceaux sont donc gardés en cache 10 min seulement.
Si un extrait ne se charge plus au moment du `PRELOAD_TRACK`, appeler `getFreshPreview(trackId)` (src/services/deezer.js).

## Candidat de morceau vérifié (`src/services/candidates.js`)
    const { track, pool } = await getPlayableCandidate(['pop', 'rock'], { exclude: new Set(dejaJoues) });
`track` = métadonnées + `previewUrl` dont on a vérifié qu'elle répond en audio. Une URL expirée est renouvelée,
un morceau injouable est remplacé ; erreur claire si rien n'est lisible.

## Vote des genres (`src/game/genreVote.js`)
    const vote = new GenreVote();
    vote.cast(playerId, 'rap-fr');   // un vote par joueur, modifiable   -> diffuser vote.tally() au lobby
    vote.retract(playerId);          // joueur qui quitte
    const r = await closeVoteAndBuildPlaylist(vote, { mode: 'winner', size: 20 });
    // r = { ok, genres, counts, tie, tracks, pool }  -> tracks/pool vont dans new Game({ questions })
Modes : `winner` (le genre le plus voté, égalité tirée au sort) ou `proportional` (tous les genres votés, au prorata).

## Session de partie (`src/game/session.js`) — tout est relié ici
Vote -> playlist -> QCM -> moteur -> timers. Le serveur de salons (Mickaella) n'a qu'à relayer les événements.

    // Quand l'hôte clique sur « Lancer » :
    const r = await GameSession.create({ players, lives, vote, mode: 'winner', rounds: 20,
      emit: (to, event, payload) => to === 'all' ? io.to(room).emit(event, payload) : io.to(socketIdOf(to)).emit(event, payload) });
    if (!r.ok) return socket.emit('ERROR', r.error);      // ex. 'no_votes'
    io.to(room).emit('GENRE_DECIDED', r.decision);        // { genres:['rap-fr'], counts, tie }
    r.session.start();                                    // ne pas await : dure toute la partie

    // Événements reçus des joueurs (noms dans src/game/events.js, à copier dans shared/socketEvents.js) :
    TRACK_READY   -> session.markReady(playerId)
    SUBMIT_ANSWER -> session.submitAnswer(playerId, answerIndex)
    USE_SHIELD    -> session.useShield(playerId)
    USE_SABOTAGE  -> session.useSabotage(playerId, targetId)
    déconnexion   -> session.leave(playerId)
    rechargement  -> socket.emit('SNAPSHOT', session.getSnapshot(playerId))

Synchronisation : START_ROUND contient `startAt` (heure du SERVEUR) et `serverNow` ; le client calcule
`offset = serverNow - Date.now()` à la réception et lance l'audio quand `Date.now() + offset >= startAt`.
Effet SLOW_AUDIO côté client : `audio.playbackRate = 0.75` tant que `effects` contient 'SLOW_AUDIO'.

## Arène jouable dans le navigateur
    npm run dev   ->   http://localhost:3000/arena.html
Vous contre 2 robots : vote du genre, audio, vies, bouclier, sabotage, spectateur, podium.
`src/arena.js` montre comment relayer la session sur Socket.IO (exemple de branchement pour le vrai serveur).

## Démos
    npm run demo           # logique du moteur seule
    npm run demo:session   # vote + playlist + partie complète avec timers réels (accélérés) et 3 robots
