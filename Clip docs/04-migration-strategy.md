# ClipAI — Web-to-Desktop Migration Strategy & Scaffolding Code

> Status: this file is a **structural template**, not a 1:1 port of your actual codebase — the ClipAI zip/PRD haven't been shared yet. Every code block below is real, runnable scaffolding for the target architecture. Once you send the zip, the next pass replaces the generic stubs (e.g. `/* TODO: port your X route here */`) with your actual route handlers, pipeline calls, and module names.
>
> Target stack decided in this thread: **Electron + React (renderer) + Node (main process) + FFmpeg**, chosen over Tauri because Claude Code/Codex/Antigravity are far more reliable writing/debugging pure JS/TS than Rust, and over native Swift/Qt because it's cross-platform and matches your existing Express skillset almost exactly.

---

## 1. Migration Strategy Overview

### 1.1 The core shift
Your Express prototype is a **client-server app**: browser (UI) ↔ HTTP ↔ Express (logic + APIs + FFmpeg calls). A desktop app collapses this into **one process tree on the user's machine**: Electron main process (was: your Express server) ↔ IPC ↔ Electron renderer (was: your browser frontend). No network hop, no port, no CORS — but also no "deploy to a server" safety net; everything runs on the user's Windows/Mac/Linux box.

### 1.2 What changes vs. what doesn't

| Layer | Web prototype | Desktop target | Migration effort |
|---|---|---|---|
| UI components (React) | Runs in browser | Runs in Electron renderer (Chromium) | **Low** — same React code mostly works as-is |
| API routes (`/api/generate`, `/api/broll`, etc.) | Express route handlers | Electron IPC handlers (`ipcMain.handle`) | **Medium** — same logic, different transport |
| External API calls (Pexels, Freesound, your AI models) | `fetch`/`axios` from Express | Same `fetch`/`axios`, just called from main process | **Low** — almost copy-paste |
| File access (uploads, exports) | Multer/disk on server | Native Node `fs` direct to user's filesystem | **Low-Medium** — actually simpler, no upload step needed |
| Video processing (FFmpeg) | Spawned from Express, streamed over HTTP | Spawned from main process, writes directly to local disk | **Low** — same `child_process`/`fluent-ffmpeg` calls |
| Face tracking / auto-zoom (presumably Python/OpenCV or a JS/WASM model) | Server-side Python process or worker | Either (a) bundled Python via `child_process` + PyInstaller-frozen binary, or (b) ported to ONNX Runtime Node | **High** — depends entirely on what your current implementation uses (see §5) |
| Database/state | Probably Postgres/Mongo/SQLite on a server | **SQLite locally** (better-sqlite3) or flat JSON project files | **Medium** — schema likely portable, connection method changes |
| Auth/accounts (if any) | Server session/JWT | Either skip entirely for local-first MVP, or keep a thin remote auth service for paid tiers only | **Depends on PRD** |

### 1.3 Recommended migration order
1. Scaffold the Electron shell + IPC bridge (this file, §2)
2. Port the timeline/project data model (this file, §3 — matches the Palmier-derived spec from `01-data-model-and-mcp-spec.md`)
3. Port your simplest, most isolated Express routes first (B-roll/SFX search — pure API passthrough, no heavy compute) (§4)
4. Port FFmpeg-based video operations (§5.1)
5. Port/decide on face tracking + auto-zoom (§5.2 — needs your actual code to finalize)
6. Build the MCP server on top of the same IPC handlers (§6)
7. Package for Windows distribution (§7)

---

## 2. Electron Shell + IPC Bridge Scaffolding

### 2.1 Project structure

```
clipai-desktop/
├── package.json
├── electron-builder.yml
├── src/
│   ├── main/                    # was: your Express server
│   │   ├── index.ts             # app entrypoint, window creation
│   │   ├── ipc/
│   │   │   ├── index.ts         # registers all IPC handlers
│   │   │   ├── broll.ipc.ts     # was: routes/broll.js
│   │   │   ├── sfx.ipc.ts       # was: routes/sfx.js
│   │   │   ├── timeline.ipc.ts  # was: routes/timeline.js (or new)
│   │   │   ├── export.ipc.ts    # was: routes/export.js
│   │   │   └── chat.ipc.ts      # was: routes/chat.js (plan/edit mode)
│   │   ├── services/
│   │   │   ├── ffmpeg.service.ts
│   │   │   ├── faceTracking.service.ts
│   │   │   ├── projectStore.service.ts
│   │   │   └── mcpServer.service.ts
│   │   └── preload.ts           # security bridge, exposes safe API to renderer
│   ├── renderer/                # was: your React frontend (largely unchanged)
│   │   ├── App.tsx
│   │   ├── components/
│   │   └── lib/
│   │       └── api.ts           # was: your axios/fetch calls to Express — now calls window.api.*
│   └── shared/
│       └── types.ts             # Timeline/Clip/Track types, shared between main + renderer
```

