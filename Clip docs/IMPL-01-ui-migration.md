# ClipAI — Implementation Plan 1: UI Migration (Palmier Pro Clone)

> Stack: Electron + Vite + React + TypeScript + Tailwind + react-resizable-panels + Zustand + Canvas API
> Reference files: `02-ui-spec.md`, `05-ui-migration-strategy.md`
> Goal: Pixel-close recreation of Palmier Pro's 5-panel NLE layout in React, running inside Electron.
> Agent instructions: Each phase is a self-contained task. Complete and verify before moving to next.

---

## Phase 1 — Electron + Vite + React Shell

### What gets built
Bare Electron app that opens a 1600×1000 dark window. No features, just the container.

### Files to create
- `package.json`
- `vite.config.ts`
- `electron.config.ts` (electron-builder)
- `src/main/index.ts`
- `src/main/preload.ts`
- `src/renderer/index.html`
- `src/renderer/main.tsx`
- `src/renderer/App.tsx`

### Dependencies
```bash
npm install electron react react-dom
npm install -D vite @vitejs/plugin-react electron-builder typescript tailwindcss autoprefixer
npm install react-resizable-panels zustand
```

### Agent Prompt
```
Build a bare Electron + Vite + React + TypeScript desktop app called ClipAI.

Requirements:
- Main process: src/main/index.ts — creates a BrowserWindow (1600x1000, dark background #111113, frame: true, titleBarStyle: 'hiddenInset' on mac, plain on windows). Loads Vite dev server at http://localhost:5173 in dev, or dist/renderer/index.html in prod. contextIsolation: true, nodeIntegration: false.
- Preload: src/main/preload.ts — empty for now, just exports an empty object via contextBridge.exposeInMainWorld("api", {}).
- Renderer: Vite + React + TypeScript. Entry at src/renderer/main.tsx. App.tsx renders a single <div className="w-screen h-screen bg-[#111113] text-zinc-200"> with text "ClipAI Loading..." centered.
- Tailwind configured with darkMode: 'class', content pointing to src/renderer.
- package.json scripts: "dev": runs electron and vite concurrently, "build": vite build + tsc for main, "dist:win": electron-builder --win.
- electron-builder config: appId com.clipai.desktop, productName ClipAI, win target nsis x64.
- tsconfig.json: two configs — one for main (node/commonjs), one for renderer (dom/esnext).

Verify: running `npm run dev` opens a dark 1600x1000 window with "ClipAI Loading..." text.
```

---

## Phase 2 — 5-Panel Layout Shell

### What gets built
The full resizable 5-panel workspace: Media (left) | Preview (center) | Inspector (right) + Agent (far right, collapsible) on top, Timeline (bottom full-width). All panels are drag-resizable. Backtick maximizes focused panel.

### Files to create
- `src/renderer/components/EditorShell.tsx`
- `src/renderer/components/panels/MediaPanel.tsx`
- `src/renderer/components/panels/PreviewPanel.tsx`
- `src/renderer/components/panels/InspectorPanel.tsx`
- `src/renderer/components/panels/TimelinePanel.tsx`
- `src/renderer/components/panels/AgentPanel.tsx`
- `src/renderer/store/layoutStore.ts`
- `src/renderer/hooks/useGlobalShortcuts.ts`

### Agent Prompt
```
Build the 5-panel editor layout for ClipAI using react-resizable-panels and Zustand. 

Layout (top 70% of screen):
  Left: MediaPanel — 20% default width, min 12%, dark bg #18181b
  Center: PreviewPanel — remaining width, black bg
  Right: InspectorPanel — 20% default, min 15%, dark bg #18181b
  Far right: AgentPanel — 20% default, min 15%, dark bg #111113, collapsible (hidden when agentPanelOpen=false in layoutStore)

Layout (bottom 30% of screen):
  TimelinePanel — full width, dark bg #111113

All panels separated by 1px dividers colored #3f3f46, which turn #3b82f6 (blue) on hover.

Each panel is wrapped in a FocusablePanel component that calls layoutStore.setFocusedPanel(panelId) on mousedown capture.

layoutStore (Zustand) has:
  - agentPanelOpen: boolean (default true), toggle with Cmd+Shift+A / Ctrl+Shift+A
  - maximizedPanel: string | null — when set, that panel's PanelGroup sibling panels get minSize=0 and size=0 to effectively hide them
  - focusedPanel: string | null
  - setters for all three

Global keyboard shortcuts (useGlobalShortcuts hook, attached in App.tsx):
  - Backtick ` : toggleMaximize(focusedPanel) — maximizes focused panel, pressing again restores
  - Escape: if maximizedPanel is set, clear it (restore layout)

