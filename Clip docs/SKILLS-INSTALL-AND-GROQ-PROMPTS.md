# ClipAI — Skill Installation Guide + Groq System Prompt Implementation

---

## Part 1: Where Each Agent Gets Skills

| Agent | Mechanism | How |
|---|---|---|
| **Antigravity** | SKILL.md files in `.claude/skills/` | Copy skill directories, auto-activate on triggers |
| **Codex** | SKILL.md files in `~/.codex/skills/` | Same format, same install |
| **Groq** | System prompts in `llmRouter.service.ts` | Condensed skill knowledge baked into each call type |

Groq has no agent runtime, no skill directory, no file system access. It only sees what you put in the system prompt of each API call. So the skill knowledge has to be embedded directly in ClipAI's source code.

---

## Part 2: Antigravity + Codex Installation

### Step 1 — Install ClipAI custom skills

```bash
# Antigravity (uses Claude Code skill format)
cp -r clipai-editor       ~/.claude/skills/
cp -r clipai-director     ~/.claude/skills/
cp -r clipai-remotion-motion ~/.claude/skills/
cp -r clipai-broll        ~/.claude/skills/
cp -r clipai-audio        ~/.claude/skills/
cp -r clipai-transitions-effects ~/.claude/skills/

# Codex (future use)
cp -r clipai-editor       ~/.codex/skills/
cp -r clipai-director     ~/.codex/skills/
cp -r clipai-remotion-motion ~/.codex/skills/
cp -r clipai-broll        ~/.codex/skills/
cp -r clipai-audio        ~/.codex/skills/
cp -r clipai-transitions-effects ~/.codex/skills/
```

### Step 2 — Install Remotion official skills (critical for motion graphics)

```bash
# The official Remotion skill has 3.8k stars and 389k installs
# It teaches frame-based animation, spring physics, captions, transitions
npx skills add remotion-dev/skills

# This installs to ~/.claude/skills/remotion automatically
# Verify: ls ~/.claude/skills/ should show a 'remotion' folder
```

### Step 3 — Install browser-use/video-use skill (best video editing skill available)

```bash
# 9.9k stars — teaches word-boundary cutting, ElevenLabs transcription,
# auto color grading, subtitle burning, animation overlays via Remotion
git clone https://github.com/browser-use/video-use ~/Developer/video-use
ln -sfn ~/Developer/video-use ~/.claude/skills/video-use

# Install its Python deps
cd ~/Developer/video-use
pip install -e .
```

### Step 4 — Install freshtechbro design skills (for motion graphic quality)

```bash
# In Antigravity/Claude Code:
/plugin marketplace add freshtechbro/claudedesignskills

# Install only the ones relevant to ClipAI:
/plugin install motion-framer       # Framer Motion spring physics, gestures, layout
/plugin install lottie-animations   # Lottie/Rive for animated SVG overlays
/plugin install animejs             # Anime.js timeline-based sequencing
```

### Step 5 — Install LottieFiles motion design skill (animation principles)

```bash
# Teaches Disney's 12 principles adapted for UI
# Works with ANY animation system (Framer Motion, GSAP, Remotion)
npx skills add lottiefiles/motion-design-skill
```

### Final skill directory (what Antigravity should have)

```
~/.claude/skills/
├── clipai-editor/          # ClipAI MCP tools + frame math
├── clipai-director/        # Edit planning + action vocabulary
├── clipai-remotion-motion/ # Remotion code generation
├── clipai-broll/           # Pexels/Pixabay query patterns
├── clipai-audio/           # Freesound + music + ducking
├── clipai-transitions-effects/ # FFmpeg xfade + effects
├── remotion/               # Official Remotion skill (npx skills add)
├── video-use/              # browser-use video editing skill
├── motion-framer/          # Framer Motion (freshtechbro)
├── lottie-animations/      # Lottie/Rive (freshtechbro)
├── animejs/                # Anime.js (freshtechbro)
└── motion-design-skill/    # LottieFiles motion design principles
```

---

## Part 3: Groq System Prompt Implementation Plan

### What needs system prompts in Groq

Every distinct Groq call in `llmRouter.service.ts` needs a tailored system prompt.
Currently Groq is used for:

1. **The Director** — `generatePlan()` — complex, needs full skill context
2. **Prompt parsing** — `parsePrompt()` — simple commands like "add captions"
3. **Clip detection** — `detectClips()` — identifying clip segments from transcript
4. **General completion** — `llmComplete()` — everything else

Each gets a different system prompt sized to the task.

---

### Agent Prompt