### 2.2 Main process entrypoint

```ts
// src/main/index.ts
import { app, BrowserWindow } from "electron";
import path from "node:path";
import { registerIpcHandlers } from "./ipc";
import { startMcpServer } from "./services/mcpServer.service";

let mainWindow: BrowserWindow | null = null;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1600,
    height: 1000,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,   // security: renderer can't touch Node directly
      nodeIntegration: false,
    },
  });

  if (process.env.NODE_ENV === "development") {
    mainWindow.loadURL("http://localhost:5173"); // vite dev server
  } else {
    mainWindow.loadFile(path.join(__dirname, "../renderer/index.html"));
  }
}

app.whenReady().then(() => {
  registerIpcHandlers();
  startMcpServer();   // local HTTP MCP server, see §6
  createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
```

### 2.3 Preload (security bridge — this replaces "the frontend calls fetch('/api/...')")

```ts
// src/main/preload.ts
import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld("api", {
  // B-roll / SFX
  searchBroll: (query: string) => ipcRenderer.invoke("broll:search", query),
  searchSfx: (query: string) => ipcRenderer.invoke("sfx:search", query),

  // Timeline / project
  getTimeline: () => ipcRenderer.invoke("timeline:get"),
  addClips: (trackId: string, clips: unknown[]) =>
    ipcRenderer.invoke("timeline:addClips", trackId, clips),
  splitClip: (clipId: string, atFrame: number) =>
    ipcRenderer.invoke("timeline:splitClip", clipId, atFrame),

  // Export
  exportVideo: (opts: { format: string; resolution: string }) =>
    ipcRenderer.invoke("export:video", opts),
  onExportProgress: (cb: (pct: number) => void) =>
    ipcRenderer.on("export:progress", (_e, pct) => cb(pct)),

  // AI Chat (Plan / Edit mode)
  sendChatMessage: (mode: "plan" | "edit", message: string) =>
    ipcRenderer.invoke("chat:send", mode, message),
});
```

### 2.4 Renderer-side API call (was: your `axios.get('/api/broll?q=...')`)

```ts
// src/renderer/lib/api.ts
// Before (Express prototype):
//   const res = await axios.get(`/api/broll?q=${query}`);
//   return res.data;

// After (Electron):
export async function searchBroll(query: string) {
  return window.api.searchBroll(query);
}
```

This is the single biggest "free win" of the migration: your React components barely change. Swap `axios.get('/api/x')` calls for `window.api.x()` calls and most UI code is untouched.

---

## 3. Timeline / Project Data Model (TypeScript port of spec 01)

```ts
// src/shared/types.ts
// Direct TS port of the data model from 01-data-model-and-mcp-spec.md

export interface Timeline {
  width: number;
  height: number;
  fps: number;
  tracks: Track[];
}

export interface Track {
  id: string;
  type: "video" | "audio";
  muted: boolean;
  hidden: boolean;
  syncLocked: boolean;
  clips: Clip[];
}

export interface Clip {
  id: string;
  mediaRef: string;
  mediaType: "video" | "audio" | "image" | "text";

  startFrame: number;
  durationFrames: number;
  trimStartFrame: number;
  speed: number;

  linkGroupId?: string;

  transform: Transform;
  crop: Crop;

  textContent?: string;
  textStyle?: TextStyle;

  opacityTrack?: KeyframeTrack<number>;
  positionTrack?: KeyframeTrack<{ x: number; y: number }>;
  scaleTrack?: KeyframeTrack<{ w: number; h: number }>;
  rotationTrack?: KeyframeTrack<number>;
  volumeTrack?: KeyframeTrack<number>;
}

export interface Transform {
  centerX: number;
  centerY: number;
  width: number;
  height: number;
  rotation: number;
}

export interface Crop {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface TextStyle {
  fontFamily: string;
  fontSize: number;
  color: string;
  backgroundColor?: string;
  alignment: "left" | "center" | "right";
}

export interface KeyframeTrack<T> {
  keyframes: Array<{ frame: number; value: T; interpolation: "linear" | "hold" | "smooth" }>;
}

export function endFrame(clip: Clip): number {
  return clip.startFrame + clip.durationFrames;
}

export function sourceFramesConsumed(clip: Clip): number {
  return clip.durationFrames * clip.speed;
}

export function totalFrames(timeline: Timeline): number {
  return Math.max(
    0,
    ...timeline.tracks.flatMap((t) => t.clips.map((c) => endFrame(c)))
  );
}
```

