# LLM Orchestration & Timeline Control Reference

This document explains how the LLM (Large Language Model) is connected, how it acts as an "AI Director", and how the system executes the LLM's decisions directly on the video editor's timeline.

---

## 1. Architecture Overview

The system divides prompt execution into a clean **Client-Server-LLM** pipeline:

```mermaid
graph TD
    UI[AIPromptBar.jsx / Client] -->|1. POST /api/editplan/generate| Server[editPlan.js / Express Server]
    Server -->|2. buildEditPlanContext| Context[editPlanContext.js]
    Context -->|3. Aggregate Signals| Signals[Transcript, Scenes, Speakers, Beats, Emotions]
    Server -->|4. generateEditPlan| Gen[editPlanGenerator.js]
    Gen -->|5. call llmComplete| LLM[llmRouter.js]
    LLM -->|6. Groq / Cerebras API Llama 3.3| AI[LLM Model]
    AI -->|7. Return JSON Edit Plan| Gen
    Gen -->|8. Return Plan object| Server
    Server -->|9. Respond JSON| UI
    UI -->|10. executeEditPlan| Exec[editPlanExecutor.js]
    Exec -->|11. Modify Timeline Store| Store[editorStore.js]
```

---

## 2. LLM Connectivity & API Keys

All LLM queries go through the backend server (`server/`). The backend acts as a proxy for the LLM providers to keep API keys secure.

### A. Environment Variables (`.env`) Configuration
The backend server uses `dotenv` to load environment variables from three files sequentially in [server/index.js](file:///c:/Users/10pri/Downloads/opencut-classic-main/server/index.js):
1. **Root Directory `.env`** (Default fallback config)
2. **Root Directory `.env.local`** (Local overrides)
3. **Server Directory `server/.env`** (Containing specific backend API keys)

```javascript
// server/index.js
const path = require('path');
const dotenv = require('dotenv');

dotenv.config(); // Root .env
dotenv.config({ path: path.join(__dirname, '..', '.env.local') }); // Root .env.local
dotenv.config({ path: path.join(__dirname, '.env') }); // server/.env
```

The keys used are:
* `GROQ_API_KEY` (Primary provider)
* `CEREBRAS_API_KEY` (Fallback provider)

### B. Provider Routing with Fallbacks
The file [llmRouter.js](file:///c:/Users/10pri/Downloads/opencut-classic-main/server/services/llmRouter.js) implements a fallback mechanism: it attempts Groq first, and falls back to Cerebras if Groq fails or times out.

```javascript
// server/services/llmRouter.js
const { cerebrasChatCompletion } = require('./cerebrasService.js');
const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';

async function groqChatCompletion(systemPrompt, userPrompt, options = {}) {
  const groqKey = process.env.GROQ_API_KEY || process.env.VITE_GROQ_API_KEY;
  const res = await fetch(GROQ_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${groqKey}` },
    body: JSON.stringify({
      model: options.model || 'llama-3.3-70b-versatile',
      max_tokens: options.maxTokens || 2000,
      temperature: options.temperature ?? 0.3,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
    }),
  });
  if (!res.ok) throw new Error(`Groq error: ${res.status} ${await res.text()}`);
  const data = await res.json();
  return data.choices[0].message.content.trim();
}

