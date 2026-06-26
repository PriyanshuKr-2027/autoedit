const express = require('express');
const router = express.Router();
const { llmComplete } = require('../services/llmRouter');

// Helper to strip markdown JSON fences
function cleanJsonText(content) {
  if (!content) return '[]';
  let cleaned = content.trim();
  if (cleaned.startsWith('```json')) {
    cleaned = cleaned.replace(/^```json/, '').replace(/```$/, '').trim();
  } else if (cleaned.startsWith('```')) {
    cleaned = cleaned.replace(/^```/, '').replace(/```$/, '').trim();
  }
  return cleaned;
}

// POST /api/llm/detect-clips
router.post('/detect-clips', async (req, res) => {
  try {
    const { transcriptStr, videoDuration } = req.body;
    
    const systemPrompt = `You are a viral short-form content expert for Indian social media.
Find 5-8 engaging 30-60 second segments. Return ONLY valid JSON array.
Format: [{"start": number, "end": number, "title": "string", "hook": "string", "score": number, "reason": "string"}]
start/end in seconds, score 1-10.`;

    const userPrompt = `Duration: ${videoDuration}s\n\nTranscript:\n${transcriptStr}`;

    const { text, provider } = await llmComplete(systemPrompt, userPrompt, {
      temperature: 0.3,
      maxTokens: 2000
    });

    const cleaned = cleanJsonText(text);
    const result = JSON.parse(cleaned);

    res.json({ result, provider });
  } catch (err) {
    console.error('[llm/detect-clips] Error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/llm/analyze-transitions
router.post('/analyze-transitions', async (req, res) => {
  try {
    const { slots, totalDuration, fps } = req.body;

    const systemPrompt = `You are a video transition analysis expert. I have extracted cut points from a trending short-form video.

Here is the slot data with timestamps:
${JSON.stringify(slots)}

Total video duration: ${totalDuration}s
FPS: ${fps}

For EACH slot, classify:
1. transitionOut: what type of transition likely follows this slot before the next one begins
   Options: "swipe_right", "swipe_left", "swipe_up", "zoom_in", "zoom_out", "spin", "fade", "flash", "glitch", "whip_pan", "none"

2. motionSuggestion: what camera/photo motion to apply TO the photo during this slot
   Options: "static", "slow_zoom_in", "slow_zoom_out", "pan_left", "pan_right", "tilt_up", "tilt_down", "slight_rotate"

3. beatSynced: boolean — is this slot likely synced to a music beat (duration is close to 0.5, 1.0, 1.5, 2.0 seconds)?

Respond ONLY with a valid JSON array, no markdown, no explanation:
[
  {
    "slotIndex": 0,
    "transitionOut": "swipe_right",
    "motionSuggestion": "slow_zoom_in",
    "beatSynced": true
  },
  ...
]`;

    const { text, provider } = await llmComplete(systemPrompt, `slots analysis`, {
      temperature: 0.2,
      maxTokens: 2000
    });

    const cleaned = cleanJsonText(text);
    const result = JSON.parse(cleaned);

    res.json({ result, provider });
  } catch (err) {
    console.error('[llm/analyze-transitions] Error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/llm/analyze-video-technique
router.post('/analyze-video-technique', async (req, res) => {
  try {
    const { signals, totalDuration, fps, rawFrameDiffs } = req.body;

    const systemPrompt = `You are an expert short-form video editor who can reverse-engineer any video transition technique just from its technical signal data.`;

    const userPrompt = `I analyzed a trending video and extracted these raw signals:

Total duration: ${totalDuration}s
FPS: ${fps}

Cut timestamps (scene changes): ${JSON.stringify((signals.cuts || []).map(c => c.timestamp))}

Freeze windows: ${JSON.stringify(signals.freezes || [])}

Frame difference samples (0=frozen, high=fast motion):
${JSON.stringify(rawFrameDiffs || [])}

Overlay events (region of screen that suddenly changed independently):
${JSON.stringify(signals.overlayEvents || [])}

Beat timestamps: ${JSON.stringify(signals.beatTimestamps || [])}

---

Based on these signals, do the following:

TASK 1 — Identify the primary technique of this video.
Choose the ONE that best describes it (or "hybrid" if multiple):
- "slideshow_cuts": simple photos/clips cut to beat, no special effects
- "freeze_overlay": video freezes, photos appear as overlays on top
- "speed_ramp": video speeds up and slows down dramatically  
- "freeze_resume": video plays, pauses, photos shown, video resumes
- "text_reveal": content appears word by word or element by element
- "zoom_transitions": each clip zooms in/out to transition to next
- "whip_pan": fast directional motion between clips
- "layered_composite": multiple elements layered simultaneously
- "hybrid": combination — describe which ones

TASK 2 — Build a SLOT TIMELINE.
A slot is one "beat" in the template where the user needs to provide a photo or clip.
For each slot provide:
{
  slotIndex: number,
  type: "photo" | "video_clip" | "text" | "background_video",
  startTime: number,
  endTime: number, 
  duration: number,
  layer: "background" | "overlay" | "foreground",
  position: "full" | "top_left" | "top_right" | "bottom_left" | "bottom_right" | "center",
  animationIn: "none" | "slide_left" | "slide_right" | "slide_up" | "slide_down" | "zoom_in" | "zoom_out" | "fade" | "spin" | "flip",
  animationDuration: number,
  beatSynced: boolean,
  notes: string
}

TASK 3 — Identify any BACKGROUND elements that persist across slots.
{ 
  hasBackground: boolean, 
  backgroundType: "none" | "original_video" | "solid_color" | "blurred_video",
  backgroundVideoStart: number,
  backgroundVideoEnd: number
}

TASK 4 — Identify speed ramp segments if any.
[{ start: number, end: number, speedFactor: number }]
speedFactor: 0.5 = slow-mo, 2.0 = 2x speed, etc.

TASK 5 — Write a plain English description of the technique for the user to see.
Example: "The background video plays normally until 3.2s, then freezes. 5 photos slide in from the right one by one (0.3s apart), stacking on the frozen frame. At 6.8s the video resumes at normal speed."

Respond ONLY with valid JSON, no markdown, no explanation outside the JSON:
{
  "technique": string,
  "techniqueDescription": string,
  "slots": [...],
  "background": {...},
  "speedRamps": [...],
  "totalSlots": number,
  "requiresBackgroundVideo": boolean
}`;

    const { text, provider } = await llmComplete(systemPrompt, userPrompt, {
      temperature: 0.2,
      maxTokens: 3000
    });

    const cleaned = cleanJsonText(text);
    const result = JSON.parse(cleaned);

    res.json({ result, provider });
  } catch (err) {
    console.error('[llm/analyze-video-technique] Error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