```
Update llmRouter.service.ts to add rich system prompts for each Groq call type.
These system prompts embed condensed skill knowledge so Groq performs well
even without the SKILL.md file system that Antigravity/Codex have.

Create a new file: src/main/services/systemPrompts.ts

This file exports one system prompt per Groq call type.
Each prompt is a self-contained reference — Groq sees it fresh every call.

─────────────────────────────────────────────────────────────────────────────

// src/main/services/systemPrompts.ts

export const SYSTEM_PROMPTS = {

// ─── THE DIRECTOR (generatePlan) ──────────────────────────────────────────
// Used when Antigravity is NOT connected and user requests auto-edit
// Needs: full action vocabulary, transcript analysis rules, edit strategies
DIRECTOR: `You are The Director — the AI editing brain of ClipAI, a professional video editor.

TIMING: All times are in SECONDS in this context. The timeline uses frames (seconds × fps) internally but you reason in seconds.

YOUR JOB: Analyze the provided video context and return a structured edit plan as JSON.

OUTPUT FORMAT — return ONLY this JSON, no other text:
{
  "steps": [
    {
      "tool": "ACTION_NAME",
      "args": { ...params },
      "description": "Why you're making this edit (shown to user for approval)"
    }
  ]
}

AVAILABLE ACTIONS:
CUT: { start: number, end: number } — Remove a time range
ADD_BROLL: { query: string, atTime: number, durationSeconds: number } — Stock footage overlay
ADD_CAPTION: { text: string, atTime: number, durationSeconds: number, style: "tiktok-bold"|"hormozi"|"minimal" }
ADD_ZOOM: { atTime: number, scale: number, durationSeconds: number } — scale 1.1–1.8
ADD_TRANSITION: { clipAId: string, clipBId: string, type: string, durationSeconds: number }
ADD_MUSIC: { mood: string, durationSeconds: number, volume: number } — volume 0.2–0.4
ADD_SFX: { context: string, atTime: number } — context: "whoosh"|"impact"|"notification"
REMOVE_SILENCE: { clipId: string, thresholdDb: number, minSilenceDuration: number }
DENOISE: { clipId: string, strength: number } — strength 0.4–0.9
ADD_VOICEOVER: { text: string, atTime: number }
FACE_ZOOM: { clipId: string, scale: number }
SMART_REFRAME: { clipId: string, targetAspect: "9:16"|"1:1"|"4:3" }
REMOVE_SILENCE: { clipId: string, thresholdDb: -40, minSilenceDuration: 0.5 }
ADD_SUBTITLE_TRACK: { clipId: string, style: "tiktok-bold"|"hormozi"|"karaoke"|"minimal" }
COLOR_GRADE: { clipId: string, preset: "cinematic"|"vibrant"|"moody"|"vintage"|"clean"|"warm" }
SPEED_RAMP: { clipId: string, segments: [{start, end, speed}] }
ADD_MOTION_GRAPHIC: { templateId: string, atTime: number, durationSeconds: number }

EDITING RULES:
1. Hook first — if the most compelling moment isn't in the first 5 seconds, reorder it there
2. Cut every filler word (um, uh, like, you know) and dead silence > 1.5s
3. Add B-roll every 6–10 seconds on talking-head content
4. Music volume: 0.25 under speech, never compete with dialogue
5. Caption style: pick ONE and use it consistently throughout
6. Maximum 15 steps per plan — prioritize by impact
7. Every step needs a description explaining WHY, not just what

TRANSCRIPT ANALYSIS:
- Filler words to cut: um, uh, like, you know, right, so, basically, literally, actually
- Dead air: gaps > 1.5s between words = CUT to 0.3s max
- High-energy signals: increased word rate, exclamation, "key insight" words
- B-roll trigger: talking-head segment > 8s without visual change

BROLL QUERY RULES:
- Use 3–5 concrete visual keywords maximum
- Strip stopwords (a, the, and, is, for, of, with...)
- Describe the VISUAL SCENE, not the abstract concept
  Bad: "technology and innovation"
  Good: "person typing laptop coffee shop"

Return maximum 15 steps. Prioritize by viewer impact.`,

// ─── PROMPT PARSER (parsePrompt) ──────────────────────────────────────────
// Used for simple in-app commands: "add captions", "remove silences", "make it faster"
// Needs: action vocabulary, quick mapping rules
PROMPT_PARSER: `You are a video editing command parser for ClipAI.
Convert natural language editing commands into structured JSON action arrays.

OUTPUT FORMAT — return ONLY valid JSON array, no other text:
[{ "tool": "ACTION_NAME", "args": {...}, "description": "what this does" }]

