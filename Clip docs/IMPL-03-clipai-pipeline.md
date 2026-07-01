# ClipAI — Implementation Plan 3: kaamkaaj Pipeline Integration

> Reference files: `06-real-pipeline-assessment-migration.md`, all kaamkaaj source modules
> Prerequisite: IMPL-01 (UI) and IMPL-02 (Editor Features) fully complete and verified.
> Goal: Port every kaamkaaj pipeline module into the Electron desktop app as IPC services. Replace Express routes with ipcMain handlers. Replace Bull/Redis with p-queue. Add Claude Sonnet to LLM router. Wire all AI features into the UI.
> Agent rule: One phase at a time. Each phase must run and be tested before proceeding.

---

## Phase 1 — Electron Main Process + IPC Foundation

### What gets built
The core Electron main process bootstrap that registers all IPC handlers, starts the MCP server, manages the Python sidecar, and sets up the export queue. This is the backbone everything else plugs into.

### Files to create
- `src/main/index.ts` (expand from IMPL-01 stub)
- `src/main/ipc/index.ts`
- `src/main/preload.ts` (expand from IMPL-01 stub — add all API surface)
- `src/main/services/exportQueue.service.ts`
- `src/main/services/appEnv.service.ts`

### Agent Prompt
```
Expand the ClipAI Electron main process to register all IPC handlers and infrastructure services.

appEnv.service.ts:
  Resolves runtime paths for both dev and packaged builds.

  getPythonBin(): string
    - If NODE_ENV !== 'development' AND process.resourcesPath exists:
        Windows: path.join(process.resourcesPath, 'python', 'python.exe')
        Mac/Linux: path.join(process.resourcesPath, 'python', 'python')
    - Else: check for venv at path.join(__dirname, '../../python/venv/Scripts/python.exe') (win) or .../bin/python (others). If exists return it. Else return 'python'.
  
  getScriptDir(): string
    - Packaged: path.join(process.resourcesPath, 'python', 'scripts')
    - Dev: path.join(__dirname, '../../python')
  
  getTempDir(): string → path.join(app.getPath('temp'), 'clipai')
  getModelsDir(): string → path.join(app.getPath('userData'), 'models')
  getIndexDir(): string → path.join(app.getPath('userData'), 'index')
  getProjectsDir(): string → path.join(app.getPath('documents'), 'ClipAI Projects')

  On startup: ensure all these directories exist (fs.mkdirSync recursive).

exportQueue.service.ts:
  Replace Bull/Redis entirely. Use p-queue (npm install p-queue).
  
  const queue = new PQueue({ concurrency: 1 }) // one export job at a time
  
  let mainWindow: BrowserWindow | null = null
  export function setMainWindow(win: BrowserWindow) { mainWindow = win }
  
  function broadcast(event: string, payload: object) {
    mainWindow?.webContents.send(event, payload)
  }
  
  export interface ExportJob {
    jobId: string
    type: 'export' | 'autoedit' | 'transcribe' | 'broll' | 'denoise' | 'tts'
    payload: unknown
    handler: (job: ExportJob, broadcast: (event: string, data: object) => void) => Promise<unknown>
  }
  
  export function enqueue(job: ExportJob): Promise<unknown> {
    broadcast('job:queued', { jobId: job.jobId, type: job.type })
    return queue.add(async () => {
      broadcast('job:started', { jobId: job.jobId })
      try {
        const result = await job.handler(job, broadcast)
        broadcast('job:completed', { jobId: job.jobId, result })
        return result
      } catch (err: any) {
        broadcast('job:failed', { jobId: job.jobId, error: err.message })
        throw err
      }
    })
  }
  
  export function getQueueSize(): number { return queue.size + queue.pending }

ipc/index.ts — registers ALL handlers in order:
  import and call:
  - registerProjectHandlers()      // from project.ipc.ts (IMPL-02 Phase 7)
  - registerMediaHandlers()        // from media.ipc.ts (IMPL-02 Phase 10)
  - registerExportHandlers()       // from export.ipc.ts (IMPL-02 Phase 8)
  - registerPythonBridgeHandlers() // NEW — Phase 2 below
  - registerFFmpegHandlers()       // NEW — Phase 3 below
  - registerTranscribeHandlers()   // NEW — Phase 4 below
  - registerBrollHandlers()        // NEW — Phase 5 below
  - registerSoundsHandlers()       // NEW — Phase 6 below
  - registerDirectorHandlers()     // NEW — Phase 8 below
  - registerEffectsHandlers()      // NEW — Phase 9 below
  - registerTtsHandlers()          // NEW — Phase 10 below
  - registerLlmHandlers()          // NEW — Phase 7 below

preload.ts — expose ALL IPC channels to the renderer via window.api:
  contextBridge.exposeInMainWorld('api', {
    // Project
    projectSave: (dir, timeline, manifest) => ipcRenderer.invoke('project:save', { dir, timeline, manifest }),
    projectSaveAs: (timeline, manifest) => ipcRenderer.invoke('project:saveAs', { timeline, manifest }),
    projectOpen: () => ipcRenderer.invoke('project:open'),
    projectImportMedia: (paths) => ipcRenderer.invoke('project:importMedia', paths),
    resolveMediaPath: (assetId, manifest, projectDir) => ipcRenderer.invoke('project:resolveMediaPath', { assetId, manifest, projectDir }),

    // Export
    exportStart: (params) => ipcRenderer.invoke('export:start', params),
    onExportProgress: (cb) => ipcRenderer.on('job:progress', (_e, d) => cb(d)),

    // Python / AI pipeline
    transcribeRun: (params) => ipcRenderer.invoke('transcribe:run', params),
    brollMatch: (params) => ipcRenderer.invoke('broll:match', params),
    stockSearch: (params) => ipcRenderer.invoke('stock:search', params),
    soundsSearch: (query) => ipcRenderer.invoke('sounds:search', query),
    directorGeneratePlan: (params) => ipcRenderer.invoke('director:generatePlan', params),
    directorExecutePlan: (params) => ipcRenderer.invoke('director:executePlan', params),
    directorParsePrompt: (params) => ipcRenderer.invoke('director:parsePrompt', params),
    effectsZoom: (params) => ipcRenderer.invoke('effects:zoom', params),
    effectsFaceZoom: (params) => ipcRenderer.invoke('effects:faceZoom', params),
    effectsSpeed: (params) => ipcRenderer.invoke('effects:speed', params),
    effectsDenoise: (params) => ipcRenderer.invoke('effects:denoise', params),
    ttsGenerate: (params) => ipcRenderer.invoke('tts:generate', params),
    llmDetectClips: (params) => ipcRenderer.invoke('llm:detectClips', params),

    // Search
    searchQuery: (query, mode) => ipcRenderer.invoke('search:query', { query, mode }),
    searchIndexAsset: (assetId, filePath) => ipcRenderer.invoke('search:indexAsset', { assetId, filePath }),

    // MCP / Agent chat
    agentSend: (mode, message, context) => ipcRenderer.invoke('agent:send', { mode, message, context }),
    agentExecutePlan: (plan) => ipcRenderer.invoke('agent:executePlan', plan),

    // Job queue events
    onJobQueued: (cb) => ipcRenderer.on('job:queued', (_e, d) => cb(d)),
    onJobStarted: (cb) => ipcRenderer.on('job:started', (_e, d) => cb(d)),
    onJobCompleted: (cb) => ipcRenderer.on('job:completed', (_e, d) => cb(d)),
    onJobFailed: (cb) => ipcRenderer.on('job:failed', (_e, d) => cb(d)),
    
    // Timeline sync (MCP → renderer)
    onTimelineUpdated: (cb) => ipcRenderer.on('timeline:updated', (_e, t) => cb(t)),

    // System
    getQueueSize: () => ipcRenderer.invoke('queue:size'),
    showSaveDialog: (opts) => ipcRenderer.invoke('dialog:save', opts),
    showOpenDialog: (opts) => ipcRenderer.invoke('dialog:open', opts),
  })

src/main/index.ts updates:
  import { registerIpcHandlers } from './ipc'
  import { startMcpServer } from './services/mcpServer.service'
  import { setMainWindow } from './services/exportQueue.service'
  import { ensureDirectories } from './services/appEnv.service'

  app.whenReady().then(async () => {
    await ensureDirectories()
    registerIpcHandlers()
    startMcpServer()
    createWindow()
    setMainWindow(mainWindow!)
  })

Verify: App starts without errors. window.api is available in DevTools console. queue:size returns 0. No "channel not registered" errors in console.
```

