import { registerRoomHandlers } from "./roomHandlers.js";
import { registerTimeSyncHandlers } from "./timeSyncHandlers.js";
export function registerSocketHandlers(io) {
	io.on("connection", (socket) => {
		console.log(`Socket connected: ${socket.id}`);
		registerRoomHandlers(io, socket);
		registerTimeSyncHandlers(io, socket);
	});
}
