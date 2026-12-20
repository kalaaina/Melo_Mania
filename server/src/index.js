import { createServer } from "http";
import { Server } from "socket.io";
import app from "./app.js";
import { PORT } from "./config/env.js";
import { registerSocketHandlers } from "./sockets/index.js";
const httpServer = createServer(app);
const io = new Server(httpServer);

registerSocketHandlers(io);

httpServer.listen(PORT, () => {
	console.log(`Server listening on port ${PORT}`);
});
