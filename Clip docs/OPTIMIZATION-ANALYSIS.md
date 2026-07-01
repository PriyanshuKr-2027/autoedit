# ClipAI — Full Implementation Plan Optimization Analysis

> Read every plan file (IMPL-01 through IMPL-07, BUGFIX-01, PERF-01, PERF-02, SYNC-01)
> and all kaamkaaj source files. This document lists every gap, conflict, and optimization found.

---

## Critical Findings (Will Break the App if Not Fixed)

### 1. Context Caching Already Exists in kaamkaaj — Plans Don't Port It

`editPlanContext.js` in kaamkaaj already implements **deterministic context caching**:
```js
// It caches to temp/{videoId}_context.json
// videoId = basename + fileSize (stable across runs)
// Re-generating a plan reuses the cache — expensive signals don't re-run
```

**None of the implementation plans port this caching logic.** Without it, every time the user asks The Director to do something different on the same video, all 6-7 Python signals re-run from scratch (~90s). With the cache, re-prompting the same video costs near zero.

**Fix:** In `director.service.ts`, add context caching before signal collection:
```ts
const cacheFile = path.join(appEnv.getTempDir(), `${videoId(videoPath)}_context.json`)
if (fs.existsSync(cacheFile) && !opts.forceRefresh) {
  return JSON.parse(fs.readFileSync(cacheFile, 'utf-8'))
}
const context = await collectContext(videoPath, opts)
fs.writeFileSync(cacheFile, JSON.stringify(context))
return context
```

---

### 2. Remotion Bundle Cache Already Exists — Plans Ignore It

`remotionBundleCache.js` in kaamkaaj already has:
```js
let cachedBundleUrl = null  // Bundle compiled once, reused forever
function prewarmBundle()    // Call on app start to pre-warm
```

**IMPL-05 and IMPL-03 both write new `remotionRenderer.ts` files that bundle on every render.** This means every motion graphic or caption render triggers a 10-20s Webpack/esbuild compilation that has already been solved.

**Fix:** Port `remotionBundleCache.js` as `remotionBundleCache.service.ts`. Call `prewarmBundle()` on app startup (alongside `startPythonServer()`). Both the caption renderer and `render_remotion_code` MCP tool use `getBundleUrl()` instead of calling `bundle()` themselves.

---

### 3. Export Pipeline Is Defined 4 Times Across Different Plans

| Plan | What it defines |
|---|---|
| IMPL-02 Phase 8 | `exporter.service.ts` — FFmpeg filter_complex for timeline |
| IMPL-03 Phase 1 | `exportQueue.service.ts` — p-queue job runner |
| IMPL-04 Phase 2 | `transitionExporter.service.ts` — xfade chaining |
| IMPL-05 Phase 6 | `motionGraphicBaker.service.ts` — Remotion → VP8 WebM |

These are four separate files that agents will implement independently. **They are never told how to integrate.** The result: exports either skip transitions, skip motion graphics, or crash because they each try to own the output path.

**The correct single pipeline:**
```
Timeline
  → transitionExporter.buildXfadeFilterComplex()  [IMPL-04]
  → exporter.buildBaseComposite()                  [IMPL-02]
  → motionGraphicBaker.bakeAllGraphics()           [IMPL-05]
  → captionRenderer.bakeIfEnabled()                [IMPL-03]
  → ffmpeg.reencode(format, crf)                   [IMPL-02]
```

**Fix:** Add a single "full export pipeline orchestrator" section that shows how all 4 export stages chain together. Each stage writes to a temp file, the next stage takes it as input. Final stage outputs to the user's chosen path.

---

### 4. `getMediaManifest()` in timelineExecutor Is a Stub

SYNC-01 Phase 1 has:
```ts
export function getMediaManifest() {
  return {} // stub: wire to projectStore.getManifest()
}
```

Every MCP tool that calls `get_media_manifest` returns an empty object. The Director can't find assets. B-roll matching fails. The agent has no idea what media is available.

**Fix:** Import `projectStore.service.ts` in `timelineExecutor.service.ts` and return the real manifest:
```ts
import { getCurrentManifest } from './projectStore.service'
export function getMediaManifest() {
  return getCurrentManifest()
}
```

---

### 5. Diarization, Face Emotion, Voice Emotion Are Missing from All Plans

kaamkaaj has:
- `face_and_noise/diarization.js` + `diarize.py` — speaker diarization (pyannote)
- `face_and_noise/face_emotion.py` — facial expression analysis
- `face_and_noise/speech_emotion.py` — voice emotion/tone analysis

