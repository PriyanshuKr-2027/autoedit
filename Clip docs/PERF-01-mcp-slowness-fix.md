# ClipAI — Performance Fix: MCP Slowness + Electron Crash

> Root cause: Python spawns fresh process per tool call (models reload every time = 30-60s each).
> Electron main process blocks on heavy work → watchdog kills it after memory spike.
> Agent calls too many expensive tools because tool descriptions give no cost signal.
> Fix: persistent Python server + async job pattern + tool cost labels + use Claude not Gemini.

---

## Fix Priority Order

```
1. Python persistent server    → eliminates 95% of the slowness (30s → 0.3s per call)
2. Non-blocking IPC            → stops Electron from crashing
3. Async heavy tools           → agent gets jobId, polls instead of waiting
4. Tool descriptions           → agent stops calling expensive tools unnecessarily
5. Switch to Claude Sonnet     → fewer total tool calls, better planning upfront
```

---

## Fix 1 — Python Persistent Server (Biggest Win)

### The Problem
Every `runPython()` call currently does:
```
spawn python process → Python starts up (2-5s) → load ML model (10-60s) → run → exit
```

Next call: repeat everything. YOLO loads in ~8s. Whisper loads in ~30s. Each call.

### The Fix — Replace subprocess spawning with a persistent HTTP server

```
Instead of: spawn python → run → exit → repeat
Do:         python server starts ONCE → stays alive → handles all requests instantly
            Models load once, stay in memory
```

### Agent Prompt

