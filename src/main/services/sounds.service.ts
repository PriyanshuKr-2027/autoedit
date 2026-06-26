import { getCached, setCached } from './apiCache.service'

export interface SoundSearchOptions {
  maxDuration?: number
  minDuration?: number
  sort?: 'score' | 'rating_desc' | 'downloads_desc' | 'created_desc' | 'duration_asc'
  licenseCC0?: boolean    // if true: filter=license:"Creative Commons 0"
  fileType?: 'wav' | 'mp3' | 'ogg' | 'any'
  page?: number
  pageSize?: number
}

export interface SoundResult {
  id: number
  name: string
  tags: string[]
  duration: number
  avgRating: number
  username: string
  license: string
  description: string
  previewUrlHq: string     // HQ MP3 preview — no OAuth needed, play directly
  previewUrlLq: string     // LQ MP3 preview
  waveformUrl: string      // PNG waveform image
  spectralUrl: string      // PNG spectrogram image
}

const FREESOUND_BASE = 'https://freesound.org/apiv2'

// Always request these fields to avoid N+1 API calls
const FIELDS = 'id,name,tags,license,duration,avg_rating,previews,images,username,description'

export async function searchFreesound(
  query: string,
  opts: SoundSearchOptions = {},
): Promise<SoundResult[]> {
  const cacheKey = `freesound:search:${query}:${JSON.stringify(opts)}`
  const cached = await getCached<SoundResult[]>(cacheKey, 'freesound')
  if (cached) return cached

  const key = process.env.FREESOUND_API_KEY
  if (!key) throw new Error('FREESOUND_API_KEY not set')

  // Build filter string using Solr syntax
  const filterParts: string[] = []
  const minDur = opts.minDuration ?? 0.5
  const maxDur = opts.maxDuration ?? 120
  filterParts.push(`duration:[${minDur} TO ${maxDur}]`)
  filterParts.push('avg_rating:[3 TO *]')   // quality floor — only 3+ star sounds
  if (opts.licenseCC0) filterParts.push('license:"Creative Commons 0"')
  if (opts.fileType && opts.fileType !== 'any') filterParts.push(`type:${opts.fileType}`)

  const params = new URLSearchParams({
    query,
    filter: filterParts.join(' '),
    sort: opts.sort ?? 'score',
    fields: FIELDS,
    page_size: String(opts.pageSize ?? 20),
    page: String(opts.page ?? 1),
  })

  const res = await fetch(`${FREESOUND_BASE}/search/text/?${params}`, {
    headers: { Authorization: `Token ${key}` },
  })
  if (!res.ok) throw new Error(`Freesound ${res.status}: ${await res.text()}`)

  const data = await res.json()

  const results = data.results.map((s: any): SoundResult => ({
    id: s.id,
    name: s.name,
    tags: s.tags ?? [],
    duration: s.duration,
    avgRating: s.avg_rating,
    username: s.username,
    license: s.license,
    description: s.description ?? '',
    previewUrlHq: s.previews?.['preview-hq-mp3'] ?? '',
    previewUrlLq: s.previews?.['preview-lq-mp3'] ?? '',
    waveformUrl: s.images?.waveform_m ?? '',
    spectralUrl: s.images?.spectral_m ?? '',
  }))

  await setCached(cacheKey, results, 'freesound')
  return results
}

// Context-aware searches for The Director's ADD_MUSIC and ADD_SFX actions
export async function searchSfxForContext(context: string): Promise<SoundResult[]> {
  // Map common B-roll contexts to good SFX search terms
  const contextMap: Record<string, { query: string; tags?: string }> = {
    transition: { query: 'whoosh swoosh transition', tags: 'swoosh' },
    notification: { query: 'notification ding chime', tags: 'notification' },
    impact: { query: 'impact hit thud', tags: 'impact' },
    ambient_nature: { query: 'nature birds ambience outdoor', tags: 'ambient' },
    ambient_city: { query: 'city traffic urban ambience', tags: 'urban' },
    typing: { query: 'keyboard typing click', tags: 'keyboard' },
    applause: { query: 'applause crowd clapping', tags: 'applause' },
    music_happy: { query: 'upbeat happy background music loop', tags: 'music' },
    music_dramatic: { query: 'dramatic cinematic tension music', tags: 'cinematic' },
    music_chill: { query: 'chill lofi ambient background music', tags: 'lofi' },
  }

  const mapped = contextMap[context] ?? { query: context }
  return searchFreesound(mapped.query, {
    maxDuration: context.startsWith('ambient') || context.startsWith('music') ? 300 : 30,
    sort: 'rating_desc',
    licenseCC0: true,
  })
}

// Get similar sounds to a known good match (Freesound feature)
export async function getSimilarSounds(soundId: number): Promise<SoundResult[]> {
  const cacheKey = `freesound:similar:${soundId}`
  const cached = await getCached<SoundResult[]>(cacheKey, 'freesound')
  if (cached) return cached

  const key = process.env.FREESOUND_API_KEY!
  const res = await fetch(
    `${FREESOUND_BASE}/sounds/${soundId}/similar/?fields=${FIELDS}`,
    { headers: { Authorization: `Token ${key}` } }
  )
  if (!res.ok) return []
  const data = await res.json()

  const results = data.results.map((s: any): SoundResult => ({
    id: s.id,
    name: s.name,
    tags: s.tags ?? [],
    duration: s.duration,
    avgRating: s.avg_rating,
    username: s.username,
    license: s.license,
    description: s.description ?? '',
    previewUrlHq: s.previews?.['preview-hq-mp3'] ?? '',
    previewUrlLq: s.previews?.['preview-lq-mp3'] ?? '',
    waveformUrl: s.images?.waveform_m ?? '',
    spectralUrl: s.images?.spectral_m ?? '',
  }))

  await setCached(cacheKey, results, 'freesound')
  return results
}

// Download using HQ MP3 preview (no OAuth needed — fastest path for production use)
export async function downloadSoundPreview(
  sound: SoundResult,
  outputDir: string,
  onProgress: (pct: number) => void,
): Promise<string> {
  const outputPath = `${outputDir}/freesound_${sound.id}.mp3`
  try { await require('fs').promises.access(outputPath); return outputPath } catch {}

  // Preview URLs are public — no auth header needed
  const res = await fetch(sound.previewUrlHq)
  if (!res.ok) throw new Error(`Preview download failed: ${res.status}`)

  const total = Number(res.headers.get('content-length') ?? 0)
  let received = 0
  const chunks: Buffer[] = []

  for await (const chunk of res.body as any) {
    chunks.push(Buffer.from(chunk))
    received += chunk.length
    if (total) onProgress(Math.round(received / total * 100))
  }

  await require('fs').promises.writeFile(outputPath, Buffer.concat(chunks))
  onProgress(100)
  return outputPath
}
