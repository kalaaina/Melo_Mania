// Vérifie que Deezer renvoie bien des extraits audio de 30 s lisibles, puis génère une question QCM de démonstration.
// Usage : npm run check:previews   (internet requis, aucune clé nécessaire)
// (Spotify a été testé puis abandonné : erreur 403, abonnement Premium exigé pour le propriétaire de l'application.)
import { fetchArtistTracks } from '../src/services/deezer.js';
import { GENRES } from '../src/services/playlists.js';
import { isPlayable } from '../src/services/candidates.js';
import { generateQuestion, toPublicQuestion } from '../src/services/qcm.js';

async function main() {
  let pool = [];
  for (const [id, genre] of Object.entries(GENRES).slice(0, 3)) {
    const artist = genre.artists[0];
    try {
      const { all, withPreview } = await fetchArtistTracks(artist, { limit: 25 });
      console.log(`${genre.label} / ${artist} : ${all.length} morceaux, ${withPreview.length} avec extrait audio`);
      pool = pool.concat(withPreview);
    } catch (e) {
      console.log(`${genre.label} / ${artist} : ERREUR -> ${e.message}`);
    }
  }
  if (pool.length < 4) { console.log('\nPas assez de morceaux avec extrait audio pour générer un QCM.'); return; }
  console.log(`\nExtrait audio lisible ? ${await isPlayable(pool[0].previewUrl)}`);
  const q = generateQuestion(pool[0], pool);
  console.log('Question envoyée aux clients :', toPublicQuestion(q));
  console.log('Bonne réponse (reste côté serveur) :', q.choices[q.correctIndex]);
}

main();