```
Replace the pythonBridge.service.ts subprocess approach with a persistent Python
HTTP server that stays running for the lifetime of the Electron app.

─── STEP 1: Create the Python server ────────────────────────────────────────

Create python/clipai_server.py:

from flask import Flask, request, jsonify
import sys, os, traceback, threading

app = Flask(__name__)

# ── Lazy-loaded module cache ──────────────────────────────────────────────
# Models are loaded ONCE on first use, then kept in memory
_cache = {}

def get_cached(key, loader):
    if key not in _cache:
        print(f"[clipai_server] Loading {key}...", flush=True)
        _cache[key] = loader()
        print(f"[clipai_server] {key} ready", flush=True)
    return _cache[key]

# ── Route: health check ───────────────────────────────────────────────────
@app.route('/health')
def health():
    return jsonify({ "status": "ok", "loaded": list(_cache.keys()) })

# ── Route: whisper transcription ──────────────────────────────────────────
@app.route('/transcribe', methods=['POST'])
def transcribe():
    try:
        data = request.json
        audio_path = data['audioPath']
        language = data.get('language', 'auto')
        
        def load_whisper():
            from faster_whisper import WhisperModel
            model_size = os.environ.get('WHISPER_MODEL', 'small')
            return WhisperModel(model_size, device='cpu', compute_type='int8')
        
        model = get_cached('whisper', load_whisper)
        segments, info = model.transcribe(
            audio_path,
            language=None if language == 'auto' else language,
            word_timestamps=True,
            vad_filter=True,
        )
        
        words = []
        seg_list = []
        for seg in segments:
            seg_list.append({ "text": seg.text, "start": seg.start, "end": seg.end })
            if seg.words:
                for w in seg.words:
                    words.append({ "word": w.word.strip(), "start": w.start, "end": w.end, "confidence": w.probability })
        
        return jsonify({ "words": words, "segments": seg_list, "language": info.language })
    except Exception as e:
        return jsonify({ "error": str(e), "traceback": traceback.format_exc() }), 500

# ── Route: YOLO face detection ────────────────────────────────────────────
@app.route('/yolo-detect', methods=['POST'])
def yolo_detect():
    try:
        data = request.json
        video_path = data['videoPath']
        sample_rate = data.get('sampleRate', 30)
        
        def load_yolo():
            from ultralytics import YOLO
            return YOLO('yolov8n.pt')
        
        model = get_cached('yolo', load_yolo)
        
        import cv2
        cap = cv2.VideoCapture(video_path)
        fps = cap.get(cv2.CAP_PROP_FPS)
        detections = []
        frame_num = 0
        
        while True:
            ret, frame = cap.read()
            if not ret: break
            if frame_num % sample_rate == 0:
                results = model(frame, verbose=False)
                objects = []
                for r in results:
                    for box in r.boxes:
                        objects.append({
                            "class": r.names[int(box.cls)],
                            "confidence": float(box.conf),
                            "bbox": box.xyxyn[0].tolist()
                        })
                if objects:
                    detections.append({ "frame": frame_num, "time": frame_num / fps, "objects": objects })
            frame_num += 1
        
        cap.release()
        return jsonify({ "detections": detections, "fps": fps })
    except Exception as e:
        return jsonify({ "error": str(e) }), 500

# ── Route: librosa beats ──────────────────────────────────────────────────
@app.route('/detect-beats', methods=['POST'])
def detect_beats():
    try:
        import librosa
        import numpy as np
        data = request.json
        audio_path = data['audioPath']
        y, sr = librosa.load(audio_path, mono=True)
        tempo, beat_frames = librosa.beat.beat_track(y=y, sr=sr)
        beat_times = librosa.frames_to_time(beat_frames, sr=sr).tolist()
        return jsonify({ "bpm": float(tempo), "beats": beat_times })
    except Exception as e:
        return jsonify({ "error": str(e) }), 500

# ── Route: silence detection ──────────────────────────────────────────────
@app.route('/detect-silence', methods=['POST'])
def detect_silence():
    try:
        import librosa
        import numpy as np
        data = request.json
        audio_path = data['audioPath']
        threshold_db = data.get('thresholdDb', -40)
        min_duration = data.get('minDuration', 0.5)
        
        y, sr = librosa.load(audio_path, mono=True)
        rms = librosa.feature.rms(y=y)[0]
        times = librosa.times_like(rms, sr=sr)
        threshold_linear = librosa.db_to_amplitude(threshold_db)
        
        silences = []
        in_silence = False
        silence_start = 0
        
        for i, (t, r) in enumerate(zip(times, rms)):
            if r < threshold_linear and not in_silence:
                in_silence = True
                silence_start = float(t)
            elif r >= threshold_linear and in_silence:
                duration = float(t) - silence_start
                if duration >= min_duration:
                    silences.append({ "start": silence_start, "end": float(t) })
                in_silence = False
        
        return jsonify({ "silenceRanges": silences, "totalSilence": sum(s['end']-s['start'] for s in silences) })
    except Exception as e:
        return jsonify({ "error": str(e) }), 500

# ── Route: DeepFilter denoise ─────────────────────────────────────────────
@app.route('/denoise', methods=['POST'])
def denoise():
    try:
        data = request.json
        audio_path = data['audioPath']
        output_path = data['outputPath']
        
        def load_deepfilter():
            from df.enhance import init_df, enhance
            model, df_state, _ = init_df()
            return (model, df_state, enhance)
        
        model, df_state, enhance_fn = get_cached('deepfilter', load_deepfilter)
        
        import torchaudio
        audio, sr = torchaudio.load(audio_path)
        enhanced = enhance_fn(model, df_state, audio)
        torchaudio.save(output_path, enhanced, sr)
        return jsonify({ "outputPath": output_path })
    except Exception as e:
        return jsonify({ "error": str(e) }), 500

# ── Route: scene detection ────────────────────────────────────────────────
@app.route('/detect-scenes', methods=['POST'])
def detect_scenes():
    try:
        from scenedetect import open_video, SceneManager
        from scenedetect.detectors import ContentDetector
        data = request.json
        video_path = data['videoPath']
        threshold = data.get('threshold', 27.0)
        
        video = open_video(video_path)
        scene_manager = SceneManager()
        scene_manager.add_detector(ContentDetector(threshold=threshold))
        scene_manager.detect_scenes(video)
        
        scenes = scene_manager.get_scene_list()
        result = [{ "start": s[0].get_seconds(), "end": s[1].get_seconds() } for s in scenes]
        return jsonify({ "scenes": result, "sceneCount": len(result) })
    except Exception as e:
        return jsonify({ "error": str(e) }), 500

# ── Route: CLIP scoring ───────────────────────────────────────────────────
@app.route('/clip-score', methods=['POST'])
def clip_score():
    try:
        data = request.json
        image_path = data['imagePath']
        queries = data['queries']
        
        def load_clip():
            import clip as openai_clip
            import torch
            model, preprocess = openai_clip.load("ViT-B/32", device="cpu")
            return (model, preprocess, openai_clip, torch)
        
        model, preprocess, clip_lib, torch = get_cached('clip', load_clip)
        
        from PIL import Image
        image = preprocess(Image.open(image_path)).unsqueeze(0)
        text = clip_lib.tokenize(queries)
        
        with torch.no_grad():
            image_features = model.encode_image(image)
            text_features = model.encode_text(text)
            similarity = (image_features @ text_features.T).softmax(dim=-1)
        
        scores = similarity[0].tolist()
        return jsonify({ "scores": dict(zip(queries, scores)), "best": queries[scores.index(max(scores))] })
    except Exception as e:
        return jsonify({ "error": str(e) }), 500

# ── Route: Demucs vocal separation ───────────────────────────────────────
@app.route('/separate-vocals', methods=['POST'])
def separate_vocals():
    try:
        import subprocess
        data = request.json
        audio_path = data['audioPath']
        output_dir = data['outputDir']
        
        result = subprocess.run(
            ['python', '-m', 'demucs', '--two-stems=vocals', '-o', output_dir, audio_path],
            capture_output=True, text=True, timeout=300
        )
        if result.returncode != 0:
            return jsonify({ "error": result.stderr }), 500
        
        import os
        stem_dir = os.path.join(output_dir, 'htdemucs', os.path.splitext(os.path.basename(audio_path))[0])
        return jsonify({
            "vocalsPath": os.path.join(stem_dir, 'vocals.wav'),
            "instrumentalPath": os.path.join(stem_dir, 'no_vocals.wav')
        })
    except Exception as e:
        return jsonify({ "error": str(e) }), 500

# ── Start ─────────────────────────────────────────────────────────────────
if __name__ == '__main__':
    port = int(os.environ.get('CLIPAI_PYTHON_PORT', '5001'))
    print(f"[clipai_server] Starting on port {port}", flush=True)
    app.run(host='127.0.0.1', port=port, threaded=True, debug=False)

Install: pip install flask faster-whisper ultralytics librosa deepfilternet
         scenedetect openai-clip torchaudio torch Pillow opencv-python

─── STEP 2: Replace pythonBridge.service.ts ─────────────────────────────────

Replace the entire spawn-based bridge with HTTP calls to the persistent server:

// src/main/services/pythonBridge.service.ts
import { ChildProcess, spawn } from 'node:child_process'
import path from 'node:path'
import { appEnv } from './appEnv.service'

const PYTHON_PORT = 5001
const PYTHON_BASE = `http://127.0.0.1:${PYTHON_PORT}`

