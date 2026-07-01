# API Research: Pexels, Pixabay, Freesound — Full Analysis + Updated Implementation

> Researched June 2026 from official docs + community wrappers.
> This file replaces the generic broll/sounds stubs in IMPL-03 Phase 5 & 6 with exact,
> production-ready API calls, parameters, response shapes, rate limits, and caching strategy.

---

## 1. Pexels API — Full Analysis

### Auth
```
Header: Authorization: YOUR_API_KEY
Base URL: https://api.pexels.com/videos/
```
No token prefix needed — raw key in the Authorization header.

### Rate Limits
- **200 requests/hour**, **20,000 requests/month** (default free tier)
- Response headers tell you current status:
  - `X-Ratelimit-Limit` — monthly cap
  - `X-Ratelimit-Remaining` — remaining this month
  - `X-Ratelimit-Reset` — Unix timestamp when monthly limit resets
- Returns **429** when exceeded. Cache aggressively.

### Video Search Endpoint
```
GET https://api.pexels.com/videos/search
```

| Parameter | Type | Values | Notes |
|---|---|---|---|
| `query` | string | required | Natural language, e.g. "ocean waves sunset" |
| `orientation` | string | `landscape` `portrait` `square` | For B-roll: always use `landscape` unless editing vertical |
| `size` | string | `large` `medium` `small` | large=min 4K, medium=min FHD, small=min HD |
| `locale` | string | `en-US` `pt-BR` etc (28 langs) | Affects search language matching |
| `page` | int | default 1 | Pagination |
| `per_page` | int | max **80**, default 15 | Always use 30-40 for B-roll search |
| `min_duration` | int | seconds | Undocumented but supported — filter short clips |
| `max_duration` | int | seconds | Good to cap at 60s for B-roll |

### Video Response Shape
```json
{
  "total_results": 8000,
  "page": 1,
  "per_page": 15,
  "videos": [
    {
      "id": 4626456,
      "width": 1080,
      "height": 1920,
      "url": "https://www.pexels.com/video/4626456/",
      "image": "https://images.pexels.com/videos/4626456/...jpg",
      "duration": 22,
      "user": { "id": 631997, "name": "John Doe", "url": "..." },
      "video_files": [
        {
          "id": 9999,
          "quality": "hd",
          "file_type": "video/mp4",
          "width": 1280,
          "height": 720,
          "fps": 25.0,
          "link": "https://player.vimeo.com/external/...mp4"
        }
      ],
      "video_pictures": [
        { "id": 1, "picture": "https://...jpg", "nr": 0 }
      ]
    }
  ],
  "next_page": "https://api.pexels.com/videos/search?page=2&..."
}
```

### Quality Selection Strategy (for ClipAI)
```ts
function selectBestVideoFile(video_files: PexelsVideoFile[], targetQuality: 'hd'|'4k' = 'hd') {
  // Priority: hd > sd > (avoid uhd unless explicitly wanted — huge file size)
  const preferred = video_files
    .filter(f => f.file_type === 'video/mp4')
    .sort((a, b) => {
      const score = (f: PexelsVideoFile) =>
        f.quality === 'hd' ? 3 : f.quality === 'sd' ? 2 : f.quality === 'uhd' ? (targetQuality === '4k' ? 4 : 1) : 0
      return score(b) - score(a)
    })
  return preferred[0] // null if empty
}
```

### Popular Videos (great for "trending B-roll" feature)
```
GET https://api.pexels.com/videos/popular
  ?min_width=1280
  &min_height=720
  &min_duration=5
  &max_duration=60
  &per_page=40
```

### Attribution Requirement
Pexels requires attribution — must show "Photos/Videos provided by Pexels" + credit the videographer when displaying results in UI. Store `video.user.name` and `video.url` and show them in the results card.

---

## 2. Pixabay API — Full Analysis

### Auth
```
Query param: key=YOUR_API_KEY
Base URL: https://pixabay.com/api/videos/
```
Key goes in the URL as a query param (not a header).

### Rate Limits
- **100 requests/60 seconds** — quite generous
- Cache responses for **24 hours** (documented requirement)
- No monthly cap mentioned — effectively unlimited with caching

### Video Search Endpoint
```
GET https://pixabay.com/api/videos/?key={KEY}&q={QUERY}
```

