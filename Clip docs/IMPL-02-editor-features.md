# ClipAI — Implementation Plan 2: Palmier Pro Editor Features

> Reference files: `01-data-model-and-mcp-spec.md`, `03-full-feature-spec.md`
> Prerequisite: IMPL-01 (UI Migration) fully complete and verified.
> Goal: Implement every core NLE editing feature Palmier Pro has — multi-track compositing, keyframes, ripple editing, linked clips, export pipeline, visual search, MCP server.
> Each phase is independently testable. Give agents one phase at a time.

---

## Phase 1 — Timeline Data Model (TypeScript types + store operations)

### What gets built
The complete typed data model (Timeline, Track, Clip, Transform, Keyframes) and all store mutation operations that the rest of the editor builds on.

### Files to create
- `src/shared/types/timeline.ts`
- `src/shared/types/media.ts`
- `src/shared/types/keyframes.ts`
- `src/shared/utils/timeline.ts`
- `src/renderer/store/timelineStore.ts` (expand from IMPL-01 stub)

### Agent Prompt
```
Implement the complete ClipAI timeline data model and all store operations. This is the single source of truth for the entire editor.

Types (src/shared/types/timeline.ts):

interface Timeline {
  id: string;
  width: number;        // canvas width, e.g. 1920
  height: number;       // canvas height, e.g. 1080
  fps: number;          // e.g. 30
  tracks: Track[];
}

interface Track {
  id: string;
  name: string;         // "Video 1", "Audio 1", etc.
  type: 'video' | 'audio';
  muted: boolean;
  hidden: boolean;
  syncLocked: boolean;  // moves with ripple ops if true
  clips: Clip[];
}

interface Clip {
  id: string;
  mediaRef: string;     // points to MediaAsset.id
  mediaType: 'video' | 'audio' | 'image' | 'text';
  startFrame: number;   // absolute position on timeline
  durationFrames: number;
  trimStartFrame: number; // frames skipped from source start
  speed: number;        // 1.0 = normal
  linkGroupId?: string; // tied clips move together
  transform: Transform;
  crop: Crop;
  opacity: number;      // 0-1
  volume: number;       // 0-2 (200%)
  fadeInFrames: number;
  fadeOutFrames: number;
  textContent?: string;
  textStyle?: TextStyle;
  // Keyframe tracks — null means use the scalar value above
  opacityTrack?: KeyframeTrack<number>;
  positionTrack?: KeyframeTrack<{x:number; y:number}>;
  scaleTrack?: KeyframeTrack<{w:number; h:number}>;
  rotationTrack?: KeyframeTrack<number>;
  volumeTrack?: KeyframeTrack<number>;
}

interface Transform {
  centerX: number; centerY: number;  // normalized 0-1
  width: number; height: number;     // normalized 0-1
  rotation: number;                  // degrees
}

interface Crop {
  x: number; y: number; width: number; height: number; // normalized 0-1
}

interface TextStyle {
  fontFamily: string;
  fontSize: number;    // relative to 1080px canvas height
  color: string;       // hex
  backgroundColor?: string;
  alignment: 'left' | 'center' | 'right';
  bold: boolean;
  italic: boolean;
}

interface KeyframeTrack<T> {
  keyframes: Array<{
    frame: number;
    value: T;
    interpolation: 'linear' | 'hold' | 'smooth';
  }>;
}

Utility functions (src/shared/utils/timeline.ts):
  endFrame(clip): number → clip.startFrame + clip.durationFrames
  totalFrames(timeline): number → max endFrame across all clips
  framesToSeconds(frames, fps): number
  secondsToFrames(seconds, fps): number
  sampleKeyframeTrack<T>(track, frame, fallback): T → interpolate between nearest keyframes
  findClipById(timeline, clipId): { clip, track } | null
  clipsInRange(track, startFrame, endFrame): Clip[]

timelineStore operations (expand IMPL-01 stub — keep all existing state, add these):

  // Clip mutations
  addClip(trackId, clip): void         — adds clip, validates no overlap (throw if overlapping)
  removeClip(clipId): void
  moveClip(clipId, newStartFrame, newTrackId?): void
  trimClip(clipId, edge: 'start'|'end', newFrame): void
  splitClip(clipId, atFrame): [Clip, Clip]   — returns the two new clips
  setClipSpeed(clipId, speed): void           — adjusts durationFrames = original/speed
  updateClipTransform(clipId, partial: Partial<Transform>): void
  updateClipCrop(clipId, crop: Crop): void
  updateClipProperty(clipId, key: keyof Clip, value): void

  // Keyframe operations
  addKeyframe(clipId, property, frame, value): void
  removeKeyframe(clipId, property, frameIndex): void
  updateKeyframe(clipId, property, frameIndex, value): void

  // Linked clips
  linkClips(clipIds: string[]): void     — assigns a shared linkGroupId
  unlinkClips(clipIds: string[]): void

  // Undo/redo (snapshot based)
  undoStack: Timeline[]     — max 50 snapshots
  redoStack: Timeline[]
  pushUndo(): void          — snapshot current timeline before any mutation
  undo(): void
  redo(): void

  // Ripple operations
  rippleDelete(clipId): void   — removes clip + shifts all clips to its right (on same track + syncLocked tracks) left by clip.durationFrames
  rippleInsert(trackId, atFrame, gapFrames): void

  // Selection
  selectAll(): void
  deleteSelected(): void
  rippleDeleteSelected(): void

  // Track operations
  addTrack(type: 'video'|'audio', name?: string): void
  removeTrack(trackId): void
  reorderTrack(trackId, newIndex): void

All mutation operations must call pushUndo() before modifying state.
All operations must maintain the invariant: no two clips on the same track overlap (startFrame to endFrame ranges must not intersect).

Verify: Unit test (or console test) each operation: addClip, moveClip, splitClip, trimClip, rippleDelete, undo/redo. Confirm keyframe interpolation returns correct values at intermediate frames.
```

