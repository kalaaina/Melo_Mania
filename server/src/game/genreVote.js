// Vote des genres dans le lobby : chaque joueur vote pour UN genre (modifiable jusqu'à la clôture).
// À la clôture, deux façons de décider (à choisir avec l'équipe) :
//   - 'winner'       : le genre le plus voté devient la catégorie finale (égalité -> tirage au sort)
//   - 'proportional' : tous les genres votés sont joués, au prorata des votes
// Même convention que le moteur : { ok: true } ou { ok: false, error: 'code' }, jamais d'exception.
import { GENRES, buildPlaylistFromVotes } from '../services/playlists.js';

const fail = (error) => ({ ok: false, error });
const ok = (extra = {}) => ({ ok: true, ...extra });

export class GenreVote {
  constructor({ rng = Math.random } = {}) {
    this.rng = rng;
    this.votes = new Map(); // playerId -> genreId
    this.closed = false;
  }

  /** Un joueur vote (ou change son vote). */
  cast(playerId, genreId) {
    if (this.closed) return fail('vote_closed');
    if (!GENRES[genreId]) return fail('unknown_genre');
    this.votes.set(playerId, genreId);
    return ok({ counts: this.tally() });
  }

  /** Un joueur retire son vote, ou quitte le salon. */
  retract(playerId) {
    if (this.closed) return fail('vote_closed');
    this.votes.delete(playerId);
    return ok({ counts: this.tally() });
  }

  /** { genreId: nombreDeVotes } : à diffuser en direct dans la salle d'attente. */
  tally() {
    const counts = {};
    for (const g of this.votes.values()) counts[g] = (counts[g] ?? 0) + 1;
    return counts;
  }

  /** Liste brute des votes, au format attendu par buildPlaylistFromVotes. */
  getVotes() { return [...this.votes.values()]; }

  /** Clôture le vote (à l'appui sur « Lancer la partie ») et renvoie la décision. */
  close(mode = 'winner') {
    if (this.closed) return fail('vote_closed');
    if (!['winner', 'proportional'].includes(mode)) return fail('invalid_mode');
    const counts = this.tally();
    const voted = Object.keys(counts);
    if (voted.length === 0) return fail('no_votes');
    this.closed = true;

    if (mode === 'proportional') return ok({ mode, genres: voted, counts, tie: false });

    const max = Math.max(...Object.values(counts));
    const top = voted.filter((g) => counts[g] === max);
    const winner = top[Math.floor(this.rng() * top.length)];
    return ok({ mode, genres: [winner], counts, tie: top.length > 1, tiedGenres: top });
  }
}

/** Clôture le vote et construit la playlist de la partie en une seule étape. */
export async function closeVoteAndBuildPlaylist(vote, { mode = 'winner', size = 20, ...opts } = {}) {
  const votesBefore = vote.getVotes();
  const decision = vote.close(mode);
  if (!decision.ok) return decision;
  // En mode 'winner', seuls les votes du genre gagnant comptent ; en 'proportional', tous.
  const kept = votesBefore.filter((g) => decision.genres.includes(g));
  const { tracks, pool } = await buildPlaylistFromVotes(kept, { size, ...opts });
  return { ...decision, tracks, pool };
}