`editPlanContext.js` uses ALL THREE as Director signals. None of the IMPL plans port them.

**Impact:** Without these signals, The Director can't:
- Detect speaker changes for cut points in interviews
- Find emotional peaks for B-roll placement
- Identify low-energy sections to cut

**Fix additions for IMPL-03 Phase 8 (The Director) — add to Python server:**
```python
@app.route('/diarize', methods=['POST'])
def diarize():
    # Port diarize.py — speaker segments with timestamps
    
@app.route('/face-emotion', methods=['POST'])
def face_emotion():
    # Port face_emotion.py — per-frame emotion scores
    
@app.route('/speech-emotion', methods=['POST'])
def speech_emotion():
    # Port speech_emotion.py — tone/energy per segment
```

---

### 6. Transition Clone Feature Completely Missing

The original PRD has a "Transition Reel Clone" workflow. `rendering/transitions.js` is **53KB** of working code. Not a single IMPL plan ports it.

This is one of ClipAI's 3 original headline features (alongside captions and AI shorts). It needs an implementation plan.

**Needs a new plan: IMPL-08-transition-clone.md**

---

### 7. preload.ts Is Defined Across 5 Plans, Never as a Complete File

- IMPL-01 creates a stub
- IMPL-03 Phase 1 expands it with 20+ methods
- BUGFIX-01 says "check preload.ts for missing methods"
- SYNC-01 adds `timelineSync` + `onTimelineUpdated`
- PERF-02 adds nothing but implies more methods

Agents implementing each plan will create conflicting versions.

**Fix:** Add a single "final preload.ts reference" section. Every method in one place. No more partial definitions across plans.

---

## Performance Gaps Found

### 8. Video Scrubbing Performance (Not Addressed Anywhere)

Current approach in all plans: seek `<video>.currentTime` on playhead drag. This causes:
- Stuttering: browsers throttle rapid currentTime changes
- Frame drops: decoder can't keep up with scrub speed
- Wrong frames: `currentTime` doesn't guarantee frame accuracy

**Better approach — frame cache with OffscreenCanvas:**
```ts
// Pre-decode key frames into ImageBitmap cache
// On scrub: draw from cache instantly (0ms)
// Cache misses: decode on demand + prefetch neighbors
const frameCache = new Map<frameNumber, ImageBitmap>()

// Pre-decode frames around current playhead
async function prefetchFrames(centerFrame: number, radius: number) {
  for (let f = centerFrame - radius; f <= centerFrame + radius; f++) {
    if (!frameCache.has(f)) {
      frameCache.set(f, await decodeVideoFrame(videoElement, f / fps))
    }
  }
}
```

---

### 9. Python Server Memory — No Model Eviction

PERF-01's `clipai_server.py` uses a `_cache` dict that grows forever. On a machine with 8GB RAM:
- Whisper small: ~500MB
- YOLO: ~200MB
- CLIP: ~600MB
- DeepFilter: ~400MB
- Total: ~1.7GB — fine

But if the user has multiple videos open and all models load, it approaches 3-4GB. No eviction means eventual OOM crash.

**Fix — add LRU eviction to Python server:**
```python
from functools import lru_cache
import psutil

def get_cached(key, loader):
    if key not in _cache:
        # Check available memory before loading
        available_gb = psutil.virtual_memory().available / (1024**3)
        if available_gb < 1.5:
            # Evict least-recently-used model
            lru_key = min(_cache_access_times, key=_cache_access_times.get)
            del _cache[lru_key]
            del _cache_access_times[lru_key]
            print(f"[Memory] Evicted {lru_key} (low memory)")
        _cache[key] = loader()
    _cache_access_times[key] = time.time()
    return _cache[key]
```

---

### 10. No Waveform Data Caching

IMPL-01 Phase 10 generates waveforms via FFmpeg on every timeline render. For a 30-minute video with audio, this runs every time the timeline panel mounts.

**Fix:** Cache waveform data to disk:
```ts
const waveformCacheFile = path.join(appEnv.getIndexDir(), `${assetId}.waveform.bin`)
if (fs.existsSync(waveformCacheFile)) {
  return new Float32Array(fs.readFileSync(waveformCacheFile).buffer)
}
const waveform = await generateWaveformData(filePath)
fs.writeFileSync(waveformCacheFile, Buffer.from(waveform.buffer))
return waveform
```

