import { GenreVote } from "./genreVote.js";
const rooms = new Map();

function generateInviteCode() {
	let code;
	do {
		const digits = Math.floor(1000 + Math.random() * 9000);
		code = `MLM-${digits}`;
	} while (rooms.has(code));
	return code;
}

export function createRoom({
	name,
	visibility,
	maxLives,
	capacity,
	hostId,
	hostName,
}) {
	const inviteCode = generateInviteCode();

	const room = {
		inviteCode,
		name: name || `Room by ${hostName}`,
		visibility: visibility === "public" ? "public" : "private",
		maxLives,
		capacity: Math.min(Math.max(capacity, 2), 20),
		hostId,
		players: [{ id: hostId, name: hostName }],
		status: "lobby",
		genreVote: new GenreVote(),
	};

	rooms.set(inviteCode, room);
	return room;
}

export function joinRoom(inviteCode, { playerId, playerName }) {
	const room = rooms.get(inviteCode);
	if (!room) throw new Error("Room not found");
	if (room.status !== "lobby") throw new Error("Game already started");
	if (room.players.length >= room.capacity) throw new Error("Room is full");

	room.players.push({ id: playerId, name: playerName });
	return room;
}

export function leaveRoom(inviteCode, playerId) {
	const room = rooms.get(inviteCode);
	if (!room) return null;

	room.players = room.players.filter((p) => p.id !== playerId);
	room.genreVote.retract(playerId);
	
	if (room.players.length === 0) {
		rooms.delete(inviteCode);
		return null;
	}

	if (room.hostId === playerId) {
		room.hostId = room.players[0].id;
	}

	return room;
}

export function getRoom(inviteCode) {
	return rooms.get(inviteCode);
}

export function listPublicRooms() {
	return [...rooms.values()].filter(
		(r) => r.visibility === "public" && r.status === "lobby",
	);
}
