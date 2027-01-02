# Melio_mania : partie Membre 2 (source musicale, QCM, vote des genres, moteur et session de partie)

Format : **ES modules** (`import` / `export`), comme le reste du dépôt (`"type": "module"`). Source audio : **Deezer** (extraits de 30 s, sans clé). Spotify a été abandonné (erreur 403 : abonnement Premium requis pour le propriétaire de l'application).

## Lancer
    npm install
    npm test                 # tous les tests, sans internet
    npm run check:previews   # vérifie Deezer en vrai
    npm run arena            # http://localhost:3000/arena.html (partie jouable seule contre 2 robots) et /qcm-test.html (QCM seul)
    npm run dev              # le vrai serveur de l'équipe (nodemon src/index.js)
    npm run demo             # simule une partie dans le terminal (moteur seul)
    npm run demo:session     # vote + playlist + partie complète avec timers accélérés et 3 robots

## Règles implémentées (décisions de la 2e réunion)
- **Vote des genres** : chaque joueur choisit jusqu'à 3 genres ; les 3 genres les plus votés sont retenus (égalité à la frontière : tirage au sort). La playlist répartit les morceaux à parts égales entre les genres retenus.
- **Bonus** : tous les 5 bonnes réponses CONSÉCUTIVES (5, 10, 15...), le joueur gagne un bonus au hasard : bouclier ou sabotage. Une erreur ou un oubli remet la série à zéro. Les bonus restent en mémoire du serveur (jamais en base).
- **Sabotage** : ralentit (`SLOW_AUDIO`) ou accélère (`FAST_AUDIO`) l'extrait d'un adversaire, uniquement PENDANT L'ÉCOUTE. Côté client : `audio.playbackRate = 0.75` ou `1.25`.
- **Bouclier** : bloque automatiquement le prochain sabotage reçu (il est consommé, et le sabotage de l'attaquant l'est aussi). Il ne protège pas les vies.
- **Vies** : erreur ou absence de réponse = -1 vie ; à 0 vie, le joueur est spectateur ; le dernier en vie gagne. Égalité d'élimination : plus de bonnes réponses, puis temps moyen le plus court.
- **Temps** : écoute 15 s (x2 manches), 13 s (x2), 11 s (x2), 9 s (x2), 7 s (x2), 5 s (x2), puis 3 s minimum. Temps de réponse : 12 s en baissant de 1 s toutes les 2 manches jusqu'à 5 s (non précisé en réunion, à confirmer).

## Modules
| Fichier | Rôle |
| --- | --- |
| `src/services/deezer.js` | Appels Deezer (artiste puis ses titres populaires), nouvelles tentatives en cas de limite de requêtes, renouvellement d'URL |
| `src/services/playlists.js` | 7 genres (listes d'artistes), cache de 10 min, playlist à partir des genres |
| `src/services/candidates.js` | Choisit un morceau dont l'extrait est vérifié lisible (renouvelé ou remplacé sinon) |
| `src/services/qcm.js` | 4 choix : 1 bonne réponse + 3 leurres (dont un du même artiste) |
| `src/game/genreVote.js` | Vote des genres (3 par joueur, top 3 retenus) |
| `src/game/engine.js` | Règles : vies, élimination, séries, bonus, sabotage, bouclier, classement |
| `src/game/timings.js` | Temps dégressifs par paliers de 2 manches |
| `src/game/session.js` | Relie tout et enchaîne les manches avec les timers |
| `src/game/events.js` | Noms INTERNES des événements de la session (convertis vers `shared/socketEvents.js` par `gameHandlers.js`) |
| `src/arena.js` + `public/arena.html` | Partie jouable dans le navigateur (vous + 2 robots) ; exemple de branchement Socket.IO |

`registerSocketHandlers(io)` appelle maintenant aussi `registerGameHandlers(io, socket)`. Le flux d'une partie :

1. Dans le lobby, chaque joueur envoie `VOTE_GENRE` avec **exactement 3 genres** (ids reçus par `GENRES_LIST` : pop, rap-fr, rap-us, variete-fr, rock, annees-2000, electro).
2. L'hôte envoie `GAME_START` : le vote est clôturé (les 3 genres les plus votés sont retenus), la playlist est construite, la partie démarre.
   Le nombre de vies est celui du salon (`maxLives`, 3 par défaut). Erreurs possibles via `GAME_ERROR` : `Only the host...`, `At least 2 players...`, `no_votes`...
3. Le serveur envoie `GAME_STARTED`, puis pour chaque manche `GAME_PRELOAD_TRACK`, `GAME_START_ROUND`, `GAME_OPEN_ANSWERS`, `GAME_ROUND_RESULT`... jusqu'à `GAME_OVER`.
4. Les joueurs envoient `GAME_TRACK_READY`, `GAME_ANSWER { answerIndex }` et `GAME_SABOTAGE { targetId, effect? }`.
5. Un joueur qui quitte (`ROOM_LEAVE` ou déconnexion) est éliminé de la partie. À la fin, le salon redevient un lobby avec un nouveau vote.

Tous les noms d'événements sont dans `shared/socketEvents.js` (documentés ligne par ligne). Les sessions sont gardées à part (`Map` dans gameHandlers),
jamais dans l'objet `room` envoyé aux clients. Les identifiants de joueur sont pour l'instant les `socket.id`.

Synchronisation : `START_ROUND` contient `startAt` (heure du SERVEUR) et `serverNow` ; le client calcule
`offset = serverNow - Date.now()` à la réception et lance l'audio quand `Date.now() + offset >= startAt`.

## Fin de partie (Sarah)
`GAME_OVER.summary` = `{ winnerId, rounds, participants: [{ playerId, rank, remainingLives, eliminatedAtRound, correctAnswers, bestStreak }] }` :
même format que `MatchParticipant` et `UserStats` (bestStreak). Les bonus ne sont pas inclus.

## Attention : les URL d'extraits Deezer expirent
Chaque `previewUrl` contient une date d'expiration (`hdnea=exp=...`) : cache de 10 min, vérification avant chaque manche,
et `getFreshPreview(trackId)` pour obtenir une URL neuve.
