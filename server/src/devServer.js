// Serveur de développement : routes de test du QCM + arène de démonstration jouable dans le navigateur.
// Mickaella a le vrai serveur : elle pourra s'inspirer de src/arena.js pour brancher la session sur ses salons.
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import { Server } from 'socket.io';
import { createTestRouter } from './routes/testRoutes.js';
import { attachArena } from './arena.js';

const publicDir = fileURLToPath(new URL('../public', import.meta.url)); // marche aussi sous Windows

const app = express();
app.use(cors());
app.use(express.json());
app.use('/api/test', createTestRouter());
app.use(express.static(publicDir));

const server = createServer(app);
const io = new Server(server, { cors: { origin: '*' } });
attachArena(io);

const port = process.env.PORT ?? 3000;
server.listen(port, () => {
  console.log(`Arène de jeu (1 joueur + 2 robots) : http://localhost:${port}/arena.html`);
  console.log(`Test du QCM seul                    : http://localhost:${port}/qcm-test.html`);
});
