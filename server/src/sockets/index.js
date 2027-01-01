import { registerRoomHandlers } from "./roomHandlers.js";
import { registerGameHandlers } from "./gameHandlers.js";

export function registerSocketHandlers(io, deps = {}) {
	io.on("connection", (socket) => {
		console.log(`Socket connected: ${socket.id}`);
		registerRoomHandlers(io, socket);
		registerGameHandlers(io, socket, deps);
	});
}