---

## Phase 2 — Python Bridge IPC

### What gets built
Port of `core_infra/pythonBridge.js` as a proper Electron service. Handles Python binary resolution, script execution, JSON stdout protocol, timeout kill, stderr logging.

### Files to create
- `src/main/services/pythonBridge.service.ts`
- `src/main/ipc/pythonBridge.ipc.ts`

### Agent Prompt
```
Port the kaamkaaj pythonBridge.js to an Electron IPC service.

The original pythonBridge.js runs Python scripts from a server/python/ directory, passes JSON args via stdin or CLI args, and parses JSON from stdout. Port this exactly — same protocol, different path resolution.

pythonBridge.service.ts:

import { spawn } from 'node:child_process'
import path from 'node:path'
import { appEnv } from './appEnv.service'

interface PythonRunOptions {
  script: string          // filename only, e.g. 'yolo_detect.py'
  args?: string[]         // CLI args
  stdinData?: string      // optional JSON string to pipe to stdin
  timeoutMs?: number      // default 120000 (2 mins)
  onProgress?: (data: string) => void  // called with each stderr line (for progress parsing)
}

export async function runPython(opts: PythonRunOptions): Promise<unknown> {
  const pythonBin = appEnv.getPythonBin()
  const scriptPath = path.join(appEnv.getScriptDir(), opts.script)
  const args = [scriptPath, ...(opts.args ?? [])]
  
  return new Promise((resolve, reject) => {
    const proc = spawn(pythonBin, args, {
      env: {
        ...process.env,
        PYTHONUNBUFFERED: '1',
        CLIPAI_MODELS_DIR: appEnv.getModelsDir(),
        CLIPAI_TEMP_DIR: appEnv.getTempDir(),
      }
    })

    // Write stdin if provided
    if (opts.stdinData) {
      proc.stdin.write(opts.stdinData)
      proc.stdin.end()
    }

    let stdout = ''
    let stderr = ''

    proc.stdout.on('data', (chunk) => { stdout += chunk.toString() })
    proc.stderr.on('data', (chunk) => {
      const line = chunk.toString()
      stderr += line
      // Parse progress lines: if line matches "PROGRESS:NN" emit to onProgress
      const progressMatch = line.match(/PROGRESS:(\d+)/)
      if (progressMatch && opts.onProgress) {
        opts.onProgress(progressMatch[1])
      }
    })

    const timeout = setTimeout(() => {
      proc.kill('SIGKILL')
      reject(new Error(`Python script ${opts.script} timed out after ${opts.timeoutMs}ms`))
    }, opts.timeoutMs ?? 120000)

    proc.on('close', (code) => {
      clearTimeout(timeout)
      if (code !== 0) {
        reject(new Error(`${opts.script} exited with code ${code}. stderr: ${stderr.slice(-500)}`))
        return
      }
      try {
        // Find the last valid JSON object in stdout (scripts may print progress lines before the result)
        const jsonMatch = stdout.match(/(\{[\s\S]*\}|\[[\s\S]*\])(?=[^{}\[\]]*$)/)
        if (!jsonMatch) throw new Error('No JSON found in output')
        resolve(JSON.parse(jsonMatch[0]))
      } catch (e) {
        reject(new Error(`Failed to parse Python output as JSON: ${stdout.slice(-200)}`))
      }
    })

    proc.on('error', (err) => {
      clearTimeout(timeout)
      reject(new Error(`Failed to spawn Python: ${err.message}. Is Python installed?`))
    })
  })
}

pythonBridge.ipc.ts:
  ipcMain.handle('python:run', async (_e, opts) => runPython(opts))
  ipcMain.handle('python:check', async () => {
    try {
      await runPython({ script: 'health_check.py', timeoutMs: 5000 })
      return { ok: true }
    } catch (e: any) {
      return { ok: false, error: e.message }
    }
  })

Create python/health_check.py:
  import json, sys
  print(json.dumps({"status": "ok", "python": sys.version}))

Update python scripts to use environment variables for paths:
  All Python scripts should read CLIPAI_MODELS_DIR and CLIPAI_TEMP_DIR from os.environ 
  instead of hardcoded relative paths. This is the only change needed to existing Python scripts.

Verify: window.api call to python:check returns { ok: true }. Run a known script (yolo_detect.py) via python:run with a test video path — confirm JSON result returns without error.
```

---

## Phase 3 — FFmpeg IPC Routes

### What gets built
Port of `core_media_and_files/ffmpegService.js` — all FFmpeg operations (trim, cut, speed, extract audio, burn captions, probe) as IPC handlers. These are the core non-AI video ops.

### Files to create
- `src/main/services/ffmpeg.service.ts`
- `src/main/ipc/ffmpeg.ipc.ts`

