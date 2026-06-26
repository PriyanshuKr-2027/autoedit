---
name: clipai-broll
version: 1.0.0
description: B-roll search and asset placement skill for ClipAI. Covers Pexels and Pixabay API best practices, query construction from transcripts, quality file selection, and local footage matching. Based on researched API docs.
triggers:
  - "b-roll"
  - "broll"
  - "stock footage"
  - "find footage"
  - "search pexels"
  - "search pixabay"
  - "find a clip of"
  - "illustrate this"
author: ClipAI
---

# ClipAI B-Roll Search Skill

B-roll makes or breaks a video. This skill teaches you how to find the best matching footage efficiently using ClipAI's `search_broll` and `download_broll` MCP tools.

---

## 0. The B-Roll Decision Tree

```
1. Is there matching footage already imported?
   YES → use it (local match scores > 0.25 = good)
   NO  → search stock

2. What source?
   Need CC0 (no attribution)? → Pixabay first
   Need highest quality?     → Pexels first
   Both?                     → search_broll with source:'all' (default)

3. Download the best result → download_broll → add_clip to timeline
```

---

## 1. Query Construction Rules

The quality of your search query determines 80% of your B-roll quality. Follow these rules:

### Strip stopwords before searching
Bad query: `"a person who is talking about their work experience"`
Good query: `"person talking work experience"`

Words to always remove before querying: a, an, the, and, or, but, in, on, at, to, for, of, with, by, from, is, was, are, were, be, been, have, this, that, these, those, i, we, you, he, she, it, they

### Use concrete visual nouns
Bad: `"success and achievement"`  (abstract, returns generic trophy shots)
Good: `"person celebrating fist pump office"` (concrete, returns relevant footage)

Bad: `"technology"`  (too broad)
Good: `"person typing laptop coffee shop"` (specific scene)

### 3–5 keywords maximum
Pexels and Pixabay both tokenize your query. More keywords = diluted relevance.
Keep it to the 3-5 most visually descriptive words.

### Match the visual content, not the topic
The speaker is talking about anxiety → Don't search "anxiety"
Search: `"person looking worried window" OR "person stressed alone"`

The speaker is talking about revenue growth → Don't search "money growth"
Search: `"person smiling laptop graph" OR "team celebrating office"`

---

## 2. Pexels API — Key Parameters

```
search_broll(query, { source: 'pexels', ... })

Key options:
  orientation: 'landscape'  → always use for standard 16:9 video
               'portrait'   → only for TikTok/Reels vertical edits
  
  Best quality tier for editing:
    size: 'medium'  → minimum 1920x1080 (use for draft)
    size: 'large'   → minimum 3840x2160 (use for final export, huge files)
    
  Duration filtering:
    minDuration: 5   → avoid 1–2 second clips that aren't usable
    maxDuration: 30  → avoid 5-minute drone footage that's hard to clip

  The HD video_file (quality:'hd') is the one to download
  Avoid 'uhd' unless you have storage — it's 4K and 4× the file size
  
Attribution note: Pexels requires you store the photographer/videographer name.
  ClipAI shows "Video by {name} on Pexels" in the result card — this satisfies their requirement.
```

---

## 3. Pixabay API — Key Parameters

```
search_broll(query, { source: 'pixabay', ... })

Key options:
  video_type: 'film'   → ALWAYS set this. Skips animation/CGI, gets real footage.
  
  category (use when applicable — narrows results dramatically):
    'nature'         → outdoors, weather, landscapes, plants, animals
    'people'         → faces, crowds, social situations
    'business'       → office, meetings, handshakes, laptops
    'technology'     → computers, phones, screens, robots
    'travel'         → cities, transportation, landmarks
    'food'           → cooking, restaurants, ingredients
    'sports'         → exercise, competition, athletics
    'animals'        → wildlife, pets
    'buildings'      → architecture, urban
    'transportation' → cars, roads, airports
    
  editors_choice: true  → high-quality curated clips. Use for hero shots.
  
  Quality:
    Use 'medium' (1280x720) for draft/preview
    Use 'large' (1920x1080) for export — the CDN URL is always a direct MP4
    
  License: CC0 — zero attribution required. Best license for commercial use.
```