---

## Phase 2 — Video Playback Engine

### What gets built
Real frame-accurate video playback in the Preview panel. The `<video>` element scrubs to the correct frame based on the playhead. Multi-clip playback (determines which clip is "active" at the current frame).

### Files to create
- `src/renderer/lib/playbackEngine.ts`
- `src/renderer/hooks/usePlayback.ts`

### Agent Prompt
```
Build the ClipAI video playback engine. Frame-accurate scrubbing and multi-clip play.

playbackEngine.ts:
  Manages a single <video> element (passed in as a ref). Implements:

  seek(frame: number, fps: number): void
    - Sets video.currentTime = frame / fps
    - Also updates timelineStore.playheadFrame

  play(): void
    - Uses requestAnimationFrame loop
    - Each frame: compute elapsed real-world time since last rAF, convert to frames (delta_seconds * fps), advance playheadFrame
    - Seek the video element to match
    - Stop when playheadFrame >= totalFrames(timeline)
    - Calls timelineStore.setPlayhead() on each frame

  pause(): void → cancel the rAF loop

  getActiveClip(frame: number, timeline: Timeline): Clip | null
    - Finds the topmost (highest track index) video/image clip whose startFrame <= frame < endFrame
    - Returns null if none

  getActiveAudioClips(frame: number, timeline: Timeline): Clip[]
    - Returns all audio clips active at this frame (for volume control)

usePlayback.ts (React hook):
  - Manages a videoRef
  - Subscribes to timelineStore.isPlaying: when it flips true, call engine.play(); when false, call engine.pause()
  - Subscribes to timelineStore.playheadFrame changes when NOT playing: call engine.seek() to scrub
  - When active clip changes (different mediaRef), update video.src to the resolved file path
  - Active clip resolution: window.api.resolveMediaPath(mediaRef) → returns the absolute file path for that asset ID
  - Volume: set video.volume = activeClip.volume * clip's volumeTrack.sample(frame) if track exists

Multi-clip transitions (stub for now, Phase 4 in IMPL-03 covers this):
  - When the active clip changes during playback, pause on the old clip and seek the new video element to its trimStartFrame/fps + any speed adjustment — exact crossfade/cut logic deferred to the rendering phase

Keyboard integration (already wired in IMPL-01 Phase 9):
  - Space → timelineStore.togglePlayback() → triggers usePlayback via isPlaying subscription
  - Arrow keys → timelineStore.stepPlayhead(±1) → triggers scrub via playheadFrame subscription

Timeline scrub via ruler:
  - Clicking on the ruler (handled in IMPL-01 Phase 7 drag controller) → timelineStore.setPlayhead(frame) → triggers scrub

Verify: Importing a video file into the media library, dragging it onto the timeline, and pressing Space plays the video in the preview panel. Clicking on the ruler scrubs to that frame. Clip plays from trimStartFrame to trimStartFrame+durationFrames/speed only.
```

---

## Phase 3 — Keyframe System (UI)

### What gets built
Keyframe lane at the bottom of the Inspector panel. Diamond keyframe markers per property. Add/move/delete keyframes. Live interpolation preview as playhead moves.

