---
name: clipai-transitions-effects
version: 1.0.0
description: Transitions, cuts, and visual effects skill for ClipAI. Covers FFmpeg xfade selection, cut-point decision logic, zoom punches, color grading, denoise, face tracking, smart reframe, and speed ramping.
triggers:
  - "transition"
  - "crossfade"
  - "wipe"
  - "dissolve"
  - "zoom punch"
  - "color grade"
  - "effects"
  - "face track"
  - "reframe"
  - "speed ramp"
author: ClipAI
---

# ClipAI Transitions & Effects Skill

Every effect must serve the story. Transitions that don't match the content feel amateur. This skill teaches you which effect to pick and when.

---

## 0. The Transition Decision Matrix

```
Content type                → Best transition
──────────────────────────────────────────────
Interview → B-roll → back  → No transition (hard cut) — maintain rhythm
Scene change / location    → dissolve (0.5s) — softest, most natural
Chapter break              → fadeblack (0.8s) — clear chapter division
High energy / music video  → wipeleft OR slideleft (0.3s) — kinetic
Emotional moment           → fade (0.7s) — lets emotion breathe
Time lapse / montage       → zoomin (0.4s) — feels like passage of time
Tutorial step change       → wiperight (0.4s) — feels like "next page"
TikTok / Reels             → No transition (hard cut) — algorithm favors tight cuts
Luxury / premium brand     → fadegrays (0.6s) — sophisticated desaturation
```

**Default: hard cut.** Only add a transition when you have a specific reason. More transitions ≠ more professional. Fewer, more intentional transitions = better editing.

---

## 1. All 44 FFmpeg xfade Transitions

Available via `add_transition(clipAId, clipBId, type, durationFrames)`:

### Fade group
`fade` `fadeblack` `fadewhite` `fadegrays`

### Wipe group (edge moves across frame)
`wipeleft` `wiperight` `wipeup` `wipedown`
`wipetl` (top-left to bottom-right diagonal)
`wipetr` (top-right to bottom-left diagonal)  
`wipebl` `wipebr`

### Slide group (clip slides in, pushing previous out)
`slideleft` `slideright` `slideup` `slidedown`

### Smooth group (same as slide but with easing)
`smoothleft` `smoothright` `smoothup` `smoothdown`

### Circle/Iris group
`circleopen` (expands from center) `circleclose` (collapses to center) `circlecrop`

### Shape group
`vertopen` `vertclose` `horzopen` `horzclose` `rectcrop`

### Diagonal group
`diagtl` `diagtr` `diagbl` `diagbr`

### Slice group
`hlslice` `hrslice` `vuslice` `vdslice`

### Special group
`dissolve` `pixelize` `distance` `radial` `hblur` `squeezeh` `squeezev` `zoomin`

---

## 2. Transition Duration Guide

```
Fast cut (action/TikTok):     durationFrames: 9   → 0.3s at 30fps
Standard:                     durationFrames: 15  → 0.5s
Relaxed (vlog/travel):        durationFrames: 21  → 0.7s
Slow (cinematic/emotional):   durationFrames: 30  → 1.0s
Very slow (title reveal):     durationFrames: 45  → 1.5s

Maximum ever: 60 frames (2 seconds). Beyond this, viewers lose patience.
```

**Constraint**: transition duration must be ≤ (shorter clip duration) / 2. If a clip is only 60 frames (2s), your max transition is 30 frames (1s).

---

## 3. When NOT to Use Transitions

```
Never use transitions between:
  - Interview clip → same interview clip (continuing speech — hard cut only)
  - Filler cut (just removed dead air — hard cut, invisible)
  - Under 1-second gaps (too short for any transition to register)
  
Overused transitions to avoid:
  - circleopen on corporate content (looks dated)
  - All wipes on emotional content (too mechanical)
  - pixelize on serious content (distracting)
```

---

## 4. Zoom Punches (ADD_ZOOM)

```
set_clip_property(clipId, 'transform.width', 1.25)   // scale up to 125%
set_clip_property(clipId, 'transform.height', 1.25)
set_clip_property(clipId, 'transform.centerX', 0.5)  // keep centered
set_clip_property(clipId, 'transform.centerY', 0.45) // slightly above center (typical face position)

// Or use the dedicated effect:
apply_face_zoom(clipId, { scale: 1.3 })  // 30% zoom, face-tracked
```

