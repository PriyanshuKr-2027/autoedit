# Palmier Pro — Data Model & MCP Tool Schema (Reference Spec)

> Source: derived from the public `palmier-io/palmier-pro` GitHub repository (Swift, GPLv3) and its DeepWiki architecture docs, as of June 2026. This is a **conceptual spec**, not copied Swift code — use it as the blueprint for ClipAI's own data model and MCP server, implemented in your own stack (Node/Rust/whatever you land on).

---

## 1. Core Philosophy

- **Frame-based timing.** Every time value on the timeline is stored in **frames**, not seconds or milliseconds. `frame = seconds × fps`. This avoids floating-point drift across long edits and keeps the AI agent's math simple and exact.
- **Normalized spatial coordinates (0.0–1.0).** Position, scale, and crop are stored relative to canvas size, not in pixels. This means a project can be resized (1080p → 4K) without re-authoring every transform/keyframe.
- **Separation of "the edit" vs "the files".** The *Timeline* describes structure (what happens when). The *Media Manifest* describes the actual files/assets. They're two separate serialized documents that reference each other by ID.

This separation is the single most important idea to copy — it's what lets AI agents reason about/edit a project without needing to touch raw media files directly.

---

## 2. Data Model

### 2.1 Timeline (root object)

```ts
interface Timeline {
  width: number;       // canvas width, e.g. 1920
  height: number;      // canvas height, e.g. 1080
  fps: number;          // default 30
  tracks: Track[];       // ordered array
  // totalFrames = max(endFrame) across all tracks — computed, not stored
}
```

### 2.2 Track

A horizontal layer containing non-overlapping clips.

```ts
interface Track {
  id: string;
  type: "video" | "audio";   // ClipType
  muted: boolean;
  hidden: boolean;
  syncLocked: boolean;       // if true, included in ripple-shift calculations
  clips: Clip[];
}
```

Note: tracks are stored top-to-bottom in the array but **composited bottom-to-top** (last track in array = bottom layer, renders first). Keep this inverted-render-order quirk in mind if you copy it — or just pick top-to-bottom = top layer for your own implementation, which is more intuitive.

### 2.3 Clip — the fundamental unit

```ts
interface Clip {
  id: string;
  mediaRef: string;          // points to a MediaAsset id
  mediaType: "video" | "audio" | "image" | "text";

  // Timing (all in frames)
  startFrame: number;        // absolute position on the timeline
  durationFrames: number;    // visible length on the timeline
  trimStartFrame: number;    // frames skipped from start of source media
  speed: number;              // playback rate multiplier (2.0 = double speed)

  // endFrame = startFrame + durationFrames
  // sourceFramesConsumed = durationFrames * speed

  linkGroupId?: string;      // ties video+audio clips together for sync moves

  // Spatial (normalized 0.0–1.0)
  transform: Transform;
  crop: Crop;

  // Text-only
  textContent?: string;
  textStyle?: TextStyle;

  // Animation
  opacityTrack?: KeyframeTrack<number>;
  positionTrack?: KeyframeTrack<{x:number,y:number}>;
  scaleTrack?: KeyframeTrack<{w:number,h:number}>;
  rotationTrack?: KeyframeTrack<number>;
  cropTrack?: KeyframeTrack<Crop>;
  volumeTrack?: KeyframeTrack<number>;
}
```

### 2.4 Transform & Crop (normalized coordinate system)

```ts
interface Transform {
  centerX: number;   // 0.5 = exact horizontal center
  centerY: number;   // 0.5 = exact vertical center
  width: number;      // scale relative to canvas width
  height: number;     // scale relative to canvas height
  rotation: number;   // degrees, clockwise
}

interface Crop {
  x: number; y: number; width: number; height: number; // 0.0–1.0 sub-rectangle of source
}
```

### 2.5 Keyframes

```ts
interface KeyframeTrack<T> {
  keyframes: Keyframe<T>[];
}

interface Keyframe<T> {
  frame: number;
  value: T;
  interpolation: "linear" | "hold" | "smooth"; // smooth = ease-in/out
}
```

Animatable property categories:
- **Scalar**: opacity, rotation, volume
- **Pair**: position (x,y), scale (w,h)
- **Complex**: crop

Sampling: `track.sample(at: currentFrame, fallback: staticValue)` interpolates between the two nearest keyframes (or returns the static value if no track exists).

### 2.6 TextStyle / TextLayout

```ts
interface TextStyle {
  fontFamily: string;
  fontSize: number;       // scaled relative to a referenceCanvasHeight of 1080
  color: string;           // hex
  backgroundColor?: string;
  borderColor?: string;
  alignment: "left" | "center" | "right";
  // ... bold/italic/underline as needed
}
```
Font sizes scale relative to a fixed 1080px reference height so text stays proportionally correct at any export resolution.

### 2.7 MediaAsset (the "files" side)

```ts
interface MediaAsset {
  id: string;
  sourceWidth: number;
  sourceHeight: number;
  sourceFPS: number;
  duration: number;          // seconds
  generationStatus?: "generating" | "downloading" | "completed" | "failed";
  generationInput?: GenerationInput; // present only if AI-generated
}

interface GenerationInput {
  prompt: string;
  modelId: string;          // e.g. "seedance-2", "kling-3", "nano-banana-pro"
  parameters: Record<string, any>;
}
```

### 2.8 MediaManifest (persistence)