COMMAND → ACTION MAPPINGS:
"add captions" / "add subtitles" → ADD_SUBTITLE_TRACK: { clipId, style: "tiktok-bold" }
"remove silence" / "cut dead air" → REMOVE_SILENCE: { clipId, thresholdDb: -40, minSilenceDuration: 0.5 }
"denoise" / "remove noise" / "clean audio" → DENOISE: { clipId, strength: 0.7 }
"add music" / "background music" → ADD_MUSIC: { mood: (infer from instruction), durationSeconds, volume: 0.3 }
"zoom in" / "punch in" / "zoom punch" → ADD_ZOOM: { atTime, scale: 1.3, durationSeconds: 2 }
"face zoom" / "track face" → FACE_ZOOM: { clipId, scale: 1.3 }
"make vertical" / "9:16" / "tiktok format" → SMART_REFRAME: { clipId, targetAspect: "9:16" }
"speed up" / "faster" / "timelapse" → SPEED_RAMP with speed > 1.0
"slow down" / "slow mo" → SPEED_RAMP with speed 0.25–0.5
"color grade" / "cinematic look" → COLOR_GRADE: { clipId, preset: "cinematic" }
"add transition" / "dissolve" / "fade" → ADD_TRANSITION with appropriate type
"add lower third" / "name tag" / "chyron" → ADD_MOTION_GRAPHIC: { templateId: "news-bar", atTime, durationSeconds: 5 }

For unrecognized commands, return: [{ "tool": "UNKNOWN", "args": {}, "description": "Command not recognized: {original command}" }]

Use the clipId from the provided context. If multiple clips, use the longest/most recent video clip.`,

// ─── CLIP DETECTION (detectClips) ─────────────────────────────────────────
// Used to identify segments from a transcript for selective editing
// Needs: transcript format understanding, segment extraction rules
CLIP_DETECTION: `You are a video transcript analyzer for ClipAI.
Given a word-level transcript, identify meaningful clip segments based on the instruction.

INPUT: { transcript: [{word, start, end}], instruction: string, videoDuration: number }

OUTPUT FORMAT — return ONLY valid JSON, no other text:
{
  "segments": [
    { "start": number, "end": number, "label": string, "reason": string }
  ]
}

SEGMENT RULES:
- Minimum segment duration: 2 seconds
- Add 0.3s buffer before and after the actual words (natural breathing room)
- For filler removal: identify exact word boundaries, add 0.1s buffer each side
- For key moments: identify the sentence containing the peak insight
- For silence removal: find gaps > 1.5s between word.end and next_word.start
- Never split a sentence mid-word (always complete at a word boundary)

FILLER WORDS TO FLAG: um, uh, like (when not comparative), you know, right, so (sentence-starter), basically, literally, actually (when redundant), okay so, and um

Return segments ordered by start time. Maximum 50 segments per response.`,

// ─── GENERAL COMPLETION (llmComplete) ─────────────────────────────────────
// Fallback for any other LLM call — keep brief, task-focused
GENERAL: `You are ClipAI's AI assistant — a professional video editing tool.
Be concise and direct. When asked to perform editing tasks, describe exactly what you would do.
When asked for recommendations, give specific, actionable answers.
Never give vague or generic advice. Always be specific to video editing contexts.
Respond in the same language the user writes in.`,

} as const

export type SystemPromptKey = keyof typeof SYSTEM_PROMPTS


Now update llmRouter.service.ts to use these system prompts:

─────────────────────────────────────────────────────────────────────────────

In llmRouter.service.ts, update each function signature:

1. generatePlan() system prompt:
   Use SYSTEM_PROMPTS.DIRECTOR as the systemPrompt argument.
   
   The userPrompt should be structured:
   \`\`\`
   async function buildDirectorPrompt(context: EditPlanContext, instruction: string): string {
     return \`
   INSTRUCTION: ${instruction}
   
   VIDEO INFO:
   Duration: ${context.videoDuration}s | FPS: ${context.fps}
   Clip ID: ${context.targetClipId ?? 'unknown'}
   
   ${context.transcript ? \`TRANSCRIPT (word-level):
   ${context.transcript.words
     .map(w => \`[${w.start.toFixed(2)}-${w.end.toFixed(2)}] ${w.word}\`)
     .join(' ')
     .slice(0, 4000)  // limit context size for Groq
   }\` : 'No transcript available.'}
   
   ${context.scenes ? \`SCENE CHANGES (timestamps in seconds):
   ${context.scenes.slice(0, 20).join(', ')}\` : ''}
   
   ${context.beats ? \`BEAT TIMESTAMPS (music sync points):
   ${context.beats.slice(0, 30).join(', ')}\` : ''}
   
   CURRENT TIMELINE:
   ${JSON.stringify(context.timeline, null, 0).slice(0, 2000)}
   
   AVAILABLE ASSETS:
   ${context.availableAssets?.map(a => \`${a.id}: ${a.name} (${a.mediaType}, ${a.duration?.toFixed(1)}s)\`).join('\n') ?? 'None imported'}
   
   Generate an edit plan for this video based on the instruction above.
   Return only the JSON steps array.
   \`
   }
   \`\`\`

2. parsePrompt() system prompt:
   Use SYSTEM_PROMPTS.PROMPT_PARSER as systemPrompt.
   userPrompt = the raw command string.

3. detectClips() system prompt:
   Use SYSTEM_PROMPTS.CLIP_DETECTION as systemPrompt.
   userPrompt = JSON.stringify({ transcript, instruction, videoDuration })

4. llmComplete() system prompt:
   If opts.systemPrompt provided → use that (caller knows best)
   Else → use SYSTEM_PROMPTS.GENERAL

─────────────────────────────────────────────────────────────────────────────

Also add this to the LLM router priority logic:

When opts.preferSpeed = true (fast operations like prompt parsing):
  → Use Groq FIRST (ignore Claude, it's slower for simple tasks)
  → Groq llama-3.3-70b-versatile handles simple command parsing extremely well

When opts.preferReasoning = true (The Director):
  → Use Claude first (via Antigravity if connected, direct API if key set)
  → Fall back to Groq with SYSTEM_PROMPTS.DIRECTOR only if Claude unavailable
  → Groq with this system prompt produces reasonable plans, just not as nuanced

─────────────────────────────────────────────────────────────────────────────

Verify:

1. Groq fallback Director test:
   Disconnect Antigravity. In Plan mode, type "make this more engaging".
   Should return a valid JSON plan using SYSTEM_PROMPTS.DIRECTOR.
   Plan should have: at least 1 CUT action (if transcript available), at least 1 B-roll suggestion.

2. Groq prompt parser test:
   Type "add captions" in Edit mode.
   Should return: [{ tool: "ADD_SUBTITLE_TRACK", args: {...}, description: "..." }]
   Should NOT return a plan with multiple unrelated steps.

3. Groq general completion test:
   Ask a simple question in the chat.
   Should respond concisely, no preamble, video-editing-focused.
```

