# ClipAI (kaamkaaj) — Real Pipeline Assessment & Desktop Migration Plan

> Written after reading the actual source in `kaamkaaj.zip`, `ClipAI_Master_PRD.md`,
> `ClipAI_Master_Features.md`, `ClipAI_EditPlan_Feature.md`, and `ARCHITECTURE.md`.
> This replaces the generic scaffolding in `04-migration-strategy.md` — every decision
> below is based on what your code actually does, not what was assumed.

---

## 1. Honest Assessment of Your Pipeline

Before prescribing what to change, here's an unfiltered verdict on every module.

### 1.1 What's genuinely excellent (don't touch the logic)

| Module | Why it's good |
|---|---|
| `llm_core/llmRouter.js` | Multi-provider fallback (Groq → Cerebras) with timeout racing is exactly right for resilience. The `withTimeout()` wrapper prevents single-provider hangs from blocking everything. |
| `auto_edit/editPlanGenerator.js` + `editPlanContext.js` | **The Director is your strongest architectural idea.** Separating signal collection → LLM planning → human review → execution is the right design. This is literally what Palmier Pro doesn't have and should have. |
| `auto_edit/aiPromptParser.js` + `actionVocabulary.js` | Clean action vocabulary pattern. LLM produces structured JSON, not free-form instructions. Correct. |
| `b_roll/brollService.js` | The "local CLIP match → stock fallback" two-tier approach is smart. Florence-2 for auto-tagging extracted frames is sophisticated. The `extractKeywords()` stopword filter before stock search is good UX. |
| `core_infra/pythonBridge.js` | Already handles Windows (`process.platform === 'win32'`), venv detection, JSON stdout protocol, timeout kill. This is already cross-platform — no changes needed to the logic. |
| `core_media_and_files/ffmpegService.js` | `getAtempoFilter()` handling the 0.5–2.0 atempo chaining limitation correctly. `formatAssPath()` handling Windows drive-letter escaping for FFmpeg filters. Solid. |
| `captions/transcriptionRouter.js` | Whisper fallback chain (Groq → faster-whisper → whisper.cpp) mirrors your LLM router pattern. Consistent and resilient. |
| `core_infra/bullQueue.js` | The Redis probe + in-memory fallback is good for the web prototype. **For desktop, you drop all of this** (see §2) but the in-memory fallback logic gives you a template for what to keep. |
| `face_and_noise/effects.js` | FFmpeg filter-graph-based effects pipeline. Already using `fluent-ffmpeg` and `ffmpeg-static` — both are bundleable into a desktop app. |

### 1.2 What's right in concept but needs an adjustment for desktop

| Module | Issue | Fix |
|---|---|---|
| `rendering/remotion.js` + `remotionRenderer.js` | Remotion is a React-based programmatic video renderer. It's great for caption rendering (where you want pixel-perfect React component output as video frames), but is **overkill and adds heavy complexity** as the primary export path. It requires a headless browser instance. | Keep Remotion **only for caption overlay rendering** (it genuinely excels here). Replace the main export compositor with FFmpeg `filter_complex` (see §4). |
| `core_infra/bullQueue.js` → Redis | Redis is a network service — not appropriate for a local desktop app. Bull's in-memory fallback (which you already wrote) is the right path for desktop. | Drop Bull/Redis entirely. Use `p-queue` (tiny, zero-dependency) for desktop job queuing. The actual job handler logic in `bullQueue.js` (the FFmpeg calls) migrates directly. |
| WebSocket `global.wss` for progress | Works for the web prototype. In Electron, the renderer and main process are in the same app — no need for a WebSocket server. | Replace `global.wss.clients.forEach(client => client.send(...))` with `mainWindow.webContents.send('progress', payload)`. One-line replacement per broadcast call. |
| HTTP URL construction (`http://localhost:3001/temp/...`) | Local server URLs don't exist in a packaged desktop app. | Use Electron's custom protocol (`app://` or `media://`) to serve local temp files, or pass absolute file paths directly. |
| Express route handlers (`req`, `res`) | The transport layer changes (IPC instead of HTTP) but the business logic inside each route handler is worth keeping exactly. | Mechanically strip `req`/`res`, turn route handlers into plain async functions, expose via `ipcMain.handle`. See §3. |

