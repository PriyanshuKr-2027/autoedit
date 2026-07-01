# Palmier Pro — Full Feature Spec (Editing, Generation, Search, Export)

> Everything Palmier Pro does outside of the data model, MCP schema, and base UI layout (covered in the other two spec files). Use this as a feature checklist for ClipAI's PRD — what to match, what to skip (their own admitted gaps), and where ClipAI can go further.

---

## 1. Core Editing Operations (the "full professional editor" claim)

| Feature | Notes |
|---|---|
| Multi-track compositing | Unlimited video + audio tracks, bottom-to-top composite order |
| Trim | Drag clip edges; `[`/`]` to trim to playhead |
| Split / Razor | `C` tool, click on a clip to cut at that frame |
| Ripple delete | `Shift+Delete`, closes the gap, shifts subsequent clips + sync-locked tracks |
| Ripple insert | Pushes existing clips forward to make room |
| Delete gap | Removes empty space between two clips without affecting clip content |
| Speed | Playback rate multiplier per clip (e.g. 2.0× = double speed); affects how much source media is consumed |
| Opacity | Per-clip, keyframeable |
| Transform | Position (normalized centerX/Y), scale (w/h), rotation — all keyframeable, with on-canvas drag handles |
| Crop | 3×3 grid overlay, normalized 0–1 sub-rectangle, keyframeable |
| Keyframes | Linear / hold / smooth (ease) interpolation; applies to opacity, position, scale, rotation, crop, volume |
| Fade in/out | Drag "knee" handles at clip start/end (audio and video) |
| Audio volume keyframes | Cmd+Click directly on waveform to add a point |
| Linked clip groups | Video+audio (or any group) move/trim together via `linkGroupId`, with drift detection |
| Frame-accurate playback | Exact frame seeking and preview, not just rough timestamp scrubbing |
| Snapping | Sticky snap-to-clip-edges and snap-to-playhead during drags |
| Timeline range selection | Shift-drag the ruler to select a range, used for "delete range" / "export selection" |

### What Palmier Pro explicitly does **not** have yet (their own FAQ admission):
1. Effects
2. Transitions
3. Color grading
4. Masking
5. Graphics

**This is your opening.** If ClipAI ships even basic versions of these (cross-dissolve transitions, a LUT/color-wheel panel, simple masking, title/graphic templates), you're already ahead of Palmier Pro on raw editor capability while matching their AI-native workflow story.

---

## 2. Built-in Generative AI

- **In-timeline generation**: AI-generated video/image/audio lands directly as a clip on the timeline — no separate "generation app" you export from and re-import.
- **Supported models** (as of their public docs): Seedance 2, Kling 3, Grok, Veo (video); Nano Banana Pro, GPT-image-2 (image). They note they "constantly push updates for more."
- **In-line replace**: regenerate/replace the source media of an existing clip without redoing its timeline placement, trims, transforms, or keyframes — only the underlying asset swaps.
- **AI Edit tab** (in Inspector): per-clip generative actions —
  - Replace clip source on timeline vs. create a new separate asset (toggle)
  - Use full source media vs. just the trimmed/visible portion (toggle)
  - Upscale
  - Re-run a previous generation with tweaked parameters
- **Async generation pipeline**: generation jobs run in the background; `MediaAsset.generationStatus` tracks `.generating → .downloading → .completed/.failed`, with the UI showing a placeholder/progress state on the timeline clip until ready.
- **GenerationInput preserved**: original prompt + model ID + parameters are stored with the asset, so re-running/iterating later doesn't lose the generation history. **Copy this — it directly solves the "regenerate without losing context" pain point you already identified as a competitive issue with Higgsfield/Runway-style tools.**

### Where ClipAI's existing features map in:
- Your **B-roll sourcing (Pexels)** and **SFX sourcing (Freesound)** are a *different* category from Palmier's "generate from scratch" models — they're stock/library retrieval, not generation. Palmier doesn't have this at all. This is a genuine differentiator: a unified search across "AI-generate it" + "find existing stock footage/SFX" in one panel is something Palmier doesn't offer.
- Your **face tracking, auto-zoom, auto-cut/trim** are automated editing intelligence — again, a category Palmier doesn't touch (they only have manual trim/cut + AI generation, no automated content-aware editing). This is your strongest differentiation point.

---

## 3. Visual Search & Transcription (semantic intelligence layer)

