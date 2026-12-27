import { SOCKET_EVENTS } from "../../../shared/socketEvents.js";
import {
	createRoom,
	joinRoom,
	leaveRoom,
	getRoom,
} from "../game/roomManager.js";

export function registerRoomHandlers(io, socket) {
	socket.on(
		SOCKET_EVENTS.ROOM_CREATE,
		({ name, visibility, maxLives, capacity, playerName }) => {
			try {
				const room = createRoom({
					name,
					visibility,
					maxLives,
					capacity,
					hostId: socket.id,
					hostName: playerName,
				});

				socket.join(room.inviteCode);
				socket.data.inviteCode = room.inviteCode;
				socket.emit(SOCKET_EVENTS.ROOM_CREATED, room);
			} catch (err) {
				socket.emit(SOCKET_EVENTS.ROOM_ERROR, { message: err.message });
			}
		},
	);

	socket.on(SOCKET_EVENTS.ROOM_JOIN, ({ inviteCode, playerName }) => {
		try {
			const room = joinRoom(inviteCode, {
				playerId: socket.id,
				playerName,
			});

			socket.join(room.inviteCode);
			socket.data.inviteCode = room.inviteCode;
			socket.emit(SOCKET_EVENTS.ROOM_JOINED, room);
			io.to(room.inviteCode).emit(SOCKET_EVENTS.ROOM_UPDATE, room);
		} catch (err) {
			socket.emit(SOCKET_EVENTS.ROOM_ERROR, { message: err.message });
		}
	});
	socket.on(SOCKET_EVENTS.ROOM_LEAVE, () => handleLeave(io, socket));
	socket.on("disconnect", () => handleLeave(io, socket));
	socket.on(SOCKET_EVENTS.VOTE_GENRE, ({ genres }) => {
		const room = getRoom(socket.data.inviteCode);
		if (!room) return;

		try {
			room.genreVote.cast(socket.id, genres);
			io.to(room.inviteCode).emit(
				SOCKET_EVENTS.VOTE_UPDATE,
				room.genreVote.tally(),
			);
		} catch (err) {
			socket.emit(SOCKET_EVENTS.ROOM_ERROR, { message: err.message });
		}
	});
}

function handleLeave(io, socket) {
	const inviteCode = socket.data.inviteCode;
	if (!inviteCode) return;

	const room = leaveRoom(inviteCode, socket.id);
	socket.leave(inviteCode);
	socket.data.inviteCode = null;

	if (room) {
		io.to(inviteCode).emit(SOCKET_EVENTS.ROOM_UPDATE, room);
	}
}
