// Test de validation de la semaine 1 : est-ce qu'on récupère bien des extraits audio de 30 s ?
// Usage : copier .env.example en .env, remplir les clés, puis `npm run check:previews`
import * as spotify from '../src/services/spotify.js';
import * as deezer from '../src/services/deezer.js';
import { generateQuestion, toPublicQuestion } from '../src/services/qcm.js';

const QUERIES = ['genre:pop year:2000-2010', 'genre:rock', 'genre:hip-hop year:2010-2020'];

async function check(name, source, queries) {
  console.log(`\n=== ${name} ===`);
  let pool = [];
  for (const q of queries) {
    try {
      const { all, withPreview } = await source.searchTracks(q);
      console.log(`"${q}" : ${all.length} morceaux, ${withPreview.length} avec extrait audio`);
      pool = pool.concat(withPreview);
    } catch (e) {
      console.log(`"${q}" : ERREUR -> ${e.message}`);
    }
  }
  return pool;
}

async function checkAudioReachable(url) {
  const res = await fetch(url, { method: 'HEAD' });
  return `${res.status} ${res.headers.get('content-type') ?? ''}`;
}

let pool = await check('Spotify', spotify, QUERIES);
if (pool.length === 0) {
  console.log('\n>>> Spotify ne renvoie aucun preview_url : à signaler à l\'équipe, on bascule sur Deezer.');
  pool = await check('Deezer (secours)', deezer, ['pop', 'rock', 'rap']);
}

if (pool.length >= 4) {
  console.log(`\nExtrait audio joignable ? ${await checkAudioReachable(pool[0].previewUrl)}`);
  const q = generateQuestion(pool[0], pool);
  console.log('Question envoyée aux clients :', toPublicQuestion(q));
  console.log('Bonne réponse (reste côté serveur) :', q.choices[q.correctIndex]);
} else {
  console.log('\nPas assez de morceaux avec extrait audio pour générer un QCM.');
}
