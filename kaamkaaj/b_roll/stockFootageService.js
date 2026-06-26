// server/services/stockFootageService.js
// Service layer for querying and downloading stock clips from Pexels and Pixabay APIs.

const PEXELS_KEY = process.env.PEXELS_API_KEY;
const PIXABAY_KEY = process.env.PIXABAY_API_KEY;

async function searchPexelsVideos(query, perPage = 6) {
  const res = await fetch(`https://api.pexels.com/videos/search?query=${encodeURIComponent(query)}&per_page=${perPage}`, {
    headers: { Authorization: PEXELS_KEY }
  });
  if (!res.ok) throw new Error(`Pexels error: ${res.status}`);
  const data = await res.json();
  return data.videos.map(v => ({
    id: `pexels_${v.id}`,
    previewImage: v.image,
    duration: v.duration,
    downloadUrl: v.video_files.find(f => f.quality === 'hd')?.link || v.video_files[0].link,
    source: 'pexels',
    width: v.width,
    height: v.height,
  }));
}

async function searchPixabayVideos(query, perPage = 6) {
  const res = await fetch(`https://pixabay.com/api/videos/?key=${PIXABAY_KEY}&q=${encodeURIComponent(query)}&per_page=${perPage}`);
  if (!res.ok) throw new Error(`Pixabay error: ${res.status}`);
  const data = await res.json();
  return data.hits.map(v => ({
    id: `pixabay_${v.id}`,
    previewImage: v.userImageURL,
    duration: v.duration,
    downloadUrl: v.videos.medium.url,
    source: 'pixabay',
    width: v.videos.medium.width,
    height: v.videos.medium.height,
  }));
}

// Search both, merge results — Pexels first (higher quality curation), Pixabay fills gaps
async function searchStockFootage(query, perPage = 6) {
  const [pexels, pixabay] = await Promise.allSettled([
    searchPexelsVideos(query, perPage),
    searchPixabayVideos(query, perPage),
  ]);
  return [
    ...(pexels.status === 'fulfilled' ? pexels.value : []),
    ...(pixabay.status === 'fulfilled' ? pixabay.value : []),
  ];
}

async function downloadStockClip(downloadUrl, outputPath) {
  const res = await fetch(downloadUrl);
  const buffer = await res.arrayBuffer();
  const fs = require('fs');
  fs.writeFileSync(outputPath, Buffer.from(buffer));
  return outputPath;
}

module.exports = {
  searchPexelsVideos,
  searchPixabayVideos,
  searchStockFootage,
  downloadStockClip
};