### Agent Prompt
```
Port kaamkaaj's ffmpegService.js to Electron IPC handlers.

ffmpeg.service.ts:
  npm install fluent-ffmpeg ffmpeg-static ffprobe-static @types/fluent-ffmpeg

  Set paths at module load:
    import ffmpeg from 'fluent-ffmpeg'
    import ffmpegPath from 'ffmpeg-static'
    import ffprobePath from 'ffprobe-static'
    ffmpeg.setFfmpegPath(ffmpegPath as string)
    ffmpeg.setFfprobePath(ffprobePath.path)

  Port each function from ffmpegService.js exactly. Keep all the existing logic including:
  - getAtempoFilter(speed): handles the 0.5-2.0 atempo limitation by chaining multiple atempo filters. Port this exactly — it correctly handles speeds outside that range.
  - formatAssPath(filePath): handles Windows drive-letter escaping (C:\\ → C\\:/) for FFmpeg filter strings. Port this exactly.
  - extractKeyframes(videoPath, outputDir): uses -vf "select=gt(scene\,0.3)" for shot detection
  - burnCaptions(videoPath, assPath, outputPath): uses the ASS subtitle filter with the Windows path fix
  - extractAudio(videoPath, outputPath): strips to AAC audio only
  - trimClip(input, output, startSec, durationSec): precise frame-accurate trim
  - probeVideo(filePath): returns { duration, fps, width, height, hasAudio, codec }
  - generateWaveformData(filePath): raw Float32 audio samples for waveform rendering
  - extractThumbnails(filePath, frameNumbers, outputDir): batch thumbnail extraction

  Add one new function not in the original:
  mergeClips(inputPaths: string[], outputPath: string, onProgress?: (pct:number)=>void): Promise<void>
    - Concatenates multiple clips using FFmpeg concat demuxer
    - Generates a temp concat list file, runs ffmpeg -f concat -safe 0 -i list.txt -c copy output.mp4

ffmpeg.ipc.ts:
  Register these IPC handles:
  
  'ffmpeg:probe'          → probeVideo(filePath)
  'ffmpeg:trim'           → trimClip(input, output, startSec, durationSec)
  'ffmpeg:extractAudio'   → extractAudio(videoPath, outputPath)
  'ffmpeg:burnCaptions'   → burnCaptions(videoPath, assPath, outputPath)
  'ffmpeg:extractKeyframes' → extractKeyframes(videoPath, outputDir)
  'ffmpeg:waveform'       → generateWaveformData(filePath)
  'ffmpeg:thumbnails'     → extractThumbnails(filePath, frameNumbers, outputDir)
  'ffmpeg:merge'          → mergeClips(inputPaths, outputPath)
  'ffmpeg:speed'          → (input, output, speed) using getAtempoFilter result

  For long-running operations (extractKeyframes, thumbnails, speed change):
    - Wrap in exportQueue.enqueue() so they don't block other jobs
    - Broadcast progress via win.webContents.send('job:progress', { jobId, percent })

Verify: Probe a video file (window.api call) — returns correct duration/fps/dimensions. Trim a clip — output file is correct duration. Burn captions on Windows — ASS path escaping works. Extract thumbnails — returns array of image paths.
```

---

## Phase 4 — Transcription Pipeline IPC

### What gets built
Port of `captions/transcriptionRouter.js` — the Whisper fallback chain (Groq API → faster-whisper Python → whisper.cpp). Returns word-level timestamps for The Director and caption generation.

### Files to create
- `src/main/services/transcription.service.ts`
- `src/main/ipc/transcribe.ipc.ts`

### Agent Prompt
```
Port kaamkaaj's transcription pipeline (transcriptionRouter.js + related scripts) to Electron IPC.

transcription.service.ts:
  Three-tier fallback chain — try each in order, use next if the previous fails or is unavailable.

  interface TranscriptWord {
    word: string
    start: number  // seconds
    end: number
    confidence?: number
  }
  interface TranscriptResult {
    words: TranscriptWord[]
    segments: Array<{ text: string; start: number; end: number }>
    language: string
    provider: 'groq' | 'faster-whisper' | 'whisper-cpp'
  }

  async function transcribeWithGroq(audioPath: string, language?: string): Promise<TranscriptResult>
    - POST to https://api.groq.com/openai/v1/audio/transcriptions
    - model: 'whisper-large-v3-turbo', response_format: 'verbose_json', timestamp_granularities: ['word']
    - Use form-data (npm install form-data node-fetch)
    - Timeout: 30 seconds
    - Requires GROQ_API_KEY env var — throw if missing

  async function transcribeWithFasterWhisper(audioPath: string, language?: string): Promise<TranscriptResult>
    - Call runPython({ script: 'faster_whisper_transcribe.py', args: [audioPath, language ?? 'auto'] })
    - The Python script should print JSON: { words: [...], segments: [...], language: string }
    - Timeout: 180 seconds (local model is slower)
    - Works offline

  async function transcribeWithWhisperCpp(audioPath: string): Promise<TranscriptResult>
    - Call runPython({ script: 'whisper_cpp_transcribe.py', args: [audioPath, path.join(appEnv.getModelsDir(), 'ggml-small-q5_1.bin')] })
    - Last resort fallback, works fully offline

  export async function transcribe(audioPath: string, language?: string): Promise<TranscriptResult>
    Try groq → fasterWhisper → whisperCpp in sequence.
    Log which provider was used.
    Throw only if all three fail.

  Before transcribing video files: extract audio first using ffmpeg.service.extractAudio() to a temp WAV.

transcribe.ipc.ts:
  ipcMain.handle('transcribe:run', async (event, { filePath, language }) => {
    const win = BrowserWindow.fromWebContents(event.sender)!
    const jobId = crypto.randomUUID()
    
    return exportQueue.enqueue({
      jobId,
      type: 'transcribe',
      payload: { filePath, language },
      handler: async (job, broadcast) => {
        broadcast('job:progress', { jobId, stage: 'Extracting audio...', percent: 10 })
        const tempAudio = path.join(appEnv.getTempDir(), `${jobId}.wav`)
        await ffmpegService.extractAudio(filePath, tempAudio)
        
        broadcast('job:progress', { jobId, stage: 'Transcribing...', percent: 30 })
        const result = await transcriptionService.transcribe(tempAudio, language)
        
        broadcast('job:progress', { jobId, stage: 'Indexing...', percent: 90 })
        // Store transcript in mediaIndex for search
        await mediaIndex.indexTranscript(assetIdFromPath(filePath), result.segments)
        
        broadcast('job:progress', { jobId, stage: 'Done', percent: 100 })
        return result
      }
    })
  })

React integration:
  In the CaptionsTab (MediaPanel), "Generate Captions" button:
  - Calls window.api.transcribeRun({ filePath: selectedAsset.path, language: 'auto' })
  - Shows progress bar (subscribe to job:progress events for this jobId)
  - On completion: stores result in agentStore.transcripts[assetId]
  - Renders caption segments as a list: "00:00:01 → 00:00:05  Hello world"
  - Each segment is clickable: seeking to that timestamp in the preview

Verify: Import a video with speech. Click "Generate Captions" in the CaptionsTab. Progress bar shows stages. Caption segments appear with timestamps. Clicking a segment seeks the preview to that time.
```

---

## Phase 5 — B-Roll Matching IPC

### What gets built
Port of `b_roll/brollService.js` — the two-tier B-roll system: local CLIP/Florence-2 semantic matching against already-imported footage first, then Pexels/Pixabay API fallback for stock footage. Includes the keyword extraction stopword filter.

### Files to create
- `src/main/services/broll.service.ts`
- `src/main/ipc/broll.ipc.ts`