| Parameter | Type | Values | Default | Notes |
|---|---|---|---|---|
| `q` | string | URL-encoded, max 100 chars | — | Search term |
| `lang` | string | `en` `de` `fr` `es` etc (24 langs) | `en` | |
| `video_type` | string | `all` `film` `animation` | `all` | Use `film` for B-roll — skip animations |
| `category` | string | `nature` `people` `business` `animals` `travel` `sports` `buildings` `food` `technology` `music` + more | — | Pre-filter by category — very useful for B-roll |
| `min_width` | int | pixels | 0 | Use 1280 minimum for usable B-roll |
| `min_height` | int | pixels | 0 | Use 720 minimum |
| `editors_choice` | bool | `true`/`false` | false | High quality curated — use for top results |
| `safesearch` | bool | `true`/`false` | false | Set true always |
| `order` | string | `popular` `latest` | `popular` | |
| `page` | int | — | 1 | |
| `per_page` | int | 3–200 | 20 | Use 40-60 for B-roll |

### Category list (use for smart B-roll category matching)
`backgrounds` `fashion` `nature` `science` `education` `feelings` `health` `people` `religion` `places` `animals` `industry` `computer` `food` `sports` `transportation` `travel` `buildings` `business` `music`

### Video Response Shape
```json
{
  "total": 42,
  "totalHits": 42,
  "hits": [
    {
      "id": 125,
      "pageURL": "https://pixabay.com/videos/id-125/",
      "type": "film",
      "tags": "flowers, yellow, blossom",
      "duration": 12,
      "videos": {
        "large": {
          "url": "https://cdn.pixabay.com/video/2015/.../125_large.mp4",
          "width": 1920, "height": 1080, "size": 6615235,
          "thumbnail": "https://cdn.pixabay.com/video/2015/.../125_large.jpg"
        },
        "medium": { "url": "..._medium.mp4", "width": 1280, "height": 720, "size": 3562083, "thumbnail": "..." },
        "small":  { "url": "..._small.mp4",  "width": 640,  "height": 360, "size": 1030736, "thumbnail": "..." },
        "tiny":   { "url": "..._tiny.mp4",   "width": 480,  "height": 270, "size": 426799,  "thumbnail": "..." }
      },
      "views": 2120, "downloads": 320, "likes": 10, "comments": 1,
      "user_id": 1281706, "user": "PublicDomainFootage", "userImageURL": "..."
    }
  ]
}
```

### Download Strategy
Pixabay provides direct CDN MP4 URLs — no extra step needed. Append `?download=1` to force a download header instead of stream:
```
https://cdn.pixabay.com/video/.../125_medium.mp4?download=1
```

**Best size for B-roll**: always use `medium` (1280x720) for preview/draft; offer `large` (1920x1080) for final export quality. Skip `tiny`.

### License
CC0 — no attribution required. Best license of the three for a desktop app.

---

## 3. Freesound API v2 — Full Analysis

### Auth
Two options:
```
Option A (simplest): ?token=YOUR_API_KEY in query string
Option B (cleaner): Authorization: Token YOUR_API_KEY header
```
Use header option (B) in production. Token auth (not OAuth2) is sufficient for all read operations including text search and preview URLs. **OAuth2 is only needed for downloading originals, uploading, or bookmarking.**

### Rate Limits
- **60 requests/minute**, **2,000 requests/day** (standard)
- Returns 429 with detail field explaining which limit was hit
- More restrictive than Pixabay — cache aggressively

### Text Search Endpoint (primary)
```
GET https://freesound.org/apiv2/search/text/
```
Note: deprecated `/apiv1/search/text` was retired November 2025. Use `/apiv2/search/text/` only.

| Parameter | Type | Values | Notes |
|---|---|---|---|
| `query` | string | Natural language | e.g. "rain ambience" or "whoosh transition" |
| `filter` | string | Solr syntax (see below) | Filter by duration, license, type, tags, rating |
| `sort` | string | `score` `rating_desc` `downloads_desc` `created_desc` `duration_desc` `duration_asc` | Default: `score` (relevance). Use `rating_desc` for quality |
| `fields` | string | comma-separated field names | **Always specify** — avoids N+1 requests |
| `page` | int | default 1 | |
| `page_size` | int | default 15, max 150 | Use 20-30 for SFX search |
| `group_by_pack` | bool | 0/1 | Groups sounds from same pack |