### Files to create
- `src/renderer/components/panels/InspectorPanel/KeyframeLane.tsx`
- `src/renderer/components/panels/InspectorPanel/KeyframeMarker.tsx`
- `src/renderer/lib/keyframeInterpolator.ts`

### Agent Prompt
```
Implement the keyframe system UI for ClipAI.

keyframeInterpolator.ts:
  sample<T>(track: KeyframeTrack<T>, frame: number, fallback: T): T
    - If no keyframes: return fallback
    - If frame < first keyframe: return first keyframe value
    - If frame > last keyframe: return last keyframe value
    - Find surrounding keyframes (prev, next):
      - hold: return prev.value
      - linear: lerp prev.value → next.value by t = (frame-prev.frame)/(next.frame-prev.frame)
      - smooth: use cubic ease-in-out: t = t*t*(3-2*t) then lerp
    - For object types {x,y} or {w,h}: interpolate each component independently
    - lerpValue(a, b, t): works for number | {x,y} | {w,h}

KeyframeLane component (renders at bottom of InspectorPanel when a clip is selected):
  - Fixed 80px tall strip, bg-zinc-950, border-t border-zinc-700
  - Shows one row per animatable property (Opacity, Position, Scale, Rotation, Volume). Only show rows for properties that have a keyframe track OR are "armed" (user clicked the keyframe button next to the property in the Inspector field).
  - Each row: 20px tall, property label (60px left column, zinc-500 text-xs), then a mini timeline strip spanning the clip's duration in frame-space.
  - Diamond markers (◆ 8px) at each keyframe position. Selected marker = blue fill. Unselected = white outline.
  - Dragging a marker horizontally reorders it to a new frame (clamp within clip duration).
  - Right-click marker → context menu: "Delete keyframe", "Set interpolation: Linear / Hold / Smooth"
  - Clicking between markers on the row adds a new keyframe at that frame with the current interpolated value.
  - The playhead position is shown as a thin blue line in the lane.

Inspector field integration:
  - Each ScrubbableNumber in the InspectorPanel (Opacity, Position X/Y, Scale W/H, Rotation, Volume) gets a small keyframe button (◆ icon) to its right.
  - If a keyframe track exists for that property and the playhead is ON a keyframe: button is filled blue → clicking it removes that keyframe.
  - If on the track but not on a keyframe: button is outline → clicking adds a keyframe at current playhead frame with the current interpolated value.
  - If no track exists: button is gray → clicking creates the track + first keyframe.
  - When a property has a keyframe track, its ScrubbableNumber value is driven by keyframeInterpolator.sample() at the current playheadFrame — not by the clip's static property value.

Live preview:
  - usePlayback hook should re-call updateClipTransform(clipId, sampledTransform) on every playhead frame tick when keyframe tracks exist, so the TransformOverlay and video element reflect animated values.

Verify: Add 2 opacity keyframes to a clip (0% at frame 0, 100% at frame 60). Scrub the playhead — the inspector opacity field animates between 0-100%. Move a keyframe marker in the lane, confirm interpolation updates. Right-click → delete keyframe removes it.
```

---

## Phase 4 — Multi-Track Compositing (Preview render)

### What gets built
The preview panel renders all visible video/image tracks composited on top of each other, respecting z-order, opacity, transform, and crop — not just the single active clip.

### Files to create
- `src/renderer/lib/compositor.ts`
- `src/renderer/components/panels/PreviewPanel/CompositorCanvas.tsx`

