// Candidat de morceau pour une manche : métadonnées + URL d'extrait VÉRIFIÉE comme lisible.
// Gère les extraits indisponibles : URL absente, expirée (on la renouvelle) ou qui ne répond pas
// (on passe à un autre morceau du genre).
import { getGenrePool } from './playlists.js';
import { getFreshPreview } from './deezer.js';
import { shuffle } from './qcm.js';

/** Vrai si l'URL répond avec un contenu audio. */
export async function isPlayable(url, { fetchFn = fetch, timeoutMs = 4000 } = {}) {
  if (!url) return false;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetchFn(url, { method: 'HEAD', signal: ctrl.signal });
    return res.ok && /audio|mpeg|octet-stream/i.test(res.headers.get('content-type') ?? '');
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Choisit un morceau au hasard dans le(s) genre(s) et garantit que son extrait est lisible.
 * @returns {{ track, pool, skipped: string[] }}  track = métadonnées + previewUrl vérifiée ; pool = réservoir de leurres
 * @throws si aucun extrait lisible n'est trouvé après `maxAttempts` essais
 */
export async function getPlayableCandidate(genreIds, {
  getPool = getGenrePool, check = isPlayable, refresh = getFreshPreview,
  maxAttempts = 8, rng = Math.random, exclude = new Set(),
} = {}) {
  const ids = Array.isArray(genreIds) ? genreIds : [genreIds];
  const pool = (await Promise.all(ids.map((g) => getPool(g)))).flat();
  const candidates = shuffle(pool.filter((t) => !exclude.has(t.id)), rng);
  const skipped = [];

  for (const track of candidates.slice(0, maxAttempts)) {
    if (await check(track.previewUrl)) return { track, pool, skipped };
    try { // URL expirée ? Deezer en donne une neuve pour le même morceau.
      const fresh = await refresh(track.id);
      if (fresh && await check(fresh)) return { track: { ...track, previewUrl: fresh }, pool, skipped };
    } catch { /* on passe au morceau suivant */ }
    skipped.push(track.id);
  }
  throw new Error(`Aucun extrait lisible trouvé (${skipped.length} morceau(x) essayé(s) sans succès)`);
}
