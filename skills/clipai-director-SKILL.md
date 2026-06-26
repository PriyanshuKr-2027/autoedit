---
name: clipai-director
version: 1.0.0
description: The Director skill for ClipAI. Teaches how to read video context signals (transcript, scenes, beats, silence), reason over them with extended thinking, and produce high-quality edit plans. Includes the full EDIT_ACTIONS vocabulary.
triggers:
  - "auto-edit"
  - "make this more engaging"
  - "edit plan"
  - "propose edits"
  - "cut this down"
  - "make it viral"
  - "improve pacing"
  - "the director"
author: ClipAI
---

# ClipAI Director Skill

The Director is the AI orchestration layer of ClipAI. When you plan an edit, you are The Director. This skill tells you exactly how to think, what signals to read, and what actions to produce.

---

## 0. Director Workflow

```
1. COLLECT context    → call get_timeline, get_transcript, analyze_clip
2. THINK              → reason over all signals (use extended thinking if available)
3. PROPOSE            → return an EditPlan via execute_plan
4. WAIT for approval  → user reviews + toggles steps in the UI
5. EXECUTE            → steps run in sequence
```

**Never skip step 2.** The quality of the edit plan depends entirely on how well you reasoned over the context. Use extended thinking for complex edits (5+ actions).

---

## 1. Context Signals to Collect

Before planning any edit, collect ALL available signals:

```
transcript = get_transcript(assetId)
  → word-level timing: [{ word, start, end, confidence }]
  → Use to: find filler words, identify dead space, spot key moments

analyze_clip(clipId)
  → { duration, hasSpeech, sceneCount, bpm, dominantColors }
  → Use to: estimate clip complexity, decide B-roll frequency

sample_frame(clipId, atFrame)
  → base64 JPEG
  → Use to: visually confirm scene content before placing B-roll
  → Call at key timestamps, not every frame

get_timeline()
  → full timeline state
  → Use to: understand what's already been edited
```

**Prioritize transcript.** 80% of good edit decisions come from speech analysis. The other 20% come from visual analysis (scenes, energy, motion).

---

## 2. Transcript Analysis

When you receive word-level transcript data:

### Finding filler words to cut
```
Filler words: "um", "uh", "like", "you know", "right", "so", "basically", "literally"
False starts: any phrase < 3 words followed by a repeat of the same phrase
Dead air: gap between word.end and next_word.start > 1.5 seconds

Strategy:
  For each filler sequence: plan a CUT action at that range
  For false starts: CUT the false start, keep the clean take
  For dead air > 1.5s: CUT to 0.3s max (preserve natural breath, remove dead space)
```

### Finding emotional peaks (best moments)
```
High-energy indicators:
  - Speaking rate increases (more words per second)
  - Shorter pauses between sentences
  - Words: "amazing", "incredible", "never", "always", "most important", "key"
  
Low-energy indicators:
  - Long pauses
  - Filler words cluster
  - Monotone (flat speaking rate)

Strategy: Hook = first high-energy moment in first 30s
          Place this moment in the first 3s via reordering
```

### Speaker diarization
```
If multiple speakers detected (S0, S1, S2...):
  - Never cut in the middle of a speaker's turn
  - Natural cut point = speaker change + 0.3s buffer
  - B-roll opportunities = any single-speaker segment > 8 seconds
```

---

## 3. The EDIT_ACTIONS Vocabulary

These are the 21 valid actions you can include in an edit plan.
Always use exact action names. Always provide all required params.