Runs entirely **on-device** (privacy + offline), no cloud calls for this layer:
- **Visual indexing**: samples video frames using shot-boundary detection (so sampling isn't just "every N seconds" but representative per-shot), converts to embeddings via an on-device CoreML model (they use SigLIP2).
- **Embedding storage**: custom compact binary format, `Float16` storage for space efficiency, `Float32` + vectorized (vDSP-style) cosine similarity at query time for speed.
- **Visual search**: natural-language query → cosine similarity search → returns matching time segments within clips (not just "this video matches" but the specific in/out points).
- **Transcription**: on-device speech-to-text (they use Apple's Speech framework), produces time-aligned segments (`TranscriptionSegment` with start/end timestamps), disk+memory cached keyed by file identity to avoid re-processing unchanged files.
- **Unified search**: `search_media` MCP tool queries both visual embeddings and transcripts together — "find the shot where they mention the budget" can match on spoken words; "find a sunset shot" matches on visual embedding.
- **Surfaced in**: Media Panel (manual browsing) and the AI Agent (`search_media` tool).

**For ClipAI**: if you're cross-platform (Windows-first), an on-device CoreML pipeline obviously doesn't port. The equivalent would be a local embedding model that runs cross-platform (e.g. a small CLIP/SigLIP ONNX model via `onnxruntime`, or a cloud API call if you're okay with the privacy tradeoff) plus a cross-platform STT (Whisper.cpp runs well locally on Windows/Linux/Mac and is a very natural substitute for Apple's Speech framework here — fully offline, no API cost).

---

## 4. Export Pipeline

| Format | Codec | Extension | Use case |
|---|---|---|---|
| Video | H.264/AVC | `.mp4` | Standard delivery |
| Video | H.265/HEVC | `.mp4` | Smaller files, modern playback |
| Video | Apple ProRes 422 | `.mov` | Pro/post-production handoff |
| Interchange | XMEML 4 | `.xml` | Import into Premiere Pro, DaVinci Resolve, Final Cut Pro |
| Project | — | `.palmier` (package) | Self-contained project bundle with all media collected |

### Implementation details worth copying:
- **Text baking**: since text overlays render as a separate layer (not part of the base video composition), export must "bake" them into the final pixels using a Core-Animation-style compositing pass at render time — i.e. text is a UI/preview-time overlay, but gets flattened into the actual exported video frames. In an FFmpeg-based pipeline, the equivalent is rendering text as an overlay filter (`drawtext`/`subtitles` filter, or pre-rendering text frames as a transparent PNG sequence/video and overlaying) during the final encode pass — not just composited live in the UI.
- **Resolution scaling**: maintains aspect ratio, ensures **even pixel dimensions** (required by most hardware encoders — odd width/height values commonly break H.264/H.265 encoders).
- **XML interchange feature mapping** (if you want NLE interchange compatibility):
  - Clip placement → `<clipitem>` with `<start>/<end>/<in>/<out>`
  - Fades → single-sided cross-dissolve transitions
  - Linked video/audio → reciprocal `<link>` blocks
  - Speed → "Time Remap" filter
  - Volume → "Audio Levels" filter
  - Transform → "Basic Motion" filter
- **Project export/collection**: walks the media manifest, resolves every asset's actual file path, copies everything (timeline JSON + media JSON + all referenced files) into one self-contained package, and reports back which files succeeded/were missing — useful for handing a project to someone else or moving machines.
- **Progress tracking**: async export job with a live progress bar in the export UI.

---

## 5. Account / Settings / Infra (lower priority, but worth noting)

- **BYOK (bring your own key)** for the in-app AI chat (Anthropic key), or use their backend-routed client with a subscription — this dual-path model is worth copying for ClipAI's monetization: free/open MCP server + BYOK chat, paid tier for backend-routed generation credits.
- **Auto-update mechanism**: they use Sparkle (macOS-specific). Cross-platform equivalent: Tauri's built-in updater, or Electron's `autoUpdater` / `electron-updater`.
- **Telemetry/settings panes**: standard app preferences (not architecturally interesting, skip detailed copying).

---

## 6. Summary: Build Priority for ClipAI

Given everything above, a sensible build order that both matches Palmier's strengths and leans into your existing advantages:

1. **Timeline data model + basic editor** (Spec file 1 + this file §1) — multi-track, trim/split/ripple, keyframes, transform/crop.
2. **MCP server with Plan/Edit mode** (Spec file 1 §3.5) — your differentiator over Palmier's direct-execute-only agent.
3. **Export pipeline** (this file §4) — start with H.264/MP4, add XML interchange later if you want pro-editor compatibility.
4. **Your existing AI features** (B-roll/SFX search, face tracking, auto-zoom, auto-cut) — layer in as their own Media Panel tabs + automated editing tools exposed to the agent.
5. **Visual search/transcription** (this file §3) — nice-to-have, can come after the above is solid; Whisper.cpp + a small embedding model gets you most of the way there cross-platform.
6. **Effects/transitions/color/masking** (the gap Palmier itself admits to) — this is where ClipAI can genuinely surpass Palmier Pro on raw editing capability, not just AI features.