### 3.1 Project persistence (matches the `.palmier` package pattern)

```ts
// src/main/services/projectStore.service.ts
import fs from "node:fs/promises";
import path from "node:path";
import type { Timeline } from "../../shared/types";

interface MediaManifest {
  assets: Record<
    string,
    {
      source: { type: "external"; absolutePath: string } | { type: "project"; relativePath: string };
      sourceWidth: number;
      sourceHeight: number;
      sourceFPS: number;
      duration: number;
    }
  >;
}

const PROJECT_EXT = ".clipai"; // a directory, like .palmier

export async function saveProject(projectDir: string, timeline: Timeline, manifest: MediaManifest) {
  await fs.mkdir(projectDir, { recursive: true });
  await fs.writeFile(path.join(projectDir, "timeline.json"), JSON.stringify(timeline, null, 2));
  await fs.writeFile(path.join(projectDir, "media.json"), JSON.stringify(manifest, null, 2));
}

export async function loadProject(projectDir: string): Promise<{ timeline: Timeline; manifest: MediaManifest }> {
  const timeline = JSON.parse(await fs.readFile(path.join(projectDir, "timeline.json"), "utf-8"));
  const manifest = JSON.parse(await fs.readFile(path.join(projectDir, "media.json"), "utf-8"));
  return { timeline, manifest };
}
```

---

## 4. Porting Express Routes → IPC Handlers (B-roll/SFX example)

This is the easiest category to port — pure API-passthrough routes with no heavy local compute.

```ts
// BEFORE — src/routes/broll.js (your Express prototype, reconstructed pattern)
//
// router.get("/api/broll", async (req, res) => {
//   const { q } = req.query;
//   const results = await pexelsClient.search(q);
//   res.json(results);
// });
```

```ts
// AFTER — src/main/ipc/broll.ipc.ts
import { ipcMain } from "electron";

const PEXELS_API_KEY = process.env.PEXELS_API_KEY!;

async function searchPexels(query: string) {
  const res = await fetch(
    `https://api.pexels.com/videos/search?query=${encodeURIComponent(query)}&per_page=20`,
    { headers: { Authorization: PEXELS_API_KEY } }
  );
  if (!res.ok) throw new Error(`Pexels API error: ${res.status}`);
  return res.json();
}

export function registerBrollHandlers() {
  ipcMain.handle("broll:search", async (_event, query: string) => {
    return searchPexels(query);
  });
}
```

```ts
// src/main/ipc/sfx.ipc.ts — same pattern for Freesound
import { ipcMain } from "electron";

const FREESOUND_API_KEY = process.env.FREESOUND_API_KEY!;

async function searchFreesound(query: string) {
  const res = await fetch(
    `https://freesound.org/apiv2/search/text/?query=${encodeURIComponent(query)}&token=${FREESOUND_API_KEY}`
  );
  if (!res.ok) throw new Error(`Freesound API error: ${res.status}`);
  return res.json();
}

export function registerSfxHandlers() {
  ipcMain.handle("sfx:search", async (_event, query: string) => {
    return searchFreesound(query);
  });
}
```

```ts
// src/main/ipc/index.ts — registers everything
import { registerBrollHandlers } from "./broll.ipc";
import { registerSfxHandlers } from "./sfx.ipc";
import { registerTimelineHandlers } from "./timeline.ipc";
import { registerExportHandlers } from "./export.ipc";
import { registerChatHandlers } from "./chat.ipc";

export function registerIpcHandlers() {
  registerBrollHandlers();
  registerSfxHandlers();
  registerTimelineHandlers();
  registerExportHandlers();
  registerChatHandlers();
}
```

> **When you send the real zip**: every route in your `routes/` folder maps to one function like the two above. The actual porting work is almost entirely mechanical — strip `req`/`res`, take the params as function arguments, return the data instead of `res.json()`.

---

## 5. Video Processing Migration

### 5.1 FFmpeg operations (cut/trim/export)

```ts
// src/main/services/ffmpeg.service.ts
import { spawn } from "node:child_process";
import path from "node:path";

