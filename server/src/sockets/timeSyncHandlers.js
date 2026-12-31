import { SOCKET_EVENTS } from "../../../shared/socketEvents.js";

export function registerTimeSyncHandlers(io, socket) {
	socket.on(SOCKET_EVENTS.TIME_SYNC, () => {
		socket.emit(SOCKET_EVENTS.TIME_SYNC_RESPONSE, {
			serverNow: Date.now(),
		});
	});
}