### 1.3 What should be genuinely improved (not just ported)

**A. Add Anthropic/Claude to the LLM router**

Your LLM router currently has Groq → Cerebras. The Director (your best feature) deserves Claude's reasoning quality — Claude Sonnet 4.6 is significantly better than llama-3.3-70b-versatile at multi-step planning tasks like generating coherent edit plans with realistic timestamps. Add it as the first-priority option.

```js
// Proposed new priority order in llmRouter.js:
// 1. Anthropic (Claude Sonnet 4.6) — best reasoning for edit plans
// 2. Groq (llama-3.3-70b-versatile) — fastest for simple actions / prompt bar
// 3. Cerebras — fallback
```

**B. The ARCHITECTURE.md's Rust/WASM approach — skip it for now**

The `ARCHITECTURE.md` describes an "OpenCut" architecture with a Rust WASM core and a GPUI native desktop shell. This is architecturally elegant but the wrong move for your project right now because:
- Your entire ML pipeline is Python. You'd be maintaining Python ML + Rust core + React UI simultaneously.
- AI agents (Claude Code/Codex) are dramatically less reliable writing Rust than Node.js/TS.
- The payoff (native GPU compositing, smaller binary) is real but premature — tackle it in v2 after the product is validated.
- The OpenCut reference architecture is for a general-purpose editor. Your value is the AI layer (The Director, emotion scoring, auto B-roll, trend cloning) — none of that benefits from a Rust core.

**Recommendation: Pure Electron + Node.js + Python. No Rust.** The "GPUI desktop shell" stays as future work.

**C. Python distribution — venv for dev, bundled for release**

Your `pythonBridge.js` checks for a venv first and falls back to system Python. This is fine for development but breaks for end users who don't have Python installed. For the desktop release, two options:
- **Option A (simpler)**: Ship a bundled Python interpreter using `python-standalone` builds. Add it to `extraResources` in electron-builder.
- **Option B (more work, better UX)**: Freeze each Python script group (YOLO/face tracking, Whisper, CLIP/Florence, DeepFilter) into standalone executables with PyInstaller. Users get one-click install, no Python required.

For MVP, **Option A** is the right call. The `pythonBridge.js` venv check already handles the resolution — just point the venv to the bundled Python.

---

## 2. Desktop Stack Decision

**Electron + React (renderer) + Node.js (main process) + FFmpeg-static + Python (sidecar)**

Not Tauri. Not OpenCut's GPUI. Here's why this specific combination, given your actual code:

- Your entire backend is Node.js CommonJS. It runs in Electron's main process with zero changes beyond swapping the HTTP transport for IPC.
- `fluent-ffmpeg`, `ffmpeg-static`, `ffprobe-static` are already in your dependencies and are designed to be bundled — they're not web-only packages.
- `pythonBridge.js` already spawns child processes cross-platform — same mechanism works in Electron main.
- Remotion has documented Electron support.
- Your AI features (The Director, action vocabulary, emotion scoring) are your competitive moat. The time agents spend fighting a Rust type system is time not spent on those features.

---

## 3. Express Routes → Electron IPC (module-by-module map)

This is the mechanical core of the migration. Every Express route becomes an IPC handler with the same internal logic. Pattern is identical for all of them:

```js
// BEFORE (Express)
router.post('/api/effects/zoom', async (req, res) => {
  const { videoPath, zoomLevel } = req.body;
  const result = await doZoom(videoPath, zoomLevel);
  res.json(result);
});

// AFTER (Electron IPC)
ipcMain.handle('effects:zoom', async (_event, { videoPath, zoomLevel }) => {
  return doZoom(videoPath, zoomLevel); // same function, untouched
});
```

### Complete route → IPC channel mapping