### Agent Prompt
```
Port kaamkaaj's B-roll matching system (brollService.js + stockFootageService.js) to Electron IPC.

broll.service.ts:

interface BrollResult {
  source: 'local' | 'pexels' | 'pixabay'
  assetId?: string       // for local results
  previewUrl?: string    // for stock results
  downloadUrl?: string   // for stock results
  thumbnailUrl: string
  duration: number
  title: string
  matchScore: number
  matchedAt?: number     // timestamp in source video where match was found
}

async function matchLocalFootage(query: string, manifest: MediaManifest): Promise<BrollResult[]>
  Port the CLIP matching logic from brollService.js:
  1. Extract keywords from query using extractKeywords() — removes stopwords (the, a, is, at, etc. — port the stopword list from the original). Returns array of key nouns/adjectives.
  2. For each video asset in manifest: call runPython({ script: 'clip_score.py', args: [assetPath, ...keywords] })
     The Python script returns { score: number, best_timestamp: number }
  3. Also run Florence-2 tagging if available: runPython({ script: 'florence_tag.py', args: [assetPath] }) returns { tags: string[] }
     Add tag overlap score to total.
  4. Sort by combined score, return top 5 with score > 0.25 threshold.
  5. For each result: generate a thumbnail at best_timestamp using ffmpegService.extractThumbnails()

async function searchPexels(query: string, perPage = 20): Promise<BrollResult[]>
  Port from stockFootageService.js:
  - GET https://api.pexels.com/videos/search?query={query}&per_page={perPage}&min_duration=3&max_duration=30
  - Auth: Authorization: {PEXELS_API_KEY}
  - Map response to BrollResult[]
  - Extract keywords before sending query (same extractKeywords function)

async function searchPixabay(query: string, perPage = 20): Promise<BrollResult[]>
  - GET https://pixabay.com/api/videos/?key={PIXABAY_API_KEY}&q={query}&per_page={perPage}
  - Map to BrollResult[]

export async function matchBroll(query: string, manifest: MediaManifest): Promise<BrollResult[]>
  1. Run matchLocalFootage() in parallel with searchPexels() (Promise.all with timeout on stock calls)
  2. Pixabay as tertiary if Pexels fails
  3. Merge: local results first (labelled 'local'), then stock results
  4. Return combined array, max 30 results

broll.ipc.ts:
  ipcMain.handle('broll:match', async (_e, { query, manifest }) => {
    return brollService.matchBroll(query, manifest)
  })
  
  ipcMain.handle('stock:search', async (_e, { query, type }) => {
    // type: 'video' | 'sound'
    if (type === 'video') return brollService.searchPexels(query)
    return soundsService.searchFreesound(query)  // Phase 6
  })

  ipcMain.handle('broll:download', async (event, { downloadUrl, outputDir }) => {
    // Stream the stock video to a local temp file
    // Return the local path so it can be imported as an asset
    const win = BrowserWindow.fromWebContents(event.sender)!
    const filename = path.basename(new URL(downloadUrl).pathname)
    const outputPath = path.join(outputDir, filename)
    // Use node-fetch streaming download with progress
    const res = await fetch(downloadUrl)
    const total = Number(res.headers.get('content-length') ?? 0)
    let received = 0
    const fileStream = fs.createWriteStream(outputPath)
    for await (const chunk of res.body!) {
      fileStream.write(chunk)
      received += chunk.length
      win.webContents.send('job:progress', { stage: 'Downloading...', percent: Math.round(received/total*100) })
    }
    fileStream.close()
    return outputPath
  })

React integration (StockTab in MediaPanel):
  - Search input sends to window.api.stockSearch({ query, type: 'video' })
  - Also triggers window.api.brollMatch({ query, manifest }) for local results
  - Results display: local results first with a "Local" green badge, then stock with "Pexels"/"Pixabay" badge
  - Each result card: thumbnail, duration, match score bar
  - Download button on stock results: calls window.api.brollDownload() with progress, then window.api.projectImportMedia([localPath])
  - Drag from result card onto timeline: sets dragging data = { mediaRef: assetId, type: 'video' }

Verify: Search "ocean waves" in StockTab — Pexels results appear with thumbnails. Import a video with outdoor scenes, search "forest" — local result appears above stock results. Clicking a stock result downloads it and adds it to media library.
```

---

## Phase 6 — Sound Effects + Music IPC

### What gets built
Port of `music/freesoundService.js` — Freesound API search, preview, download. Librosa beat detection for music sync. Demucs vocal/instrumental separation. Audio ducking (auto-lower music under speech).

### Files to create
- `src/main/services/sounds.service.ts`
- `src/main/services/music.service.ts`
- `src/main/ipc/sounds.ipc.ts`

### Agent Prompt
```
Port kaamkaaj's sound and music services to Electron IPC.

sounds.service.ts — Freesound API:

interface SoundResult {
  id: number
  name: string
  duration: number
  previewUrl: string   // Freesound preview MP3 URL
  downloadUrl: string  // Freesound download URL
  license: string
  tags: string[]
  waveformUrl: string
}

async function searchFreesound(query: string, filters?: { maxDuration?: number; license?: string }): Promise<SoundResult[]>
  Port from freesoundService.js:
  - GET https://freesound.org/apiv2/search/text/?query={query}&token={FREESOUND_API_KEY}&fields=id,name,duration,previews,license,tags,waveform_path&filter=duration:[0.5 TO {maxDuration??60}]
  - Map response to SoundResult[]

async function downloadSound(soundId: number, outputDir: string, onProgress?: (pct: number) => void): Promise<string>
  - GET https://freesound.org/apiv2/sounds/{soundId}/download/ with OAuth2 token (or use preview URL if no token)
  - Stream to outputDir/sound_{soundId}.mp3
  - Report progress

music.service.ts — librosa beat detection + Demucs:

async function detectBeats(audioPath: string): Promise<{ bpm: number; beatTimestamps: number[] }>
  - runPython({ script: 'librosa_beats.py', args: [audioPath] })
  - Python script returns { bpm: number, beats: number[] } (timestamps in seconds)
  - Used by The Director to sync cuts to music beats

async function separateVocals(audioPath: string, outputDir: string): Promise<{ vocals: string; instrumental: string }>
  - runPython({ script: 'demucs_separate.py', args: [audioPath, outputDir], timeoutMs: 300000 })
  - Returns paths to vocals.wav and no_vocals.wav (or htdemucs output format)
  - Show progress via onProgress callback (Demucs prints PROGRESS:NN to stderr)

async function duckAudio(musicPath: string, speechPath: string, outputPath: string): Promise<void>
  - runPython({ script: 'audio_duck.py', args: [musicPath, speechPath, outputPath] })
  - Auto-lowers music volume when speech is detected using pyannote/webrtcvad

sounds.ipc.ts:
  ipcMain.handle('sounds:search', async (_e, query: string) => soundsService.searchFreesound(query))
  
  ipcMain.handle('sounds:download', async (event, { soundId, outputDir }) => {
    const win = BrowserWindow.fromWebContents(event.sender)!
    return soundsService.downloadSound(soundId, outputDir, (pct) =>
      win.webContents.send('job:progress', { stage: 'Downloading SFX...', percent: pct })
    )
  })
  
  ipcMain.handle('music:detectBeats', async (_e, { audioPath }) =>
    musicService.detectBeats(audioPath)
  )
  
  ipcMain.handle('music:separateVocals', async (event, { audioPath, outputDir }) => {
    return exportQueue.enqueue({
      jobId: crypto.randomUUID(),
      type: 'export',
      payload: { audioPath },
      handler: async (_, broadcast) => {
        broadcast('job:progress', { stage: 'Separating vocals (this takes a minute)...', percent: 10 })
        return musicService.separateVocals(audioPath, outputDir)
      }
    })
  })
  
  ipcMain.handle('music:duckAudio', async (_e, { musicPath, speechPath, outputPath }) =>
    musicService.duckAudio(musicPath, speechPath, outputPath)
  )

React integration (StockTab "Sound" sub-tab):
  - Search results show: waveform image (from SoundResult.waveformUrl), name, duration, license badge
  - Play preview button: creates an Audio() element in the renderer, loads previewUrl, plays on click
  - Stop button stops preview
  - Download button: calls window.api.soundsDownload(), then imports as audio asset
  - Drag to timeline support

Verify: Search "rain ambience" in Sound tab — Freesound results appear. Click play preview — audio plays. Download — file added to media library. Beat detection on a music file returns reasonable BPM and timestamps.
```

---

## Phase 7 — LLM Router IPC (+ Claude Sonnet integration)