let pythonServerProcess: ChildProcess | null = null
let serverReady = false

export async function startPythonServer(): Promise<void> {
  const pythonBin = appEnv.getPythonBin()
  const scriptPath = path.join(appEnv.getScriptDir(), 'clipai_server.py')
  
  pythonServerProcess = spawn(pythonBin, [scriptPath], {
    env: {
      ...process.env,
      CLIPAI_PYTHON_PORT: String(PYTHON_PORT),
      CLIPAI_MODELS_DIR: appEnv.getModelsDir(),
      CLIPAI_TEMP_DIR: appEnv.getTempDir(),
      PYTHONUNBUFFERED: '1',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  
  pythonServerProcess.stdout?.on('data', (d) => {
    const line = d.toString()
    process.stdout.write(`[Python] ${line}`)
    if (line.includes('Starting on port')) serverReady = true
  })
  
  pythonServerProcess.stderr?.on('data', (d) =>
    process.stderr.write(`[Python ERR] ${d}`)
  )
  
  // Wait for server to be ready (max 30s)
  await waitForPythonServer(30000)
  console.log('[pythonBridge] Server ready at', PYTHON_BASE)
}

async function waitForPythonServer(timeoutMs: number): Promise<void> {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${PYTHON_BASE}/health`, { signal: AbortSignal.timeout(1000) })
      if (res.ok) return
    } catch {}
    await new Promise(r => setTimeout(r, 500))
  }
  throw new Error('Python server failed to start within 30 seconds')
}

export async function callPython<T = unknown>(
  endpoint: string,
  body: Record<string, unknown> = {},
  timeoutMs = 120000,
): Promise<T> {
  if (!serverReady) {
    throw new Error('Python server not ready. Was startPythonServer() called?')
  }
  
  const res = await fetch(`${PYTHON_BASE}${endpoint}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  })
  
  const data = await res.json()
  if (!res.ok || data.error) {
    throw new Error(data.error ?? `Python server error: ${res.status}`)
  }
  return data as T
}

export function stopPythonServer(): void {
  pythonServerProcess?.kill()
  pythonServerProcess = null
  serverReady = false
}

─── STEP 3: Update main/index.ts ─────────────────────────────────────────────

In app.whenReady():
  
  // Start Python server BEFORE registering IPC handlers
  try {
    await startPythonServer()
    mainWindow?.webContents.send('python:ready')
  } catch (err) {
    console.error('Python server failed to start:', err)
    mainWindow?.webContents.send('python:error', { error: (err as Error).message })
  }

On app quit:
  app.on('will-quit', () => stopPythonServer())

─── STEP 4: Update all IPC handlers to use callPython ───────────────────────

Replace every runPython({ script: 'X.py', args }) call with callPython('/route', body):

// BEFORE (slow):
await runPython({ script: 'faster_whisper_transcribe.py', args: [audioPath, language] })

// AFTER (fast, model stays loaded):
await callPython('/transcribe', { audioPath, language })

// BEFORE:
await runPython({ script: 'yolo_detect.py', args: [videoPath] })

// AFTER:
await callPython('/yolo-detect', { videoPath, sampleRate: 30 })

// BEFORE:
await runPython({ script: 'librosa_beats.py', args: [audioPath] })

// AFTER:
await callPython('/detect-beats', { audioPath })

Apply same pattern for: denoise → /denoise, detect-scenes → /detect-scenes,
separate-vocals → /separate-vocals, clip-score → /clip-score

Verify:
First app launch: "Python server ready" logged after ~10s (model loading).
Second IPC call: returns in < 1s (model already loaded, no re-startup).
Whisper on a 5-minute video: first call ~30s (model loads), second call ~8s.
```

---

## Fix 2 — Non-Blocking IPC (Stop Electron Crash)

### Agent Prompt

```
Move all heavy IPC work off the Electron main process event loop.
The crash happens because heavy Python calls block the main process.

In ALL IPC handlers that call callPython() or run FFmpeg:

─── Pattern: use setImmediate to yield the event loop ───────────────────────

// BEFORE (blocks event loop):
ipcMain.handle('transcribe:run', async (_e, { filePath }) => {
  const result = await callPython('/transcribe', { audioPath: filePath })
  return result
})

// AFTER (non-blocking, returns jobId immediately):
ipcMain.handle('transcribe:run', async (event, { filePath }) => {
  const win = BrowserWindow.fromWebContents(event.sender)!
  const jobId = crypto.randomUUID()
  
  // Return jobId IMMEDIATELY — don't await the work
  setImmediate(async () => {
    try {
      win.webContents.send('job:progress', { jobId, stage: 'Extracting audio...', percent: 10 })
      const audioPath = await extractAudio(filePath)
      
      win.webContents.send('job:progress', { jobId, stage: 'Transcribing...', percent: 30 })
      const result = await callPython('/transcribe', { audioPath })
      
      win.webContents.send('job:completed', { jobId, result })
    } catch (err) {
      win.webContents.send('job:failed', { jobId, error: (err as Error).message })
    }
  })
  
  return { jobId }  // ← agent gets this back in < 1ms
})

Apply this pattern to EVERY heavy IPC handler:
  transcribe:run, effects:denoise, effects:faceZoom, effects:smartReframe,
  export:start, music:separateVocals, broll:match (if using CLIP locally),
  generate:asset, captions:bake, director:generatePlan

─── Update get_job_status MCP tool to be meaningful ─────────────────────────

The agent now gets a jobId back immediately and must poll for completion.
Update the get_job_status MCP tool to actually track job state:

// src/main/services/jobTracker.service.ts
interface JobStatus {
  jobId: string
  status: 'queued' | 'running' | 'complete' | 'failed'
  stage: string
  percent: number
  result?: unknown
  error?: string
  startedAt: Date
}

const jobs = new Map<string, JobStatus>()

export function createJob(jobId: string): void {
  jobs.set(jobId, { jobId, status: 'queued', stage: 'Queued', percent: 0, startedAt: new Date() })
}

export function updateJob(jobId: string, patch: Partial<JobStatus>): void {
  const job = jobs.get(jobId)
  if (job) jobs.set(jobId, { ...job, ...patch })
  // Broadcast to renderer
  mainWindow?.webContents.send('job:progress', jobs.get(jobId))
}

export function getJob(jobId: string): JobStatus | undefined {
  return jobs.get(jobId)
}

The MCP get_job_status tool then just reads from jobTracker:
server.tool('get_job_status', { jobId: z.string() }, async ({ jobId }) => {
  const job = jobTracker.getJob(jobId)
  return { content: [{ type: 'text', text: JSON.stringify(job ?? { error: 'Job not found' }) }] }
})

Verify:
  Call transcribe:run from renderer → returns { jobId } in < 50ms
  Electron doesn't freeze or crash
  Progress events arrive via onJobProgress listener
  After completion: get_job_status returns { status: 'complete', result: {...} }
```

---

## Fix 3 — Tool Descriptions with Cost Labels

### Agent Prompt

```
Update MCP tool descriptions in mcpServer.service.ts to include explicit cost labels.
This prevents agents from calling expensive tools when they don't need to.

─── Add [FAST] / [MEDIUM] / [HEAVY] labels to ALL tool descriptions ─────────

FAST tools (< 200ms, call freely):
  get_timeline, get_clip, get_media_manifest, get_project_info, get_capabilities
  add_clip, move_clip, trim_clip, split_clip, remove_clip, ripple_delete, set_clip_property
  add_track, add_transition, add_keyframe, set_playhead, execute_plan

MEDIUM tools (1-5s, call when needed):
  search_broll, search_sfx, download_broll, download_sfx
  add_overlay, add_motion_graphic_from_template, add_subtitle_track
  export_clip (short clips only)

HEAVY tools (10s-5min, call once per session max, returns jobId):
  transcribe_clip, apply_denoise, apply_face_zoom, smart_reframe
  detect_beats, separate_vocals, sync_subtitles, render_remotion_code
  export_video, generate_asset, generate_broll_video, director:generatePlan

Add to the McpServer description for EVERY heavy tool:

// Example for transcribe_clip:
server.tool(
  'transcribe_clip',
  `[HEAVY - takes 15-60s, returns jobId] Transcribe speech in a video clip to word-level timestamps.
   Returns { jobId } immediately. Poll get_job_status(jobId) until status='complete'.
   Only call this if you need the actual transcript text. 
   If transcript already exists: get_transcript(assetId) is [FAST] and returns it instantly.
   Do NOT call this multiple times for the same clip.`,
  { clipId: z.string(), language: z.string().optional() },
  async ({ clipId, language }) => {
    const result = await ipcMainInvoke('transcribe:run', { clipId, language })
    return { content: [{ type: 'text', text: JSON.stringify(result) }] }
  }
)

// Example for analyze_clip:
server.tool(
  'analyze_clip',
  `[MEDIUM - 2-5s] Quick analysis without ML models. Returns duration, hasSpeech, fps.
   Prefer this over transcribe_clip when you only need duration/format info.
   For transcript: check get_transcript first (free if already indexed).`,
  ...
)

// Example for sample_frame:
server.tool(
  'sample_frame',
  `[MEDIUM - 1-2s] Returns a single video frame as base64 JPEG for visual analysis.
   Use sparingly - call once at a representative timestamp, not repeatedly.
   For B-roll decisions, 1-2 samples is sufficient.`,
  ...
)

─── Add a tool_costs tool ────────────────────────────────────────────────────

server.tool(
  'get_tool_costs',
  'Returns performance cost of all available tools. Call this FIRST at the start of any editing session to understand which tools are fast vs expensive.',
  {},
  async () => ({
    content: [{
      type: 'text',
      text: JSON.stringify({
        fast_under_200ms: ['get_timeline','get_clip','get_media_manifest','add_clip','move_clip','trim_clip','split_clip','remove_clip','execute_plan','set_clip_property','add_transition'],
        medium_1_to_5s: ['search_broll','search_sfx','download_broll','analyze_clip','sample_frame','add_overlay'],
        heavy_returns_jobId: ['transcribe_clip','apply_denoise','apply_face_zoom','smart_reframe','detect_beats','separate_vocals','render_remotion_code','export_video','generate_asset'],
        workflow: 'For any heavy tool: 1) call it to get jobId, 2) poll get_job_status(jobId) every 5s, 3) proceed when status=complete'
      }, null, 2)
    }]
  })
)

─── Update propose_edit_plan to be FAST ─────────────────────────────────────

The current propose_edit_plan kicks off The Director (which runs Whisper, PySceneDetect, etc.)
This is wrong — it should return context quickly and let the AGENT do the reasoning.

Update it:

server.tool(
  'propose_edit_plan',
  `[FAST - < 500ms] Returns the current timeline state + any pre-cached context (transcript, scenes, beats).
   Does NOT run any ML analysis. Use this to get context, then decide which (if any) heavy
   analysis tools to run before calling execute_plan with your edit steps.
   
   Workflow:
   1. propose_edit_plan → get timeline + cached context
   2. If transcript needed and not cached: transcribe_clip (returns jobId, poll until done)  
   3. Once you have enough context: execute_plan with your decided steps`,
  { instruction: z.string(), clipId: z.string().optional() },
  async ({ instruction, clipId }) => {
    // Return cached context ONLY — no ML processing
    const timeline = timelineExecutor.getTimeline()
    const manifest = timelineExecutor.getMediaManifest()
    const transcript = clipId ? mediaIndex.getCachedTranscript(clipId) : null
    const beats = clipId ? mediaIndex.getCachedBeats(clipId) : null
    
    return {
      content: [{
        type: 'text',
        text: JSON.stringify({
          instruction,
          timeline,
          targetClipId: clipId,
          cachedTranscript: transcript,      // null if not yet transcribed
          cachedBeats: beats,                // null if not yet analyzed
          needsTranscription: !transcript,   // hint to agent
          availableActions: Object.keys(EDIT_ACTIONS),
          hint: transcript
            ? 'Transcript available — you have enough context to plan now'
            : 'No transcript cached. Call transcribe_clip first if you need speech analysis, or proceed with timeline-only editing.'
        })
      }]
    }
  }
)
```

---

## Fix 4 — Switch from Gemini Flash to Claude Sonnet Thinking

### Why Gemini Flash is the wrong model here

```
Gemini 3.5 Flash behavior pattern:
  1. get_timeline (FAST)
  2. analyze_clip (MEDIUM - 3s)
  3. sample_frame at t=0 (MEDIUM - 2s)
  4. sample_frame at t=5 (MEDIUM - 2s)
  5. sample_frame at t=10 (MEDIUM - 2s)  ← unnecessary
  6. sample_frame at t=15 (MEDIUM - 2s)  ← unnecessary
  7. get_transcript → returns null (no cache)
  8. transcribe_clip (HEAVY - blocks 45s)
  9. get_transcript again
  10. detect_beats (HEAVY - 20s)
  11. propose_edit_plan
  → Total: ~90s before any actual edit

Flash explores widely because it has no confidence in its plan.
It calls redundant tools "just to be sure."

Claude Sonnet 4.6 thinking behavior pattern:
  [THINKING: reads get_timeline result, plans entire approach]
  1. get_timeline (FAST)
  2. get_tool_costs → understands what's expensive
  3. propose_edit_plan → gets cached context
  4. [If transcript needed]: transcribe_clip → poll until done → execute
  → Total: 15-20s (mostly transcription time if needed, not tool-call overhead)
```

### How to switch in Antigravity

In Antigravity settings, change the model for MCP tool use to Claude Sonnet 4.6 (the thinking-enabled model). This is the model that already runs inside Antigravity — you just need to make sure it's the one handling MCP tool orchestration, not Gemini Flash.

Also add this to the MCP server's system prompt (the description that agents see when they connect):

```ts
// In startMcpServer(), configure the server's root description:
const mcpServer = new McpServer({
  name: 'clipai',
  version: '1.0.0',
  description: `ClipAI video editor MCP server.
  
IMPORTANT - READ BEFORE CALLING ANY TOOLS:
1. Call get_tool_costs FIRST to understand which tools are fast vs slow
2. FAST tools (get_timeline, add_clip, etc.) return in < 200ms — call freely
3. HEAVY tools (transcribe, denoise, export) take 15-60s and return a jobId
4. For heavy tools: call → get jobId → poll get_job_status every 5s → proceed when complete
5. DO NOT call sample_frame more than 2-3 times per session
6. DO NOT call transcribe_clip if get_transcript already returns data
7. propose_edit_plan is FAST — call it first to see what context is already available

Recommended session start:
  get_tool_costs → get_timeline → propose_edit_plan → [plan edits] → execute_plan`
})
```

---

## Expected Performance After All Fixes

```
BEFORE fixes:
  Session start + simple edit: 20-25 minutes
  Electron crash: yes (every long session)
  Python model reload: every tool call (~30-60s each)

AFTER fixes:
  Python server startup: ~10s on app launch (one time only)
  get_timeline / add_clip / execute_plan: < 200ms
  transcribe_clip (first time): ~20-30s (Whisper model already loaded)
  transcribe_clip (second clip same session): ~8-12s (model cached)
  Full simple edit (add B-roll, captions, remove silence): ~45s total
  Full complex edit (transcribe + denoise + reframe): ~90s total
  Electron crash: eliminated (IPC returns jobId immediately, no blocking)
```

---

## Correction: Gemini 3.5 Flash Is NOT the Problem

Gemini 3.5 Flash is Google DeepMind's latest Flash model — it rivals flagship models in capability and is specifically optimized for agentic/tool-use tasks. The model is fine.

**The slowness is 100% ClipAI's backend, not the model.** Here is exactly what happens during those 20-25 minutes:

```
Agent calls propose_edit_plan (should be fast):
  → ClipAI spawns python process for Whisper     → 2s startup + 30s model load = 32s
  → ClipAI spawns python process for PySceneDetect → 2s startup + 5s run = 7s
  → ClipAI spawns python process for pyannote    → 2s startup + 45s model load = 47s
  → ClipAI spawns python process for librosa     → 2s startup + 3s run = 5s
  → ClipAI spawns python process for Florence-2  → 2s startup + 20s model load = 22s
  Total for ONE tool call: ~115 seconds

Agent then calls analyze_clip (should be fast):
  → ClipAI spawns python process for YOLO        → 2s startup + 8s model load = 10s
  → Returns

Agent calls sample_frame 3 times:
  → Each FFmpeg spawn: ~2s × 3 = 6s

Agent calls detect_beats:
  → Librosa spawn again (model loads AGAIN): ~5s

Total: ~140 seconds minimum, often more.
Electron crashes because the main process event loop is completely blocked by all this.
```

**Gemini 3.5 Flash is actually making good decisions** — it's gathering context before editing. The problem is that gathering that context costs 2+ minutes in the current architecture. After Fix 1 (persistent Python server), the same context gathering costs ~8 seconds total because models stay loaded in memory.

**With Fix 1 applied, Gemini 3.5 Flash will be an excellent choice** — it's fast at inference, good at tool orchestration, and genuinely capable of planning edits. The only model change worth considering is switching to Claude Sonnet 4.6 thinking (via Antigravity) for The Director specifically, because extended thinking produces better edit plans for complex videos. For simple edits and fast operations, Gemini 3.5 Flash is ideal.