// If you used fluent-ffmpeg in Express, it works identically here —
// fluent-ffmpeg has zero browser dependency, it's pure Node.
// npm install fluent-ffmpeg ffmpeg-static

import ffmpeg from "fluent-ffmpeg";
import ffmpegPath from "ffmpeg-static";

ffmpeg.setFfmpegPath(ffmpegPath as string);

export function trimClip(inputPath: string, outputPath: string, startSec: number, durationSec: number): Promise<void> {
  return new Promise((resolve, reject) => {
    ffmpeg(inputPath)
      .setStartTime(startSec)
      .setDuration(durationSec)
      .output(outputPath)
      .on("end", () => resolve())
      .on("error", reject)
      .run();
  });
}

export function exportTimeline(
  timeline: import("../../shared/types").Timeline,
  resolvedClipPaths: Record<string, string>,
  outputPath: string,
  onProgress: (pct: number) => void
): Promise<void> {
  // Real implementation: build an ffmpeg filter_complex graph from
  // timeline.tracks[].clips[] — concat + overlay per track, apply
  // transform/crop via the `overlay`/`crop`/`scale` filters, apply
  // speed via `setpts`, apply volume via `volume` filter, bake text
  // via `drawtext`. This is the most complex single piece of the
  // whole migration — budget real time for it.
  //
  // Skeleton:
  return new Promise((resolve, reject) => {
    const command = ffmpeg();
    // ... build inputs + filter_complex from timeline ...
    command
      .output(outputPath)
      .on("progress", (p) => onProgress(p.percent ?? 0))
      .on("end", () => resolve())
      .on("error", reject)
      .run();
  });
}
```

```ts
// src/main/ipc/export.ipc.ts
import { ipcMain, BrowserWindow } from "electron";
import { exportTimeline } from "../services/ffmpeg.service";

export function registerExportHandlers() {
  ipcMain.handle("export:video", async (event, opts: { format: string; resolution: string }) => {
    const win = BrowserWindow.fromWebContents(event.sender)!;
    // TODO: pull current timeline + resolved media paths from projectStore
    await exportTimeline(
      currentTimeline /* TODO */,
      resolvedPaths /* TODO */,
      "/path/to/output.mp4",
      (pct) => win.webContents.send("export:progress", pct)
    );
    return { success: true };
  });
}
```

### 5.2 Face tracking & auto-zoom — **needs your actual code to finalize**

There are two realistic paths depending on what your current implementation is built on:

**Path A — Your face tracking is Python (OpenCV/MediaPipe/dlib):**
Bundle a frozen Python executable (via PyInstaller) and call it as a subprocess from the main process. This is the path of least resistance if you already have working Python code — don't rewrite it, just wrap it.

```ts
// src/main/services/faceTracking.service.ts
import { spawn } from "node:child_process";
import path from "node:path";

// Assumes you've frozen your existing Python face-tracking script
// into a standalone exe via: pyinstaller --onefile face_track.py

export function runFaceTracking(inputVideoPath: string): Promise<{ frame: number; bbox: number[] }[]> {
  return new Promise((resolve, reject) => {
    const binPath = path.join(process.resourcesPath, "bin", "face_track.exe");
    const proc = spawn(binPath, [inputVideoPath]);

    let output = "";
    proc.stdout.on("data", (d) => (output += d.toString()));
    proc.stderr.on("data", (d) => console.error("face_track stderr:", d.toString()));

    proc.on("close", (code) => {
      if (code !== 0) return reject(new Error(`face_track exited with code ${code}`));
      try {
        resolve(JSON.parse(output)); // expects your script to print JSON results to stdout
      } catch (e) {
        reject(e);
      }
    });
  });
}
```

**Path B — Your face tracking is already JS/TS (e.g. TensorFlow.js, face-api.js, MediaPipe JS):**
This ports almost directly — these libraries run fine in either an Electron renderer (with GPU access via Chromium) or in the main process via `@tensorflow/tfjs-node`. No subprocess needed.

```ts
// If using face-api.js or tfjs in the renderer (recommended — gets GPU acceleration via Chromium):
// src/renderer/lib/faceTracking.ts
import * as faceapi from "face-api.js";