Each panel stub renders its name in the center with zinc-500 text for now (e.g. "Media Panel", "Preview Panel").

The PanelResizeHandle components should show a subtle 4px wide invisible hit area with the 1px visual divider centered in it, so resizing is easy to grab.

Verify: All 5 panels visible. Dragging dividers resizes panels. Clicking a panel then pressing backtick maximizes it. Pressing backtick again or Escape restores the layout.
```

---

## Phase 3 — Media Panel (tabs + empty states)

### What gets built
Left panel with 3 sub-tabs: Library, Stock (B-Roll/SFX placeholder), Captions. Grid/list toggle. Drag-import zone. Empty state per tab.

### Files to create
- `src/renderer/components/panels/MediaPanel/MediaPanel.tsx`
- `src/renderer/components/panels/MediaPanel/LibraryTab.tsx`
- `src/renderer/components/panels/MediaPanel/StockTab.tsx`
- `src/renderer/components/panels/MediaPanel/CaptionsTab.tsx`
- `src/renderer/store/mediaStore.ts`

### Agent Prompt
```
Build the Media Panel for ClipAI with the following spec:

Three tabs at the top of the panel: "Library", "Stock", "Captions". Tab bar is sticky, tabs are small (text-xs uppercase, px-3 py-2). Active tab has a bottom border in #3b82f6. Switching tabs shows the relevant sub-component.

LibraryTab:
  - Top toolbar: search input (placeholder "Search media..."), grid/list toggle button (icon only)
  - Main area: a drag-drop zone that accepts video/audio/image files. When empty shows a dashed border box with icon and text "Drop media here or click to import"
  - When files are present: grid view shows 2-column grid of thumbnail cards (80px tall, rounded-sm, dark bg, filename truncated below). List view shows rows with icon + filename + duration.
  - mediaStore (Zustand): assets: MediaAsset[] where MediaAsset = { id: string, name: string, path: string, mediaType: 'video'|'audio'|'image', duration: number, thumbnailUrl?: string }
  - On drop or click-to-import: calls window.api.importMedia(filePaths) — stub for now (just adds a fake asset to the store with the filename)

StockTab:
  - Search input at top (placeholder "Search B-Roll & SFX...")
  - Two sub-tabs below: "Video" (Pexels) and "Sound" (Freesound)
  - Empty state: "Search for stock footage or sound effects"
  - Results area: 2-column grid of cards — video shows a thumbnail placeholder (gray box), sound shows a waveform icon + filename. Each card has a small + button to add to timeline (stub, logs to console for now)

CaptionsTab:
  - Empty state: "Transcribe your video to generate captions"
  - A button "Generate Captions" (blue, full width) — stub, logs to console
  - When captions exist: list of caption segments with timestamp + text

All backgrounds: bg-zinc-900. Inputs: bg-zinc-800 border-zinc-700 text-sm rounded. Scrollable content areas with thin scrollbars (scrollbar-thin class or custom CSS).

Verify: Three tabs switch correctly. Drag-drop zone accepts files and shows them in the grid. Stock and Captions tabs show their empty states.
```

---

## Phase 4 — Preview Panel (video canvas + overlay)

### What gets built
Black video canvas that shows the current frame. Absolutely-positioned transform overlay (blue handles) for the selected clip. Playback controls bar at the bottom.

### Files to create
- `src/renderer/components/panels/PreviewPanel/PreviewPanel.tsx`
- `src/renderer/components/panels/PreviewPanel/TransformOverlay.tsx`
- `src/renderer/components/panels/PreviewPanel/PlaybackControls.tsx`

### Agent Prompt
```
Build the Preview Panel for ClipAI.

