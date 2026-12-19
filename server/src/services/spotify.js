// Spotify : authentification Client Credentials + recherche de morceaux avec preview_url.
// ATTENTION : depuis nov. 2024, preview_url est souvent null pour les nouvelles applications.
// Lancer `npm run check:previews` pour le vérifier avant d'aller plus loin.

let cachedToken = null; // { value, expiresAt }

export async function getAccessToken({ clientId, clientSecret } = {}) {
  clientId ??= process.env.SPOTIFY_CLIENT_ID;
  clientSecret ??= process.env.SPOTIFY_CLIENT_SECRET;
  if (!clientId || !clientSecret) throw new Error('SPOTIFY_CLIENT_ID / SPOTIFY_CLIENT_SECRET manquants');

  if (cachedToken && Date.now() < cachedToken.expiresAt - 30_000) return cachedToken.value;

  const res = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: {
      Authorization: 'Basic ' + Buffer.from(`${clientId}:${clientSecret}`).toString('base64'),
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: 'grant_type=client_credentials',
  });
  if (!res.ok) throw new Error(`Auth Spotify refusée (${res.status}) : ${await res.text()}`);
  const data = await res.json();
  cachedToken = { value: data.access_token, expiresAt: Date.now() + data.expires_in * 1000 };
  return cachedToken.value;
}

/** Normalise un morceau Spotify vers le format commun de l'application. */
function toTrack(t) {
  return {
    id: t.id,
    title: t.name,
    artist: t.artists?.[0]?.name ?? 'Inconnu',
    previewUrl: t.preview_url,
    coverUrl: t.album?.images?.[0]?.url ?? null,
    source: 'spotify',
  };
}

/**
 * Cherche des morceaux. Renvoie { all, withPreview } pour pouvoir mesurer le taux de preview_url.
 * Exemple de query : 'genre:pop year:2000-2010'
 */
export async function searchTracks(query, { limit = 50, market = process.env.SPOTIFY_MARKET ?? 'FR', offset = 0 } = {}) {
  const token = await getAccessToken();
  const params = new URLSearchParams({ q: query, type: 'track', limit: String(limit), market, offset: String(offset) });
  const res = await fetch(`https://api.spotify.com/v1/search?${params}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error(`Recherche Spotify refusée (${res.status}) : ${await res.text()}`);
  const data = await res.json();
  const all = (data.tracks?.items ?? []).map(toTrack);
  return { all, withPreview: all.filter((t) => t.previewUrl) };
}