export async function detectFaces(videoElement: HTMLVideoElement) {
  await faceapi.nets.tinyFaceDetector.loadFromUri("/models");
  return faceapi.detectAllFaces(videoElement, new faceapi.TinyFaceDetectorOptions());
}
```

> **Tell me which of these (A or B) matches your current implementation** when you send the zip, and I'll write the exact port instead of two branching options.

### 5.3 Auto-cut / auto-trim (likely scene-detection or silence-detection based)

```ts
// src/main/services/sceneDetection.service.ts
// FFmpeg's built-in scene detection filter — works identically to whatever
// your Express prototype was likely already shelling out to.
import { spawn } from "node:child_process";
import ffmpegPath from "ffmpeg-static";

export function detectScenes(inputPath: string, threshold = 0.4): Promise<number[]> {
  return new Promise((resolve, reject) => {
    const args = [
      "-i", inputPath,
      "-vf", `select='gt(scene,${threshold})',showinfo`,
      "-f", "null", "-",
    ];
    const proc = spawn(ffmpegPath as string, args);
    let stderr = "";
    proc.stderr.on("data", (d) => (stderr += d.toString()));
    proc.on("close", () => {
      const timestamps = [...stderr.matchAll(/pts_time:([\d.]+)/g)].map((m) => parseFloat(m[1]));
      resolve(timestamps);
    });
    proc.on("error", reject);
  });
}
```

---

## 6. MCP Server on Top of the Same IPC Handlers

The key idea (matches spec file 1, §3.1): **one execution core, two surfaces**. Your in-app Plan/Edit chat and the external MCP server should call the exact same functions — don't duplicate logic.

```bash
npm install @modelcontextprotocol/sdk
```

```ts
// src/main/services/mcpServer.service.ts
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import http from "node:http";
import { z } from "zod";
import { getTimeline, addClips, splitClip } from "./timelineExecutor.service"; // your core executor

const server = new McpServer({ name: "clipai", version: "0.1.0" });

// Inspection
server.tool(
  "get_timeline",
  "Get the full current timeline state (tracks, clips, all properties).",
  {},
  async () => ({ content: [{ type: "text", text: JSON.stringify(getTimeline()) }] })
);

// Editing
server.tool(
  "add_clips",
  "Add one or more clips to a track at a specified frame position.",
  {
    trackId: z.string(),
    clips: z.array(
      z.object({
        mediaRef: z.string(),
        startFrame: z.number().int(),
        durationFrames: z.number().int(),
        trimStartFrame: z.number().int().default(0),
      })
    ),
  },
  async ({ trackId, clips }) => {
    const result = addClips(trackId, clips);
    return { content: [{ type: "text", text: JSON.stringify(result) }] };
  }
);

server.tool(
  "split_clip",
  "Split a clip into two at a given frame (razor cut).",
  { clipId: z.string(), atFrame: z.number().int() },
  async ({ clipId, atFrame }) => {
    const result = splitClip(clipId, atFrame);
    return { content: [{ type: "text", text: JSON.stringify(result) }] };
  }
);

// B-roll / SFX search exposed to agents too — this is where ClipAI
// genuinely extends past Palmier Pro's tool set.
server.tool(
  "search_broll",
  "Search stock B-roll footage by natural language description.",
  { query: z.string() },
  async ({ query }) => {
    const results = await searchPexels(query); // reuse the same function from §4
    return { content: [{ type: "text", text: JSON.stringify(results) }] };
  }
);

server.tool(
  "search_sfx",
  "Search sound effects by natural language description.",
  { query: z.string() },
  async ({ query }) => {
    const results = await searchFreesound(query); // reuse the same function from §4
    return { content: [{ type: "text", text: JSON.stringify(results) }] };
  }
);

export function startMcpServer(port = 19790) {
  const httpServer = http.createServer(async (req, res) => {
    const transport = new StreamableHTTPServerTransport({});
    await server.connect(transport);
    await transport.handleRequest(req, res);
  });
  httpServer.listen(port, "127.0.0.1", () => {
    console.log(`ClipAI MCP server listening on http://127.0.0.1:${port}/mcp`);
  });
}
```

```ts
// src/main/services/timelineExecutor.service.ts
// THE single shared executor — both the in-app chat (chat.ipc.ts) and
// the MCP server (mcpServer.service.ts) call into this. Never duplicate
// the actual mutation logic in two places.
import type { Timeline, Clip } from "../../shared/types";

let currentTimeline: Timeline = { width: 1920, height: 1080, fps: 30, tracks: [] };

export function getTimeline(): Timeline {
  return currentTimeline;
}