Structure:
  - Full height/width black container
  - Centered video canvas area that maintains the project aspect ratio (default 16:9, 1920x1080). The canvas area has a max size of 90% of the panel, centered with flex.
  - <video> element fills the canvas area. src comes from timelineStore.previewSrc (string | null). When null, shows a dark placeholder with a film icon.
  - Absolutely positioned TransformOverlay on top of the video element (same exact dimensions, pointer-events controlled).
  - Playback controls bar at the very bottom of the panel (not the canvas area): 36px tall, bg-zinc-900 border-t border-zinc-800.

PlaybackControls:
  - Center: play/pause button (large, white icon, toggles isPlaying in timelineStore), timecode display showing currentFrame / totalFrames formatted as HH:MM:SS:FF
  - Left: volume slider (range input, 0-100)
  - Right: fullscreen toggle button (stub), zoom-to-fit button (stub)

TransformOverlay:
  - Only renders when exactly 1 clip is selected in timelineStore and that clip has mediaType 'video' or 'image'
  - Renders a blue-bordered rectangle positioned using the clip's transform (centerX, centerY, width, height all in normalized 0-1 coords, converted to % CSS)
  - 8 handles: 4 corners (resize) + 4 edge midpoints (resize) + 1 center (move). All are 10x10px white squares with blue border.
  - Corner handles show resize cursors (nwse-resize, nesw-resize). Center area shows move cursor.
  - Dragging the center calls timelineStore.previewTransformUpdate(clipId, newTransform) — stub for now
  - rotation shown via CSS transform: rotate(Ndeg) on the overlay div

Verify: Panel shows black canvas. Video element is present. PlaybackControls visible at bottom with working play/pause toggle. TransformOverlay appears as a blue rectangle when a clip with transform data is in the store.
```

---

## Phase 5 — Inspector Panel (tabbed, selection-aware)

### What gets built
Right panel that shows project metadata when nothing is selected, and clip properties (Text, Video/Transform, Audio, AI Edit) when a clip is selected. All fields are interactive (scrubbable numbers, color pickers, dropdowns).

### Files to create
- `src/renderer/components/panels/InspectorPanel/InspectorPanel.tsx`
- `src/renderer/components/panels/InspectorPanel/TransformTab.tsx`
- `src/renderer/components/panels/InspectorPanel/AudioTab.tsx`
- `src/renderer/components/panels/InspectorPanel/TextTab.tsx`
- `src/renderer/components/panels/InspectorPanel/AIEditTab.tsx`
- `src/renderer/components/ui/ScrubbableNumber.tsx`

### Agent Prompt
```
Build the Inspector Panel for ClipAI. It is selection-aware — content changes based on timelineStore.selectedClipIds.

When nothing selected: ProjectMetadata view
  - Shows: Resolution (1920 × 1080), FPS (30), Duration (formatted as HH:MM:SS). All read-only styled text. Section header "Project" in zinc-500 uppercase text-xs.

When 1+ clips selected: 4 tabs — "Video", "Audio", "Text", "AI Edit"
  - Auto-select tab: if all selected clips are audio → Audio tab; if all are text → Text tab; else → Video tab.
  - Multi-selection: show values if identical across all selected clips, show "Mixed" if different.

VideoTab (Transform section):
  - Position X, Position Y (ScrubbableNumber, 0-1 normalized, shows as %, step 0.001)
  - Width, Height (ScrubbableNumber, 0-1 normalized, step 0.001)
  - Rotation (ScrubbableNumber, degrees, -180 to 180, step 0.1)
  - Opacity (ScrubbableNumber, 0-100%, step 1)
  - Speed (ScrubbableNumber, 0.1x to 4x, step 0.05)
  All call timelineStore.updateClipProperty(clipId, propertyPath, value) on change.

AudioTab:
  - Volume (ScrubbableNumber, 0-200%, step 1)
  - Fade In duration (ScrubbableNumber, seconds, 0-10, step 0.1)
  - Fade Out duration (ScrubbableNumber, seconds, 0-10, step 0.1)