### Agent Prompt
```
Implement multi-track video compositing for the ClipAI preview panel.

The preview panel should render a canvas overlay on top of the <video> element that composites all active clips at the current playhead frame.

CompositorCanvas (replaces/extends TransformOverlay):
  - An absolutely-positioned <canvas> element covering the full preview canvas area (same dimensions as the video canvas).
  - Renders on every playheadFrame change using requestAnimationFrame.
  - Does NOT replace the <video> element — the bottommost active video/image clip still plays in the <video> element for performance. All other clips are painted on the canvas above it.

compositor.ts:
  renderFrame(ctx: CanvasRenderingContext2D, canvasWidth, canvasHeight, frame, timeline, mediaElementCache):
    1. Clear the canvas (ctx.clearRect)
    2. Get all active video/image/text clips at this frame, sorted by track order (bottom track first = renders first = underneath)
    3. Skip the bottommost active video clip (it's already in the <video> element below)
    4. For each remaining active clip (from bottom to top track):
       a. Compute sampled transform (respecting keyframe tracks if present)
       b. Convert normalized transform to pixel coordinates:
          pixelX = (centerX - width/2) * canvasWidth
          pixelY = (centerY - height/2) * canvasHeight
          pixelW = width * canvasWidth
          pixelH = height * canvasHeight
       c. Apply ctx.save(), ctx.globalAlpha = sampledOpacity
       d. ctx.translate(centerPx, centerPy), ctx.rotate(rotation * Math.PI/180)
       e. If mediaType='image': draw from mediaElementCache (an HTMLImageElement or ImageBitmap)
       f. If mediaType='video': draw from an <video> element in the cache seeked to the correct frame (trimStartFrame + (frame - clip.startFrame) * clip.speed)
       g. If mediaType='text': render text using ctx.fillText with font from textStyle. Apply background rect if textStyle.backgroundColor set.
       h. Apply crop: use ctx.clip() with a rect matching the crop sub-rectangle before drawing.
       i. ctx.restore()

mediaElementCache:
  - A Map<mediaRef, HTMLVideoElement | HTMLImageElement>
  - Populated lazily when a clip becomes active
  - HTMLVideoElement entries: created offscreen, src set, muted, preload='auto'

Text rendering:
  - Font size scales with canvas: `${textStyle.fontSize * (canvasHeight / 1080)}px ${textStyle.fontFamily}`
  - Alignment: ctx.textAlign = textStyle.alignment
  - If backgroundColor: measure text, fillRect behind it
  - If bold/italic: prepend to font string

TransformOverlay (from IMPL-01 Phase 4):
  - Keep but render on top of CompositorCanvas (highest z-index)
  - Now shows handles for the selected clip's transform

Verify: Import two videos, place them on separate tracks overlapping in time. Both should composite in the preview. Text clips render with correct font/color. Transform handles correctly position over the composited clip.
```

---

## Phase 5 — Linked Clips + Ripple Editing (Full Implementation)

### What gets built
Full ripple delete/insert with sync-locked tracks. Linked clip groups that move/trim together. Out-of-sync detection and indicator.

### Agent Prompt
```
Implement linked clips and full ripple editing for ClipAI.

Linked clips:
  - Clips sharing a linkGroupId are treated as a group for move/trim/delete operations.
  - When the user drags a clip that is part of a link group: all clips in the group move by the same delta frames, even across different tracks.
  - When trimming a linked clip: the linked audio partner trims by the same amount (keeping sync).
  - Sync drift detection: each linked group stores a originalRelativeOffset: Record<clipId, number> (the startFrame delta from the "primary" clip). After any operation, check if any clip in the group has drifted from its originalRelativeOffset. If so, render an "out of sync" badge on the clip in the timeline canvas — a red "≠N" label in the top-right corner of the clip rect (where N = drift in frames).
  - Right-click on linked clip group → context menu: "Move to sync" (snaps drifted clips back), "Unlink"

Ripple delete (expand timelineStore.rippleDelete):
  - Find the clip's endFrame.
  - On the same track: shift all clips with startFrame >= clip.endFrame LEFT by clip.durationFrames.
  - On any track with syncLocked=true: same shift.
  - Remove the clip itself.
  - Linked group: apply the same ripple shift to all clips in the group's linked tracks.

Ripple insert (timelineStore.rippleInsert):
  - At a given frame on a given track: shift all clips with startFrame >= atFrame RIGHT by gapFrames.
  - SyncLocked tracks shift too.
  - Use case: inserting a new clip into the middle of a sequence without overwriting.

"Delete gap" operation:
  - Right-click on empty space between two clips on a track → context menu shows "Close gap"
  - Finds the gap (empty range between clip A's endFrame and clip B's startFrame)
  - Ripple-shifts everything after the gap left by the gap size

Timeline canvas visual:
  - Sync-locked track indicator: show a small chain-link icon on the track header when syncLocked=true
  - Linked clip indicator: draw a thin line connecting linked clips across tracks (only visible when clips are selected)
  - Out-of-sync badge: red "≠Xf" in clip top-right corner

Context menu (right-click on clip):
  - Cut (split at playhead if playhead is inside clip, or at both in/out points)
  - Copy
  - Paste (at playhead)
  - Delete
  - Ripple Delete
  - Speed → submenu (0.25x, 0.5x, 1x, 1.5x, 2x, custom)
  - Link/Unlink
  - Sync to linked clip

Verify: Drag-import a video (which auto-creates a linked video+audio clip pair). Moving the video clip should also move the audio clip. Ripple deleting a clip should shift subsequent clips. Manually drift the audio clip and confirm the out-of-sync badge appears.
```

---

## Phase 6 — Fade Handles + Audio Volume Keyframes

### What gets built
Draggable fade-in/out handles on every clip. Click-to-add volume keyframes directly on the audio waveform. Visual representation of both on the timeline canvas.