---

## 4. Category Auto-Detection

When you have a transcript snippet, map concepts to Pixabay categories:

```
Keyword → Category
─────────────────
forest, ocean, rain, mountain, sky, sunset, nature → 'nature'
person, face, crowd, social, meeting, interview → 'people'
office, business, revenue, startup, team, corporate → 'business'
laptop, phone, app, code, AI, software, data → 'technology' / 'computer'
travel, city, street, car, airport, flight → 'travel'
food, coffee, cooking, restaurant, eating → 'food'
gym, workout, run, sport, yoga, football → 'sports'
dog, cat, bird, wildlife, animal → 'animals'
```

---

## 5. Local Footage Matching

Before searching stock, always check if matching footage is already imported:

```
search_broll(query, { source: 'local' })
→ returns clips with matchScore 0–1

Score thresholds:
  > 0.7 = Excellent match — use it
  0.5–0.7 = Good match — worth reviewing
  0.3–0.5 = Partial match — might work as B-roll
  < 0.3 = Poor match — search stock instead

sample_frame(clipId, atFrame) on the best local result
→ visually confirm it's actually relevant before downloading
```

---

## 6. B-Roll Placement Rules

### Timing
```
Place B-roll over segments where:
  - The talking-head segment exceeds 8 seconds (viewer fatigue)
  - A concrete concept is being described ("this is what it looks like")
  - A name/location is mentioned for the first time
  - There's a speaker transition in an interview

B-roll duration:
  Minimum: 3 seconds (shorter looks like a flash)
  Maximum: 10 seconds (longer loses connection to the speaker's voice)
  Sweet spot: 4–6 seconds
```

### Track placement
```
B-roll goes on a higher-indexed track than the main interview.
Main interview: track v1 (index 0, bottom layer)
B-roll:         track v2 (index 1, on top — covers the talking head)

The B-roll should start 0.5 seconds AFTER the concept is mentioned,
not right on the word. Give the viewer time to hear the context.

// Concept mentioned at frame 120 (4 seconds at 30fps)
// Start B-roll 0.5s later
brollStartFrame = 120 + (0.5 * fps)  // = 135
```

### Audio
```
B-roll clips: set volume = 0 (mute — keep original interview audio playing)
Unless the B-roll has specific relevant ambient audio you want
(crowd noise, machine sounds, nature ambience)
```

---

## 7. Full B-Roll Workflow Example

```
// Scenario: Speaker at timestamp 15s says "I spent a year coding this tool"

// Step 1: Build query from the concept
query = "person coding laptop programming"

// Step 2: Check local first
local = search_broll(query, { source: 'local' })
if (local[0].matchScore > 0.5) {
  // Use local footage
  add_clip(brollTrackId, local[0].assetId, startFrame: 15.5 * fps, durationFrames: 5 * fps)
} else {
  // Step 3: Search stock
  results = search_broll(query, { 
    source: 'pexels',
    minDuration: 5,
    maxDuration: 20,
    orientation: 'landscape'
  })
  
  // Step 4: Sample a frame to visually verify the top result
  // (Only if unsure about the content)
  
  // Step 5: Download the best result
  localPath = download_broll(results[0].id)
  
  // Step 6: Place on timeline
  add_clip(brollTrackId, localPath.assetId, startFrame: 15.5 * fps, durationFrames: 5 * fps)
  
  // Step 7: Mute B-roll audio
  set_clip_property(newClipId, 'volume', 0)
}
```

---

## 8. Asset Generation (Antigravity + Nano Banana Pro)

When stock footage isn't sufficient or you need something specific:

```
generate_broll_video({
  prompt: "cinematic drone shot flying over a modern city at golden hour",
  durationSeconds: 5,
  aspectRatio: '16:9',
  style: "cinematic, photorealistic, 4K"
})
```

Use generation when:
- The concept is too specific for stock (custom product, fictional scenario)
- Stock results have watermarks or poor quality
- You need a specific style or color palette that stock doesn't have

Don't use generation when:
- Good stock footage exists (faster, no generation time)
- The concept is a real place that needs to look authentic
- Budget/generation quota is limited