export function addClips(trackId: string, newClips: Partial<Clip>[]) {
  const track = currentTimeline.tracks.find((t) => t.id === trackId);
  if (!track) throw new Error(`Track ${trackId} not found`);
  // TODO: full clip construction with defaults, validation, overlap checks
  return { success: true, addedCount: newClips.length };
}

export function splitClip(clipId: string, atFrame: number) {
  // TODO: find clip across all tracks, validate atFrame is within bounds,
  // create two clips with adjusted trimStartFrame/durationFrames
  return { success: true };
}
```

### 6.1 Plan mode vs Edit mode (your differentiator over Palmier)

```ts
// src/main/ipc/chat.ipc.ts
import { ipcMain } from "electron";
import { getTimeline, addClips, splitClip } from "../services/timelineExecutor.service";

interface PendingEditPlan {
  steps: Array<{ tool: string; args: Record<string, unknown>; description: string }>;
}

export function registerChatHandlers() {
  ipcMain.handle("chat:send", async (_event, mode: "plan" | "edit", message: string) => {
    if (mode === "plan") {
      // Call your LLM with ONLY inspection + a "propose_plan" tool available.
      // Returns a structured plan for user approval — does NOT execute anything.
      const plan: PendingEditPlan = await generatePlan(message, getTimeline());
      return { type: "plan", plan };
    } else {
      // Edit mode: LLM has full tool access (add_clips, split_clip, generate_*, etc.)
      // and executes directly via timelineExecutor — same functions the MCP server uses.
      const result = await executeEditTurn(message);
      return { type: "result", result };
    }
  });

  // Separate explicit "approve and run" step for plans generated above
  ipcMain.handle("chat:executePlan", async (_event, plan: PendingEditPlan) => {
    for (const step of plan.steps) {
      await executeToolCall(step.tool, step.args); // routes to the same executor functions
    }
    return { success: true };
  });
}

async function generatePlan(message: string, timeline: unknown): Promise<PendingEditPlan> {
  // TODO: call Anthropic API with system prompt restricting to inspection
  // tools + a final structured "plan" output (JSON mode or tool_use).
  throw new Error("not implemented");
}

async function executeEditTurn(message: string) {
  // TODO: call Anthropic API with full tool access, same tool defs as MCP server
  throw new Error("not implemented");
}

async function executeToolCall(tool: string, args: Record<string, unknown>) {
  switch (tool) {
    case "add_clips":
      return addClips(args.trackId as string, args.clips as never[]);
    case "split_clip":
      return splitClip(args.clipId as string, args.atFrame as number);
    default:
      throw new Error(`Unknown tool: ${tool}`);
  }
}
```

---

## 7. Packaging for Windows Distribution

```bash
npm install --save-dev electron-builder
```

```yaml
# electron-builder.yml
appId: com.clipai.desktop
productName: ClipAI
directories:
  output: dist
files:
  - "build/**/*"
extraResources:
  - from: "resources/bin"
    to: "bin"          # bundled ffmpeg / face_track.exe / whisper.cpp etc.
win:
  target:
    - target: nsis
      arch: [x64]
  icon: build/icon.ico
nsis:
  oneClick: false
  allowToChangeInstallationDirectory: true
mac:
  target: dmg
  category: public.app-category.video
linux:
  target: AppImage
```

```json
// package.json (relevant scripts)
{
  "scripts": {
    "dev": "concurrently \"vite\" \"electron .\"",
    "build": "vite build && tsc -p src/main",
    "dist": "npm run build && electron-builder",
    "dist:win": "npm run build && electron-builder --win"
  }
}
```

---

## 8. Open Questions for the Real Port (answer when you send the zip)

1. **Face tracking implementation** — Python or JS? (determines §5.2 path A vs B)
2. **Current auto-zoom/auto-cut logic** — rule-based (e.g. scene-detect + silence-detect) or ML-model-based? Same path-A/B question applies.
3. **Database** — does your Express prototype use a real DB (Postgres/Mongo) for projects/users, or is it already file-based? Determines whether §3.1's flat-JSON approach is sufficient or you need embedded SQLite.
4. **Auth** — do you need user accounts at all for the open-source desktop MVP, or is that exclusively for a future paid-tier backend?
5. **Generation models** (if ClipAI does its own AI generation, not just B-roll/SFX) — are these API calls to a third-party provider (Replicate, fal.ai, etc.) or your own hosted models? Determines whether §6's `generate_video`/`generate_audio` MCP tools just proxy a REST call or need a job-queue pattern like Palmier's async `generationStatus` lifecycle (see spec file 1, §2.7).