Scale guide:
```
scale 1.1 = subtle emphasis (barely noticeable — use on text slides)
scale 1.2–1.3 = standard zoom punch (most common)
scale 1.4–1.6 = dramatic emphasis (key statement)
scale 1.7+ = comedy/meme (use intentionally, not accidentally)
```

Timing:
```
Add a zoom punch DURING a key statement, not before.
Start zoom at the most important word, hold for 1–2 seconds.
Use keyframes if you want it to animate in:
  add_keyframe(clipId, 'transform.width', startFrame, 1.0)     // normal at start
  add_keyframe(clipId, 'transform.width', startFrame+10, 1.3)  // zoomed after 10 frames
```

---

## 5. Color Grading Presets

```
add_overlay(clipId, { type: 'color-grade', ... })

Preset values:

'cinematic':
  brightness: 0, contrast: 15, saturation: -10,
  temperature: -5, highlights: -15, shadows: 10,
  fade: 10  // classic cinematic lift

'vibrant':
  brightness: 5, contrast: 10, saturation: 30,
  temperature: 5, highlights: -5, shadows: 0

'moody':
  brightness: -10, contrast: 20, saturation: -20,
  temperature: -15, highlights: -25, shadows: 15

'vintage':
  brightness: 5, contrast: -10, saturation: -30,
  temperature: 15, highlights: 10, shadows: 20, fade: 20

'clean':
  brightness: 5, contrast: 8, saturation: 5,
  temperature: 5, highlights: -8, shadows: 5

'warm':
  brightness: 3, contrast: 5, saturation: 10,
  temperature: 25, highlights: -5, shadows: 5

'b&w':
  saturation: -100, contrast: 20, brightness: 0
```

**Rule**: Apply the same color grade to all clips from the same shoot. Inconsistent grades across clips looks amateurish.

---

## 6. Smart Reframe (Vertical Video)

```
smart_reframe(clipId, { targetAspect: '9:16' })

This uses YOLO face detection to track the subject and keep them centered during the crop.

Use when:
  → Repurposing 16:9 YouTube video for TikTok/Reels/Shorts
  → The subject moves within frame

Don't use when:
  → Multiple subjects on opposite sides of frame (can't track both)
  → Screen recordings (no face to track — manually set crop)
  → Wide landscape shots (no meaningful subject to keep centered)

After smart reframe:
  → Add captions (text is more readable on vertical)
  → Increase font size by 1.3× (smaller screen)
  → Consider adding a text hook in the top 20% of frame
```

---

## 7. Speed Ramping

```
// TikTok-style: slow-mo on impact, fast on transition
speed_ramp(clipId, {
  segments: [
    { start: 0, end: 2.0, speed: 1.0 },       // normal
    { start: 2.0, end: 3.0, speed: 0.3 },      // slow-mo at key moment
    { start: 3.0, end: 4.0, speed: 1.0 },      // back to normal
    { start: 4.0, end: clip.durationSec, speed: 1.5 }  // slightly fast
  ]
})

// Cinematic: slow entrance, normal through, slow exit
speed_ramp(clipId, {
  segments: [
    { start: 0, end: 1.5, speed: 0.4 },    // slow entrance
    { start: 1.5, end: clip.durationSec - 1.5, speed: 1.0 },
    { start: clip.durationSec - 1.5, end: clip.durationSec, speed: 0.4 }
  ]
})
```

Speed limits:
```
Minimum speed: 0.25× (below this, motion looks unnatural)
Maximum speed: 4× (above this, content is barely readable)
For audio: atempo filter chains between 0.5× and 2.0× per filter stage
Speed 0.25× → 4 stages of atempo needed (0.5 × 0.5 = 0.25)
```

---

## 8. Effect Stacking Rules

```
Correct order for stacking overlays on a clip:
  1. Denoise audio (first — clean audio before anything)
  2. Color grade (before blur/vignette so grade affects original)
  3. Vignette (after color grade)
  4. Blur/effects (last visual layer)

Never stack:
  - Two color grades on the same clip (compounds, creates unpredictable output)
  - Sharpen + blur on the same clip (cancels out, wastes render time)
  - Multiple zoom effects on the same clip (pick one)
```