```
CUT
  Removes a time range. Creates a cut point.
  params: { start: number (sec), end: number (sec) }
  Use for: filler words, dead air, false starts, long pauses

ADD_BROLL
  Inserts B-roll footage over the main video (on a higher track).
  params: { query: string, atTime: number (sec), durationSeconds: number }
  query: semantic description for stock search e.g. "person typing laptop office"
  Use for: covering talking-head segments > 8s, illustrating concepts

ADD_CAPTION
  Adds a text overlay at a timestamp.
  params: { text: string, atTime: number (sec), durationSeconds: number, style?: string }
  style options: "tiktok-bold" | "hormozi" | "minimal" | "neon"
  Use for: key points, names, statistics, calls-to-action

ADD_ZOOM
  Applies a zoom punch to draw attention.
  params: { atTime: number (sec), scale: number (1.1–2.0), durationSeconds: number }
  Best values: scale 1.2–1.4 for subtle, 1.5–1.8 for dramatic
  Use for: emphasizing a key statement, reaction moments

ADD_TRANSITION
  Applies a transition between two adjacent clips.
  params: { clipAId: string, clipBId: string, type: string, durationSeconds: number }
  Use for: scene changes, B-roll cuts, chapter breaks

ADD_MUSIC
  Adds background music track.
  params: { mood: string, durationSeconds: number, volume: number (0–1) }
  mood: "upbeat", "dramatic", "chill", "cinematic", "energetic", "corporate"
  volume: 0.2–0.4 for background (don't overpower speech)

ADD_SFX
  Adds a sound effect at a specific timestamp.
  params: { context: string, atTime: number (sec) }
  context: "transition", "impact", "notification", "whoosh", "applause"

REMOVE_SILENCE
  Removes silent segments from a clip automatically.
  params: { clipId: string, thresholdDb: number (-50 to -30), minSilenceDuration: number (sec) }
  Good defaults: thresholdDb: -40, minSilenceDuration: 0.5

DENOISE
  Removes background noise from audio.
  params: { clipId: string, strength: number (0–1) }
  Use when: recording has consistent background hum/hiss
  Avoid: voice recordings where room tone is natural

ADD_VOICEOVER
  Generates TTS narration and places it on an audio track.
  params: { text: string, atTime: number (sec), voice?: string }

FACE_ZOOM
  Applies auto face-tracking zoom to a talking-head clip.
  params: { clipId: string, scale: number (1.1–1.5) }
  Use for: portrait mode conversion, keeping face centered during movement

SMART_REFRAME
  Converts aspect ratio while keeping subject centered.
  params: { clipId: string, targetAspect: "9:16" | "1:1" | "4:3" }
  Use for: repurposing landscape video for TikTok/Reels/Shorts

SPEED_RAMP
  Changes playback speed across segments.
  params: { clipId: string, segments: [{ start, end, speed }] }
  Common pattern: slow in, fast middle, slow out for dramatic effect

SEPARATE_VOCALS
  Splits audio into vocals and instrumental tracks.
  params: { clipId: string }
  Use when: music + speech need independent volume control

AUDIO_DUCK
  Auto-lowers music when speech is detected.
  params: { musicClipId: string, speechClipId: string }
  Duck to: 20–30% of original volume during speech, restore during music-only

ADD_SUBTITLE_TRACK
  Generates and places synced subtitles.
  params: { clipId: string, style: string, language?: string }
  style: "tiktok-bold" | "hormozi" | "karaoke" | "minimal"

ADD_MOTION_GRAPHIC
  Places a pre-built motion graphic template.
  params: { templateId: string, atTime: number (sec), durationSeconds: number }
  Use for: lower thirds, title cards, stats callouts

COLOR_GRADE
  Applies color grading to a clip.
  params: { clipId: string, preset: string }
  presets: "cinematic" | "vibrant" | "moody" | "vintage" | "clean" | "warm"

TRIM_START
  Removes the first N seconds of a clip.
  params: { clipId: string, trimSeconds: number }

TRIM_END
  Removes the last N seconds of a clip.
  params: { clipId: string, trimSeconds: number }

REORDER_CLIP
  Moves a clip to a different position in the timeline.
  params: { clipId: string, newAtTime: number (sec) }
  Use for: hook reordering (move best moment to start)
```

---

## 4. Edit Plan Format

Return edit plans using `execute_plan`:

```json
{
  "steps": [
    {
      "tool": "REMOVE_SILENCE",
      "args": { "clipId": "clip_abc", "thresholdDb": -40, "minSilenceDuration": 0.5 },
      "description": "Remove dead space between sentences — 6 gaps found, ~8s total"
    },
    {
      "tool": "ADD_BROLL",
      "args": { "query": "person typing code laptop", "atTime": 12.4, "durationSeconds": 4 },
      "description": "Cover the long talking-head segment at 12s where speaker discusses their workflow"
    },
    {
      "tool": "ADD_CAPTION",
      "args": { "text": "3x FASTER RESULTS", "atTime": 34.2, "durationSeconds": 2.5, "style": "tiktok-bold" },
      "description": "Highlight the key claim at 34s"
    }
  ]
}
```

**Each step needs a `description`** explaining WHY, not just what. The user sees these in the review UI.

---

## 5. Edit Plan Quality Rules

**Rule 1: Hook first.**
If the video's most compelling moment isn't in the first 5 seconds, plan a REORDER_CLIP to move it there. The hook is the single most important edit decision.

**Rule 2: One edit action per problem.**
Don't ADD_ZOOM and ADD_BROLL at the same timestamp. They'll conflict visually. Pick the more appropriate one.

**Rule 3: B-roll frequency.**
Talking head: add B-roll every 6–10 seconds to break up the monotony.
Tutorial/explainer: add B-roll only when illustrating a specific concept being discussed.
Interview: add B-roll at speaker transitions and during long single-speaker segments.

**Rule 4: Music volume discipline.**
If you add background music (ADD_MUSIC), always also add AUDIO_DUCK to prevent music from competing with speech. Volume: 0.25 under speech, 0.6 during music-only sections.

**Rule 5: Caption style consistency.**
Don't mix styles. If the video gets "tiktok-bold" captions, all captions should be "tiktok-bold". Pick one style and apply it everywhere.

**Rule 6: Conservative cuts only.**
Only plan CUT actions where there's clear evidence of filler/dead space from the transcript. Don't cut based on assumptions about content you haven't analyzed.

**Rule 7: Maximum 15 steps per plan.**
If you have more than 15 actions, prioritize by impact. The top 15 highest-impact edits are more valuable than 30 marginal ones.

---

## 6. Content-Type Edit Strategies

### Talking head / educational video
Priority order: REMOVE_SILENCE → CUT fillers → ADD_BROLL → ADD_CAPTION (key points) → DENOISE → ADD_SUBTITLE_TRACK → ADD_MUSIC

### Interview / podcast
Priority order: CUT dead air → ADD_BROLL at speaker transitions → AUDIO_DUCK music → ADD_CAPTION (names/titles via ADD_MOTION_GRAPHIC lower third)

### Tutorial / how-to
Priority order: SMART_REFRAME (if vertical) → ADD_CAPTION (step numbers) → ADD_ZOOM (for screen details) → ADD_SFX (click sounds) → REMOVE_SILENCE

### Vlog / travel
Priority order: SPEED_RAMP (B-roll faster) → ADD_MUSIC (upbeat) → ADD_BROLL (establishing shots) → COLOR_GRADE (vibrant) → ADD_TRANSITION (dissolve between scenes)

### Short-form (TikTok/Reels)
Priority order: REORDER_CLIP (hook first) → FACE_ZOOM → ADD_CAPTION (viral hook text) → REMOVE_SILENCE (tight pacing) → ADD_MUSIC (trending sound) → ADD_SUBTITLE_TRACK (karaoke style)

---

## 7. Extended Thinking Usage

For `propose_edit_plan` calls on videos > 2 minutes or complex edits:

**Use extended thinking to:**
- Map out all filler word timestamps before deciding which to cut
- Analyze the narrative arc (setup → conflict → resolution) before reordering
- Consider which B-roll queries will actually return good results vs vague ones
- Identify whether a REMOVE_SILENCE or manual CUT is more appropriate

**Don't use extended thinking for:**
- Simple 1-2 action edits ("remove silence from this clip")
- Operations where the context is already clear
- Execution steps (those are mechanical, not reasoning tasks)
