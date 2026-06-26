import path from 'node:path'
import fs from 'node:fs/promises'
import { appEnv } from './appEnv.service'
import { runPython } from './pythonBridge.service'
import { getCached, setCached } from './apiCache.service'

// ─── Types ─────────────────────────────────────────────────────────────────

export interface BrollSearchOptions {
  orientation?: 'landscape' | 'portrait' | 'square'
  minDuration?: number
  maxDuration?: number
  minWidth?: number
  category?: string          // Pixabay category filter
  editorsChoice?: boolean    // Pixabay high-quality curated only
  page?: number
  perPage?: number
}

export interface BrollResult {
  source: 'local' | 'pexels' | 'pixabay'
  id: string
  title: string
  duration: number
  thumbnailUrl: string
  previewUrl: string         // streamable URL (no download needed for preview)
  downloadUrl: string        // best quality direct MP4 URL
  width: number
  height: number
  fps?: number
  attribution?: string       // "Video by John Doe on Pexels"
  license: 'cc0' | 'pexels-license'
  matchScore: number
  assetId?: string           // set after download + import
}

// ─── Keyword Extractor ─────────────────────────────────────────────────────

const STOPWORDS = new Set([
  'a','an','the','and','or','but','in','on','at','to','for','of','with',
  'by','from','is','was','are','were','be','been','have','has','had','do',
  'does','did','will','would','could','should','may','might','this','that',
  'these','those','i','we','you','he','she','it','they','what','which','who',
  'there','here','when','where','how','all','each','every','very','just','some'
])

export function extractKeywords(query: string): string[] {
  return query
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, ' ')
    .split(/\s+/)
    .filter(w => w.length > 2 && !STOPWORDS.has(w))
    .slice(0, 5) // max 5 keywords to keep Pixabay/Pexels queries tight
}

// ─── Pixabay Category Mapper ────────────────────────────────────────────────
// Maps common B-roll concepts to Pixabay categories for better results

const CATEGORY_HINTS: Record<string, string> = {
  nature: 'nature', forest: 'nature', ocean: 'nature', sky: 'nature',
  sunset: 'nature', rain: 'nature', mountain: 'nature', river: 'nature',
  people: 'people', person: 'people', crowd: 'people', face: 'people',
  office: 'business', meeting: 'business', laptop: 'computer',
  food: 'food', cooking: 'food', restaurant: 'food',
  city: 'buildings', building: 'buildings', street: 'transportation',
  car: 'transportation', road: 'transportation', travel: 'travel',
  sport: 'sports', exercise: 'sports', gym: 'sports',
  animal: 'animals', dog: 'animals', cat: 'animals',
  music: 'music', concert: 'music',
}

function inferPixabayCategory(keywords: string[]): string | undefined {
  for (const kw of keywords) {
    if (CATEGORY_HINTS[kw]) return CATEGORY_HINTS[kw]
  }
  return undefined
}

// ─── Pexels ─────────────────────────────────────────────────────────────────

export async function searchPexels(query: string, opts: BrollSearchOptions = {}): Promise<BrollResult[]> {
  const cacheKey = `pexels:${query}:${JSON.stringify(opts)}`
  const cached = await getCached<BrollResult[]>(cacheKey, 'pexels')
  if (cached) return cached

  const key = process.env.PEXELS_API_KEY
  if (!key) throw new Error('PEXELS_API_KEY not set')

  const params = new URLSearchParams({
    query,
    orientation: opts.orientation ?? 'landscape',
    size: 'medium',          // min 1920x1080
    per_page: String(opts.perPage ?? 30),
    page: String(opts.page ?? 1),
    ...(opts.minDuration && { min_duration: String(opts.minDuration) }),
    ...(opts.maxDuration && { max_duration: String(opts.maxDuration) }),
  })

  const res = await fetchWithTimeout(
    `https://api.pexels.com/videos/search?${params}`,
    { headers: { Authorization: key } },
    8000
  )
  if (!res.ok) throw new Error(`Pexels ${res.status}: ${await res.text()}`)

  const data = await res.json()

  const results = data.videos.map((v: any): BrollResult => {
    // Select best quality file: prefer hd (1080p) over sd, avoid uhd for speed
    const hdFile = v.video_files
      .filter((f: any) => f.file_type === 'video/mp4')
      .sort((a: any, b: any) => {
        const rank = { hd: 3, sd: 2, uhd: 1 }
        return (rank[b.quality as keyof typeof rank] ?? 0) - (rank[a.quality as keyof typeof rank] ?? 0)
      })[0]

    return {
      source: 'pexels',
      id: String(v.id),
      title: `Pexels Video ${v.id}`,
      duration: v.duration,
      thumbnailUrl: v.image,
      previewUrl: hdFile?.link ?? v.video_files[0]?.link,
      downloadUrl: hdFile?.link ?? v.video_files[0]?.link,
      width: v.width,
      height: v.height,
      fps: hdFile?.fps,
      attribution: `Video by ${v.user.name} on Pexels`,
      license: 'pexels-license',
      matchScore: 0.7,     // Pexels relevance assumed good (keyword match)
    }
  })

  await setCached(cacheKey, results, 'pexels')
  return results
}

// ─── Pixabay ─────────────────────────────────────────────────────────────────