TextTab:
  - Textarea for textContent (auto-resizing, bg-zinc-800)
  - Font family dropdown (select, shows: Inter, Arial, Helvetica, Georgia, Roboto, Montserrat)
  - Font size (ScrubbableNumber)
  - Color picker (native <input type="color"> styled to look dark)
  - Alignment buttons (Left/Center/Right, icon buttons, active = blue bg)

AIEditTab:
  - "Regenerate" button (blue, full width) — stub, logs to console
  - Toggle: "Replace on timeline" vs "Create new asset" — two-button toggle
  - Toggle: "Full source" vs "Trimmed portion only"
  - "Upscale" button — stub

ScrubbableNumber component:
  - Shows current value with a unit label
  - Click to show a number input. Unfocus to commit.
  - Horizontal drag on the label itself (when not in input mode) scrubs the value — drag right = increase, left = decrease, based on step prop. Shows pointer cursor with ↔ symbol.

All section headers use: text-xs uppercase text-zinc-500 mb-2. Input rows use flex justify-between items-center gap-2. Sections separated by a 1px zinc-800 divider and py-3 padding.

Verify: Selecting no clip shows project metadata. Selecting a clip shows 4 tabs with the correct auto-selected tab. ScrubbableNumber responds to drag and click-to-type. Tab auto-switches when selection changes clip type.
```

---

## Phase 6 — Timeline Canvas (tracks, clips, ruler, playhead)

### What gets built
Canvas-based timeline with horizontal tracks, clip blocks (colored rectangles), waveforms/thumbnails placeholder, ruler with tick marks, playhead, zoom/scroll support.

### Files to create
- `src/renderer/components/panels/TimelinePanel/TimelinePanel.tsx`
- `src/renderer/components/panels/TimelinePanel/TimelineCanvas.tsx`
- `src/renderer/components/panels/TimelinePanel/TimelineToolbar.tsx`
- `src/renderer/components/panels/TimelinePanel/TrackHeaders.tsx`
- `src/renderer/store/timelineStore.ts`
- `src/renderer/lib/timelineRenderer.ts`

### Agent Prompt
```
Build the Timeline Panel for ClipAI using an HTML5 Canvas for the clip area.

Layout:
  - Top toolbar (32px): Tool buttons (Pointer V, Razor C), Zoom slider (0.5x–8x), Ripple toggle, "Add Track" button. All left-aligned, zinc-800 bg, border-b zinc-700.
  - Left track headers (180px wide): fixed column showing track name, mute button, hide button, lock button per track. Scrolls vertically in sync with the canvas.
  - Right canvas area: fills remaining space. Scrollable horizontally and vertically.

