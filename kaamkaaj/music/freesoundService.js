const fs = require('fs');

const FREESOUND_KEY = process.env.FREESOUND_API_KEY;
const BASE_URL = 'https://freesound.org/apiv2';

async function searchSounds(query, options = {}) {
  const params = new URLSearchParams({
    query,
    filter: options.filter || 'license:"Creative Commons 0"',
    fields: 'id,name,previews,duration,tags,license,download',
    sort: options.sort || 'rating_desc',
    page_size: options.limit || 10,
    token: FREESOUND_KEY,
  });
  const res = await fetch(`${BASE_URL}/search/text/?${params}`);
  if (!res.ok) throw new Error(`Freesound error: ${res.status}`);
  const data = await res.json();
  return (data.results || []).map(s => ({
    id: s.id,
    name: s.name,
    previewUrl: s.previews ? s.previews['preview-hq-mp3'] : '',
    duration: s.duration,
    tags: s.tags,
    license: s.license,
  }));
}

async function downloadSound(soundId, outputPath) {
  // Requires OAuth2 for full-quality download; preview-hq-mp3 works without auth
  // for most use cases (128kbps mp3, sufficient for SFX layering)
  const res = await fetch(`${BASE_URL}/sounds/${soundId}/?token=${FREESOUND_KEY}`);
  const sound = await res.json();
  if (!sound.previews || !sound.previews['preview-hq-mp3']) {
    throw new Error('Freesound sound has no preview mp3 link available');
  }
  const audioRes = await fetch(sound.previews['preview-hq-mp3']);
  const buffer = await audioRes.arrayBuffer();
  fs.writeFileSync(outputPath, Buffer.from(buffer));
  return outputPath;
}

module.exports = {
  searchSounds,
  downloadSound
};