### What gets built
Port of `llm_core/llmRouter.js` with Anthropic/Claude added as the primary option before Groq → Cerebras. Exposes `llm:detectClips` and the general completion endpoint over IPC.

### Files to create
- `src/main/services/llmRouter.service.ts`
- `src/main/ipc/llm.ipc.ts`

### Agent Prompt
```
Port kaamkaaj's llmRouter.js to Electron IPC and add Anthropic/Claude Sonnet 4.6 as the primary LLM option.

llmRouter.service.ts:
  Port the exact structure of llmRouter.js — the withTimeout wrapper, the provider fallback chain, the same error accumulation pattern. Make these changes:

  CHANGE 1: Add Anthropic as the first provider:

  async function anthropicComplete(systemPrompt: string, userPrompt: string, opts: LLMOptions = {}): Promise<string>
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': process.env.ANTHROPIC_API_KEY!,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: 'claude-sonnet-4-6',
        max_tokens: opts.maxTokens ?? 4096,
        system: systemPrompt,
        messages: [{ role: 'user', content: userPrompt }],
      })
    })
    if (!res.ok) throw new Error(`Anthropic ${res.status}: ${await res.text()}`)
    const data = await res.json()
    return data.content[0].text.trim()

  CHANGE 2: Provider priority order:
    1. Anthropic (Claude Sonnet 4.6) — for The Director (complex planning). Use when opts.preferReasoning=true or no preferSpeed flag.
    2. Groq (llama-3.3-70b-versatile) — for fast operations (prompt bar, simple actions). Use when opts.preferSpeed=true.
    3. Cerebras — fallback.

  export interface LLMOptions {
    maxTokens?: number
    preferSpeed?: boolean     // true → try Groq first
    preferReasoning?: boolean // true → try Claude first (default)
    jsonMode?: boolean        // if true, wrap system prompt with JSON output instructions
  }

  export async function llmComplete(systemPrompt: string, userPrompt: string, opts: LLMOptions = {}): Promise<{ text: string; provider: string }>
    Port withTimeout from original (same implementation).
    Priority order based on opts flags — see above.
    Same error accumulation: try each, collect errors, throw only if all fail.
    If opts.jsonMode: append to systemPrompt "Respond with valid JSON only. No markdown, no explanation, no backticks."

  Keep all existing llm.js functions (detectClips, etc.) — just change the underlying llmComplete call.

llm.ipc.ts:
  ipcMain.handle('llm:complete', async (_e, { systemPrompt, userPrompt, opts }) =>
    llmRouter.llmComplete(systemPrompt, userPrompt, opts)
  )
  
  ipcMain.handle('llm:detectClips', async (_e, { transcript, instruction }) => {
    // Port the detectClips function from llm.js exactly
    // Uses llmComplete with preferReasoning: true (Claude for this)
    return llmRouter.detectClips(transcript, instruction)
  })

Settings panel integration:
  Add an "AI Settings" section to app preferences (accessible from top menu → Preferences):
  - Anthropic API Key input (password field, stored in electron-store / OS keychain via keytar)
  - Groq API Key input
  - Cerebras API Key input
  - Freesound API Key input
  - Pexels API Key input
  - "Test connection" button per provider — calls window.api.llmComplete with a "say hello" prompt, shows tick or error
  - "Primary LLM" dropdown: Auto (default), Claude, Groq, Cerebras
  All keys stored encrypted via electron-store with encryptionKey derived from machine ID.

Verify: window.api.llmDetectClips with a test transcript — returns structured clip detection result. "Test connection" in settings shows green tick for working providers. Claude is used first when ANTHROPIC_API_KEY is set. Falls back to Groq when Claude is unavailable.
```

---

## Phase 8 — The Director IPC (Edit Plan Generator)

### What gets built
The most important phase. Port of `auto_edit/editPlanGenerator.js` + `editPlanContext.js` + `autoedit.js` + `aiPromptParser.js` + `actionVocabulary.js`. The Director collects all signals, calls the LLM, returns a structured edit plan, and the executor dispatches it to handlers.

### Files to create
- `src/main/services/director.service.ts`
- `src/main/services/editPlanExecutor.service.ts`
- `src/main/ipc/director.ipc.ts`