async function llmComplete(systemPrompt, userPrompt, options = {}) {
  const errors = [];
  const groqKey = process.env.GROQ_API_KEY || process.env.VITE_GROQ_API_KEY;

  if (groqKey) {
    try {
      const text = await withTimeout(groqChatCompletion(systemPrompt, userPrompt, options), 15000);
      return { text, provider: 'groq' };
    } catch (e) {
      errors.push(`Groq: ${e.message}`);
    }
  }

  if (process.env.CEREBRAS_API_KEY) {
    try {
      const text = await withTimeout(cerebrasChatCompletion(systemPrompt, userPrompt, options), 15000);
      return { text, provider: 'cerebras' };
    } catch (e) {
      errors.push(`Cerebras: ${e.message}`);
    }
  }

  throw new Error(`All LLM providers failed:\n${errors.join('\n')}`);
}
```

---

## 3. Parsing Prompt to Actions

The LLM parses user instructions in two ways depending on complexity.

### A. Intent Classification
In [aiPromptParser.js](file:///c:/Users/10pri/Downloads/opencut-classic-main/server/services/aiPromptParser.js), the LLM first classifies the user's prompt as either `SIMPLE` (a single task like reframing or cutting silence) or `COMPLEX` (creative edits requiring pacing or pacing shifts).

If the prompt is complex, it is routed to the **AI Director Plan Generator**.

### B. AI Director Plan Context Aggregation
The backend builds a detailed prompt containing all the extracted media signals from the video. [editPlanContext.js](file:///c:/Users/10pri/Downloads/opencut-classic-main/server/services/editPlanContext.js) compiles:
* **Audio Transcript**: Sliced words with precise timestamps.
* **Scene Changes**: Video boundaries detected via `scenedetect`.
* **Speaker Segments**: Identified speakers from diarization.
* **Music Beats**: Audio BPM and beat locations from `librosa`.
* **Emotions**: Face emotion (expressions) and speech emotion (tone) spikes.

### C. JSON Plan Schema
The system prompt in [editPlanGenerator.js](file:///c:/Users/10pri/Downloads/opencut-classic-main/server/services/editPlanGenerator.js) forces the LLM to respond **only** in structured JSON conforming to this schema:

```json
{
  "summary": { "content_type": "podcast", "editing_style": "fast", "goal": "Improve hook pacing" },
  "global_actions": [
    { "id": "action_1", "action": "ADD_CAPTION", "parameters": { "style": "NeonPop" }, "reason": "Engage reels viewers" }
  ],
  "timeline_actions": [
    { "id": "action_2", "timestamp": 5.4, "action": "ADD_ZOOM", "parameters": { "scale": 1.3, "durationSeconds": 2 }, "reason": "Highlight keyword spike" },
    { "id": "action_3", "timestamp": 12.0, "action": "ADD_SOUND_EFFECT", "parameters": { "query": "whoosh" }, "reason": "Add transition impact" }
  ],
  "highlight_moments": [
    { "start": 5.0, "end": 20.0, "score": 9.5, "reason": "Hook climax segment" }
  ],
  "thumbnail_candidates": [
    { "timestamp": 14.2, "reason": "High smiling expression detected" }
  ],
  "quality_score": { "engagement": 9, "clarity": 8, "storytelling": 9 }
}
```

---

## 4. Timeline Control & Execution

Once the client receives the edit plan, it displays it in a review panel. When approved, the client-side [editPlanExecutor.js](file:///c:/Users/10pri/Downloads/opencut-classic-main/apps/web/src/services/editPlanExecutor.js) translates the JSON instructions into state modifications on the frontend editor store (`useEditorStore`).

### A. Execution Dispatch Loop
```typescript
export async function executeEditPlan(plan, approvedActionIds, onProgress) {
  const store = useEditorStore.getState();
  const total = plan.global_actions.length + plan.timeline_actions.length;
  let done = 0;

  // 1. Apply global settings first
  for (const action of plan.global_actions) {
    if (!approvedActionIds.has(action.id)) continue;
    await executeAction(action, store);
    done++;
    onProgress?.(done / total);
  }

  // 2. Apply timeline actions (cuts, zooms, sfx) sorted by timestamp
  const sorted = [...plan.timeline_actions].sort((a, b) => a.timestamp - b.timestamp);
  for (const action of sorted) {
    if (!approvedActionIds.has(action.id)) continue;
    await executeAction(action, store, { timestamp: action.timestamp });
    done++;
    onProgress?.(done / total);
  }
}
```

### B. Timeline Action Mappings
Below are key examples of how individual actions alter the timeline state:

#### 1. CUT / REMOVE_SILENCE (Timeline Altering)
This splits the timeline video clips and shifts subsequent events back in time:
```javascript
case 'REMOVE_SILENCE': {
  const { rangeStart, rangeEnd } = p;
  const duration = rangeEnd - rangeStart;

  // Split and shift clips on the timeline
  const updatedClips = cutRangeFromTimeline(store.clips, rangeStart, rangeEnd);
  useEditorStore.setState({ clips: recalculateTimelineStarts(updatedClips) });

  // Shift transcripts/word timings that fall after the cut
  if (store.words && store.words.length > 0) {
    const updatedWords = store.words
      .filter(w => w.end <= rangeStart || w.start >= rangeEnd)
      .map(w => {
        if (w.start >= rangeEnd) {
          return {
            ...w,
            start: +(w.start - duration).toFixed(3),
            end: +(w.end - duration).toFixed(3),
            time: +(w.start - duration).toFixed(3),
          };
        }
        return w;
      });
    store.setWords(updatedWords);
    store.buildCaptionGroups();
  }
  break;
}
```

#### 2. ADD_ZOOM (Effect Overlay)
Finds the active clip on the timeline at a given timestamp and overlays a zoom configuration:
```javascript
case 'ADD_ZOOM': {
  const scale = p.scale || 1.3;
  const duration = p.durationSeconds || 2;
  const target = store.clips.find(c => {
    const start = c.timelineStart || 0;
    const end = start + (c.duration / (c.speed || 1));
    return t >= start && t <= end;
  });
  if (target) {
    const effects = target.effects || [];
    const newEffects = [
      ...effects.filter(e => e.type !== 'zoom'),
      { type: 'zoom', scale, at: +(t - (target.timelineStart || 0)).toFixed(3), duration }
    ];
    store.updateClip(target.id, { effects: newEffects });
  }
  break;
}
```

#### 3. ADD_MUSIC / ADD_SOUND_EFFECT (Asset Fetching & Track Insertion)
Downloads stock assets dynamically from the server library and appends new track clips:
```javascript
case 'ADD_SOUND_EFFECT': {
  const query = p.query || 'whoosh';
  // 1. Search sounds library via backend
  const data = await searchSounds(query, 1);
  if (data?.results?.[0]) {
    const topResult = data.results[0];
    // 2. Trigger audio file download to server temp
    const dl = await downloadSound(topResult.id);
    if (dl?.audioUrl) {
      // 3. Add to sfx collection in editor store
      store.addSfxClip({
        id: `sfx_${Date.now()}`,
        name: topResult.name,
        filePath: dl.filePath,
        audioUrl: dl.audioUrl,
        start: t,
        duration: topResult.duration || 1,
      });
    }
  }
  break;
}
```
