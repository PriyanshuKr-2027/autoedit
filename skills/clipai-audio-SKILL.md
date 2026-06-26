---
name: clipai-audio
version: 1.0.0
description: Audio, music, and SFX skill for ClipAI. Covers Freesound search patterns, background music selection, audio ducking, beat-synced editing, denoise decisions, and vocal separation. Based on Freesound API v2 research.
triggers:
  - "background music"
  - "sound effect"
  - "add music"
  - "add sfx"
  - "audio"
  - "denoise"
  - "remove noise"
  - "music"
  - "beat sync"
  - "freesound"
author: ClipAI
---

# ClipAI Audio + Music Skill

Audio is 50% of the viewing experience. Bad audio kills good video. This skill covers every audio decision you'll make in ClipAI.

---

## 0. Audio Hierarchy (Most Important Rule)

```
Priority order (high → low):
1. Dialogue / primary speech        → always clearest, highest volume
2. Sound design / SFX               → accentuates moments, never overpowers
3. Background music / score         → emotional backdrop, well under speech
4. Room tone / ambience             → fills silence between cuts

Volume guide:
  Speech:        volume = 1.0   (100%)
  SFX:           volume = 0.6–0.8 during music-free sections, 0.4 during music
  Background:    volume = 0.2–0.35 under speech, 0.6–0.7 in music-only sections
  Room tone:     volume = 0.1–0.15
```

---

## 1. Freesound Query Patterns

Freesound's text search uses relevance scoring. These patterns get the best results:

### SFX Queries (short sounds < 10s)
```
Transition sounds:  "whoosh" OR "swoosh transition" OR "swipe sound"
Impact/hit:         "impact thud" OR "hit hard impact"
Notification:       "notification ding" OR "chime single"
Button/UI:          "click button" OR "UI click"
Applause:           "applause crowd" OR "clapping audience"
Typing:             "keyboard typing" OR "mechanical keyboard"
Camera shutter:     "camera click" OR "shutter photo"
Reveal/magic:       "shimmer sparkle" OR "magic reveal sound"
```

### Ambient/Background Queries (longer sounds 30s+)
```
Coffee shop:     "cafe ambience" OR "coffee shop background"
Office:          "office ambience" OR "office background noise"
Nature outdoors: "forest birds" OR "nature outdoor ambience"
City:            "city traffic" OR "urban ambience street"
Rain:            "rain window" OR "rain ambient loop"
```

### Music Queries (30s–3min)
```
Upbeat/happy:    "upbeat background music" OR "happy corporate loop"
Cinematic:       "cinematic background" OR "dramatic orchestral loop"
Lo-fi/chill:     "lofi hip hop" OR "chill background music"
Corporate:       "corporate motivational" OR "business background"
Inspirational:   "inspirational background music" OR "uplifting loop"
Tension:         "tension building" OR "suspense background"
```

### Freesound Filter Syntax
```
// Good SFX filter
filter: "duration:[0.5 TO 30.0] avg_rating:[3 TO *]"

// Good music filter (loop-friendly)
filter: "duration:[30 TO 300] avg_rating:[3.5 TO *] tag:loop"

// CC0 only (for commercial use)
filter: "duration:[0.5 TO 60] license:\"Creative Commons 0\" avg_rating:[3 TO *]"
```

---

## 2. The search_sfx Tool — Best Practices

```
search_sfx(query: string, {
  maxDuration: 30,        // SFX: keep short
  minDuration: 0.5,       // avoid 0.1s non-sounds
  sort: 'rating_desc',    // highest rated first (quality filter)
  licenseCC0: true,       // only commercial-safe
})
```

**Always sort by `rating_desc` for quality.** Freesound has millions of amateur recordings. Sorting by rating surfaces the professional-quality ones.

**Check duration before placing.** A 4-second "whoosh" is too long for a quick transition cut. Target 0.5–1.5s for transition SFX.

---

## 3. Background Music — Selection Rules

### Match energy to content
```
High energy content (tutorial, success story, product demo):
  → upbeat, 100–130 BPM, major key
  → Search: "upbeat corporate 120bpm" OR "energetic background"

Emotional content (personal story, problem discussion):
  → slow, emotional, 60–80 BPM
  → Search: "emotional piano background" OR "soft cinematic"

Educational/informational:
  → neutral, minimal, 80–100 BPM
  → Search: "corporate minimal background" OR "tech background music"

TikTok/Reels:
  → trending sounds OR high-energy pop-adjacent
  → Search: "trending upbeat 2025" OR "viral background music"
```

### Duration matching
```
The music track should be >= video duration.
If music is shorter than video: loop it (ffmpeg loops audio automatically)
If music is much longer than video: trim to fade out just before video ends

Volume fade out: always add a fade_out of 2–3 seconds at the end
Set clip property: fadeOutFrames = fps * 3  (3 seconds)
```