### Agent Prompt
```
Implement fade handles and inline audio volume keyframes for the ClipAI timeline.

Fade handles:
  - Every clip (video and audio) has a draggable fade-in handle at its left edge and fade-out handle at its right edge.
  - Visual: a small triangle/wedge overlaid on the top of the clip rect. Fade-in: triangle at top-left corner, pointing right. Fade-out: triangle at top-right, pointing left. Color: rgba(255,255,255,0.5).
  - The width of the wedge represents the fade duration (clip.fadeInFrames / clip.fadeOutFrames). Dragging it changes those values (min 0, max half the clip's durationFrames).
  - In the timeline canvas hit-test: add 'fadeIn' and 'fadeOut' hit types, detecting within the wedge triangle bounds.
  - In the drag controller: add 'fadeDrag' state — dragging changes clip.fadeInFrames or clip.fadeOutFrames.
  - Render: draw a diagonal line from clip left-edge (bottom) to fadeIn width (top) in rgba(255,255,255,0.25) using ctx.lineTo. For video clips this represents a video dissolve. For audio clips it represents volume ramp.

Audio volume keyframes (inline):
  - On audio clips: Cmd/Ctrl+Click anywhere on the waveform adds a volume keyframe at that frame.
  - These are stored in clip.volumeTrack as KeyframeTrack<number> (0-2 range).
  - Visual: small white diamond (◆) markers overlaid on the waveform at keyframe positions. A thin white line connects them (drawn above the waveform).
  - Dragging a volume keyframe vertically changes its value (0 = bottom of clip, 2 = top). Dragging horizontally moves it in time.
  - Right-click on a volume keyframe → "Delete keyframe".
  - These render on the main canvas — extend timelineRenderer.ts to draw volume keyframe lines for audio clips.

FFmpeg integration (for actual fade-out in export):
  - Fade in/out are stored as clip.fadeInFrames, clip.fadeOutFrames.
  - The export pipeline (IMPL-03 Phase 4) will translate these to FFmpeg afade/fade filters.
  - No FFmpeg call needed here — just store the values and render visually.

Verify: Drag the fade handle on a video clip — the wedge grows/shrinks. On an audio clip, Cmd+Click adds a volume keyframe diamond on the waveform. Drag the keyframe up/down and confirm the value changes in the Inspector's Volume field. Connecting line between volume keyframes is visible.
```

---

## Phase 7 — Project Save / Load (.clipai format)

### What gets built
Save and load project files in the `.clipai` package format (a folder containing `timeline.json` + `media.json` + bundled media). Full open/save dialog integration via IPC.

### Files to create
- `src/main/services/projectStore.service.ts`
- `src/main/ipc/project.ipc.ts`
- `src/renderer/components/TitleBar.tsx`

### Agent Prompt
```
Implement project save/load for ClipAI using a .clipai package format.

projectStore.service.ts (main process):
  A .clipai "project" is a DIRECTORY (not a single file) with this structure:
    MyProject.clipai/
      timeline.json     ← serialized Timeline object
      media.json        ← serialized MediaManifest
      media/            ← copies of any "collected" media files

  MediaManifest:
    interface MediaManifest {
      assets: Record<string, {
        source: { type: 'external'; absolutePath: string }
               | { type: 'project'; relativePath: string };
        name: string;
        mediaType: 'video'|'audio'|'image';
        sourceWidth: number;
        sourceHeight: number;
        duration: number;
        fps: number;
        thumbnailBase64?: string;
      }>;
    }

  saveProject(projectDir: string, timeline: Timeline, manifest: MediaManifest): Promise<void>
    - fs.mkdir(projectDir, { recursive: true })
    - Write timeline.json (JSON.stringify with 2-space indent)
    - Write media.json
    - Do NOT copy media files on save (only on "Collect & Export")

  loadProject(projectDir: string): Promise<{ timeline: Timeline; manifest: MediaManifest }>
    - Read and parse timeline.json and media.json
    - Validate: check all mediaRef IDs in timeline exist in manifest
    - Return both objects

  resolveMediaPath(assetId: string, manifest: MediaManifest, projectDir: string): string
    - If asset.source.type='external': return asset.source.absolutePath
    - If 'project': return path.join(projectDir, asset.source.relativePath)

project.ipc.ts:
  ipcMain.handle('project:save', async (_e, { projectDir, timeline, manifest }) => saveProject(...))
  ipcMain.handle('project:saveAs', async (_e, { timeline, manifest }) => {
    const result = await dialog.showSaveDialog({ title: 'Save Project', defaultPath: 'MyProject.clipai', buttonLabel: 'Save' })
    if (result.canceled) return null
    await saveProject(result.filePath, timeline, manifest)
    return result.filePath
  })
  ipcMain.handle('project:open', async () => {
    const result = await dialog.showOpenDialog({ title: 'Open Project', filters: [{ name: 'ClipAI Project', extensions: ['clipai'] }], properties: ['openDirectory'] })
    if (result.canceled) return null
    return loadProject(result.filePaths[0])
  })
  ipcMain.handle('project:resolveMediaPath', async (_e, { assetId, manifest, projectDir }) => resolveMediaPath(...))
  ipcMain.handle('project:importMedia', async (_e, filePaths: string[]) => {
    // For each file: probe with ffprobe to get duration/fps/dimensions
    // Return array of MediaAsset objects ready to be added to manifest
    // Use ffprobe-static
  })

TitleBar.tsx (renderer):
  - Shows app name + current project name (from projectStore state)
  - "Unsaved changes" dot indicator when timeline has changed since last save
  - Cmd/Ctrl+S → window.api.projectSave(timeline, manifest)
  - Cmd/Ctrl+Shift+S → window.api.projectSaveAs(timeline, manifest)
  - Cmd/Ctrl+O → window.api.projectOpen() → load returned data into stores

Verify: Create a project with 2 clips, save it. Close the app, reopen, load the project — clips are back in exact positions. "Unsaved changes" dot appears after any edit. Save removes it.
```