### Critical: Always Use `fields` Parameter
Without `fields`, you get only `id` and `name`. Always request:
```
fields=id,name,tags,license,duration,avg_rating,previews,images,username,description
```

### Filter Syntax (Solr)
```
# Duration range
filter=duration:[1.0 TO 30.0]

# License filter (for commercial use, prefer CC0)
filter=license:"Creative Commons 0"

# File type
filter=type:wav
filter=type:(mp3 OR wav OR ogg)

# Tag filter
filter=tag:loop
filter=tag:(ambient -music)    # has 'ambient' but NOT 'music'

# Combined filters (space-separated = AND)
filter=duration:[1.0 TO 30.0] license:"Creative Commons 0" tag:loop

# Rating filter
filter=avg_rating:[3 TO *]     # 3+ stars only
```

### Recommended Filter for B-roll SFX
```
filter=duration:[0.5 TO 60.0] avg_rating:[3 TO *]
```

### Recommended Filter for Background Music
```
filter=duration:[30 TO 300] tag:music avg_rating:[3 TO *]
```

### Response Shape
```json
{
  "count": 4321,
  "next": "https://freesound.org/apiv2/search/text/?...&page=2",
  "previous": null,
  "results": [
    {
      "id": 388545,
      "name": "Rain on Window.wav",
      "tags": ["rain", "window", "ambient", "loop"],
      "license": "http://creativecommons.org/publicdomain/zero/1.0/",
      "duration": 12.5,
      "avg_rating": 4.3,
      "username": "SoundDesigner",
      "description": "Heavy rain falling on a window...",
      "previews": {
        "preview-hq-mp3": "https://freesound.org/data/previews/388/388545_hq.mp3",
        "preview-lq-mp3": "https://freesound.org/data/previews/388/388545_lq.mp3",
        "preview-hq-ogg": "https://freesound.org/data/previews/388/388545_hq.ogg",
        "preview-lq-ogg": "https://freesound.org/data/previews/388/388545_lq.ogg"
      },
      "images": {
        "waveform_m": "https://freesound.org/data/displays/388/388545_M.png",
        "waveform_l": "https://freesound.org/data/displays/388/388545_L.png",
        "spectral_m": "https://freesound.org/data/displays/388/388545_M_spec.jpg"
      }
    }
  ]
}
```

### Preview URLs (No OAuth Needed!)
The `previews.preview-hq-mp3` URL can be played directly in an `<audio>` element or fetched without any auth. This is the play-before-download feature. **Always use HQ MP3 preview for playback and download for ClipAI** — no OAuth needed, no redirect, direct MP3 file.

### Similar Sounds (bonus feature)
```
GET https://freesound.org/apiv2/sounds/{SOUND_ID}/similar/
  ?fields=id,name,previews,duration,license,avg_rating
  &token=YOUR_API_KEY
```
Returns sounds similar to a given sound ID. Useful for "find more like this" in the SFX panel.

---

## 4. Updated Implementation — broll.service.ts (Production Ready)

Replace the stub in IMPL-03 Phase 5 with this exact implementation:

```ts
// src/main/services/broll.service.ts

import path from 'node:path'
import fs from 'node:fs/promises'
import { appEnv } from './appEnv.service'
import { runPython } from './pythonBridge.service'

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

  return data.videos.map((v: any): BrollResult => {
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
}

// ─── Pixabay ─────────────────────────────────────────────────────────────────

export async function searchPixabay(query: string, opts: BrollSearchOptions = {}): Promise<BrollResult[]> {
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

  return data.hits.map((v: any): BrollResult => {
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
```

---

## 5. Updated Implementation — sounds.service.ts (Production Ready)

Replace the stub in IMPL-03 Phase 6 with this exact implementation:

```ts
// src/main/services/sounds.service.ts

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

  return data.results.map((s: any): SoundResult => ({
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
  const key = process.env.FREESOUND_API_KEY!
  const res = await fetch(
    `${FREESOUND_BASE}/sounds/${soundId}/similar/?fields=${FIELDS}`,
    { headers: { Authorization: `Token ${key}` } }
  )
  if (!res.ok) return []
  const data = await res.json()
  return data.results.map((s: any): SoundResult => ({
    id: s.id, name: s.name, tags: s.tags ?? [], duration: s.duration,
    avgRating: s.avg_rating, username: s.username, license: s.license,
    description: s.description ?? '',
    previewUrlHq: s.previews?.['preview-hq-mp3'] ?? '',
    previewUrlLq: s.previews?.['preview-lq-mp3'] ?? '',
    waveformUrl: s.images?.waveform_m ?? '',
    spectralUrl: s.images?.spectral_m ?? '',
  }))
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
```

