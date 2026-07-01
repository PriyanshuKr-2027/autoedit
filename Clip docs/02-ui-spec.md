# Palmier Pro — UI & Interaction Spec (Reference)

> This describes Palmier Pro's UI **structure and behavior** so you can rebuild an equivalent look/feel in your own stack (React/Electron/Tauri/whatever). None of this is literal code — SwiftUI/AppKit don't run outside macOS. Treat this as a UX blueprint.

---

## 1. Overall Layout — 5 Panels

The editor is a multi-pane workspace with five functional areas, arranged via a resizable split-view layout:

```
┌─────────────┬────────────────────────────┬───────────┐
│             │                            │           │
│   MEDIA     │         PREVIEW            │ INSPECTOR │
│   PANEL     │      (video canvas)        │  PANEL    │
│  (left)     │        (center)            │  (right)  │
│             │                            │           │
├─────────────┴────────────────────────────┴───────────┤
│                                                         │
│                   TIMELINE                              │
│            (tracks, clips, ruler, tools)                 │
│                                                         │
└─────────────────────────────────────────────────────────┘

   [AGENT PANEL — usually a collapsible side/right panel
    or its own column, chat UI for AI interaction]
```

Key behaviors to replicate:
- **Layout presets**: user can switch between named layouts (Palmier has `default`, `media`, `vertical`) via a View menu — these just rearrange/resize the same five panels.
- **Panel maximize**: any single panel can be expanded to fill the whole window via a keyboard shortcut (Palmier uses backtick `` ` ``), collapsing its siblings. Useful when scrubbing the timeline or doing detailed AI chat.
- **Resizable splits**: standard drag-to-resize between all panels, like Premiere/Resolve.
- **Focus-aware shortcuts**: keyboard shortcuts change meaning based on which panel currently has focus (tracked via click events), so e.g. arrow keys behave differently in the Media panel vs the Timeline.

---

## 2. Panel-by-Panel Breakdown

### 2.1 Media Panel (left)
Sub-tabs / sections:
- **Media Library** — grid or list view of all imported + generated assets, drag-and-drop import from the OS file system.
- **Captions** — AI-generated subtitle/caption builder (transcription-driven).
- **Music** — generative audio browser/search.

For ClipAI: this is where your B-roll search (Pexels) and SFX search (Freesound) results should live — a dedicated sub-tab next to Media Library, e.g. "Stock" or "B-Roll & SFX", showing search results as draggable thumbnails/waveforms that drop straight onto the timeline.

### 2.2 Preview Panel (center)
- Video canvas showing the current frame at the playhead position.
- Supports **zoom and pan** of the canvas itself (not just the video content).
- Hosts **interactive overlays** directly on top of the video:
  - **Transform overlay** — drag-to-move, corner-handle resize (aspect-ratio-aware), rotate handle. Operates in the same normalized 0–1 coordinate space as the data model.
  - **Crop overlay** — a 3×3 grid overlay for defining the crop sub-rectangle.
  - **Snapping guides** — visual lines appear when a clip's edge aligns with canvas center or edges during drag.

### 2.3 Inspector Panel (right)
Dynamically changes content based on selection:
- **Nothing selected** → project-level metadata (resolution, fps, duration).
- **Clip(s) selected** → tabs: `Text`, `Video`/`Transform`, `Audio`, `AI Edit`.
  - Multi-selection shows shared/common values, with a "mixed" state indicator when selected clips differ.
- **AI Edit tab** — generative actions scoped to the selected clip/asset (regenerate, upscale, "edit with new prompt", replace-in-place vs. create-new-asset toggle, full-source vs. trimmed-portion toggle).
- **Text tab** — content editor, font picker (with hover preview), color picker, scrubbable numeric fields for size/opacity (drag horizontally on the field to change value, or click to type).
- **Keyframes lane** — appears at the bottom of the Inspector when a clip with animatable properties is selected; shows a mini timeline strip of diamond-shaped keyframe markers per property (opacity, position, scale, rotation, crop, volume). Supports add/move/delete keyframes, with the property line in the Inspector field turning into a "stamp keyframe" button when the playhead is over an existing keyframe vs a "+" to add one.

### 2.4 Timeline (bottom, full width)
- Horizontal tracks (video tracks rendered visually on top, audio tracks below — but composited bottom-up internally).
- Each track has: mute, hide/show, and "sync lock" toggles (sync-locked tracks move together during ripple operations).
- Clips render as colored blocks with thumbnails (video) or waveforms (audio); selected clips are highlighted.
- **Toolbar**: tool selector for Pointer (`V`) vs Razor (`C`) modes.
- **Ruler** at the top of the timeline for scrubbing the playhead; supports click-to-seek and shift-drag to select a time range.
- **Fade handles**: small draggable "knee" handles at clip start/end for audio/video fade in/out.
- **Audio volume keyframes**: Cmd+Click on an audio clip's waveform adds a volume keyframe directly inline.
- **Snap indicator**: vertical line appears during drag when snapping to another clip edge or the playhead.
- **Auto-scroll**: dragging a clip near the timeline's left/right edge auto-scrolls the view.

### 2.5 Agent Panel
- Standard chat UI: message history, input box, streaming responses.
- **`@mention` system**: typing `@` lets you reference a specific clip or media asset by name, which scopes the LLM's context/attention to that item — critical for "fix this clip" style requests without re-describing it.
- **Starter prompts**: pre-written prompt buttons for common tasks (e.g. "Generate B-roll for this scene", "Add captions", "Organize my footage into folders").
- Session history is persisted per-project (sidebar list of past chat sessions).

For ClipAI: this is exactly where your **Plan / Edit mode toggle** should live — a two-state switch at the top of the chat input. Worth giving a much more deliberate visual treatment than Palmier has today (they don't have a plan/propose mode at all — direct execution only). A toggle plus a "review plan" card UI before committing changes is a real differentiator.

---

## 3. Keyboard Shortcuts (worth replicating 1:1 — these are NLE industry standard)

| Key | Action |
|---|---|
| `Space` | Toggle play/pause |
| `C` | Razor tool |
| `V` | Pointer/select tool |
| `I` / `O` | Mark in / mark out point |
| `[` / `]` | Trim clip start/end to playhead |
| `Shift+Delete` | Ripple delete (close the gap) |
| `` ` `` | Maximize focused panel |
| `Shift+drag` (on ruler) | Select a timeline range |
| `Cmd+Click` (on audio clip) | Add a volume keyframe at that point |

---

## 4. Interaction State Machine (Timeline)

Worth replicating as a single input controller with a clear state enum, rather than scattering drag-handling logic across components:

```
DragState = idle
          | scrub            // dragging the playhead via the ruler
          | move              // repositioning clip(s)
          | trimLeft          // dragging a clip's left edge
          | trimRight         // dragging a clip's right edge
          | fadeKnee          // dragging a fade handle
          | audioVolumeKf     // dragging a volume keyframe point
          | rangeSelection    // shift-dragging to select a time range
```

Flow: `mouseDown` → hit-test (ruler / clip body / trim handle / fade handle / keyframe) → set `DragState` → `mouseDragged` → compute delta frames, apply snapping → `mouseUp` → commit the operation to undo-able state, reset to `idle`.

**Snapping** ("sticky" snap-to-edges): collect all clip boundaries + playhead position as snap targets; once snapped, require the mouse to move past a threshold before un-snapping (prevents jittery snapping). Show a vertical guide line when snapped.

**Ripple vs Overwrite editing** — two distinct edit philosophies, both worth implementing:
- **Overwrite** (default): placing/trimming a clip only affects that clip; nothing else shifts.
- **Ripple**: deleting or inserting shifts all subsequent clips (on the target track + any sync-locked tracks) to close/open the gap, preserving relative timing. Ripple delete, ripple insert, and "delete gap" (close empty space between clips) are the three ripple operations to support.

**Linked clips**: video+audio pairs (or any grouped clips) share a `linkGroupId`. Selecting one selects the whole group; moving/trimming one propagates the same delta to its partners (with an optional toggle to disable propagation); an "out of sync" indicator should appear if linked clips drift from their original relative offset.

---

## 5. Visual Design Notes
- Dark theme, professional-NLE aesthetic (similar to Premiere Pro / DaVinci Resolve / Final Cut — dark grays, accent color for selection/playhead, thin dividers between panels).
- Thumbnails generated for video clips on the timeline; waveforms rendered for audio.
- Frame-accurate scrubbing — preview updates in real time as the playhead moves, not just on release.