---

## Phase 8 — Export Pipeline (FFmpeg compositor)

### What gets built
Full video export from the timeline data model. Supports H.264/MP4, H.265/MP4. Builds an FFmpeg `filter_complex` graph from the Timeline object. Progress streaming via IPC. Export settings dialog.

### Files to create
- `src/main/services/exporter.service.ts`
- `src/main/ipc/export.ipc.ts`
- `src/renderer/components/ExportDialog.tsx`

### Agent Prompt
```
Implement the video export pipeline for ClipAI using FFmpeg filter_complex.

exporter.service.ts (main process):

exportTimeline(params: {
  timeline: Timeline,
  manifest: MediaManifest,
  projectDir: string,
  outputPath: string,
  settings: ExportSettings,
  onProgress: (percent: number, stage: string) => void
}): Promise<void>

ExportSettings:
  interface ExportSettings {
    format: 'mp4-h264' | 'mp4-h265';
    resolution: '1080p' | '720p' | '4k' | 'source';
    fps: number;
    videoBitrate: string;  // e.g. '8M'
    audioBitrate: string;  // e.g. '192k'
    startFrame?: number;   // for range export
    endFrame?: number;
  }

Implementation:
  1. Collect all unique media files referenced by the timeline (resolveMediaPath for each).
  2. Build FFmpeg command:
     a. Input files: one -i arg per unique media file (deduplicated). Track input index.
     b. filter_complex string: for each track, for each clip:
        - Video clips: [inputIdx:v]trim=start={trimStart/fps}:duration={duration/fps},setpts=PTS-STARTPTS,scale={outW}:{outH}[v{clipId}]
        - Speed: add setpts=PTS/{speed},atempo={speed} filters
        - Transform (position/scale/rotation): use pad + overlay filters to position clip on canvas. For non-center transforms use overlay=x={px}:y={py}.
        - Fade in/out: add fade=t=in:st=0:d={fadeInSecs} and fade=t=out:st={fadeOutStart}:d={fadeOutSecs}
        - Audio clips: [inputIdx:a]atrim=start=...:duration=...,asetpts=PTS-STARTPTS,volume={volume}[a{clipId}]
     c. Multi-track compositing: overlay video clips bottom-to-top:
        - Create a black base canvas: color=c=black:s={W}x{H}:r={fps}[base]
        - [base][v{clip1}]overlay={x}:{y}[comp1]
        - [comp1][v{clip2}]overlay=...{comp2}
        - ... until final composite output
     d. Audio mixing: [a{clip1}][a{clip2}]...amix=inputs=N:duration=longest[aout]
     e. Text clips: add drawtext filter on the composite for each active text clip (drawtext=text='...',fontfile=...,x={px},y={py},fontsize={size},fontcolor={color}:enable='between(t,{start},{end})')
  3. Output: -map [finalComposite] -map [aout] + codec settings
  4. Ensure output dimensions are even (add -vf "scale=trunc(iw/2)*2:trunc(ih/2)*2" if needed)
  5. Run via fluent-ffmpeg. Stream .on('progress', p => onProgress(p.percent, 'encoding'))

export.ipc.ts:
  ipcMain.handle('export:start', async (event, params) => {
    const win = BrowserWindow.fromWebContents(event.sender)!
    await exportTimeline({ ...params, onProgress: (pct, stage) => win.webContents.send('export:progress', { pct, stage }) })
    return { success: true, outputPath: params.outputPath }
  })

ExportDialog.tsx (renderer):
  - Opens via Cmd/Ctrl+E or Export button in toolbar
  - Modal with settings: Format dropdown, Resolution dropdown, FPS, Bitrate (presets: Draft/Medium/High/Master)
  - Output path selector (calls window.api.showSaveDialog)
  - Export range: Full timeline, In/Out points, or Custom
  - Export button → calls window.api.exportStart(params), shows progress bar
  - Progress bar with stage label ("Encoding...", "Finalizing...") and cancel button

Verify: Export a 10-second timeline with 2 video clips on different tracks. Output MP4 should play correctly with both clips composited. Progress bar shows percent. Fade in/out audible on audio clips.
```