---

## 6. Caching Strategy (Required for All Three APIs)

Both Pixabay (24hr documented requirement) and Pexels (monthly quota) need caching. Freesound needs it too given the 2,000/day limit.

```ts
// src/main/services/apiCache.service.ts
import path from 'node:path'
import fs from 'node:fs/promises'
import { appEnv } from './appEnv.service'

interface CacheEntry<T> {
  data: T
  expiresAt: number  // Unix ms
}

const CACHE_TTL = {
  pexels: 60 * 60 * 1000,          // 1 hour (conservative, quota is monthly)
  pixabay: 24 * 60 * 60 * 1000,    // 24 hours (required by Pixabay ToS)
  freesound: 30 * 60 * 1000,       // 30 minutes (daily quota is tighter)
}

export async function getCached<T>(key: string, ttlSource: keyof typeof CACHE_TTL): Promise<T | null> {
  const cacheFile = path.join(appEnv.getCacheDir(), `${key.replace(/[^a-z0-9]/gi, '_')}.json`)
  try {
    const raw = JSON.parse(await fs.readFile(cacheFile, 'utf-8')) as CacheEntry<T>
    if (Date.now() < raw.expiresAt) return raw.data
  } catch {}
  return null
}

export async function setCached<T>(key: string, data: T, ttlSource: keyof typeof CACHE_TTL): Promise<void> {
  const cacheFile = path.join(appEnv.getCacheDir(), `${key.replace(/[^a-z0-9]/gi, '_')}.json`)
  const entry: CacheEntry<T> = { data, expiresAt: Date.now() + CACHE_TTL[ttlSource] }
  await fs.mkdir(path.dirname(cacheFile), { recursive: true })
  await fs.writeFile(cacheFile, JSON.stringify(entry))
}

// Usage in broll.service.ts:
// const cacheKey = `pexels:${query}:${JSON.stringify(opts)}`
// const cached = await getCached<BrollResult[]>(cacheKey, 'pexels')
// if (cached) return cached
// const results = await actualFetch(...)
// await setCached(cacheKey, results, 'pexels')
// return results
```

---

## 7. Updated IPC Handler (broll.ipc.ts)

```ts
// src/main/ipc/broll.ipc.ts
import { ipcMain, BrowserWindow } from 'electron'
import { searchBroll, downloadBrollAsset, searchPexels, searchPixabay } from '../services/broll.service'
import { getCached, setCached } from '../services/apiCache.service'
import { appEnv } from '../services/appEnv.service'

export function registerBrollHandlers() {
  ipcMain.handle('broll:search', async (_e, { query, manifest, opts }) => {
    const cacheKey = `broll:${query}:${JSON.stringify(opts ?? {})}`
    const cached = await getCached(cacheKey, 'pexels')
    if (cached) return cached
    const results = await searchBroll(query, manifest, opts)
    await setCached(cacheKey, results, 'pexels')
    return results
  })

  ipcMain.handle('stock:searchVideos', async (_e, { query, source, opts }) => {
    const cacheKey = `stock:${source}:${query}:${JSON.stringify(opts ?? {})}`
    const cached = await getCached(cacheKey, source)
    if (cached) return cached
    const results = source === 'pexels'
      ? await searchPexels(query, opts)
      : await searchPixabay(query, opts)
    await setCached(cacheKey, results, source)
    return results
  })

  ipcMain.handle('broll:download', async (event, { result, outputDir }) => {
    const win = BrowserWindow.fromWebContents(event.sender)!
    const jobId = result.id
    return downloadBrollAsset(result, outputDir ?? appEnv.getTempDir(), (pct) =>
      win.webContents.send('job:progress', { jobId, stage: 'Downloading B-Roll...', percent: pct })
    )
  })
}
```

---

## 8. Updated IPC Handler (sounds.ipc.ts)

