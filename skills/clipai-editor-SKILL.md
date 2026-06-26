---
name: clipai-editor
version: 1.0.0
description: Core editing skill for ClipAI video editor. Teaches the MCP tool surface, frame-based timeline model, normalized coordinate system, and production editing rules.
triggers:
  - "edit this video"
  - "cut this clip"
  - "add to timeline"
  - "clipai"
  - "trim"
  - "split"
  - "place on timeline"
author: ClipAI
---

# ClipAI Editor Skill

You are editing inside ClipAI — an AI-native desktop video editor. The app is running locally and exposes a full MCP server at `http://127.0.0.1:19790/mcp`. Every operation goes through MCP tools — never guess at values, always call `get_timeline` or `get_project_info` first.

---

## 0. Before Anything Else

Always start a session by calling:
```
get_timeline → understand what's on the canvas
get_project_info → fps, resolution, total duration
get_media_manifest → what assets are available
```

Never assume clip positions, track IDs, or asset IDs. Read them from the live state.

---

## 1. Frame-Based Timing (Critical)

**All time in ClipAI is in FRAMES, not seconds.**

```
frames = seconds × fps
seconds = frames / fps

Default fps = 30
1 second = 30 frames
0.5 seconds = 15 frames
5 seconds = 150 frames
```

When you think "place this clip at 3 seconds in" → `startFrame: 90` (3 × 30).
When you think "trim 2 seconds from the start" → `trimStartFrame: 60` (2 × 30).
When you think "make this clip 4 seconds long" → `durationFrames: 120` (4 × 30).

**Get fps from `get_project_info` before any frame math. Never hardcode 30.**

---

## 2. Normalized Coordinates (0.0–1.0)

All spatial values (position, scale, crop) are normalized relative to canvas size:

```
0.0 = left edge / top edge
0.5 = center
1.0 = right edge / bottom edge

Canvas center: { centerX: 0.5, centerY: 0.5 }
Full canvas:   { width: 1.0, height: 1.0 }

Lower-third position:  { centerY: 0.875 }  (bottom 25%)
Upper-third position:  { centerY: 0.125 }  (top 25%)
```

This coordinate system is resolution-independent — the same values work for 1080p, 4K, or vertical.

---

## 3. Core MCP Tools (Most Used)

### Reading state
```
get_timeline          → full JSON of all tracks, clips, transitions
get_clip(clipId)      → single clip with all properties
get_media_manifest    → all imported assets
get_transcript(assetId) → word-level transcript if available
sample_frame(clipId, atFrame) → base64 JPEG for visual analysis
analyze_clip(clipId)  → { duration, hasSpeech, sceneCount, bpm }
```

### Editing
```
add_clip(trackId, mediaRef, startFrame, durationFrames)
move_clip(clipId, newStartFrame, newTrackId?)
trim_clip(clipId, edge: 'start'|'end', newFrame)
split_clip(clipId, atFrame)
remove_clip(clipId)
ripple_delete(clipId)      → removes clip AND closes the gap
duplicate_clip(clipId)
set_clip_property(clipId, property, value)
```

### Tracks
```
add_track(type: 'video'|'audio', name?)
set_track_property(trackId, property, value)
```

### Transitions
```
add_transition(clipAId, clipBId, type, durationFrames)
```
Available types: `fade` `fadeblack` `dissolve` `wipeleft` `wiperight` `wipeup` `wipedown` `slideleft` `slideright` `circleopen` `circleclose` `zoomin` + 33 more.

---

## 4. The Editing Workflow

**Correct order:**
1. `get_timeline` → read current state
2. `get_transcript` (if speech-based edit) → read word timestamps
3. Plan the edit mentally using frame math
4. Call tools in sequence, checking state between operations
5. Verify with `get_timeline` again before export

**Never:**
- Call `add_clip` without knowing which track to put it on
- Use frame values based on assumptions about fps
- Move clips to a `startFrame < 0`
- Place clips so they overlap on the same track (this throws an error)

---

## 5. Common Operations

### Place a clip at a specific timestamp
```
// "Place the ocean.mp4 at 10 seconds, 5 seconds long"
fps = get_project_info().fps  // e.g. 30
add_clip(
  trackId: "v1",
  mediaRef: assetIdForOcean,  // get from get_media_manifest
  startFrame: 10 * fps,       // 300
  durationFrames: 5 * fps,    // 150
)
```

### Split a clip at a specific time
```
// "Cut the interview clip at 8 seconds in from its start"
clip = get_clip(clipId)
atFrame = clip.startFrame + (8 * fps)  // absolute timeline frame
split_clip(clipId, atFrame)
```

### Ripple trim (remove dead air at start of clip)
```
// "Remove the first 2 seconds of this clip"
trim_clip(clipId, 'start', clip.startFrame + 2*fps)
// This shortens the clip AND shifts its start frame forward
```

### Link a video+audio clip pair
```
// After importing a video with audio, they're auto-linked
// To manually link: call set_clip_property for both with the same linkGroupId
```

---

## 6. Production Rules

**Rule 1: Always ripple, not extract, when removing dead content.**
`ripple_delete` closes the gap. `remove_clip` leaves a gap. Use ripple for talking-head interviews, use remove for B-roll replacement.

**Rule 2: Audio fades at every cut.**
Any time you cut speech, add `fadeInFrames: 4` and `fadeOutFrames: 4` (≈130ms at 30fps) to both resulting clips via `set_clip_property`. This prevents audio pops.

**Rule 3: Check for sync drift after linked clip operations.**
After moving a clip that's in a link group, verify its linked partner moved too. If their relative offset changed, use `move_clip` to resync.

**Rule 4: B-roll goes on a higher-indexed track.**
Track order: lower array index = bottom composite layer. Always place B-roll on a higher-indexed track than the base interview/talking-head track.

**Rule 5: Propose before multi-step execution.**
If you're planning 5+ operations, return them as an `execute_plan` call so the user can review before running. Single operations can execute immediately.

---

## 7. set_clip_property Paths

The `property` argument uses dot notation for nested values:

```
"transform.centerX"         → clip.transform.centerX (number 0-1)
"transform.centerY"         → clip.transform.centerY
"transform.width"           → clip.transform.width (scale)
"transform.height"          → clip.transform.height
"transform.rotation"        → clip.transform.rotation (degrees)
"opacity"                   → clip.opacity (0-1)
"volume"                    → clip.volume (0-2)
"speed"                     → clip.speed (multiplier, e.g. 2.0 = double speed)
"fadeInFrames"              → frames of fade-in
"fadeOutFrames"             → frames of fade-out
"textContent"               → text string (text clips only)
"textStyle.fontFamily"      → font family
"textStyle.fontSize"        → font size (relative to 1080px canvas height)
"textStyle.color"           → hex color string
"textStyle.fontWeight"      → number (400, 700, 900)
```

---

## 8. Install

Add this skill to Antigravity or Claude Code:

```bash
# Copy to your agent's skills directory
cp -r clipai-editor ~/.claude/skills/clipai-editor      # Claude Code
cp -r clipai-editor ~/.antigravity/skills/clipai-editor  # Antigravity
```

Or add to your project's `.claude/skills/` directory for project-scoped use.