---

## Phase 9 — MCP Server (External Agent Access)

### What gets built
A local HTTP MCP server that exposes every timeline operation as a tool. External agents (Claude Desktop, Claude Code, Cursor) can read and manipulate the ClipAI timeline via standard MCP protocol.

### Files to create
- `src/main/services/mcpServer.service.ts`
- `src/main/services/timelineExecutor.service.ts`
- `src/main/services/mcpBridge.ts`

### Agent Prompt
```
Implement a local HTTP MCP server for ClipAI that exposes timeline operations as MCP tools.

Install: npm install @modelcontextprotocol/sdk zod

timelineExecutor.service.ts:
  A single shared module that both the in-app agent (IPC) and MCP server call into. Never duplicate logic between the two surfaces.

  Exports:
  - getTimeline(): Timeline
  - setTimeline(t: Timeline): void — updates the in-memory state + broadcasts 'timeline:updated' IPC event to renderer
  - addClip(trackId, clip): Clip
  - moveClip(clipId, newStartFrame, newTrackId?): void
  - splitClip(clipId, atFrame): [Clip, Clip]
  - removeClip(clipId): void
  - setClipProperty(clipId, property, value): void
  - rippleDelete(clipId): void
  - addTrack(type, name): Track
  - searchMedia(query, mode: 'visual'|'transcript'|'both'): SearchResult[]  ← stub for now, returns []
  - getMediaManifest(): MediaManifest

mcpServer.service.ts:
  Creates an MCP server using @modelcontextprotocol/sdk McpServer.
  Exposes these tools (each using Zod schemas):

  INSPECTION TOOLS:
  - get_timeline: {} → returns full Timeline JSON
  - get_clip: { clipId: string } → returns Clip JSON
  - search_media: { query: string, mode: 'visual'|'transcript'|'both' } → SearchResult[]
  - get_media_manifest: {} → MediaManifest JSON

  EDITING TOOLS:
  - add_clip: { trackId, mediaRef, startFrame, durationFrames, trimStartFrame?, speed? } → Clip
  - move_clip: { clipId, newStartFrame, newTrackId? } → void
  - split_clip: { clipId, atFrame } → { left: Clip, right: Clip }
  - remove_clip: { clipId } → void
  - ripple_delete: { clipId } → void
  - set_clip_property: { clipId, property: string, value: any } → void
  - add_track: { type: 'video'|'audio', name?: string } → Track

  PLAN TOOLS (for Plan mode — propose without executing):
  - propose_edit_plan: { instruction: string } → EditPlan
    Calls the LLM router with the current timeline as context and the instruction.
    Returns a structured plan with steps, does NOT execute anything.
    EditPlan = { steps: Array<{ tool: string, args: object, description: string }> }

  - execute_plan: { steps: Array<{ tool: string, args: object }> } → results[]
    Executes a list of previously proposed tool calls in order.

Transport: StreamableHTTPServerTransport on port 19790 (localhost only).
const httpServer = http.createServer(async (req, res) => {
  const transport = new StreamableHTTPServerTransport({})
  await server.connect(transport)
  await transport.handleRequest(req, res)
})
httpServer.listen(19790, '127.0.0.1')

startMcpServer(): exports this function, called from src/main/index.ts on app ready.

Console log on start: "ClipAI MCP server: http://127.0.0.1:19790/mcp"

Claude Code integration instructions (log to console on startup):
  "To connect Claude Code: claude mcp add --transport http clipai http://127.0.0.1:19790/mcp"

Verify: Start the app, open Claude Desktop or Claude Code configured with the MCP endpoint. Call get_timeline tool — should return the current empty timeline. Use add_track then add_clip to add a clip via the external agent — it should appear in the ClipAI UI immediately.
```