```ts
// src/main/ipc/sounds.ipc.ts
import { ipcMain, BrowserWindow } from 'electron'
import { searchFreesound, getSimilarSounds, downloadSoundPreview, searchSfxForContext } from '../services/sounds.service'
import { getCached, setCached } from '../services/apiCache.service'
import { appEnv } from '../services/appEnv.service'

export function registerSoundsHandlers() {
  ipcMain.handle('sounds:search', async (_e, { query, opts }) => {
    const cacheKey = `freesound:${query}:${JSON.stringify(opts ?? {})}`
    const cached = await getCached(cacheKey, 'freesound')
    if (cached) return cached
    const results = await searchFreesound(query, opts)
    await setCached(cacheKey, results, 'freesound')
    return results
  })

  ipcMain.handle('sounds:searchContext', async (_e, { context }) => {
    return searchSfxForContext(context)
  })

  ipcMain.handle('sounds:similar', async (_e, { soundId }) => {
    return getSimilarSounds(soundId)
  })

  ipcMain.handle('sounds:download', async (event, { sound, outputDir }) => {
    const win = BrowserWindow.fromWebContents(event.sender)!
    return downloadSoundPreview(
      sound,
      outputDir ?? appEnv.getTempDir(),
      (pct) => win.webContents.send('job:progress', {
        jobId: sound.id, stage: 'Downloading SFX...', percent: pct
      })
    )
  })
}
```

---

## 9. Director Integration (ADD_BROLL + ADD_SFX actions)

The Director's `ADD_BROLL` and `ADD_MUSIC`/`ADD_SFX` actions in `editPlanExecutor.service.ts` should use these services:

```ts
case 'ADD_BROLL': {
  // params: { description: string, atTime: number, durationSeconds: number }
  const results = await searchBroll(action.params.description, manifest, {
    maxDuration: action.params.durationSeconds + 5,
    orientation: 'landscape',
  })
  if (!results.length) throw new Error(`No B-roll found for: ${action.params.description}`)
  const best = results[0]  // highest matchScore
  const localPath = await downloadBrollAsset(best, tempDir, (pct) =>
    broadcast('job:progress', { stage: `Downloading B-roll: ${best.title}`, percent: pct })
  )
  // Add to timeline at action.params.atTime
  timelineExecutor.addClipFromFile(localPath, action.params.atTime, action.params.durationSeconds)
  break
}

case 'ADD_SFX': {
  // params: { context: string, atTime: number }
  const sounds = await searchSfxForContext(action.params.context)
  if (!sounds.length) throw new Error(`No SFX found for context: ${action.params.context}`)
  const localPath = await downloadSoundPreview(sounds[0], tempDir, () => {})
  timelineExecutor.addAudioClipFromFile(localPath, action.params.atTime)
  break
}

case 'ADD_MUSIC': {
  // params: { mood: string, durationSeconds: number }
  const results = await searchFreesound(action.params.mood, {
    minDuration: action.params.durationSeconds * 0.8,
    maxDuration: action.params.durationSeconds * 1.5,
    sort: 'rating_desc',
    licenseCC0: true,
  })
  if (!results.length) throw new Error(`No music found for: ${action.params.mood}`)
  const localPath = await downloadSoundPreview(results[0], tempDir, () => {})
  timelineExecutor.addAudioClipFromFile(localPath, 0, { volume: 0.4, fadeOutFrames: 30 })
  break
}
```

---

## 10. Quick Reference — API Comparison

| | Pexels | Pixabay | Freesound |
|---|---|---|---|
| Content | Videos + Photos | Videos + Images | Sound effects + Music |
| Auth method | Header: Authorization | Query: key= | Header: Authorization Token |
| Rate limit | 200/hr, 20K/month | 100/60sec, cache 24hr | 60/min, 2K/day |
| License | Pexels License (attribution req.) | CC0 (no attribution) | Mixed (filter for CC0) |
| Best for | High-quality curated B-roll | Volume + no attribution | SFX + ambient music |
| Free? | Yes | Yes | Yes (preview), OAuth for download |
| Max per page | 80 | 200 | 150 |
| Key filter param | orientation, size, duration | video_type, category, editors_choice | filter (Solr), sort |
| Preview/stream | link in video_files | CDN URL direct | previews.preview-hq-mp3 |
