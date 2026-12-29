export class GenreVote {
	constructor() {
		this.votes = new Map(); // playerId -> string[] (exactly 3 genres)
	}

	cast(playerId, genres) {
		if (!Array.isArray(genres) || genres.length !== 3) {
			throw new Error("Each player must select exactly 3 genres");
		}
		this.votes.set(playerId, genres);
	}

	retract(playerId) {
		this.votes.delete(playerId);
	}

	tally() {
		const counts = {};
		for (const genres of this.votes.values()) {
			for (const genre of genres) {
				counts[genre] = (counts[genre] || 0) + 1;
			}
		}
		return counts;
	}
}

export function decideTopGenres(counts, topN = 3) {
	return Object.entries(counts)
		.sort((a, b) => b[1] - a[1])
		.slice(0, topN)
		.map(([genre]) => genre);
}

export function closeVote(vote) {
	const counts = vote.tally();
	const genres = decideTopGenres(counts, 3);
	return { genres, counts };
}