---

## Phase 10 — Visual Search + Transcription Index

### What gets built
On-device video indexing: frame sampling, embedding generation (CLIP/ONNX), transcript indexing (Whisper), unified search. Exposes `search_media` in the MCP server and Stock tab search.

### Files to create
- `src/main/services/mediaIndex.service.ts`
- `src/main/ipc/search.ipc.ts`

### Agent Prompt
```
Implement on-device media indexing and search for ClipAI.

mediaIndex.service.ts (main process):

TRANSCRIPTION INDEXING:
  indexTranscript(assetId, transcript: TranscriptSegment[]): void
    TranscriptSegment = { text: string, startSec: number, endSec: number }
  Store in a simple in-memory Map<assetId, TranscriptSegment[]>.
  Also write to disk: path.join(app.getPath('userData'), 'index', `${assetId}.transcript.json`)
  On startup: reload all existing transcript JSON files into memory.

  searchTranscripts(query: string): TranscriptMatch[]
    TranscriptMatch = { assetId, text, startSec, endSec, score }
    Simple implementation: lowercase includes match on segment text. Score = 1 for exact word match, 0.5 for partial.
    Return top 20 results sorted by score desc.

VISUAL INDEXING (frame embeddings):
  indexVideoFrames(assetId, filePath): Promise<void>
    1. Use ffmpeg to extract 1 frame per shot (use scene detection: -vf "select=gt(scene\,0.3)" or fallback every 5 seconds).
    2. For each extracted frame PNG:
       - Load into a canvas (offscreen), resize to 224x224.
       - Run through a CLIP ONNX model (use onnxruntime-node, model: openai/clip-vit-base-patch32 ONNX from Hugging Face).
       - Store the embedding vector (512 floats as Float32Array).
    3. Save embeddings to disk: path.join(userData, 'index', `${assetId}.embeddings.bin`) — binary Float32Array file.
    4. Store frame timestamps alongside: `${assetId}.timestamps.json` — array of {frame, timestamp} for each embedding.

  searchVisual(query: string): VisualMatch[]
    1. Run query text through CLIP text encoder (same ONNX model, text tokenizer branch).
    2. Compute cosine similarity between query embedding and all stored frame embeddings.
    3. Return top 20 matches: VisualMatch = { assetId, frame, timestamp, score }.

UNIFIED SEARCH:
  search(query: string, mode: 'visual'|'transcript'|'both'): SearchResult[]
    Merges visual + transcript results, deduplicates by assetId+timestamp, sorts by score.
    SearchResult = { assetId, assetName, timestamp, durationSec, previewThumbnail, score, matchType }

Model loading:
  - On first launch check if CLIP ONNX model exists in userData/models/clip-vit-base-patch32.onnx
  - If not: emit 'model:downloadRequired' IPC event (renderer shows download prompt)
  - Download from: https://huggingface.co/Xenova/clip-vit-base-patch32/resolve/main/onnx/model_quantized.onnx
  - Show download progress via IPC events

search.ipc.ts:
  ipcMain.handle('search:indexAsset', (_e, { assetId, filePath }) => mediaIndex.indexVideoFrames(assetId, filePath))
  ipcMain.handle('search:query', (_e, { query, mode }) => mediaIndex.search(query, mode))

Stock tab integration:
  The StockTab search input in the MediaPanel now queries BOTH:
  1. Local index (window.api.searchQuery(query, 'both')) — local matches shown first with a "Local" badge
  2. Pexels/Freesound APIs (existing routes)
  Results merged and displayed together.

MCP integration:
  search_media tool in mcpServer.service.ts now calls mediaIndex.search() instead of returning [].

Verify: Import a video, wait for indexing to complete (progress indicator). Search "sunset" in Stock tab — if the video has a sunset shot it appears in local results. Search a word spoken in the video — transcript match appears.
```

---

## Verification Checklist

- [ ] Phase 1: All timeline store operations work with undo/redo
- [ ] Phase 2: Video plays frame-accurately from timeline position
- [ ] Phase 3: Keyframes interpolate correctly, lane UI works
- [ ] Phase 4: 2+ clips on separate tracks composite in preview
- [ ] Phase 5: Linked clips move together, ripple delete shifts clips
- [ ] Phase 6: Fade handles draggable, volume keyframes inline
- [ ] Phase 7: Project saves/loads with exact clip positions
- [ ] Phase 8: Full timeline exports to valid MP4
- [ ] Phase 9: External MCP client can read/modify the timeline
- [ ] Phase 10: Imported video is indexed and searchable