| Your current file | Express route | IPC channel | Notes |
|---|---|---|---|
| `face_and_noise/effects.js` | `POST /api/effects/zoom` | `effects:zoom` | Same FFmpeg logic |
| `face_and_noise/effects.js` | `POST /api/effects/face-zoom` | `effects:faceZoom` | YOLO → FFmpeg, same |
| `face_and_noise/effects.js` | `POST /api/effects/speed` | `effects:speed` | `getAtempoFilter` logic stays |
| `core_media_and_files/ffmpegService.js` | `POST /api/ffmpeg/cut-clip` | `ffmpeg:cutClip` | |
| `core_media_and_files/ffmpegService.js` | `POST /api/ffmpeg/extract-audio` | `ffmpeg:extractAudio` | |
| `core_media_and_files/ffmpegService.js` | `POST /api/ffmpeg/burn-captions` | `ffmpeg:burnCaptions` | |
| `captions/transcribeService.js` | `POST /api/transcribe/run` | `transcribe:run` | |
| `b_roll/brollService.js` | `POST /api/broll/match` | `broll:match` | |
| `b_roll/stockFootageService.js` | `GET /api/stock/search` | `stock:search` | |
| `music/freesoundService.js` | `GET /api/sounds/search` | `sounds:search` | |
| `auto_edit/autoedit.js` | `POST /api/autoedit/run` | `autoedit:run` | Progress via IPC events |
| `auto_edit/editPlanGenerator.js` | (called from autoedit) | `director:generatePlan` | |
| `auto_edit/aiPromptParser.js` | (called from prompt bar) | `director:parsePrompt` | |
| `face_and_noise/thumbnail.js` | `POST /api/thumb/generate` | `thumb:generate` | |
| `rendering/export.js` | `POST /api/export/start-batch` | `export:startBatch` | Drop Bull, use p-queue |
| `voiceover_and_tts/ttsRouter.js` | `POST /api/tts/generate` | `tts:generate` | |
| `llm_core/llm.js` | `POST /api/llm/detect-clips` | `llm:detectClips` | |

### Progress events (WebSocket → IPC event)

Every place you currently do:
```js
global.wss.clients.forEach(client => client.send(JSON.stringify({ type: 'progress', percent })));
```

Replace with:
```js
// In main process
mainWindow.webContents.send('job:progress', { jobId, percent });

// In renderer (React)
window.api.onJobProgress((payload) => setProgress(payload.percent));
```

---

## 4. Export Pipeline — Replace Bull/Redis with p-queue

```bash
npm install p-queue
```

```js
// src/main/services/exportQueue.service.js
// Replaces the Bull-based bullQueue.js for desktop
// Drop Redis, drop Bull. Same job logic, simpler queue.

import PQueue from 'p-queue';
import { BrowserWindow } from 'electron';
import ffmpeg from 'fluent-ffmpeg';
import ffmpegPath from 'ffmpeg-static';
import ffprobePath from 'ffprobe-static';

ffmpeg.setFfmpegPath(ffmpegPath);
ffmpeg.setFfprobePath(ffprobePath.path);

// One job at a time (video encoding is CPU-bound, parallelism doesn't help)
const queue = new PQueue({ concurrency: 1 });

let mainWin: BrowserWindow | null = null;
export function setMainWindow(win: BrowserWindow) { mainWin = win; }

function broadcast(payload: object) {
  mainWin?.webContents.send('job:progress', payload);
}

export async function enqueueExport(job: {
  jobId: string;
  clipPath: string;
  captionPath?: string;
  effectsChain: object[];
  exportSettings: object;
}): Promise<string> {
  return queue.add(async () => {
    broadcast({ jobId: job.jobId, stage: 'export', percent: 0 });
    const outputPath = await runExportJob(job);
    broadcast({ jobId: job.jobId, stage: 'export', percent: 100, outputPath });
    return outputPath;
  });
}

async function runExportJob(job: typeof enqueueExport extends (j: infer J) => any ? J : never): Promise<string> {
  // This is a direct port of the job processor logic from bullQueue.js —
  // same FFmpeg calls, just called directly instead of via Bull's process() callback.
  // TODO: copy the FFmpeg composition logic from bullQueue.js's processor here.
  throw new Error('TODO: port bullQueue.js processor logic here');
}
```