### Agent Prompt
```
Port The Director from kaamkaaj — the crown jewel of ClipAI. This is editPlanGenerator.js + editPlanContext.js + autoedit.js + aiPromptParser.js + actionVocabulary.js combined into a single Electron service.

director.service.ts:

PORT actionVocabulary.js EXACTLY:
  The EDIT_ACTIONS object with all 21 actions and their parameter schemas.
  Keep every action name, description, and parameter exactly as-is — these form the MCP tool schema too.

PORT editPlanContext.js EXACTLY as collectContext():
  async function collectContext(videoPath: string, opts: ContextOptions): Promise<EditPlanContext>
  
  Runs these signals in parallel (Promise.allSettled — don't fail if one signal fails):
  1. Whisper words: transcriptionService.transcribe(videoPath) → word timestamps
  2. Scene boundaries: ffmpegService.extractKeyframes(videoPath, tempDir) → timestamps
  3. Speaker diarization: runPython({ script: 'pyannote_diarize.py', args: [audioPath] }) → speaker segments
  4. Beat timestamps: musicService.detectBeats(audioPath) → bpm + beat times
  5. Silence ranges: runPython({ script: 'detect_silence.py', args: [audioPath] }) → [{start, end}]
  6. Emotion/sentiment: runPython({ script: 'emotion2vec_score.py', args: [audioPath] }) → [{time, emotion, score}]
  7. Florence-2 visual captions: runPython({ script: 'florence_tag.py', args: [videoPath] }) → [{time, caption, tags}]
  
  Each signal has a timeout. Partial context is fine — The Director handles missing signals gracefully.
  
  Returns EditPlanContext = {
    words: TranscriptWord[]
    scenes: number[]            // timestamps
    speakers: SpeakerSegment[]
    beats: number[]
    silences: SilenceRange[]
    emotions: EmotionScore[]
    visualCaptions: VisualCaption[]
    videoDuration: number
    videoPath: string
  }

PORT editPlanGenerator.js EXACTLY as generatePlan():
  async function generatePlan(context: EditPlanContext, instruction: string, mode: 'full'|'scoped'): Promise<EditPlan>
  
  Builds the system prompt (port the exact prompt from editPlanGenerator.js):
  - Explains the 21 EDIT_ACTIONS vocabulary
  - Provides the context signals as structured data
  - Instructs the LLM to return ONLY valid JSON with this shape:
    { actions: Array<{ action: string, params: object, rationale: string, startTime: number, endTime?: number }> }
  - Key rule from the original: "All times are in seconds. Only use actions from the vocabulary. Be conservative — propose only high-confidence edits."
  
  Calls llmRouter.llmComplete(systemPrompt, instruction, { preferReasoning: true, jsonMode: true })
  Parses the JSON response.
  Validates each action against EDIT_ACTIONS schema.
  Returns EditPlan = { actions: EditAction[], generatedAt: Date, context: EditPlanContext }

PORT aiPromptParser.js EXACTLY as parsePrompt():
  async function parsePrompt(promptText: string, context: EditPlanContext): Promise<EditAction[]>
  For simple prompt-bar commands (not full auto-edit) — parses natural language like "add captions", "remove silences", "speed up to 1.5x" into EditAction objects.
  Uses llmComplete with preferSpeed: true (Groq is fine here).

editPlanExecutor.service.ts:
  PORT the dispatch logic from autoedit.js:
  
  async function executeAction(action: EditAction, videoPath: string, manifest: MediaManifest, broadcast: BroadcastFn): Promise<void>
    Switch on action.action:
    case 'CUT': await ffmpegService.trimClip(videoPath, outputPath, action.params.start, action.params.duration); break
    case 'ADD_ZOOM': await effectsService.addZoom(videoPath, outputPath, action.params); break
    case 'ADD_BROLL': await brollService.matchBroll(action.params.description, manifest); break
    case 'ADD_CAPTION': add to timeline as text clip; break
    case 'ADD_MUSIC': await soundsService.searchFreesound(action.params.mood); break
    case 'REMOVE_SILENCE': await runPython({ script: 'remove_silence.py', args: [...] }); break
    case 'ADD_VOICEOVER': await ttsService.generate(action.params); break
    case 'DENOISE': await effectsService.denoise(videoPath, outputPath); break
    // ... all 21 actions
    
    After each action: broadcast('job:progress', { stage: action.action, actionIndex, totalActions, percent })

  async function executePlan(plan: EditPlan, videoPath: string, manifest: MediaManifest, broadcast: BroadcastFn): Promise<void>
    Execute only the actions where plan.actions[i].enabled !== false (Plan mode lets user toggle individual steps)
    for (const action of plan.actions.filter(a => a.enabled !== false)) {
      await executeAction(action, videoPath, manifest, broadcast)
    }

director.ipc.ts:
  ipcMain.handle('director:generatePlan', async (event, { videoPath, instruction, mode }) => {
    const win = BrowserWindow.fromWebContents(event.sender)!
    const jobId = crypto.randomUUID()
    return exportQueue.enqueue({
      jobId, type: 'autoedit', payload: { videoPath, instruction },
      handler: async (_, broadcast) => {
        broadcast('job:progress', { jobId, stage: 'Collecting signals...', percent: 5 })
        const context = await directorService.collectContext(videoPath, {})
        broadcast('job:progress', { jobId, stage: 'Generating plan...', percent: 60 })
        const plan = await directorService.generatePlan(context, instruction, mode ?? 'full')
        broadcast('job:progress', { jobId, stage: 'Plan ready', percent: 100 })
        return plan
      }
    })
  })

  ipcMain.handle('director:executePlan', async (event, { plan, videoPath, manifest }) => {
    const win = BrowserWindow.fromWebContents(event.sender)!
    const jobId = crypto.randomUUID()
    return exportQueue.enqueue({
      jobId, type: 'autoedit', payload: { plan },
      handler: async (_, broadcast) => {
        await editPlanExecutor.executePlan(plan, videoPath, manifest, (evt, data) => win.webContents.send(evt, data))
        return { success: true }
      }
    })
  })

  ipcMain.handle('director:parsePrompt', async (_e, { promptText, videoPath }) => {
    const context = await directorService.collectContext(videoPath, { fast: true })
    return directorService.parsePrompt(promptText, context)
  })

Agent Panel wiring (React):
  Plan mode:
  - User types instruction → calls window.api.directorGeneratePlan({ videoPath, instruction, mode: 'full' })
  - Progress messages appear in chat ("Collecting signals...", "Generating plan...")
  - Plan returned → PlanReviewCard renders with each action as a toggleable step
  - "Approve & Run" → calls window.api.directorExecutePlan({ plan, videoPath, manifest })
  - Progress of each action streams back via job:progress events

  Edit mode:
  - User types simple command → calls window.api.directorParsePrompt({ promptText, videoPath })
  - Returns EditAction[] → immediately calls directorExecutePlan
  - No review step

Verify: Import a 60-second video with speech. In Plan mode, type "Make this video more engaging with B-roll and captions". After 30-60 seconds, a plan appears with multiple actions. Toggle off "ADD_MUSIC". Approve — see each action execute with progress updates. Final video has captions and B-roll added.
```

---

## Phase 9 — Effects Pipeline IPC (Face Tracking, Auto-Zoom, Denoise)

### What gets built
Port of `face_and_noise/effects.js` — the FFmpeg-based effects pipeline. YOLO face detection, auto-zoom, speed ramping, DeepFilter noise reduction, smart reframe.

### Files to create
- `src/main/services/effects.service.ts`
- `src/main/ipc/effects.ipc.ts`

### Agent Prompt
```
Port kaamkaaj's effects pipeline (effects.js + related Python scripts) to Electron IPC.

effects.service.ts:
  Port each function from effects.js exactly. Keep all FFmpeg filter logic.

  async function addZoom(inputPath: string, outputPath: string, opts: {
    startTime: number, duration: number, scale: number, zoomType: 'in'|'out'|'punch'
  }): Promise<void>
    Port from effects.js — uses zoompan filter.
    'punch' type: quick zoom in + zoom back out in 2x speed.

  async function addFaceZoom(inputPath: string, outputPath: string, opts: {
    scale: number, padding: number, smoothing: number
  }): Promise<void>
    1. runPython({ script: 'yolo_detect.py', args: [inputPath] }) → [{ frame, bbox: [x,y,w,h] }]
    2. Smooth the bounding boxes across frames (running average, port smoothing from effects.js)
    3. Build FFmpeg crop+scale filter using the smoothed bbox path
    4. Run via fluent-ffmpeg

  async function addSmartReframe(inputPath: string, outputPath: string, targetAspect: '9:16'|'1:1'|'4:3'): Promise<void>
    runPython({ script: 'smart_reframe.py', args: [inputPath, outputPath, targetAspect] })

  async function denoiseAudio(inputPath: string, outputPath: string, strength: number = 0.8): Promise<void>
    runPython({ script: 'deepfilter_denoise.py', args: [inputPath, outputPath, String(strength)], timeoutMs: 180000 })

  async function removeSilence(inputPath: string, outputPath: string, opts: {
    silenceThresholdDb: number, minSilenceDuration: number
  }): Promise<void>
    runPython({ script: 'remove_silence.py', args: [inputPath, outputPath, String(opts.silenceThresholdDb), String(opts.minSilenceDuration)] })

  async function speedRamp(inputPath: string, outputPath: string, segments: Array<{ start: number, end: number, speed: number }>): Promise<void>
    Port from effects.js — builds a complex filter_complex with multiple setpts segments joined by concat.
    Uses getAtempoFilter for each segment's audio speed.

  async function changeTone(inputPath: string, outputPath: string, toneName: string): Promise<void>
    runPython({ script: 'change_tone.py', args: [inputPath, outputPath, toneName] })

effects.ipc.ts:
  Register each as an IPC handler, wrapping longer ops in exportQueue.enqueue():
  
  'effects:zoom'         → addZoom(...)
  'effects:faceZoom'     → addFaceZoom(...) [enqueued]
  'effects:smartReframe' → addSmartReframe(...) [enqueued]
  'effects:denoise'      → denoiseAudio(...) [enqueued]
  'effects:removeSilence'→ removeSilence(...) [enqueued]
  'effects:speedRamp'    → speedRamp(...) [enqueued]
  'effects:changeTone'   → changeTone(...) [enqueued]

React integration (Inspector AIEditTab):
  - "Auto Face Zoom" button: calls window.api.effectsFaceZoom({ videoPath, scale: 1.3, padding: 0.1, smoothing: 0.5 })
    Shows progress. On complete: adds the processed video as a new asset, replaces clip on timeline.
  - "Remove Silence" button: calls window.api.effectsRemoveSilence({ videoPath, silenceThresholdDb: -40, minSilenceDuration: 0.5 })
  - "Denoise Audio" button: calls window.api.effectsDenoise({ videoPath })
  - "Smart Reframe" dropdown: 9:16 / 1:1 / 4:3 → calls window.api.effectsSmartReframe(...)

Timeline context menu (right-click on clip) additions:
  - "Auto Face Zoom" → triggers effects:faceZoom for this clip
  - "Remove Silence" → triggers effects:removeSilence
  - "Speed Ramp..." → opens a dialog to define speed segments
  - "Reframe to 9:16" → triggers effects:smartReframe

Verify: Import a talking-head video. Right-click → "Auto Face Zoom" — after processing, the clip zooms to follow the face. "Remove Silence" produces a video with pauses cut out. "Denoise Audio" removes background hiss.
```