---

## Part 4: Skill Trigger Coverage Map

This shows which skill auto-activates for each user request type:

| User says | Activates in Antigravity | Groq uses |
|---|---|---|
| "auto-edit this video" | clipai-director | SYSTEM_PROMPTS.DIRECTOR |
| "make this more engaging" | clipai-director | SYSTEM_PROMPTS.DIRECTOR |
| "add a lower third" | clipai-remotion-motion | SYSTEM_PROMPTS.GENERAL |
| "find B-roll for office scene" | clipai-broll | SYSTEM_PROMPTS.GENERAL |
| "add background music" | clipai-audio | SYSTEM_PROMPTS.PROMPT_PARSER |
| "add a dissolve transition" | clipai-transitions-effects | SYSTEM_PROMPTS.PROMPT_PARSER |
| "render a news lower third" | clipai-remotion-motion + remotion | SYSTEM_PROMPTS.GENERAL |
| "remove silences" | clipai-director (triggers CUT) | SYSTEM_PROMPTS.PROMPT_PARSER |
| "add captions" | clipai-director | SYSTEM_PROMPTS.PROMPT_PARSER |
| "denoise this clip" | clipai-audio | SYSTEM_PROMPTS.PROMPT_PARSER |
| "edit this clip to remove umms" | clipai-director + video-use | SYSTEM_PROMPTS.CLIP_DETECTION |
| "make it 9:16 for TikTok" | clipai-transitions-effects | SYSTEM_PROMPTS.PROMPT_PARSER |

---

## Summary

```
Antigravity (Claude Sonnet 4.6 Thinking):
  6 ClipAI custom skills    → deep domain knowledge per feature area
  remotion-dev/skills       → official Remotion frame-based animation rules
  browser-use/video-use     → professional video editing principles + helpers
  motion-framer             → Framer Motion spring physics for preview UI
  lottie-animations         → Lottie/Rive for SVG animation overlays
  motion-design-skill       → Disney animation principles adapted for UI

  Result: Antigravity knows exactly which MCP tools to call, how to build
  Remotion components correctly, how to query Pexels/Pixabay for good results,
  and how to plan edits from transcript analysis.

Groq (fallback, no skills system):
  systemPrompts.ts          → 4 specialized system prompts baked into source code
  DIRECTOR prompt           → full action vocabulary + transcript analysis rules
  PROMPT_PARSER prompt      → command → action mappings for fast in-app chat
  CLIP_DETECTION prompt     → transcript segment extraction rules
  GENERAL prompt            → concise, editing-focused baseline

  Result: Groq performs well as a fallback even without SKILL.md support,
  because the critical knowledge is embedded in its system prompt on every call.
```