---

## 5. The Director → MCP Tool Bridge

This is the highest-leverage integration in the whole project. Your `editPlanGenerator.js` already produces a structured JSON plan of actions from the `EDIT_ACTIONS` vocabulary. That exact structure maps to MCP tools with almost no rework.

Each action in your vocabulary becomes one MCP tool:

```js
// src/main/services/mcpServer.service.ts
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  cutClip, setSpeed, addCaption, addZoom, addBroll,
  addMusic, addSoundEffect, addTransition, faceTrack,
  addVoiceover, denoiseAudio, removeSilence
  // ... all from your existing IPC handlers / timelineExecutor
} from "./timelineExecutor.service";
import { generatePlan } from "./director.service"; // editPlanGenerator.js logic

const server = new McpServer({ name: "clipai", version: "1.0.0" });

// --- PLAN MODE: inspect + propose, never execute ---
server.tool("get_edit_plan", "Generate a reviewable edit plan without executing anything.", {
  videoId: z.string(),
  instruction: z.string(),
  mode: z.enum(["full", "scoped"]).default("full"),
}, async ({ videoId, instruction, mode }) => {
  const plan = await generatePlan(videoId, instruction, mode); // editPlanGenerator.js
  return { content: [{ type: "text", text: JSON.stringify(plan) }] };
});

// --- EDIT MODE: direct execution tools (same vocab as editPlanExecutor.js) ---
server.tool("cut", "Remove a time range from the video.", {
  rangeStart: z.number(), rangeEnd: z.number()
}, async (args) => {
  await cutClip(args.rangeStart, args.rangeEnd);
  return { content: [{ type: "text", text: "Done" }] };
});

server.tool("add_broll", "Insert B-roll footage matching a description at a timestamp.", {
  query: z.string(), atTime: z.number(), durationSeconds: z.number()
}, async (args) => {
  const result = await addBroll(args.query, args.atTime, args.durationSeconds);
  return { content: [{ type: "text", text: JSON.stringify(result) }] };
});

server.tool("add_zoom", "Add a zoom punch at a specific timestamp.", {
  atTime: z.number(), scale: z.number().default(1.3), durationSeconds: z.number().default(2)
}, async (args) => {
  await addZoom(args.atTime, args.scale, args.durationSeconds);
  return { content: [{ type: "text", text: "Done" }] };
});

// ... all 21 actions from your EDIT_ACTIONS vocabulary become tools here.
// The mapping is 1:1 — action name → tool name, action params → tool schema.
```

**This gives you Plan mode and Edit mode as two distinct surfaces on the same tool set** — matching your PRD's "The Director" architecture and simultaneously making it available to external agents via MCP.

---

## 6. Python Sidecar — Desktop Bundling Strategy

Your `pythonBridge.js` is already cross-platform. For the desktop release, the approach depends on your target:

### Dev (any OS, Python installed)
No change. The existing venv detection in `pythonBridge.js` handles this.

### Release (Windows — users have no Python)

**Option A — Bundle Python interpreter (recommended for MVP):**

```yaml
# electron-builder.yml — bundle a portable Python
extraResources:
  - from: "python-standalone/"     # download python-3.11-standalone-windows.zip, unzip here
    to: "python"
  - from: "server/python/"         # your existing Python scripts
    to: "python/scripts"
  - from: "server/python/venv/"    # pre-built venv with all pip deps
    to: "python/venv"
```

```js
// Modified pythonBridge.js for production:
function getPythonBin() {
  if (process.env.NODE_ENV !== 'development') {
    // Packaged app — use bundled standalone Python
    return path.join(process.resourcesPath, 'python', 'python.exe');
  }
  // Dev — existing venv/system Python logic unchanged
  const venvPython = path.join(PYTHON_DIR, 'venv/Scripts/python.exe');
  try { fs.accessSync(venvPython); return venvPython; } catch { return 'python'; }
}

function getScriptDir() {
  if (process.env.NODE_ENV !== 'development') {
    return path.join(process.resourcesPath, 'python', 'scripts');
  }
  return path.join(__dirname, '../python');
}
```