---

### 11. Thumbnail Generation Has No Batching

IMPL-01 Phase 10 generates thumbnails one-at-a-time. For a 5-minute clip at 3px/frame zoom, that's 900 thumbnail requests.

**Fix — batch FFmpeg thumbnail extraction:**
```ts
// Instead of: ffmpeg -i input -vf "select=eq(n\,FRAME)" (one per call)
// Use: ffmpeg -i input -vf "select='not(mod(n,30))'" -vsync 0 output_%04d.jpg
// Extracts all thumbnails in ONE FFmpeg pass, ~10x faster
```

---

### 12. LLM Context Window Optimization Missing From Director

IMPL-03 Phase 8 sends:
```ts
JSON.stringify(currentTimeline).slice(0, 2000) // crude truncation
```

A 10-minute timeline with 50 clips easily exceeds 10,000 tokens, costing $0.10+ per plan generation and causing slow responses on Groq/Cerebras.

**Fix:** Use `contextCompressor.compressTimeline()` from PERF-02 — already written, just not wired into the Director's `buildDirectorPrompt()`.

---

## Architecture Gaps

### 13. Undo/Redo Lost in SYNC-01 Migration

IMPL-02 Phase 1 defines snapshot-based undo in `timelineStore`. SYNC-01 moves state to `timelineExecutor` in the main process. The undo stack is now in neither place.

**Fix:** Add undo/redo to `timelineExecutor.service.ts`:
```ts
const _undoStack: Timeline[] = []
const _redoStack: Timeline[] = []

function pushUndo() {
  _undoStack.push(JSON.parse(JSON.stringify(_timeline)))
  if (_undoStack.length > 50) _undoStack.shift()
  _redoStack.length = 0  // clear redo on new action
}

export function undo() {
  const prev = _undoStack.pop()
  if (!prev) return
  _redoStack.push(JSON.parse(JSON.stringify(_timeline)))
  _timeline = prev
  broadcast()
}

export function redo() {
  const next = _redoStack.pop()
  if (!next) return
  _undoStack.push(JSON.parse(JSON.stringify(_timeline)))
  _timeline = next
  broadcast()
}
```

Every mutation in `timelineExecutor` must call `pushUndo()` before modifying `_timeline`.

---

### 14. Python Server Has No Auto-Restart on Crash

If the Python server OOMs or a model load fails, `callPython()` in PERF-01 will throw. There's no restart logic.

**Fix:**
```ts
let _restartAttempts = 0
const MAX_RESTART_ATTEMPTS = 3

async function ensurePythonServer() {
  if (serverReady) return
  if (_restartAttempts >= MAX_RESTART_ATTEMPTS) {
    throw new Error('Python server failed to restart after 3 attempts')
  }
  _restartAttempts++
  await startPythonServer()
}

export async function callPython<T>(endpoint: string, body = {}, timeoutMs = 120000): Promise<T> {
  try {
    await ensurePythonServer()
    return await _callPythonInternal<T>(endpoint, body, timeoutMs)
  } catch (err: any) {
    if (err.message.includes('ECONNREFUSED')) {
      serverReady = false
      await ensurePythonServer()
      return _callPythonInternal<T>(endpoint, body, timeoutMs)
    }
    throw err
  }
}
```

---

### 15. MCP Tool `execute_plan` Is Missing Rollback

IMPL-06 and PERF-02 both define `execute_plan`. Neither handles partial failure.

If step 3 of 7 fails (e.g., B-roll download times out), steps 1-2 already executed. The timeline is in an inconsistent state. No rollback.

**Fix:**
```ts
server.tool('execute_plan', { steps: z.array(...) }, async ({ steps }) => {
  // Snapshot BEFORE executing any steps
  const snapshot = JSON.parse(JSON.stringify(executor.getTimeline()))
  
  const results = []
  for (const step of steps) {
    try {
      const result = await executeToolCall(step.tool, step.args)
      results.push({ tool: step.tool, status: 'done', result })
    } catch (err: any) {
      // Rollback to snapshot
      executor.setTimeline(snapshot, { silent: false })
      return {
        content: [{ type: 'text', text: JSON.stringify({
          status: 'failed',
          failedAt: step.tool,
          error: err.message,
          completedSteps: results.length,
          rolledBack: true
        })}]
      }
    }
  }
  return { content: [{ type: 'text', text: JSON.stringify({ status: 'done', results }) }] }
})
```