### Beat synchronization
```
detect_beats(clipId) → { bpm, beatTimestamps }

Use beat timestamps to:
  - Place cuts exactly on beats (sync every cut or every 4th beat)
  - Time B-roll entrances to land on a beat drop
  - Sync zoom punches to beat hits for impact
  - Time ADD_CAPTION text to appear on beats

Formula:
  beatFrames = beatTimestamps.map(t => Math.round(t * fps))
  Then use beatFrames as target cut points in CUT actions
```

---

## 4. Audio Ducking — When and How

Audio ducking = automatically lowering music volume when speech is detected.

**Always duck if you have both music and speech.**

```
// Method 1: ClipAI's built-in ducking
audio_duck({
  musicClipId: "music_clip_id",
  speechClipId: "interview_clip_id"
})
// Automatically detects speech segments and reduces music to 25% volume during them

// Method 2: Manual volume keyframes (more control)
// During speech sections: volume = 0.25
// During music-only sections: volume = 0.7
// Add a keyframe 0.5s BEFORE speech starts (fade in advance)
// Add a keyframe 0.5s AFTER speech ends (fade back in gradually)
```

**Ducking timing rule:** Duck 0.5s BEFORE speech starts, restore 0.5s AFTER speech ends. Abrupt ducking is jarring.

---

## 5. Denoising Decisions

```
DENOISE when:
  - Recording has a consistent background hum/hiss (HVAC, fan, electrical)
  - Audio sounds "roomy" or "hollow"
  - There's laptop fan noise throughout
  
DO NOT denoise when:
  - Audio is already clean (good microphone, quiet room)
  - Content has intentional ambient sound (outdoor recording)
  - You'll artifact the voice (over-denoising damages voice quality)
  
Strength guide:
  strength: 0.4    → gentle, for slight room noise
  strength: 0.7    → standard, for obvious background hum
  strength: 0.9    → aggressive, only for severe noise (risks voice artifacts)

Always test with a 5-second clip before denoising the full video.
```

---

## 6. Vocal Separation — Use Cases

```
separate_vocals(clipId) → { vocalsAssetId, instrumentalAssetId }

When to use:
  - User has music + speech mixed in one file, needs them separated
  - Podcast recorded with background music playing — separate to duck properly
  - Music video where you need the instrumental backing track
  - Interview recorded in a venue with live music

When NOT to use:
  - Clean interview (no music) — unnecessary processing
  - The voice quality is marginal (Demucs degrades thin/quiet voices)
```

---

## 7. Audio Fade Rules

```
At every single cut point:
  fadeInFrames: 4    → ~133ms at 30fps (prevents audio pop)
  fadeOutFrames: 4   → same

At B-roll entries/exits:
  No audio fade needed (B-roll audio is usually muted)

At segment starts/ends (natural pauses):
  fadeInFrames: 10   → ~333ms (smooth fade-in from silence)
  fadeOutFrames: 10  → same

Music track:
  fadeInFrames: fps * 2   → 2-second fade in at video start
  fadeOutFrames: fps * 3  → 3-second fade out at video end
```

---

## 8. SFX Placement Timing

```
Transition SFX (whoosh, swipe):
  Place 0–3 frames BEFORE the visual cut (anticipatory, leads the eye)
  duration: 0.5–1.0 seconds max

Impact SFX (thud, hit, pop):
  Place exactly ON the visual event frame
  duration: 0.3–1.5 seconds

Notification/ding:
  Place exactly ON the moment being highlighted
  Usually accompanies a text caption or zoom punch

Applause:
  Place 0.5 seconds AFTER the positive moment (delayed — natural response)
  Fade in over 0.5s, fade out over 1.0s
```

---

## 9. Complete Audio Edit Example

```
// Scenario: 2-minute tutorial video, currently just raw audio

// Step 1: Denoise if needed
analyze_clip(mainClipId)
// if it sounds noisy → denoise at strength 0.6

// Step 2: Remove silence
remove_silence(mainClipId, { thresholdDb: -40, minSilenceDuration: 0.5 })

// Step 3: Add background music
music = search_sfx("focused productive background music", {
  minDuration: 120,   // need 2 minutes
  licenseCC0: true,
  sort: 'rating_desc'
})
download_sfx(music[0].id)
add_clip(audioTrackId, music[0].assetId, startFrame: 0, durationFrames: totalFrames)
set_clip_property(musicClipId, 'volume', 0.25)  // quiet background
set_clip_property(musicClipId, 'fadeInFrames', fps * 2)
set_clip_property(musicClipId, 'fadeOutFrames', fps * 3)

// Step 4: Duck music under speech
audio_duck({ musicClipId, speechClipId: mainClipId })

// Step 5: Add transition SFX at key cut points
// (Get cut timestamps from transcript analysis)
sfx = search_sfx("subtle whoosh transition", { maxDuration: 1 })
download_sfx(sfx[0].id)
// Add at each major scene change...
```
