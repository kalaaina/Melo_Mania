// Pools de morceaux par genre + construction de la playlist d'une partie à partir des votes du lobby.
// Source audio : Deezer (extraits de 30 s sans clé). Chaque genre = une liste d'artistes connus,
// ce qui garde des leurres cohérents (même style) pour le QCM.
import { fetchArtistTracks as deezerArtistTracks } from './deezer.js';
import { normalize, label, sameArtist } from './qcm.js';

export const GENRES = {
  'pop':        { label: 'Pop',               artists: ['Dua Lipa', 'Ed Sheeran', 'Ariana Grande', 'Rihanna', 'Bruno Mars', 'Taylor Swift', 'Justin Bieber', 'Billie Eilish'] },
  'rap-fr':     { label: 'Rap français',      artists: ['Jul', 'Ninho', 'SCH', 'PNL', 'Booba', 'Nekfeu', 'Damso', 'Orelsan'] },
  'rap-us':     { label: 'Rap US',            artists: ['Eminem', 'Drake', 'Kendrick Lamar', 'Travis Scott', 'Post Malone', '50 Cent', 'Kanye West', 'Nicki Minaj'] },
  'variete-fr': { label: 'Variété française', artists: ['Stromae', 'Angèle', 'Indila', 'Aya Nakamura', 'Louane', 'Soprano', 'GIMS', 'Vianney'] },
  'rock':       { label: 'Rock',              artists: ['Queen', 'Nirvana', 'AC/DC', 'Linkin Park', 'Coldplay', 'Muse', 'Red Hot Chili Peppers', 'Imagine Dragons'] },
  'annees-2000':{ label: 'Années 2000',       artists: ['Britney Spears', 'Beyoncé', 'Black Eyed Peas', 'Shakira', 'Usher', 'Avril Lavigne', 'Kelly Clarkson', 'OutKast'] },
  'electro':    { label: 'Électro',           artists: ['David Guetta', 'Daft Punk', 'Calvin Harris', 'Avicii', 'Martin Garrix', 'Kygo', 'Swedish House Mafia', 'Alesso'] },
};

const TTL_MS = 10 * 60 * 1000; // 10 min : évite de rappeler Deezer à chaque partie, sans garder des URL d'extraits expirées
const cache = new Map(); // genreId -> { tracks, expiresAt }

export function clearCache() { cache.clear(); }

function shuffle(array, rng = Math.random) {
  const a = [...array];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Exécute fn sur chaque élément, `limit` à la fois (évite de dépasser la limite de requêtes de Deezer).
async function mapLimit(items, limit, fn) {
  const out = [];
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      try { out[i] = { status: 'fulfilled', value: await fn(items[i]) }; }
      catch (reason) { out[i] = { status: 'rejected', reason }; }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

/** Récupère (et met en cache) les morceaux d'un genre. `search` est injectable pour les tests. */
export async function getGenrePool(genreId, { fetchArtistTracks = deezerArtistTracks, perArtist = 8, concurrency = 3 } = {}) {
  const genre = GENRES[genreId];
  if (!genre) throw new Error(`Genre inconnu : ${genreId}`);

  const hit = cache.get(genreId);
  if (hit && hit.expiresAt > Date.now()) return hit.tracks;

  const results = await mapLimit(genre.artists, concurrency, async (artist) => {
    const { withPreview } = await fetchArtistTracks(artist, { limit: 25 });
    // On ne garde que les morceaux principaux de l'artiste (pas les featurings d'autres artistes).
    return withPreview.filter((t) => sameArtist(t.artist, artist)).slice(0, perArtist);
  });

  const seen = new Set();
  const tracks = results
    .filter((r) => r.status === 'fulfilled')
    .flatMap((r) => r.value)
    .filter((t) => {
      const key = normalize(label(t));
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });

  if (tracks.length < 4) {
    const cause = results.find((r) => r.status === 'rejected')?.reason?.message;
    throw new Error(`Genre "${genreId}" : pas assez de morceaux avec extrait (${tracks.length})` +
      (cause ? ` — cause : ${cause}` : ' — Deezer n\'a rien renvoyé pour ces artistes'));
  }
  cache.set(genreId, { tracks, expiresAt: Date.now() + TTL_MS });
  return tracks;
}

/** Compte les votes. `votes` = tableau de genreId (un par joueur). Ignore les genres inconnus. */
export function countVotes(votes) {
  const counts = {};
  for (const v of votes) if (GENRES[v]) counts[v] = (counts[v] ?? 0) + 1;
  return counts;
}

/**
 * Construit la playlist d'une partie à partir des votes.
 * Chaque genre voté fournit une part des morceaux proportionnelle à ses votes.
 * @returns {{ tracks: Track[], pool: Track[] }} tracks = morceaux à jouer, pool = réservoir de leurres du QCM
 */
export async function buildPlaylistFromVotes(votes, { size = 20, rng = Math.random, ...opts } = {}) {
  const counts = countVotes(votes);
  const genreIds = Object.keys(counts);
  if (genreIds.length === 0) throw new Error('Aucun vote valide');

  const pools = Object.fromEntries(await Promise.all(genreIds.map(async (g) => [g, await getGenrePool(g, opts)])));
  const total = genreIds.reduce((s, g) => s + counts[g], 0);

  let tracks = [];
  const leftovers = [];
  for (const g of genreIds) {
    const mixed = shuffle(pools[g], rng);
    const quota = Math.max(1, Math.round((size * counts[g]) / total));
    tracks.push(...mixed.slice(0, quota));
    leftovers.push(...mixed.slice(quota));
  }
  // Complète si l'arrondi ou un petit genre laisse des places vides, puis coupe l'excédent.
  if (tracks.length < size) tracks.push(...shuffle(leftovers, rng).slice(0, size - tracks.length));
  tracks = shuffle(tracks, rng).slice(0, size);

  return { tracks, pool: genreIds.flatMap((g) => pools[g]) };
}