```ts
interface MediaManifest {
  assets: Record<string /*assetId*/, {
    source: { type: "external"; absolutePath: string }
           | { type: "project"; relativePath: string }; // bundled inside project package
    asset: MediaAsset;
  }>;
}
```

### 2.9 Project persistence format

Palmier Pro uses a `.palmier` file **package** (a directory, like `.app` or `.fcpbundle`) containing:
- `project.json` — the serialized `Timeline`
- `media.json` — the serialized `MediaManifest`
- bundled media files (for assets stored as `.project(relativePath:)`)

**Recommendation for ClipAI**: copy this pattern exactly — a project-package format (could be a zip or a folder) with `timeline.json` + `media.json` + bundled assets. It makes projects portable and makes "give the AI the whole project" trivial (just read two JSON files).

---

## 3. MCP Tool Schema

Palmier Pro exposes a **local HTTP MCP server** (port `19789` in their case — pick your own) that shares the exact same tool definitions and system prompt as their in-app chat. This "one schema, two surfaces" design is worth copying directly.

### 3.1 Architecture pattern

```
[In-app Chat Panel] ─┐
                      ├─→ ToolExecutor ──→ mutates EditorState/Timeline
[External MCP Client]─┘        ↑
                         validates args (LLMs are imprecise)
                         applies safe mutations
```

Both surfaces route through one **ToolExecutor** that:
1. Validates LLM-generated arguments against the tool's JSON Schema
2. Applies the mutation to the in-memory project state
3. Returns a structured result back to the LLM

**Copy this pattern**: don't write two separate code paths for "in-app AI" and "external MCP AI" — implement one executor, expose it twice (once as in-process function calls for your chat UI, once as MCP tools over HTTP/stdio).

### 3.2 Tool categories & tool list

| Category | Tools | Purpose |
|---|---|---|
| **Inspection** | `get_timeline`, `inspect_media`, `search_media` | Read current track/clip state, sample frames from video, semantic search over footage |
| **Editing** | `add_clips`, `move_clips`, `split_clip`, `set_clip_properties` | Direct timeline manipulation |
| **Generation** | `generate_video`, `generate_audio`, `upscale_media` | Trigger async AI generation jobs |
| **Organization** | `create_folder`, `move_to_folder`, `rename_media` | Manage media library hierarchy |

### 3.3 Example tool schema shape (reconstructed pattern — write your own exact field names)

```json
{
  "name": "add_clips",
  "description": "Add one or more clips to a track at a specified frame position.",
  "input_schema": {
    "type": "object",
    "properties": {
      "trackId": { "type": "string" },
      "clips": {
        "type": "array",
        "items": {
          "type": "object",
          "properties": {
            "mediaRef": { "type": "string" },
            "startFrame": { "type": "integer" },
            "durationFrames": { "type": "integer" },
            "trimStartFrame": { "type": "integer", "default": 0 }
          },
          "required": ["mediaRef", "startFrame", "durationFrames"]
        }
      }
    },
    "required": ["trackId", "clips"]
  }
}
```

```json
{
  "name": "split_clip",
  "description": "Split a clip into two clips at a given frame (razor cut).",
  "input_schema": {
    "type": "object",
    "properties": {
      "clipId": { "type": "string" },
      "atFrame": { "type": "integer" }
    },
    "required": ["clipId", "atFrame"]
  }
}
```

```json
{
  "name": "search_media",
  "description": "Semantic search over indexed video/audio: find shots matching a visual description or spoken phrase.",
  "input_schema": {
    "type": "object",
    "properties": {
      "query": { "type": "string" },
      "mode": { "type": "string", "enum": ["visual", "transcript", "both"] }
    },
    "required": ["query"]
  }
}
```

### 3.4 System prompt / "core model" rules

Palmier Pro's agent system prompt encodes a few critical ground-truth rules the LLM needs to operate correctly. Copy this idea — bake your own equivalents in:

- **All timing is in frames** (seconds × fps) — never let the model reason in raw seconds when calling tools.
- **Generative video/image models cannot render readable text** — the agent should not be asked to generate clips with legible on-screen text via a diffusion model; use the Text clip type instead.
- Tool outputs should be structured enough that the LLM doesn't have to re-derive state (e.g. `get_timeline` should return full track/clip JSON, not a vague summary).

### 3.5 Plan vs Edit mode mapping (for ClipAI specifically)

Your **Plan mode / Edit mode** split maps naturally onto this architecture:
- **Plan mode** → mostly **Inspection** tools (`get_timeline`, `search_media`, `inspect_media`) plus a "propose" tool that returns a structured edit plan *without* executing it (e.g. `propose_edit_plan` returning a list of pending tool calls for user approval).
- **Edit mode** → **Editing**, **Generation**, **Organization** tools executed directly against the ToolExecutor, same as Palmier's flow.

This gives you a clean differentiator: Palmier Pro's agent always executes directly. A **plan-first, approve, then execute** mode is a genuine feature improvement over what they have today — worth highlighting in your PRD.

### 3.6 Distribution pattern

- HTTP MCP server bundled into the app, started automatically when the app launches, listening on localhost only.
- For Claude Desktop specifically, they ship an **`.mcpb` (Desktop Extension) bundle** containing a small Node.js shim (`mcp-remote`) that bridges Claude Desktop's stdio-based MCP client to the app's local HTTP server. This is a good pattern to copy if you want one-click install in Claude Desktop later — it's a thin Node wrapper, easy to replicate.