export async function searchPixabay(query: string, opts: BrollSearchOptions = {}): Promise<BrollResult[]> {
  const cacheKey = `pixabay:${query}:${JSON.stringify(opts)}`
  const cached = await getCached<BrollResult[]>(cacheKey, 'pixabay')
  if (cached) return cached

  const key = process.env.PIXABAY_API_KEY
  if (!key) throw new Error('PIXABAY_API_KEY not set')

  const keywords = extractKeywords(query)
  const category = opts.category ?? inferPixabayCategory(keywords)

  const params = new URLSearchParams({
    key,
    q: keywords.join(' '),   // clean keywords, URL-encoded by URLSearchParams
    video_type: 'film',      // skip animations for B-roll
    order: 'popular',
    safesearch: 'true',
    min_width: String(opts.minWidth ?? 1280),
    min_height: '720',
    per_page: String(Math.min(opts.perPage ?? 40, 200)),
    page: String(opts.page ?? 1),
    ...(category && { category }),
    ...(opts.editorsChoice && { editors_choice: 'true' }),
  })

  const res = await fetchWithTimeout(
    `https://pixabay.com/api/videos/?${params}`,
    {},
    8000
  )
  if (!res.ok) throw new Error(`Pixabay ${res.status}: ${await res.text()}`)

  const data = await res.json()

  const results = data.hits.map((v: any): BrollResult => {
    // Prefer medium (720p) for speed, large (1080p) for export quality
    const medium = v.videos.medium
    const large = v.videos.large

    return {
      source: 'pixabay',
      id: String(v.id),
      title: v.tags.split(',')[0]?.trim() ?? `Video ${v.id}`,
      duration: v.duration,
      thumbnailUrl: medium.thumbnail,
      previewUrl: medium.url,              // stream directly (no auth needed)
      downloadUrl: large.url || medium.url, // use large for actual export
      width: large.width || medium.width,
      height: large.height || medium.height,
      attribution: undefined,              // CC0 — no attribution required
      license: 'cc0',
      matchScore: 0.65,
    }
  })

  await setCached(cacheKey, results, 'pixabay')
  return results
}

// ─── Local CLIP matching ─────────────────────────────────────────────────────

export async function matchLocalFootage(
  query: string,
  manifest: Record<string, { absolutePath: string; mediaType: string }>,
): Promise<BrollResult[]> {
  const videoAssets = Object.entries(manifest)
    .filter(([_, a]) => a.mediaType === 'video')

  if (!videoAssets.length) return []

  const keywords = extractKeywords(query)
  const results: BrollResult[] = []

  await Promise.allSettled(videoAssets.map(async ([assetId, asset]) => {
    try {
      const score = await runPython({
        script: 'clip_score.py',
        args: [asset.absolutePath, ...keywords],
        timeoutMs: 15000,
      }) as { score: number; best_timestamp: number }

      if (score.score > 0.25) {
        results.push({
          source: 'local',
          id: assetId,
          title: path.basename(asset.absolutePath),
          duration: 0,       // caller can look up from manifest
          thumbnailUrl: '',   // caller generates thumbnail
          previewUrl: asset.absolutePath,
          downloadUrl: asset.absolutePath,
          width: 0,
          height: 0,
          license: 'cc0',
          matchScore: score.score,
          assetId,
        })
      }
    } catch { /* skip failed assets */ }
  }))

  return results.sort((a, b) => b.matchScore - a.matchScore)
}

// ─── Unified Search (local first, then stock) ────────────────────────────────

export async function searchBroll(
  query: string,
  manifest: Record<string, any>,
  opts: BrollSearchOptions = {},
): Promise<BrollResult[]> {
  const [local, pexels, pixabay] = await Promise.allSettled([
    matchLocalFootage(query, manifest),
    searchPexels(query, opts),
    searchPixabay(query, opts),
  ])

  const localResults = local.status === 'fulfilled' ? local.value : []
  const pexelsResults = pexels.status === 'fulfilled' ? pexels.value : []
  const pixabayResults = pixabay.status === 'fulfilled' ? pixabay.value : []

  // Local results first (user's own footage is more relevant)
  // Then interleave Pexels + Pixabay (Pexels has attribution, Pixabay has CC0)
  return [
    ...localResults,
    ...pexelsResults,
    ...pixabayResults,
  ].slice(0, 60)
}

// ─── Download ────────────────────────────────────────────────────────────────

export async function downloadBrollAsset(
  result: BrollResult,
  outputDir: string,
  onProgress: (pct: number) => void,
): Promise<string> {
  const ext = result.downloadUrl.includes('.mp4') ? 'mp4' : 'mp4'
  const filename = `${result.source}_${result.id}.${ext}`
  const outputPath = path.join(outputDir, filename)

  // Check if already downloaded (cache hit)
  try { await fs.access(outputPath); return outputPath } catch {}

  const res = await fetch(result.downloadUrl)
  if (!res.ok) throw new Error(`Download failed: ${res.status}`)

  const total = Number(res.headers.get('content-length') ?? 0)
  let received = 0
  const chunks: Buffer[] = []

  for await (const chunk of res.body as any) {
    chunks.push(Buffer.from(chunk))
    received += chunk.length
    if (total > 0) onProgress(Math.round(received / total * 100))
  }

  await fs.writeFile(outputPath, Buffer.concat(chunks))
  onProgress(100)
  return outputPath
}

// ─── Utility ─────────────────────────────────────────────────────────────────

async function fetchWithTimeout(url: string, opts: RequestInit, ms: number): Promise<Response> {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), ms)
  try {
    return await fetch(url, { ...opts, signal: controller.signal })
  } finally {
    clearTimeout(timeout)
  }
}