Canvas rendering (timelineRenderer.ts):
  Constants: TRACK_HEIGHT = 64px, RULER_HEIGHT = 28px, HEADER_WIDTH = 180px

  Ruler:
    - bg: #1a1a1f
    - Tick marks every N frames (auto-adjust density based on pixelsPerFrame to avoid crowding). Show timecode labels (HH:MM:SS) at major ticks.
    - Playhead triangle at the top (filled blue #3b82f6)

  Tracks:
    - Alternating bg: video tracks #1f1f26, audio tracks #1a1a20
    - 1px border-bottom #2d2d35 between each track
    - Track type label ("V1", "V2", "A1") shown faintly in the left 8px area

  Clips:
    - Video clips: filled #4f46e5 (indigo), selected = #3b82f6 (blue) with 2px white border
    - Audio clips: filled #059669 (emerald), selected = #10b981 with 2px white border
    - Image clips: filled #7c3aed (violet), selected = #8b5cf6
    - Text clips: filled #b45309 (amber), selected = #f59e0b
    - Clip label (filename, truncated) in white text-xs at the left of each clip, vertically centered, clipped to clip bounds
    - Trim handles: 4px wide darker strip at left and right edge of each clip (darker version of clip color)
    - Fade in: thin diagonal line from clip top-left to about 20px right, drawn in rgba(255,255,255,0.3)
    - Fade out: same but mirrored at clip right edge

  Playhead:
    - Vertical blue line (#3b82f6) spanning full canvas height from ruler bottom down
    - Playhead head: inverted triangle at ruler top, filled blue

  Snap guide:
    - When dragging (see Phase 7), draw a vertical yellow line (#eab308) at the snap target frame

  Scrolling:
    - canvas scroll x = timelineStore.scrollX (frames from left edge)
    - canvas scroll y = timelineStore.scrollY (track offset in px)
    - Mouse wheel on canvas: deltaY scrolls vertically, deltaX scrolls horizontally, Ctrl+wheel zooms (changes pixelsPerFrame)

timelineStore (Zustand):
  - timeline: Timeline (width/height/fps/tracks) — default empty
  - pixelsPerFrame: number (default 3)
  - scrollX: number (frames, default 0)
  - scrollY: number (px, default 0)
  - playheadFrame: number (default 0)
  - selectedClipIds: Set<string>
  - tool: 'pointer' | 'razor' (default 'pointer')
  - isPlaying: boolean
  - setters for all + addTrack, removeTrack, addClip actions

TrackHeaders:
  - Fixed 180px left column, same vertical scroll as canvas
  - Each track header (64px tall): track name (editable on double-click, inline), mute icon button (M), hide icon button (eye), lock icon button
  - "Add Track" row at the bottom with a + button
  - bg-zinc-900 border-r border-zinc-700

Verify: Timeline renders with empty state. Adding tracks via store shows track headers + canvas track rows. Clicking on ruler moves the playhead. Mouse wheel zooms (changes pixelsPerFrame). Ctrl+wheel zooms. Timeline scrolls correctly in both axes.
```

---

## Phase 7 — Timeline Drag Interactions

### What gets built
Full drag state machine: scrub (ruler), move clips, trim left/right, razor cut, range selection. Snapping to clip edges and playhead. Visual snap guide line.

### Files to create
- `src/renderer/lib/timelineDragController.ts`
- `src/renderer/lib/snapEngine.ts`
- `src/renderer/lib/hitTest.ts`

### Agent Prompt
```
Build the timeline drag interaction system for ClipAI. Attach all pointer events to the TimelineCanvas component.

HitTest (hitTest.ts):
  Given a canvas pixel coordinate (x, y) and the current timelineStore state, return a HitTestResult:
  type HitTestResult =
    | { type: 'ruler'; frame: number }
    | { type: 'clipTrimLeft'; clipId: string; trackId: string; frame: number }
    | { type: 'clipTrimRight'; clipId: string; trackId: string; frame: number }
    | { type: 'clipBody'; clipId: string; trackId: string; frame: number }
    | { type: 'trackEmpty'; trackId: string; frame: number }
    | { type: 'empty' }

  Ruler = y < RULER_HEIGHT.
  Trim handles = within 6px of clip left or right edge.
  Clip body = within clip bounds (not trim handle zone).
  Convert x → frame using: frame = scrollX + (x / pixelsPerFrame).

DragController (timelineDragController.ts):
  State enum (union type):
    idle | scrub | move | trimLeft | trimRight | rangeSelect | razorHover

  onPointerDown(e, hitResult):
    - ruler → state = scrub, capture pointer
    - clipBody + tool=pointer → select clip (if not already selected, replace selection unless Shift held), state = move, snapshot originalStartFrames for all selected clips
    - clipBody + tool=razor → split clip at frame, stay idle
    - clipTrimLeft → state = trimLeft, snapshot originalTrimStart + originalDuration
    - clipTrimRight → state = trimRight, snapshot same
    - trackEmpty + tool=pointer → start range selection (state = rangeSelect, startFrame = frame)
    - trackEmpty click (no drag) → clear selection

  onPointerMove(e):
    - Compute frame from pointer X. Run through SnapEngine to get snappedFrame.
    - scrub → timelineStore.setPlayhead(snappedFrame)
    - move → for each selected clip, set previewStartFrame = originalStartFrame + (snappedFrame - dragStartFrame). Clamp to >= 0.
    - trimLeft → adjust clip's trimStartFrame and durationFrames (keep endFrame fixed). Clamp so durationFrames >= 1.
    - trimRight → adjust clip's durationFrames (keep startFrame fixed). Clamp to >= 1.
    - rangeSelect → update selection rectangle preview in store
    - In all non-idle states: set snapGuideFrame in store if snapped (for yellow line render)

  onPointerUp(e):
    - Commit the pending operation to the actual timeline store (replace preview values with real values).
    - Add the operation to undoStack (just push a snapshot of the timeline before the op).
    - Reset state to idle.

SnapEngine (snapEngine.ts):
  - Collects snap targets: all clip start/end frames across all tracks + playheadFrame.
  - Threshold: 8px / pixelsPerFrame frames.
  - Sticky: once snapped, requires moving 3x the threshold before unsnapping.
  - Returns snapped frame if within threshold, else raw frame.
  - Exposes isSnapped: boolean for the yellow guide line.

Keyboard during drag:
  - Escape cancels any in-progress drag and reverts to snapshot.

Cursor changes:
  - Over trim handle: ew-resize cursor
  - Over clip body + pointer tool: grab cursor (grabbing while dragging)
  - Over clip body + razor tool: crosshair cursor
  - Over ruler: col-resize cursor

Verify: Clips can be dragged to new positions. Trim handles adjust clip in/out points. Razor tool splits clips on click. Ruler click moves playhead. Snapping shows yellow guide line. Escape cancels drag.
```

---

## Phase 8 — Agent Panel (Plan / Edit mode chat UI)

### What gets built
Right-side chat panel with Plan/Edit toggle, message history, streaming responses, plan review card (approve/discard), @mention support.

### Files to create
- `src/renderer/components/panels/AgentPanel/AgentPanel.tsx`
- `src/renderer/components/panels/AgentPanel/ChatMessage.tsx`
- `src/renderer/components/panels/AgentPanel/PlanReviewCard.tsx`
- `src/renderer/components/panels/AgentPanel/StarterPrompts.tsx`
- `src/renderer/store/agentStore.ts`

### Agent Prompt
```
Build the Agent Panel for ClipAI. This is the AI chat interface and ClipAI's key differentiator over Palmier Pro.

Layout (top to bottom):
  1. Mode toggle bar (40px): Two buttons "Plan" and "Edit" filling the full width equally. Active mode = bg-blue-600 text-white, inactive = bg-zinc-800 text-zinc-400. Small label below: Plan = "Propose first, you approve" / Edit = "Execute directly".
  2. Session history sidebar (collapsible, 160px) — list of past sessions (just names for now, e.g. "Session 1"). Clicking loads that session's messages from agentStore.
  3. Message history (flex-1, overflow-y-auto): Renders ChatMessage components. User messages right-aligned (bg-zinc-700 rounded-2xl rounded-tr-sm), assistant messages left-aligned (bg-zinc-800 rounded-2xl rounded-tl-sm). Streaming messages show a blinking cursor at the end.
  4. Starter prompts (shows only when message history is empty): 4 prompt chips in a 2x2 grid. Examples: "Auto-edit this video", "Add captions", "Find B-roll for this scene", "Remove silences". Clicking fills the input and submits.
  5. Input area (bottom, fixed): Textarea (auto-resize, 1–5 rows, bg-zinc-800 border border-zinc-700 rounded-xl). Send button (arrow icon, blue). @mention: when user types @ show a small popup listing available clips/assets from mediaStore (filter as they type). Selecting an @mention inserts [clipId:name] into the text.

PlanReviewCard (shown in message history when mode=plan and assistant returns a plan):
  - Header: "Proposed Plan" label + pencil icon
  - List of steps (each step has: action type badge + description). Use colored badges: CUT=red, ADD_BROLL=indigo, ADD_CAPTION=emerald, ADD_ZOOM=amber, etc.
  - Toggle per step (checkbox) — user can deselect individual steps before approving
  - Two buttons: "Approve & Run" (blue) and "Discard" (zinc)
  - "Approve & Run" calls window.api.executePlan(selectedSteps) — stub for now

agentStore (Zustand):
  - mode: 'plan' | 'edit'
  - sessions: Session[] where Session = { id, name, messages: Message[] }
  - activeSessionId: string
  - isStreaming: boolean
  - pendingPlan: EditPlan | null
  - setMode, addMessage, setPendingPlan, setStreaming actions

ChatMessage component:
  - role: 'user' | 'assistant'
  - content: string (render markdown: bold, code blocks with bg-zinc-900 rounded, inline code)
  - timestamp: shown in zinc-500 text-xs below message

Verify: Mode toggle switches correctly with visual change. Empty state shows starter prompts. Clicking a starter prompt populates input. Messages render on both sides correctly. PlanReviewCard renders when a fake plan is injected into the store. @mention popup appears on typing @.
```

---

## Phase 9 — Keyboard Shortcuts + Dark Theme Polish

### What gets built
Full keyboard shortcut system matching Palmier Pro's NLE shortcuts. Final dark theme polish — consistent spacing, colors, scrollbars, icon set.

### Files to create
- `src/renderer/hooks/useGlobalShortcuts.ts` (expand from Phase 2 stub)
- `src/renderer/lib/shortcuts.ts`
- `src/renderer/components/ui/KeyboardShortcutsHelp.tsx`
- `src/renderer/styles/globals.css` (scrollbar, selection styles)

### Agent Prompt
```
Implement the full keyboard shortcut system for ClipAI and finalize the dark theme.

Shortcuts (useGlobalShortcuts.ts — expand the Phase 2 stub):
  Don't fire when focus is inside INPUT, TEXTAREA, or contentEditable.

  Space → timelineStore.togglePlayback()
  V → timelineStore.setTool('pointer')
  C → timelineStore.setTool('razor')
  [ → timelineStore.trimToPlayhead('start') on selected clips
  ] → timelineStore.trimToPlayhead('end') on selected clips
  Shift+Delete / Shift+Backspace → timelineStore.rippleDeleteSelected()
  Delete / Backspace → timelineStore.deleteSelected()
  Cmd/Ctrl+Z → timelineStore.undo()
  Cmd/Ctrl+Shift+Z → timelineStore.redo()
  Cmd/Ctrl+A → timelineStore.selectAll()
  Escape → clear selection, cancel drag, close maximize
  I → timelineStore.setInPoint(playheadFrame)
  O → timelineStore.setOutPoint(playheadFrame)
  ` (backtick) → layoutStore.toggleMaximize(focusedPanel)
  Cmd/Ctrl+Shift+A → layoutStore.toggleAgentPanel()
  Left arrow → timelineStore.stepPlayhead(-1) (one frame back)
  Right arrow → timelineStore.stepPlayhead(1) (one frame forward)
  Shift+Left → timelineStore.stepPlayhead(-10)
  Shift+Right → timelineStore.stepPlayhead(10)

shortcuts.ts: export a SHORTCUTS constant (array of { key, description, category }) for rendering the help modal.

KeyboardShortcutsHelp modal (Cmd/Ctrl+? or click ? button in toolbar):
  - Modal overlay (bg-black/50 backdrop-blur-sm)
  - Centered card (bg-zinc-900 rounded-xl p-6 max-w-lg)
  - Grouped by category: Playback, Editing, Tools, Layout
  - Each row: key badge (bg-zinc-700 rounded px-2 font-mono text-sm) + description

Dark theme polish (globals.css):
  ::-webkit-scrollbar: width 6px, height 6px
  ::-webkit-scrollbar-track: bg-zinc-900
  ::-webkit-scrollbar-thumb: bg-zinc-600 rounded, hover bg-zinc-500
  ::selection: bg-blue-600/40
  * { outline-color: #3b82f6 } (focus rings are blue)

  Ensure consistent: all panels bg-zinc-900, all borders zinc-700, all secondary text zinc-400, all primary actions blue-600, all destructive actions red-600.

TimelineToolbar polish:
  - Tool buttons show keyboard hint below icon (tiny zinc-500 text)
  - Active tool has bg-zinc-700 rounded
  - Zoom level shown as "2.0x" label
  - Add a thin blue line at the very top of the timeline panel (2px, #3b82f6) as a visual accent

Verify: All shortcuts work. Help modal opens on Cmd+?. Scrollbars are dark and thin across all panels. Focus rings are blue. Undo/redo works with the timeline snapshot stack.
```

---

## Phase 10 — Waveform + Thumbnail Generation (Visual Polish)

### What gets built
Audio waveform rendering inside audio clip blocks on the timeline. Video clip thumbnail strip inside video clip blocks. Both generated via IPC calls to the main process.

### Files to create
- `src/renderer/lib/waveformRenderer.ts`
- `src/renderer/lib/thumbnailCache.ts`
- `src/main/ipc/media.ipc.ts`

### Agent Prompt
```
Add waveform and thumbnail rendering to the ClipAI timeline.

Waveforms (audio clips):
  - When an audio clip is rendered on the timeline canvas, draw a waveform inside the clip rect.
  - Waveform data comes from timelineStore.waveformCache[clipId] — an array of normalized amplitude values (0–1), one value per pixel-column of the clip.
  - If not cached, the canvas renderer draws a "Loading..." text instead and dispatches a waveform generation request.
  - Waveform rendering: draw centered vertical bars per sample. Color: rgba(16, 185, 129, 0.7) (emerald, matching audio clip color). Bars are 1px wide. Amplitude determines height.

waveformCache generation (main process - media.ipc.ts):
  ipcMain.handle('media:generateWaveform', async (_e, filePath) => {
    // Use fluent-ffmpeg to extract audio samples:
    // ffmpeg -i input -ac 1 -ar 8000 -f f32le -vn pipe:1
    // Read the raw float32 buffer from stdout
    // Downsample to 500 values (take max abs per bucket)
    // Return Float32Array as regular array
  })

Thumbnails (video clips):
  - Draw a horizontal strip of thumbnails inside each video clip rect on the canvas.
  - Thumbnails are 64x36px (16:9), spaced every 64px across the clip.
  - If thumbnailCache[clipId][frameNumber] exists, drawImage it at the correct position.
  - If not cached, draw a dark placeholder rect and request generation.

thumbnail generation (media.ipc.ts):
  ipcMain.handle('media:generateThumbnails', async (_e, { filePath, frameNumbers }) => {
    // Use ffmpeg to extract frames:
    // For each frameNumber: ffmpeg -i input -vf "select=eq(n\,FRAME)" -frames:v 1 -f image2pipe -vcodec png pipe:1
    // Return array of base64 PNG strings
    // Use concatMap / Promise.all with limit concurrency to 4
  })

thumbnailCache in timelineStore:
  thumbnailCache: Record<clipId, Record<frameNumber, ImageBitmap>>
  After receiving base64 PNGs from IPC, decode them via createImageBitmap() in the renderer.

Lazy loading:
  - Only generate thumbnails/waveforms for clips currently in the visible scroll viewport.
  - Check clip.startFrame + scrollX bounds before requesting.

Verify: Audio clips show green waveforms after a moment. Video clips show a strip of frame thumbnails. Only visible clips trigger generation requests. Scrolling reveals new thumbnails progressively.
```

---

## Verification Checklist (run after all 10 phases)

- [ ] App opens as a native desktop window (no browser chrome)
- [ ] All 5 panels visible and drag-resizable
- [ ] Backtick maximizes any panel, Escape/backtick restores
- [ ] Media panel: 3 tabs, drag-drop import, grid/list toggle
- [ ] Preview panel: video plays, transform overlay shows on selection
- [ ] Inspector: switches content based on selection, ScrubbableNumber works
- [ ] Timeline canvas: tracks, clips, ruler, playhead all render
- [ ] Timeline drag: move, trim, razor, snap guide all work
- [ ] Agent panel: Plan/Edit toggle, messages, PlanReviewCard, @mention
- [ ] All keyboard shortcuts working
- [ ] Waveforms and thumbnails loading in timeline
- [ ] Dark theme consistent across all panels
- [ ] App packages with `npm run dist:win` and opens on Windows