This is a ~50MB addition to the package (Python standalone + your pip deps), but it means the app works out of the box on Windows with no prerequisites. Acceptable for an AI-native app where users already expect large installs (YOLO weights, Whisper models, etc.).

### Model weights (Whisper, YOLO, CLIP, Florence-2)

These are large (hundreds of MB to GB range) — don't bundle them in the installer. Instead:

```js
// src/main/services/modelManager.service.ts
// Port of your existing core_infra/modelManager.js
// On first launch, check for models → prompt user to download → cache locally.

import { app } from 'electron';
import path from 'node:path';
import fs from 'node:fs/promises';

const MODEL_DIR = path.join(app.getPath('userData'), 'models');

const MODELS = {
  whisper_small: {
    filename: 'whisper-small-q5_1.bin',
    url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small-q5_1.bin',
    sizeMB: 181
  },
  yolo_v8: {
    filename: 'yolov8n.pt',
    url: 'https://github.com/ultralytics/assets/releases/download/v0.0.0/yolov8n.pt',
    sizeMB: 6
  },
  // ... etc
};

export async function ensureModel(modelKey: keyof typeof MODELS): Promise<string> {
  const model = MODELS[modelKey];
  const localPath = path.join(MODEL_DIR, model.filename);
  try {
    await fs.access(localPath);
    return localPath; // already downloaded
  } catch {
    // TODO: emit download-progress IPC event, stream model to localPath
    throw new Error(`Model ${modelKey} not found — download required`);
  }
}
```

---

## 7. Renderer (Frontend) — What Actually Changes

Your React frontend code (CaptionEditor, timeline stores, panel components) is the part that changes **least** in the migration. The only mandatory changes:

| Change | Scope | Effort |
|---|---|---|
| Replace `fetch('/api/...')` calls with `window.api.*()` IPC calls | All API calls in React components | Low — find + replace per route |
| Replace WebSocket `onmessage` progress listener with `window.api.onProgress(cb)` | Anywhere you listen for render progress | Low |
| Replace `<input type="file">` + multipart upload with `dialog.showOpenDialog` | File import | Low |
| Replace URL-based local file serving with `app://` protocol or absolute paths | Anywhere you display `http://localhost:3001/temp/...` thumbnails | Medium |
| Drop Next.js if you used it (SSR, routing) — Vite + React is better for Electron | App shell | Medium if using Next.js, none if already Vite |

The timeline Zustand store, caption editor, B-roll panel, viral dashboard components — essentially untouched.

---

## 8. Rendering: Remotion — Keep or Replace?

**Keep for caption rendering. Replace for main export.**

Remotion is genuinely excellent for what it does: React components → video frames. Your 8 caption styles (NeonPop, HinglishFire, KaraokeGlow, etc.) are React components that Remotion can render pixel-perfectly. Replacing those with FFmpeg `drawtext` filters would be a huge regression in caption quality and flexibility.

But Remotion shouldn't be the primary video compositing engine (multi-track assembly, clip arrangement, transitions) because:
- It requires spawning a headless Puppeteer/Chrome instance — a heavy dependency for a desktop app.
- It's designed for programmatic video generation, not timeline-based editing.

**Hybrid approach:**
1. FFmpeg `filter_complex` for the main compositor (trim, speed, multi-track assembly, effects chain) — already done via `ffmpegService.js`.
2. Remotion **only** for the caption overlay rendering step: generate a transparent PNG sequence of caption frames → composite onto the FFmpeg output via `-vf overlay`.

This preserves your caption style fidelity while removing Remotion from the hot path.

---

## 9. Final Recommended File Structure (Desktop App)

