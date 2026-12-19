// Source audio : l'API Deezer fournit des extraits de 30 s sans authentification.
// Même format de sortie que spotify.js, pour pouvoir changer de source sans toucher au reste.
//
// - Deezer limite à ~50 requêtes / 5 s : il répond alors HTTP 200 avec { error: { code: 4 } }.
//   On réessaie automatiquement, et on remonte toute autre erreur clairement.
// - Les URL d'extraits (preview) EXPIRENT (paramètre hdnea=exp=...) : voir getFreshPreview().
import { sameArtist } from './qcm.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const BASE = 'https://api.deezer.com';

async function getJson(url, { retries = 3, retryDelayMs = 1500, fetchFn = fetch } = {}) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetchFn(url);
    if (!res.ok) throw new Error(`Deezer refusé (HTTP ${res.status})`);
    const data = await res.json();
    if (data.error) {
      const quota = data.error.code === 4 || /quota/i.test(data.error.message ?? '');
      if (quota && attempt < retries) { await sleep(retryDelayMs * (attempt + 1)); continue; }
      throw new Error(`Deezer : ${data.error.message ?? data.error.type ?? 'erreur inconnue'} (code ${data.error.code})`);
    }
    return data;
  }
}

function toResult(items = []) {
  const all = items.map((t) => ({
    id: String(t.id),
    title: t.title_short ?? t.title,
    artist: t.artist?.name ?? 'Inconnu',
    previewUrl: t.preview || null,
    coverUrl: t.album?.cover_big ?? null,
    source: 'deezer',
  }));
  return { all, withPreview: all.filter((t) => t.previewUrl) };
}

/** Recherche libre (utilisée par le script de validation). */
export async function searchTracks(query, { limit = 50, ...opts } = {}) {
  const params = new URLSearchParams({ q: query, limit: String(limit) });
  return toResult((await getJson(`${BASE}/search?${params}`, opts)).data);
}

/** Morceaux les plus populaires d'un artiste : 1) on trouve l'artiste, 2) on prend son top. */
export async function fetchArtistTracks(artistName, { limit = 25, ...opts } = {}) {
  const params = new URLSearchParams({ q: artistName, limit: '5' });
  const found = await getJson(`${BASE}/search/artist?${params}`, opts);
  const artist = (found.data ?? []).find((a) => sameArtist(a.name, artistName));
  if (!artist) return { all: [], withPreview: [] };
  return toResult((await getJson(`${BASE}/artist/${artist.id}/top?limit=${limit}`, opts)).data);
}

/** Nouvelle URL d'extrait pour un morceau (les anciennes expirent au bout d'un moment). */
export async function getFreshPreview(trackId, opts = {}) {
  const data = await getJson(`${BASE}/track/${trackId}`, opts);
  return data.preview || null;
}