---

### 16. No Plan for File Cleanup / Temp Directory Management

Every render, export, transcription, and B-roll download creates temp files. None of the plans include cleanup logic.

On a machine editing 10 videos: temp dir grows to 20-50GB.

**Fix:** Add to IMPL-03 Phase 12 (Settings):
```ts
// Automatic cleanup: delete temp files older than 24h
// Run on app startup + every 6 hours
ipcMain.handle('system:cleanupTemp', async () => {
  const files = fs.readdirSync(appEnv.getTempDir())
  const cutoff = Date.now() - 24 * 60 * 60 * 1000
  let deleted = 0, freed = 0
  for (const file of files) {
    const fp = path.join(appEnv.getTempDir(), file)
    const stat = fs.statSync(fp)
    if (stat.mtimeMs < cutoff) {
      freed += stat.size
      fs.unlinkSync(fp)
      deleted++
    }
  }
  return { deleted, freedMB: Math.round(freed / 1024 / 1024) }
})
```

---

## Missing Features (In PRD but No Implementation Plan)

### 17. AI Shorts / Viral Clip Detector (From Original PRD)

The original PRD has a full "AI Shorts Generator" workflow. kaamkaaj has:
- `llm_core/llm.js` with `detectClips()` function
- Viral scoring, hook generation, bulk export

IMPL-03 Phase 7 ports `detectClips` as an LLM IPC call but **no UI exists** for the clips review gallery (ClipsReview.jsx from the original web prototype).

This needs **IMPL-09-ai-shorts-clips-review.md**.

### 18. Transition Clone Workflow (From Original PRD)

As noted in Finding #6 — completely missing. `rendering/transitions.js` is 53KB of working code.

Needs **IMPL-08-transition-clone.md**.

---

## Naming Inconsistencies Agents Will Get Wrong

### 19. `timelineStore` vs `timelineExecutor` Split Is Unclear

Plans reference both without explaining the relationship:
- IMPL-01 builds `timelineStore` (Zustand, renderer)
- IMPL-02 Phase 1 adds mutations to `timelineStore`
- SYNC-01 adds `timelineExecutor` (main process)
- SYNC-01 says executor is single source of truth
- But IMPL-02 Phase 1's mutations are still in `timelineStore`

An agent reading IMPL-02 without SYNC-01 will put all mutations in Zustand. An agent reading SYNC-01 without IMPL-02 will have no clip-manipulation logic. They need to be reconciled.

**Fix:** Add a clear header to IMPL-02 Phase 1:
```
NOTE: The mutation logic defined in this phase (addClip, moveClip, etc.)
must be implemented in timelineExecutor.service.ts (main process), NOT in
timelineStore.ts (renderer). timelineStore only holds UI state (zoom, scroll,
playheadFrame, selectedClipIds). See SYNC-01 for the full architecture.
```

---

## Suggested New Files

Based on all findings, these are the additional files needed:

| File | Addresses |
|---|---|
| `IMPL-08-transition-clone.md` | Ports 53KB transitions.js for Transition Reel Clone feature |
| `IMPL-09-ai-shorts-clips-review.md` | Viral clip detector + ClipsReview UI |
| `PERF-03-frame-cache-scrubbing.md` | OffscreenCanvas frame cache for smooth scrubbing |
| `IMPL-03-ADDENDUM.md` | Diarization, face/speech emotion routes missing from Phase 8 |
| `REFERENCE-complete-preload.md` | Single complete preload.ts — all methods, no partials |
| `REFERENCE-export-pipeline-orchestrator.md` | How all 4 export stages chain together |

---

## Priority Order for Agent Implementation

```
1. SYNC-01 (real-time sync) — without this nothing is visible
   + Add getMediaManifest() stub fix
   + Add undo/redo to executor
   
2. BUGFIX-01 (4 fundamental bugs) — app must be usable first

3. PERF-01 (Python persistent server) — eliminates 90% of slowness
   + Add remotionBundleCache.service.ts
   + Add context caching to director.service.ts
   + Add Python server auto-restart
   
4. PERF-02 (LLM routing) — ZenMux + Cerebras + direct execution

5. IMPL-03 Phase 8 ADDENDUM — add diarization + emotion signals

6. REFERENCE-export-pipeline-orchestrator — fix the 4-way export conflict

7. IMPL-08-transition-clone — complete the original PRD

8. IMPL-09-ai-shorts-clips-review — complete the original PRD
```