```
clipai-desktop/
├── electron-builder.yml
├── vite.config.ts            (renderer build)
├── package.json
│
├── src/
│   ├── main/                 ← was: server/
│   │   ├── index.ts          ← Electron entrypoint, window creation
│   │   ├── preload.ts        ← IPC bridge (exposes window.api.*)
│   │   ├── ipc/
│   │   │   ├── index.ts      ← registers all ipcMain.handle() calls
│   │   │   ├── effects.ipc.ts       ← was: routes/effects.js
│   │   │   ├── ffmpeg.ipc.ts        ← was: routes/ffmpeg.js
│   │   │   ├── transcribe.ipc.ts    ← was: routes/transcribe.js
│   │   │   ├── broll.ipc.ts         ← was: routes/broll.js
│   │   │   ├── director.ipc.ts      ← was: routes/autoedit.js + editPlan*
│   │   │   ├── export.ipc.ts        ← was: routes/export.js
│   │   │   ├── sounds.ipc.ts        ← was: routes/sounds.js
│   │   │   └── tts.ipc.ts           ← was: routes/ttsRouter.js
│   │   └── services/
│   │       ├── pythonBridge.service.ts  ← was: services/pythonBridge.js (minimal changes)
│   │       ├── ffmpeg.service.ts        ← was: services/ffmpegService.js (unchanged)
│   │       ├── llmRouter.service.ts     ← was: services/llmRouter.js (+ Claude)
│   │       ├── director.service.ts      ← was: services/editPlanGenerator.js (unchanged)
│   │       ├── editPlanContext.service.ts ← was: services/editPlanContext.js (unchanged)
│   │       ├── exportQueue.service.ts   ← was: services/bullQueue.js (p-queue, no Redis)
│   │       ├── modelManager.service.ts  ← was: services/modelManager.js (app.getPath)
│   │       └── mcpServer.service.ts     ← NEW: MCP server (see §5 above)
│   │
│   ├── renderer/             ← was: apps/web/src/ (95% unchanged)
│   │   ├── App.tsx
│   │   ├── components/       ← all existing React components, largely untouched
│   │   ├── stores/           ← Zustand stores, untouched
│   │   └── lib/
│   │       └── api.ts        ← was: fetch('/api/...') → window.api.*() IPC calls
│   │
│   └── shared/
│       └── types.ts          ← Timeline, Clip, Track, EditPlan types
│
├── python/                   ← was: server/python/ (unchanged scripts)
│   ├── venv/                 ← pip dependencies
│   ├── yolo_detect.py        ← unchanged
│   ├── smart_reframe.py      ← unchanged
│   ├── faster_whisper_transcribe.py ← unchanged
│   ├── broll_match.py        ← unchanged
│   ├── florence_tag.py       ← unchanged
│   ├── deepfilter_denoise.py ← unchanged
│   └── ...                   ← all other Python scripts, unchanged
│
└── resources/                ← bundled into the installed app
    └── python/               ← standalone Python interpreter (release only)
```

---

## 10. Migration Execution Order for AI Agents

Give your agents (Claude Code/Codex/Antigravity) tasks in this exact order — each step is independently testable before moving to the next:

1. **Electron shell + preload** — empty app that opens a window, no features yet.
2. **IPC bridge for one simple route** — port `sounds.ipc.ts` (Freesound search) first. It's a pure API call with no Python, no FFmpeg. Proves the IPC pattern works before touching heavy routes.
3. **Python bridge verification** — port `pythonBridge.service.ts`, confirm `yolo_detect.py` runs from the main process.
4. **FFmpeg IPC routes** — `ffmpeg.ipc.ts` (cut, trim, speed, extract-audio). Core editing ops.
5. **Transcription IPC** — `transcribe.ipc.ts` + whisper chain.
6. **Export queue** — `exportQueue.service.ts` with p-queue replacing Bull/Redis.
7. **B-roll + stock footage IPC** — `broll.ipc.ts` including the CLIP/Florence Python bridge.
8. **The Director (edit plan)** — `director.ipc.ts`, highest value feature, depends on all of the above being in place.
9. **MCP server** — `mcpServer.service.ts`, expose everything as MCP tools, test with Claude Desktop.
10. **Effects pipeline** — `effects.ipc.ts`, all the FFmpeg effects routes.
11. **Captions + Remotion hybrid** — caption rendering is the most complex (Remotion + ASS burn), tackle last.

