// Vote des genres dans le lobby (décision de la 2e réunion) :
//  - chaque joueur sélectionne 3 genres (modifiable jusqu'à la clôture) ;
//  - les 3 genres qui ont reçu le plus de votes sont retenus pour la partie ;
//  - en cas d'égalité à la frontière du top 3, le serveur tire au sort parmi les ex aequo.
//
// Compatible avec la version de Mickaella : mêmes noms (GenreVote, cast, retract, tally, decideTopGenres, closeVote),
// et cast() lève toujours une erreur si le choix est invalide. Ajouts : validation des genres connus,
// tirage au sort des égalités, clôture du vote, et setChoices/toggle qui renvoient { ok, error } sans exception.
import { GENRES, buildPlaylistFromVotes } from '../services/playlists.js';

export const MAX_GENRES_PER_PLAYER = 3;
export const GENRES_RETAINED = 3;

const fail = (error) => ({ ok: false, error });
const ok = (extra = {}) => ({ ok: true, ...extra });

// Messages d'erreur de cast() (en anglais, comme ceux de roomHandlers)
const ERROR_TEXT = {
  invalid_choices: 'Each player must select exactly 3 genres',
  too_many_genres: 'Each player must select exactly 3 genres',
  unknown_genre: 'Unknown genre',
  vote_closed: 'The vote is closed',
};

/** Les `topN` genres les plus votés ; tirage au sort parmi les ex aequo à la frontière. */
export function pickTopGenres(counts, rng = Math.random, topN = GENRES_RETAINED) {
  const voted = Object.keys(counts);
  const levels = [...new Set(Object.values(counts))].sort((a, b) => b - a);
  const genres = [];
  let tie = false;
  let tiedGenres = [];
  for (const level of levels) {
    const group = voted.filter((g) => counts[g] === level);
    const room = topN - genres.length;
    if (room <= 0) break;
    if (group.length <= room) { genres.push(...group); continue; }
    tie = true; tiedGenres = group;
    const pool = [...group];
    while (genres.length < topN) genres.push(pool.splice(Math.floor(rng() * pool.length), 1)[0]);
  }
  return { genres, tie, tiedGenres };
}

export class GenreVote {
  constructor({ rng = Math.random } = {}) {
    this.rng = rng;
    this.choices = new Map(); // playerId -> Set(genreId)
    this.closed = false;
  }

  /** Version utilisée par roomHandlers : exactement 3 genres connus, sinon lève une erreur. */
  cast(playerId, genres) {
    if (!Array.isArray(genres) || new Set(genres).size !== MAX_GENRES_PER_PLAYER) throw new Error(ERROR_TEXT.invalid_choices);
    const r = this.setChoices(playerId, genres);
    if (!r.ok) throw new Error(ERROR_TEXT[r.error] ?? r.error);
    return r;
  }

  /** Remplace la sélection d'un joueur (0 à 3 genres, sans doublon). Ne lève jamais d'exception. */
  setChoices(playerId, genreIds) {
    if (this.closed) return fail('vote_closed');
    if (!Array.isArray(genreIds)) return fail('invalid_choices');
    const unique = [...new Set(genreIds)];
    if (unique.some((g) => !GENRES[g])) return fail('unknown_genre');
    if (unique.length > MAX_GENRES_PER_PLAYER) return fail('too_many_genres');
    if (unique.length === 0) this.choices.delete(playerId); else this.choices.set(playerId, new Set(unique));
    return ok({ counts: this.tally(), yourChoices: unique });
  }

  /** Coche / décoche un genre (pratique pour une interface). */
  toggle(playerId, genreId) {
    if (this.closed) return fail('vote_closed');
    if (!GENRES[genreId]) return fail('unknown_genre');
    const current = new Set(this.choices.get(playerId) ?? []);
    if (current.has(genreId)) current.delete(genreId); else current.add(genreId);
    return this.setChoices(playerId, [...current]);
  }

  /** Un joueur quitte le salon : ses votes disparaissent. */
  retract(playerId) {
    if (this.closed) return fail('vote_closed');
    this.choices.delete(playerId);
    return ok({ counts: this.tally() });
  }

  /** { genreId: nombreDeVotes } : à diffuser en direct dans la salle d'attente. */
  tally() {
    const counts = {};
    for (const set of this.choices.values()) for (const g of set) counts[g] = (counts[g] ?? 0) + 1;
    return counts;
  }

  /** Clôture le vote (quand l'hôte lance la partie) et renvoie les genres retenus (3 au maximum). */
  close() {
    if (this.closed) return fail('vote_closed');
    const counts = this.tally();
    if (Object.keys(counts).length === 0) return fail('no_votes');
    this.closed = true;
    return ok({ ...pickTopGenres(counts, this.rng), counts });
  }

  /** Ce qui est envoyé aux clients quand le salon est sérialisé (évite d'exposer les Map internes). */
  toJSON() { return { counts: this.tally(), closed: this.closed }; }
}

/** Compatibilité avec l'ancienne version : le top 3 des genres d'un décompte. */
export function decideTopGenres(counts, topN = 3) {
  return pickTopGenres(counts, Math.random, topN).genres;
}

/** Compatibilité avec l'ancienne version : calcule le résultat SANS clôturer le vote. */
export function closeVote(vote) {
  const counts = vote.tally();
  return { genres: pickTopGenres(counts, vote.rng).genres, counts };
}

/** Clôture le vote et construit la playlist de la partie en une seule étape (genres retenus à parts égales). */
export async function closeVoteAndBuildPlaylist(vote, { size = 20, ...opts } = {}) {
  const decision = vote.close();
  if (!decision.ok) return decision;
  const { tracks, pool } = await buildPlaylistFromVotes(decision.genres, { size, ...opts });
  return { ...decision, tracks, pool };
}