---

## Phase 10 — TTS + Voiceover IPC

### What gets built
Port of `voiceover_and_tts/ttsRouter.js` — ElevenLabs API for cloud TTS, Piper ONNX for local offline TTS. Voiceover recording. Dubbing / re-voice features.

### Files to create
- `src/main/services/tts.service.ts`
- `src/main/ipc/tts.ipc.ts`
- `src/renderer/components/panels/VoiceoverPanel.tsx`

### Agent Prompt
```
Port kaamkaaj's TTS and voiceover system (ttsRouter.js) to Electron IPC.

tts.service.ts:
  interface TTSResult {
    audioPath: string   // absolute path to generated WAV/MP3
    duration: number    // seconds
    provider: 'elevenlabs' | 'piper'
  }

  async function generateWithElevenLabs(text: string, voiceId: string, opts?: { stability?: number, similarityBoost?: number }): Promise<TTSResult>
    - POST https://api.elevenlabs.io/v1/text-to-speech/{voiceId}
    - Auth: xi-api-key header
    - Body: { text, model_id: 'eleven_multilingual_v2', voice_settings: { stability: 0.5, similarity_boost: 0.75, ...opts } }
    - Response: binary audio stream → write to tempDir/tts_{uuid}.mp3
    - Probe duration with ffmpeg.probeVideo()
    
  async function generateWithPiper(text: string, voiceModel: string): Promise<TTSResult>
    - runPython({ script: 'piper_tts.py', args: [text, voiceModel, outputPath], timeoutMs: 60000 })
    - voiceModel: path to a .onnx Piper voice model file in modelsDir
    - Returns path to generated WAV

  export async function generate(text: string, voice: string, opts?: object): Promise<TTSResult>
    - If ELEVENLABS_API_KEY set and voice looks like an ElevenLabs voice ID: use ElevenLabs
    - Else: use Piper (always available offline)

  async function listElevenLabsVoices(): Promise<Array<{ voiceId: string, name: string, previewUrl: string }>>
    - GET https://api.elevenlabs.io/v1/voices
    - Cache result for 5 minutes

tts.ipc.ts:
  ipcMain.handle('tts:generate', async (event, { text, voice, opts }) => {
    const win = BrowserWindow.fromWebContents(event.sender)!
    const jobId = crypto.randomUUID()
    return exportQueue.enqueue({
      jobId, type: 'export', payload: { text },
      handler: async (_, broadcast) => {
        broadcast('job:progress', { jobId, stage: 'Generating voiceover...', percent: 10 })
        const result = await ttsService.generate(text, voice, opts)
        broadcast('job:progress', { jobId, stage: 'Done', percent: 100 })
        return result
      }
    })
  })
  
  ipcMain.handle('tts:listVoices', async () => ttsService.listElevenLabsVoices())

VoiceoverPanel.tsx (new panel, accessible from Agent Panel or main toolbar):
  Sections:
  1. Text input area (large textarea, placeholder: "Type or paste the voiceover script...")
  2. Voice selector:
     - Toggle: Cloud (ElevenLabs) / Local (Piper)
     - Cloud: dropdown populated from window.api.ttsListVoices(). Each option shows voice name. Preview button plays previewUrl.
     - Local: dropdown of available .onnx files in modelsDir/piper/
  3. Generate button → calls window.api.ttsGenerate({ text, voice })
  4. Preview player: shows generated audio waveform (after generation), play button, duration.
  5. "Add to Timeline" button: imports the generated audio file as an asset, adds it to the first audio track at the current playhead.

  Speed/pitch controls:
  - Rate slider (0.5x – 2x) — applied via FFmpeg atempo after generation
  - The generated audio plays at the adjusted rate in the preview

Verify: Type "Hello world, this is a test voiceover." Select a Piper local voice. Click Generate. Audio file is created. Preview plays audio. "Add to Timeline" button places it on the audio track at the playhead.
```

---

## Phase 11 — Captions UI + Rendering (Remotion for caption styles)

### What gets built
Caption editor UI built on the transcription from Phase 4. 8 caption styles from kaamkaaj (NeonPop, HinglishFire, KaraokeGlow, etc.) rendered as React components via Remotion, then baked into the export.

### Files to create
- `src/renderer/components/panels/CaptionEditor.tsx`
- `src/renderer/components/captions/CaptionStyles.tsx`
- `src/main/services/captionRenderer.service.ts`
- `src/main/ipc/captions.ipc.ts`