---

## 11. Key Additions to the LLM Router (for Claude)

```js
// src/main/services/llmRouter.service.ts
// Extends your existing llmRouter.js with Anthropic as primary option

const ANTHROPIC_URL = 'https://api.anthropic.com/v1/messages';

async function anthropicChatCompletion(systemPrompt, userPrompt, options = {}) {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new Error('No Anthropic API key');
  const res = await fetch(ANTHROPIC_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': key,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: 'claude-sonnet-4-6',
      max_tokens: options.maxTokens || 2000,
      system: systemPrompt,
      messages: [{ role: 'user', content: userPrompt }],
    }),
  });
  if (!res.ok) throw new Error(`Anthropic error: ${res.status}`);
  const data = await res.json();
  return data.content[0].text.trim();
}

// Updated llmComplete — Claude first for complex planning, Groq for speed
export async function llmComplete(systemPrompt, userPrompt, options = {}) {
  const errors = [];

  // Use Claude for The Director (complex, multi-step planning)
  // Use Groq for simple prompt bar actions (speed matters more than quality)
  const preferSpeed = options.preferSpeed ?? false;

  if (!preferSpeed && process.env.ANTHROPIC_API_KEY) {
    try {
      const text = await withTimeout(anthropicChatCompletion(systemPrompt, userPrompt, options), 20000);
      return { text, provider: 'anthropic' };
    } catch (e) { errors.push(`Anthropic: ${e.message}`); }
  }

  if (process.env.GROQ_API_KEY) {
    try {
      const text = await withTimeout(groqChatCompletion(systemPrompt, userPrompt, options), 15000);
      return { text, provider: 'groq' };
    } catch (e) { errors.push(`Groq: ${e.message}`); }
  }

  if (process.env.CEREBRAS_API_KEY) {
    try {
      const text = await withTimeout(cerebrasChatCompletion(systemPrompt, userPrompt, options), 15000);
      return { text, provider: 'cerebras' };
    } catch (e) { errors.push(`Cerebras: ${e.message}`); }
  }

  throw new Error(`All LLM providers failed:\n${errors.join('\n')}`);
}
```

---

## Summary: What Changes vs. What Stays

| Category | Verdict |
|---|---|
| All Python ML scripts | ✅ **Keep unchanged** — they're already cross-platform |
| `pythonBridge.js` | ✅ **Minor update** — add `process.resourcesPath` resolution for packaged app |
| `llmRouter.js` | ✅ **Small addition** — add Anthropic as primary, rest unchanged |
| `editPlanGenerator.js` + `editPlanContext.js` | ✅ **Keep unchanged** — best part of the codebase |
| `aiPromptParser.js` + `actionVocabulary.js` | ✅ **Keep unchanged** |
| `ffmpegService.js`, `effects.js` | ✅ **Keep unchanged** |
| `freesoundService.js`, `brollService.js` | ✅ **Keep unchanged** |
| `transcriptionRouter.js` | ✅ **Keep unchanged** |
| Express route handlers (`req`/`res`) | 🔄 **Mechanical port** — same logic, swap transport |
| `bullQueue.js` (Redis) | ❌ **Replace** with p-queue |
| WebSocket (`global.wss`) | ❌ **Replace** with Electron IPC events |
| `http://localhost:3001/temp/...` URLs | ❌ **Replace** with `app://` protocol or absolute paths |
| Remotion (main compositor) | ❌ **Remove from export path** — keep only for caption rendering |
| ARCHITECTURE.md Rust/WASM/GPUI | ❌ **Defer to v2** — wrong priority for now |
| React UI components / Zustand stores | ✅ **Keep ~95% unchanged** |
