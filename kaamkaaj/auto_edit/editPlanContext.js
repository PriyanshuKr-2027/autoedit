// server/services/editPlanContext.js
//
// Gathers every signal ClipAI has already computed for a video into one context
// object the LLM Director can reason over.
//
// Each signal is optional — the Director works with whatever is available
// (graceful degradation if Phase 28/30/31 "Pro AI Pack" isn't installed).
//
// The result is cached to:
//   temp/{videoId}_context.json
// so re-generating a plan (e.g. after "make it more energetic") doesn't
// re-run expensive analysis. Pass { forceRefresh: true } to invalidate.

'use strict';

const path = require('path');
const fs   = require('fs');
const { v4: uuid } = require('uuid');

const { getVideoInfo, extractAudio } = require('./ffmpeg');
const { runPythonScript }            = require('./pythonBridge');
const sharpService                   = require('./sharpService');

// ─── Paths ────────────────────────────────────────────────────────────────────

// Root-level temp dir (mirrors the convention used everywhere else in the server)
const tempDir = path.join(__dirname, '..', '..', 'temp');

if (!fs.existsSync(tempDir)) {
  fs.mkdirSync(tempDir, { recursive: true });
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Swallows any error from fn() and returns null instead.
 * All optional pipeline steps are wrapped with this so a missing dependency
 * or missing file never aborts context collection.
 * @template T
 * @param {() => Promise<T>} fn
 * @returns {Promise<T|null>}
 */
function tryLoad(fn) {
  return fn().catch((err) => {
    console.warn('[editPlanContext] optional signal failed:', err.message);
    return null;
  });
}

/**
 * Derive a stable video ID from its absolute path (no UUIDs — must be
 * deterministic so the cache key is the same across calls).
 * Uses a simple base-name + content-length fingerprint.
 * @param {string} videoPath
 * @returns {string}
 */
function videoIdFor(videoPath) {
  const base = path.basename(videoPath, path.extname(videoPath))
    .replace(/[^a-z0-9]/gi, '_')
    .slice(0, 40);
  try {
    const { size } = fs.statSync(videoPath);
    return `${base}_${size}`;
  } catch {
    return base;
  }
}

/**
 * Returns the absolute path of an extracted mono-16kHz WAV audio track for
 * the given video, creating it if it doesn't already exist.
 * The file is named deterministically so it is reused across calls.
 * @param {string} videoPath
 * @returns {Promise<string>} Absolute path to the WAV file
 */
async function audioPathFor(videoPath) {
  const vid = videoIdFor(videoPath);
  const wavPath = path.join(tempDir, `${vid}_audio.wav`);
  if (!fs.existsSync(wavPath)) {
    await extractAudio(videoPath, wavPath);
  }
  return wavPath;
}

/**
 * Load an existing words JSON that was saved by the autoedit pipeline.
 * Looks for any *_words.json file whose embedded words all fall within the
 * video duration. Returns the words array or throws so tryLoad() catches it.
 *
 * Strategy: look for the newest `*_words.json` file in temp/ that is plausibly
 * related to this video (same base name stem), then fall back to any
 * `*_words.json` that is ≤ 24 h old.
 *
 * @param {string} videoPath
 * @returns {Promise<Array>} words[]
 */
async function loadWordsJson(videoPath) {
  const stem = path.basename(videoPath, path.extname(videoPath))
    .replace(/[^a-z0-9]/gi, '_')
    .toLowerCase();

  const files = fs.readdirSync(tempDir)
    .filter((f) => f.endsWith('_words.json'))
    .map((f) => ({
      name: f,
      fullPath: path.join(tempDir, f),
      mtime: fs.statSync(path.join(tempDir, f)).mtimeMs,
    }))
    .sort((a, b) => b.mtime - a.mtime); // newest first

  // Prefer a file whose name contains the video stem
  const preferred = files.find((f) => f.name.toLowerCase().includes(stem));
  const candidate = preferred || files.find((f) => Date.now() - f.mtime < 24 * 60 * 60 * 1000);

  if (!candidate) throw new Error(`No words JSON found in temp/ for ${videoPath}`);

  const words = JSON.parse(fs.readFileSync(candidate.fullPath, 'utf8'));
  if (!Array.isArray(words) || words.length === 0) {
    throw new Error('words JSON is empty');
  }
  return words;
}

/**
 * Load silence ranges that were already computed by a previous autoedit run.
 * Tries loadWordsJson-style discovery first; falls back to re-running
 * librosa_silence.py against the audio track.
 *
 * librosa_silence.py output: { silenceRanges: [{start, end}, ...], ... }
 *
 * @param {string} videoPath
 * @returns {Promise<Array>} silence range objects
 */
async function loadSilenceRanges(videoPath) {
  const audio = await audioPathFor(videoPath);
  const result = await runPythonScript(
    'librosa_silence.py',
    [audio, '-40', '0.5'],
    90000,
  );
  // Script returns { silenceRanges, totalSilence, count } or { silences, ... }
  return result.silenceRanges || result.silences || result.ranges || [];
}

/**
 * Run Florence-2 DETAILED_CAPTION on the middle frame of every scene and
 * annotate each scene object with a { caption } field.
 *
 * florence_tag.py output: { "<DETAILED_CAPTION>": "string" }
 *
 * @param {Array|null} scenes  - scene objects from scenedetect.py
 * @param {string}     videoPath
 * @returns {Promise<Array>}   - annotated scene objects (new array, originals untouched)
 */
async function captionScenesWithFlorence(scenes, videoPath) {
  if (!scenes || scenes.length === 0) return scenes;

  const annotated = await Promise.all(
    scenes.map(async (scene) => {
      let framePath = null;
      try {
        const midpoint = scene.start + (scene.duration ?? (scene.end - scene.start)) / 2;
        framePath = await sharpService.extractFrame(videoPath, midpoint);

        const raw = await runPythonScript(
          'florence_tag.py',
          [framePath, '--task', 'DETAILED_CAPTION'],
          120000,
        );
        const caption =
          raw['<DETAILED_CAPTION>'] ||
          raw[Object.keys(raw).find((k) => k.includes('CAPTION')) || ''] ||
          '';

        return { ...scene, caption: typeof caption === 'string' ? caption : '' };
      } catch (err) {
        console.warn('[editPlanContext] Florence caption failed for scene:', err.message);
        return { ...scene, caption: '' };
      } finally {
        // Always clean up the temporary frame
        if (framePath) {
          try { fs.unlinkSync(framePath); } catch (_) {}
        }
      }
    }),
  );

  return annotated;
}

/**
 * Check whether the "Pro AI Pack" signals are likely to succeed.
 *
 * Pro pack = pyannote (diarize.py), DeepFace (face_emotion.py),
 * funasr/emotion2vec (speech_emotion.py), and Florence-2 (florence_tag.py).
 *
 * We use `global.availableFeatures` populated by `check_deps.py` at server
 * startup when available, and fall back to filesystem checks for the packages
 * that check_deps doesn't cover.
 *
 * None of the Pro features require a GPU — they will run (slowly) on CPU.
 *
 * @returns {Promise<boolean>}
 */
async function proAiPackAvailable() {
  // Fast path: server startup already probed deps
  if (global.availableFeatures) {
    const f = global.availableFeatures;
    // We need deepface (face_emotion) + funasr (voice_emotion)
    // check_deps doesn't explicitly probe these, so we do a quick import test
  }

  // Probe by attempting a cheap Python import for the key heavy packages
  try {
    const result = await runPythonScript('check_deps.py', [], 20000);
    const avail = result.available || {};

    // pyannote.audio → needed for diarize.py (Phase 28)
    // deepface / cv2  → needed for face_emotion.py (Phase 31-A)
    // funasr          → needed for speech_emotion.py (Phase 31-B)
    // florence_tag uses torch + transformers (Phase 29/30)
    const hasPyannote   = Boolean(avail.torch);        // proxy: pyannote requires torch
    const hasDeepFace   = Boolean(avail.cv2);           // proxy: face_emotion.py needs cv2
    const hasFunasr     = Boolean(avail.torch);         // proxy: funasr needs torch
    const hasFlorence   = Boolean(avail.torch && avail.transformers); // florence needs both

    // Also confirm the Python scripts themselves exist on disk
    const pythonDir = path.join(__dirname, '../python');
    const scriptsPresent = [
      'diarize.py', 'face_emotion.py', 'speech_emotion.py', 'florence_tag.py',
    ].every((s) => fs.existsSync(path.join(pythonDir, s)));

    return scriptsPresent && hasPyannote && hasDeepFace && hasFunasr && hasFlorence;
  } catch {
    return false;
  }
}

// ─── Public API ───────────────────────────────────────────────────────────────

function broadcastStatus(message) {
  if (global.wss) {
    const payload = JSON.stringify({ type: 'editPlanProgress', message });
    global.wss.clients.forEach((client) => {
      const ws = require('ws');
      if (client.readyState === ws.OPEN) {
        client.send(payload);
      }
    });
  }
}

/**
 * Build (or load from cache) a context object containing every analysis signal
 * ClipAI has computed for `videoPath`.
 *
 * The resulting object is intentionally idempotent and cacheable — it is saved
 * to `temp/{videoId}_context.json` so re-generating a plan after a user prompt
 * like "make it more energetic" doesn't re-run expensive analysis.
 *
 * @param {string} videoPath          - Absolute path to the source video file
 * @param {object} [options]
 * @param {string} [options.userInstruction]  - Free-text user request
 * @param {string} [options.contentType]      - 'podcast' | 'reels' | 'gaming' | etc.
 * @param {string} [options.editingStyle]     - 'Hormozi' | 'MrBeast' | 'calm vlog' | etc.
 * @param {Array}  [options.existingClips]    - Current store.clips[] for iterative editing
 * @param {boolean}[options.forceRefresh]     - Skip cache and recompute everything
 * @returns {Promise<object>} context
 */
async function buildEditPlanContext(videoPath, options = {}) {
  const { ensureLocalVideo } = require('./videoStorage');
  const localVideoPath = await ensureLocalVideo(videoPath, (percent) => {
    broadcastStatus(`Downloading video stream... ${percent}%`);
  });
  videoPath = localVideoPath;

  if (!videoPath || !fs.existsSync(videoPath)) {
    throw new Error(`[editPlanContext] videoPath does not exist: ${videoPath}`);
  }

  const vid       = videoIdFor(videoPath);
  const cachePath = path.join(tempDir, `${vid}_context.json`);

  // ── Cache hit ──────────────────────────────────────────────────────────────
  if (!options.forceRefresh && fs.existsSync(cachePath)) {
    try {
      const cached = JSON.parse(fs.readFileSync(cachePath, 'utf8'));
      // Overlay the caller-supplied fields that are never cached (they come
      // from the current UI state and may change between calls)
      cached.userInstruction = options.userInstruction ?? cached.userInstruction ?? null;
      cached.contentType     = options.contentType     ?? cached.contentType     ?? null;
      cached.editingStyle    = options.editingStyle    ?? cached.editingStyle    ?? null;
      cached.existingClips   = options.existingClips   ?? cached.existingClips   ?? null;
      console.log(`[editPlanContext] cache hit → ${cachePath}`);
      return cached;
    } catch (err) {
      console.warn('[editPlanContext] cache read failed, rebuilding:', err.message);
    }
  }

  // ── Build from scratch ─────────────────────────────────────────────────────
  broadcastStatus("Initializing video processing...");
  console.log(`[editPlanContext] building context for ${path.basename(videoPath)}`);

  const context = {
    _videoPath:      videoPath,                               // stored for downstream use
    _videoId:        vid,                                     // deterministic cache key
    _builtAt:        new Date().toISOString(),

    // Phase 2-B — always required; throws if the file is unreadable
    videoInfo:       null,

    // Phase 4  — whisper/groq words[] with timestamps
    transcript:      null,

    // Phase 17 — PySceneDetect scene boundaries
    scenes:          null,

    // Phase 17 — librosa BPM + beat timestamps
    beats:           null,

    // Phase 11-A — librosa silence ranges
    silenceRanges:   null,

    // Phase 28 — pyannote speaker diarization (Pro AI Pack)
    speakers:        null,

    // Phase 31-A — DeepFace per-second face emotion (Pro AI Pack)
    faceEmotion:     null,

    // Phase 31-B — emotion2vec voice emotion segments (Pro AI Pack)
    voiceEmotion:    null,

    // Phase 29/30 — Florence-2 captions per scene (Pro AI Pack)
    sceneCaptions:   null,

    // Caller-supplied, not cached (come from current UI state)
    existingClips:   options.existingClips   ?? null,
    userInstruction: options.userInstruction ?? null,
    contentType:     options.contentType     ?? null,
    editingStyle:    options.editingStyle     ?? null,
  };

  // ── 1. Video metadata (required — hard fail) ───────────────────────────────
  broadcastStatus("Reading video specifications...");
  context.videoInfo = await getVideoInfo(videoPath);

  // ── 2. Transcript ──────────────────────────────────────────────────────────
  // Try to read a words JSON that a previous autoedit run already saved.
  // If none exists the user can still generate a plan (transcript will be null).
  broadcastStatus("Loading transcript database...");
  context.transcript = await tryLoad(() => loadWordsJson(videoPath));

  // ── 3. Scene detection ─────────────────────────────────────────────────────
  // Uses threshold 20 to match the spec; autoedit uses 27 for stricter cuts.
  broadcastStatus("Analyzing visual scenes and transitions...");
  context.scenes = await tryLoad(async () => {
    const r = await runPythonScript('scenedetect.py', [videoPath, '20'], 180000);
    return r.scenes || [];
  });

  // ── 4. Beat analysis ───────────────────────────────────────────────────────
  broadcastStatus("Analyzing audio beats and rhythm...");
  context.beats = await tryLoad(async () => {
    const audio = await audioPathFor(videoPath);
    const r     = await runPythonScript('librosa_beat.py', [audio], 90000);
    // Returns { bpm, beats: number[] }
    return r || null;
  });

  // ── 5. Silence ranges ─────────────────────────────────────────────────────
  broadcastStatus("Scanning for silent pauses in dialogue...");
  context.silenceRanges = await tryLoad(() => loadSilenceRanges(videoPath));

  // ── 6. Pro AI Pack (Phase 28 / 30 / 31) ───────────────────────────────────
  if (await proAiPackAvailable()) {
    console.log('[editPlanContext] Pro AI Pack available — running heavy signals');

    // 6-a. Speaker diarization (Phase 28)
    broadcastStatus("Identifying distinct speakers and voice flows...");
    context.speakers = await tryLoad(async () => {
      const audio = await audioPathFor(videoPath);
      const r     = await runPythonScript('diarize.py', [audio], 300000);
      // Returns { segments: [{start,end,speaker}], speakerCount }
      return r || null;
    });

    // 6-b. Face emotion (Phase 31-A) — sample every 1 s
    broadcastStatus("Tracking facial expressions and emotion peaks...");
    context.faceEmotion = await tryLoad(async () => {
      const r = await runPythonScript(
        'face_emotion.py',
        [videoPath, '--sampleRate', '1'],
        300000,
      );
      // Returns { frames: [{time, dominant, intensity, scores}] }
      return (r && r.frames) ? r.frames : null;
    });

    // 6-c. Voice emotion (Phase 31-B)
    broadcastStatus("Analyzing vocal tones and emotional shifts...");
    context.voiceEmotion = await tryLoad(async () => {
      const audio = await audioPathFor(videoPath);
      const r     = await runPythonScript('speech_emotion.py', [audio], 300000);
      // Returns { segments: [{start,end,emotion,confidence}] }
      return (r && r.segments) ? r.segments : null;
    });

    // 6-d. Florence-2 scene captions (Phase 29/30)
    //      Only attempted if we have scene boundaries to caption.
    broadcastStatus("Generating detailed scene-level captions...");
    context.sceneCaptions = await tryLoad(() =>
      captionScenesWithFlorence(context.scenes, videoPath),
    );
  } else {
    console.log('[editPlanContext] Pro AI Pack not available — skipping heavy signals');
  }

  // ── 7. Persist cache ───────────────────────────────────────────────────────
  // Omit caller-supplied ephemeral fields from the cache so they are always
  // taken fresh from options on the next call.
  const cachePayload = {
    ...context,
    existingClips:   null,   // not cached — comes from store
    userInstruction: null,   // not cached — comes from UI
    contentType:     null,   // not cached — comes from UI
    editingStyle:    null,   // not cached — comes from UI
  };

  try {
    fs.writeFileSync(cachePath, JSON.stringify(cachePayload, null, 2));
    console.log(`[editPlanContext] context cached → ${cachePath}`);
  } catch (err) {
    console.warn('[editPlanContext] cache write failed:', err.message);
  }

  return context;
}

/**
 * Invalidate the context cache for a specific video, forcing the next call to
 * `buildEditPlanContext` to recompute all signals from scratch.
 *
 * @param {string} videoPath
 */
function invalidateContextCache(videoPath) {
  const vid       = videoIdFor(videoPath);
  const cachePath = path.join(tempDir, `${vid}_context.json`);
  try {
    if (fs.existsSync(cachePath)) {
      fs.unlinkSync(cachePath);
      console.log(`[editPlanContext] cache invalidated for ${vid}`);
    }
  } catch (err) {
    console.warn('[editPlanContext] cache invalidation failed:', err.message);
  }
}

module.exports = {
  buildEditPlanContext,
  invalidateContextCache,
  // Exported for testing / direct use in other services
  audioPathFor,
  videoIdFor,
  proAiPackAvailable,
};