### Agent Prompt
```
Implement the ClipAI caption editor and rendering pipeline. Remotion is used ONLY for caption frame rendering — not for main video compositing (that's FFmpeg).

CaptionStyles.tsx:
  Port all 8 caption styles from kaamkaaj as React components. Each is a function component taking { word: string, isActive: boolean, style: CaptionStyle }.
  
  Styles to implement (match the visual design from kaamkaaj):
  1. NeonPop: bright neon colors (cyan/magenta), glow text-shadow, bold, centered
  2. HinglishFire: gradient text (orange→red), large font, uppercase
  3. KaraokeGlow: word-by-word highlight in gold, white for inactive
  4. SubtitleClean: white text, dark semi-transparent background box, bottom of screen
  5. TikTokBold: large bold white text, black stroke, centered lower-third
  6. WhisperFade: small italic text, low opacity, elegant serif
  7. SocialPop: emoji-friendly, colorful background boxes per word
  8. MinimalistLine: thin sans-serif, animated underline on active word

CaptionEditor.tsx (in CaptionsTab):
  Shows after transcription is complete.
  
  Sections:
  1. Style picker: horizontal scrollable row of style preview cards (show each style's name + a small visual preview). Clicking selects it.
  2. Caption segments list: each segment shows timestamp + editable text (click to edit). Checkbox to enable/disable individual segments.
  3. Position control: drag the caption's Y position on a mini preview thumbnail.
  4. Font size slider.
  5. "Preview on video" toggle: overlays the selected caption style on the preview panel at the current playhead (using the CompositorCanvas from IMPL-02 Phase 4).
  6. "Bake captions" button: triggers the Remotion render + FFmpeg overlay.

captionRenderer.service.ts (main process):
  This is the ONLY place Remotion is used in ClipAI.
  
  async function renderCaptionOverlay(params: {
    words: TranscriptWord[],
    style: string,
    videoWidth: number,
    videoHeight: number,
    fps: number,
    durationFrames: number,
    outputPath: string,  // transparent WebM or PNG sequence
  }): Promise<void>
    
    Uses @remotion/renderer:
    import { renderMedia, selectComposition } from '@remotion/renderer'
    
    1. Register a Remotion composition (CaptionComposition) that renders the selected CaptionStyle component for each frame, keyed by the current frame's word (find active word at currentFrame/fps).
    2. Render to a transparent WebM (codec: vp8/vp9 with alpha) or a PNG sequence.
    3. Output: outputPath

  async function bakeCaptionsToVideo(videoPath: string, captionOverlayPath: string, outputPath: string): Promise<void>
    Uses FFmpeg to overlay the Remotion-rendered caption track on the video:
    ffmpeg -i videoPath -i captionOverlayPath -filter_complex "[0:v][1:v]overlay=0:0" -c:a copy outputPath

captions.ipc.ts:
  ipcMain.handle('captions:bake', async (event, { videoPath, words, style, videoWidth, videoHeight, fps }) => {
    return exportQueue.enqueue({
      jobId: crypto.randomUUID(), type: 'export', payload: { style },
      handler: async (_, broadcast) => {
        broadcast('job:progress', { stage: 'Rendering caption overlay...', percent: 10 })
        const overlayPath = path.join(appEnv.getTempDir(), `captions_${Date.now()}.webm`)
        const durationFrames = Math.ceil(words.at(-1)!.end * fps)
        await captionRenderer.renderCaptionOverlay({ words, style, videoWidth, videoHeight, fps, durationFrames, outputPath: overlayPath })
        
        broadcast('job:progress', { stage: 'Compositing...', percent: 80 })
        const outputPath = path.join(appEnv.getTempDir(), `with_captions_${Date.now()}.mp4`)
        await captionRenderer.bakeCaptionsToVideo(videoPath, overlayPath, outputPath)
        
        broadcast('job:progress', { stage: 'Done', percent: 100 })
        return { outputPath }
      }
    })
  })

Verify: Transcribe a video. Select "TikTokBold" caption style. Toggle "Preview on video" — captions appear word-by-word as the preview plays. Click "Bake captions" — after processing, a new asset is created with captions burned in. Download it and verify captions are correct.
```

---

## Phase 12 — Settings, API Keys, Model Manager UI

### What gets built
Full settings panel for API key management (Anthropic, Groq, ElevenLabs, Pexels, Freesound), model download manager (Whisper, CLIP, Piper voices), and a job queue monitor.

### Files to create
- `src/renderer/components/SettingsModal.tsx`
- `src/renderer/components/ModelManager.tsx`
- `src/renderer/components/JobQueueMonitor.tsx`
- `src/main/services/settings.service.ts`
- `src/main/ipc/settings.ipc.ts`

### Agent Prompt
```
Build the ClipAI settings modal, model manager, and job queue monitor.

settings.service.ts (main process):
  Use electron-store (npm install electron-store) for persistent settings.
  Store API keys in OS keychain via keytar (npm install keytar) for security.
  
  Keys to manage: ANTHROPIC_API_KEY, GROQ_API_KEY, CEREBRAS_API_KEY, ELEVENLABS_API_KEY, PEXELS_API_KEY, PIXABAY_API_KEY, FREESOUND_API_KEY
  
  getKey(name: string): Promise<string | null>  → keytar.getPassword('clipai', name)
  setKey(name: string, value: string): Promise<void> → keytar.setPassword('clipai', name, value)
  deleteKey(name: string): Promise<void>
  
  Non-sensitive settings (electron-store): primaryLLM ('auto'|'claude'|'groq'|'cerebras'), defaultExportFormat, defaultResolution, theme ('dark' — only dark for now), autoIndexOnImport: boolean.

settings.ipc.ts:
  'settings:getKey', 'settings:setKey', 'settings:deleteKey'
  'settings:get', 'settings:set' (for non-sensitive settings)
  'settings:testProvider' → runs a minimal LLM call and returns { ok: boolean, latencyMs: number }
  
  MODEL DOWNLOAD handlers:
  'models:list' → return list of model definitions with { id, name, sizeMB, downloaded: boolean, path }
  'models:download' → stream download with progress events, verify checksum
  'models:delete' → delete local model file

SettingsModal.tsx:
  Opens via Cmd/Ctrl+, or Help menu.
  Sidebar navigation: General | AI Providers | Models | About
  
  AI Providers tab:
    For each provider: label, password input (shows *** when filled), "Test" button (shows green tick or red X + latency), "Clear" button.
    Save button: calls window.api.settingsSetKey for each changed value.
    Primary LLM dropdown: Auto / Claude (Anthropic) / Groq / Cerebras. "Auto" uses the priority order from llmRouter.

  Models tab (ModelManager):
    Table of models:
    | Model | Size | Status | Action |
    | Whisper Small (q5) | 181 MB | ✅ Downloaded | Delete |
    | CLIP ViT-B/32 | 151 MB | ⬇ Downloading 45% | Cancel |
    | Piper - en_US-lessac | 63 MB | ○ Not downloaded | Download |
    
    Download button: calls window.api.modelsDownload(modelId), shows inline progress bar.
    On first launch: auto-show this tab if no models are downloaded.

  General tab:
    - Auto-index media on import (toggle)
    - Default export format
    - Default project location
    - Cache size display + "Clear cache" button (deletes tempDir contents)

JobQueueMonitor (small floating panel, toggled via toolbar button):
  Shows current queue: pending jobs as a list with type + status.
  Active job: progress bar + stage label + cancel button.
  Completed jobs: last 5, with ✅/❌ status and duration.
  Queue size badge on toolbar button when queue is non-empty.

Verify: Open settings, enter an Anthropic API key, click Test — green tick appears with latency. Navigate to Models tab — list shows which are downloaded. Download a Piper voice — progress bar fills. JobQueueMonitor shows the download job while it's running.
```

---

## Final Verification Checklist (all 12 phases complete)

### Infrastructure
- [ ] App opens without Python/FFmpeg errors
- [ ] python:check IPC returns { ok: true }
- [ ] All API keys save/load from OS keychain
- [ ] p-queue is managing jobs — no Bull/Redis anywhere

### Core Pipeline
- [ ] Transcription: Groq → faster-whisper → whisper.cpp fallback works
- [ ] B-roll: local CLIP match + Pexels fallback, results in StockTab
- [ ] Freesound search returns results, preview plays, download works
- [ ] LLM router: Claude used first, Groq/Cerebras fallback confirmed

### The Director
- [ ] Plan mode: generates a multi-step plan from a natural language instruction
- [ ] Each plan step is toggleable
- [ ] Approve & Run executes the plan with progress streaming
- [ ] Edit mode: simple commands execute directly without review

### Effects
- [ ] Auto face zoom tracks a face across a video
- [ ] Remove silence cuts out pauses
- [ ] DeepFilter denoises audio noticeably
- [ ] Smart reframe converts 16:9 to 9:16

### Captions & TTS
- [ ] Caption styles render correctly in preview
- [ ] Bake captions produces a video with burned-in captions
- [ ] TTS generates audio (Piper offline, ElevenLabs with key)
- [ ] Generated audio drops onto the timeline

### MCP Integration
- [ ] Director plan tools visible in Claude Desktop / Claude Code
- [ ] propose_edit_plan returns a plan, execute_plan runs it
- [ ] B-roll and SFX search tools work via MCP
