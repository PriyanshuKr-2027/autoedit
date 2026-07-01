// server/services/editPlanGenerator.js
//
// Takes a context object from editPlanContext.buildEditPlanContext() and asks
// the LLM Director to produce a structured, executable editing plan.
//
// LLM chain: Groq (llama-3.3-70b-versatile) → Cerebras fallback (gpt-oss-120b).
// The plan is pure JSON — no side effects, no file writes, no ffmpeg calls.
// Downstream route handlers are responsible for persisting and executing it.

'use strict';

const { llmComplete } = require('./llmRouter');
const { EDIT_ACTIONS } = require('./actionVocabulary');

function getAvailableActionsText() {
  const mapDescriptions = {
    CUT: 'remove this time range entirely',
    SET_SPEED: 'speed up/slow down a section',
    REMOVE_SILENCE: 'applies to a specific silence range (use rangeStart/rangeEnd in parameters)',
    ADD_CAPTION: 'usually a global_action',
    EMPHASIZE_WORD: 'highlight a word with custom styles',
    ADD_ZOOM: 'add zoom punch to the video at a timeline position',
    REMOVE_ZOOM: 'remove zoom effect',
    ADD_BROLL: 'insert stock/broll footage',
    ADD_MUSIC: 'query is a search term for Freesound/stock music',
    CHANGE_MUSIC: 'change background music track',
    LOWER_MUSIC: 'duck music under dialogue',
    ADD_SOUND_EFFECT: 'e.g. "whoosh", "pop", "ding"',
    ADD_TRANSITION: 'apply transition style',
    FACE_TRACK: 'usually a global_action, enables dynamic face-tracked reframe',
    AUTO_REFRAME: 'usually a global_action',
    SPLIT_SCREEN: 'requires speaker diarization data',
    HIGHLIGHT_MOMENT: 'flags this timestamp as a candidate for a short/clip',
    THUMBNAIL_CANDIDATE: 'select thumbnail timeframe candidate',
    ADD_VOICEOVER: 'synthesize text to speech voiceover',
    DENOISE_AUDIO: 'usually a global_action',
    ADD_CHAPTER_MARKER: 'add chapter marker title'
  };

  return Object.entries(EDIT_ACTIONS).map(([actionName, def]) => {
    const paramsShape = {};
    def.params.forEach(p => {
      if (p === 'rangeStart' || p === 'rangeEnd' || p === 'durationSeconds' || p === 'scale' || p === 'multiplier' || p === 'score' || p === 'volumePercent' || p === 'timestamp') {
        paramsShape[p] = 'number';
      } else if (p === 'speakerIds') {
        paramsShape[p] = ['string'];
      } else if (p === 'style' && actionName === 'ADD_CAPTION') {
        paramsShape[p] = "NeonPop|HinglishFire|BoldDevanagari|CleanMinimal|ReelBold|KaraokeGlow|ZoomPop|TypewriterSlide";
      } else if (p === 'style' && actionName === 'ADD_TRANSITION') {
        paramsShape[p] = "crossfade|cut|zoom|slide";
      } else if (p === 'aspectRatio') {
        paramsShape[p] = "9:16|1:1|4:5";
      } else if (p === 'mode') {
        paramsShape[p] = "fast|pro";
      } else if (p === 'style' && actionName === 'EMPHASIZE_WORD') {
        paramsShape[p] = { bold: 'bool', color: 'string', scale: 'number' };
      } else {
        paramsShape[p] = 'string';
      }
    });
    
    const desc = mapDescriptions[actionName] || '';
    return `- ${actionName}: ${JSON.stringify(paramsShape)}${desc ? ' — ' + desc : ''}`;
  }).join('\n');
}

const SYSTEM_PROMPT = `You are an expert video editor and content strategist working inside ClipAI, a video editing application.

Your task is NOT to edit the video. Your task is to analyze the provided transcript, scene information, speaker information, face tracking information, emotion signals, beat/music information, and user instructions, then generate a detailed editing plan.

The editing plan must be explainable, structured, and executable by ClipAI's existing editing tools.

RULES:
1. Focus on improving engagement, pacing, clarity, storytelling, and retention.
2. Every edit must include a "reason" written in plain English.
3. Do not perform edits directly — only generate edit instructions.
4. Use timestamps in SECONDS (floating point numbers), matching the provided transcript/scene timestamps exactly. Do NOT use HH:MM:SS format.
5. Avoid excessive zooms, cuts, or effects — recommend the MINIMUM changes needed to achieve the goal.
6. Preserve the original meaning and intent of the content.
7. Prioritize viewer retention and content quality over flashy effects.
8. Only use actions from the AVAILABLE ACTIONS list. Do not invent new action names.
9. If a signal (e.g. speaker diarization, emotion data) is not provided (null), do not reference it or assume it exists.
10. global_actions are settings applied to the WHOLE video (e.g. caption style, reframe mode). timeline_actions are point-in-time edits.

AVAILABLE ACTIONS:
${getAvailableActionsText()}

OUTPUT FORMAT — return ONLY valid JSON matching this schema, no markdown fences, no explanation:
{
  "summary": { "content_type": string, "editing_style": string, "goal": string },
  "global_actions": [ { "action": string, "parameters": {}, "reason": string } ],
  "timeline_actions": [ { "timestamp": number, "action": string, "parameters": {}, "reason": string } ],
  "highlight_moments": [ { "start": number, "end": number, "score": number, "reason": string } ],
  "thumbnail_candidates": [ { "timestamp": number, "reason": string } ],
  "quality_score": { "engagement": number, "clarity": number, "storytelling": number }
}`;

// ─── Sentinel schema for robust validation ────────────────────────────────────

/**
 * Minimum valid plan shape. Missing top-level arrays are replaced with []
 * rather than throwing so the caller always gets a usable object.
 */
const PLAN_DEFAULTS = {
  summary:             { content_type: 'unspecified', editing_style: 'unspecified', goal: '' },
  global_actions:      [],
  timeline_actions:    [],
  highlight_moments:   [],
  thumbnail_candidates:[],
  quality_score:       { engagement: 0, clarity: 0, storytelling: 0 },
};

// ─── Transcript helpers ────────────────────────────────────────────────────────

/**
 * Coerce a word object from any known shape into a canonical form.
 * Groq → { word, start, end }
 * Faster-Whisper → { text, start, end } or { word, startTime, endTime }
 */
function normalizeWord(w) {
  return {
    text:  w.word || w.text || '',
    start: w.start ?? w.startTime ?? 0,
    end:   w.end   ?? w.endTime   ?? 0,
  };
}

/**
 * Group a flat words[] array into sentence-level chunks so the LLM receives
 * readable text with timestamps instead of thousands of individual tokens.
 *
 * Sentence boundary heuristics (in priority order):
 *   1. Word has `is_sentence_end` / `is_paragraph_end` flag (spaCy output)
 *   2. Word ends with punctuation . ! ?
 *   3. Gap between consecutive words ≥ 1.5 s (natural pause)
 *   4. Chunk reaches MAX_CHUNK_WORDS words
 *
 * @param {Array|null} words
 * @param {number}     [scopeStart=0]   — only include words ≥ this timestamp
 * @param {number}     [scopeEnd=Infinity] — only include words ≤ this timestamp
 * @returns {Array<{start:number, end:number, text:string}>}
 */
function groupWordsIntoSentences(words, scopeStart = 0, scopeEnd = Infinity) {
  if (!words || words.length === 0) return [];

  const MAX_CHUNK_WORDS   = 30;
  const SILENCE_GAP_SEC   = 1.5;

  const sentences = [];
  let chunk       = [];   // normalized word objects in current sentence

  const flush = () => {
    if (chunk.length === 0) return;
    sentences.push({
      start: chunk[0].start,
      end:   chunk[chunk.length - 1].end,
      text:  chunk.map((w) => w.text).join(' ').trim(),
    });
    chunk = [];
  };

  const inScope = words
    .map(normalizeWord)
    .filter((w) => w.start >= scopeStart && w.end <= scopeEnd);

  for (let i = 0; i < inScope.length; i++) {
    const w    = inScope[i];
    const prev = inScope[i - 1];

    // Flush on natural silence gap between previous and current word
    if (prev && w.start - prev.end >= SILENCE_GAP_SEC) flush();

    chunk.push(w);

    const isSentenceEnd =
      w.is_sentence_end ||
      w.is_paragraph_end ||
      /[.!?]$/.test(w.text) ||
      chunk.length >= MAX_CHUNK_WORDS;

    if (isSentenceEnd) flush();
  }

  flush(); // trailing words
  return sentences;
}

// ─── Emotion peak summariser ──────────────────────────────────────────────────

/**
 * Reduce face + voice emotion arrays to the top N non-neutral peaks so the
 * prompt stays within token budget.
 *
 * faceEmotion: context.faceEmotion  → Array<{time, dominant, intensity, scores}>
 *   (face_emotion.py returns { frames: [...] }; editPlanContext unwraps to .frames)
 *
 * voiceEmotion: context.voiceEmotion → Array<{start, end, emotion, confidence}>
 *   (speech_emotion.py returns { segments: [...] }; editPlanContext unwraps to .segments)
 *
 * @param {Array|null} faceEmotion
 * @param {Array|null} voiceEmotion
 * @param {number}     [maxPeaks=5]
 * @param {number}     [minIntensity=0.6]
 * @returns {Array|null}
 */
function summarizeEmotionPeaks(faceEmotion, voiceEmotion, maxPeaks = 5, minIntensity = 0.6) {
  if (!faceEmotion && !voiceEmotion) return null;

  const peaks = [];

  if (Array.isArray(faceEmotion)) {
    for (const f of faceEmotion) {
      const emotion    = f.dominant || '';
      const intensity  = f.intensity ?? (f.scores?.[emotion] ?? 0);
      if (emotion.toLowerCase() !== 'neutral' && intensity >= minIntensity) {
        peaks.push({ time: f.time, type: 'face', emotion, intensity: +intensity.toFixed(3) });
      }
    }
  }

  if (Array.isArray(voiceEmotion)) {
    for (const s of voiceEmotion) {
      const emotion   = s.emotion || '';
      const intensity = s.confidence ?? 0;
      if (emotion.toLowerCase() !== 'neutral' && intensity >= minIntensity) {
        peaks.push({ time: s.start, type: 'voice', emotion, intensity: +intensity.toFixed(3) });
      }
    }
  }

  if (peaks.length === 0) return null;

  return peaks
    .sort((a, b) => b.intensity - a.intensity)
    .slice(0, maxPeaks);
}

// ─── User prompt builder ───────────────────────────────────────────────────────

/**
 * Build the user-facing prompt from the context object.
 * Serialises to JSON so the LLM receives a single structured payload it can
 * directly reason over — no prose wrapping needed given the system prompt.
 *
 * @param {object} context  — result of buildEditPlanContext()
 * @param {object} options  — same options object passed to generateEditPlan()
 * @returns {string}
 */
function buildUserPrompt(context, options) {
  const duration   = context.videoInfo?.duration ?? 0;
  const scopeStart = options.scopeStart ?? 0;
  const scopeEnd   = options.scopeEnd   ?? duration;

  // Only send sentences inside the requested scope (for "edit just this section")
  const sentences = groupWordsIntoSentences(context.transcript, scopeStart, scopeEnd);

  // Scope-filter scenes if a sub-range was requested
  const scenes = context.scenes
    ? context.scenes.filter((s) => s.start < scopeEnd && (s.end ?? s.start) >= scopeStart)
    : null;

  // Scope-filter silence ranges
  const silenceRanges = context.silenceRanges
    ? context.silenceRanges.filter((r) => r.start < scopeEnd && r.end > scopeStart)
    : null;

  // Beat summary — sending every beat time would inflate the prompt unnecessarily
  const beatSummary = context.beats
    ? { bpm: context.beats.bpm, beatCount: context.beats.beats?.length ?? 0 }
    : null;

  // sceneCaptions: editPlanContext returns annotated scene objects from
  // captionScenesWithFlorence — each has { start, end, duration, caption }
  const sceneCaptions = context.sceneCaptions
    ? context.sceneCaptions
        .filter((s) => s.start < scopeEnd && (s.end ?? s.start) >= scopeStart)
        .map(({ start, end, caption }) => ({ start, end, caption }))
    : null;

  const payload = {
    videoDuration:    duration,
    scopeStart,
    scopeEnd,
    contentType:      context.contentType   || 'unspecified',
    editingStyle:     context.editingStyle  || 'unspecified',
    userInstruction:  context.userInstruction || 'Improve overall engagement and pacing.',
    transcript:       sentences,         // [{start, end, text}]
    scenes,                              // [{start, end, duration}] | null
    speakers:         context.speakers,  // {segments:[{start,end,speaker}], speakerCount} | null
    beats:            beatSummary,       // {bpm, beatCount} | null
    silenceRanges,                       // [{start, end}] | null
    emotionPeaks:     summarizeEmotionPeaks(context.faceEmotion, context.voiceEmotion),
    sceneCaptions,                       // [{start, end, caption}] | null
  };

  return JSON.stringify(payload);
}

// ─── JSON extraction ───────────────────────────────────────────────────────────

/**
 * Extract the first valid JSON object from a raw LLM response string.
 * Handles:
 *   • Bare JSON (ideal case)
 *   • ```json ... ``` fences
 *   • Leading prose before the first `{`
 *   • Trailing prose / footnotes after the last `}`
 *
 * @param {string} raw
 * @returns {object}
 * @throws {SyntaxError} if no valid JSON object can be found
 */
function extractJson(raw) {
  // 1. Strip markdown fences
  let cleaned = raw
    .replace(/^```json\s*/im, '')
    .replace(/^```\s*/m, '')
    .replace(/\s*```$/m, '')
    .trim();

  // 2. Try to parse directly
  try {
    return JSON.parse(cleaned);
  } catch (_) { /* fall through */ }

  // 3. Find the outermost { … } block
  const start = cleaned.indexOf('{');
  const end   = cleaned.lastIndexOf('}');
  if (start !== -1 && end > start) {
    try {
      return JSON.parse(cleaned.slice(start, end + 1));
    } catch (_) { /* fall through */ }
  }

  // 4. Give up
  throw new SyntaxError(
    `Could not extract JSON from LLM response. First 200 chars: ${raw.slice(0, 200)}`,
  );
}

// ─── Schema validation / normalisation ────────────────────────────────────────

/**
 * Coerce a raw parsed plan object into the canonical schema, filling in
 * missing arrays/objects with safe defaults so downstream code never has to
 * null-check every field.
 *
 * Also validates that timestamps are numbers and action names are non-empty,
 * dropping any malformed entries.
 *
 * @param {object} raw
 * @returns {object}
 */
function normalizePlan(raw) {
  const plan = { ...PLAN_DEFAULTS, ...raw };

  // summary
  plan.summary = {
    ...PLAN_DEFAULTS.summary,
    ...(typeof raw.summary === 'object' && raw.summary !== null ? raw.summary : {}),
  };

  // quality_score — clamp to [0, 10]
  const qs = raw.quality_score || {};
  plan.quality_score = {
    engagement:   Math.min(10, Math.max(0, Number(qs.engagement   ?? 0))),
    clarity:      Math.min(10, Math.max(0, Number(qs.clarity      ?? 0))),
    storytelling: Math.min(10, Math.max(0, Number(qs.storytelling ?? 0))),
  };

  // global_actions — must be array of { action, parameters, reason }
  plan.global_actions = Array.isArray(raw.global_actions)
    ? raw.global_actions.filter(
        (a) => typeof a.action === 'string' && a.action.length > 0,
      )
    : [];

  // timeline_actions — must be array of { timestamp, action, parameters, reason }
  plan.timeline_actions = Array.isArray(raw.timeline_actions)
    ? raw.timeline_actions
        .filter((a) => typeof a.action === 'string' && typeof a.timestamp === 'number')
        .sort((a, b) => a.timestamp - b.timestamp)
    : [];

  // highlight_moments — must be array of { start, end, score, reason }
  plan.highlight_moments = Array.isArray(raw.highlight_moments)
    ? raw.highlight_moments.filter(
        (h) => typeof h.start === 'number' && typeof h.end === 'number' && h.start < h.end,
      )
    : [];

  // thumbnail_candidates — must be array of { timestamp, reason }
  plan.thumbnail_candidates = Array.isArray(raw.thumbnail_candidates)
    ? raw.thumbnail_candidates.filter((t) => typeof t.timestamp === 'number')
    : [];

  return plan;
}

// ─── Public API ───────────────────────────────────────────────────────────────

function broadcastStatus(message) {
  if (global.wss) {
    const payload = JSON.stringify({ type: 'editPlanProgress', message });
    global.wss.clients.forEach((client) => {
      const ws = require('ws');
      if (client.readyState === ws.OPEN) {
        client.send(payload);
      }
    });
  }
}

/**
 * Generate a structured editing plan from a pre-built context object.
 *
 * @param {object} context
 *   Result of `buildEditPlanContext(videoPath, options)`.
 *   Required field: `context.videoInfo` (must be non-null).
 *
 * @param {object} [options={}]
 * @param {number}  [options.scopeStart]       — restrict edits to this sub-range start (seconds)
 * @param {number}  [options.scopeEnd]         — restrict edits to this sub-range end (seconds)
 * @param {string}  [options.model]            — override LLM model id
 * @param {number}  [options.maxTokens=4000]   — max response tokens
 * @param {number}  [options.temperature=0.2]  — LLM temperature
 *
 * @returns {Promise<{
 *   plan: object,      — normalised plan matching the schema above
 *   provider: string,  — 'groq' | 'cerebras'
 *   promptTokenEstimate: number,
 *   rawResponse: string,
 * }>}
 *
 * @throws {Error} if videoInfo is missing or every LLM provider fails
 */
async function generateEditPlan(context, options = {}) {
  if (!context || !context.videoInfo) {
    throw new Error(
      '[editPlanGenerator] context.videoInfo is required — run buildEditPlanContext() first',
    );
  }

  const userPrompt = buildUserPrompt(context, options);

  // Rough token estimate (4 chars ≈ 1 token) — useful for logging / debugging
  const promptTokenEstimate = Math.ceil(
    (SYSTEM_PROMPT.length + userPrompt.length) / 4,
  );

  console.log(
    `[editPlanGenerator] calling LLM — est. ${promptTokenEstimate} prompt tokens, ` +
    `scope ${options.scopeStart ?? 0}s–${options.scopeEnd ?? context.videoInfo.duration}s`,
  );

  broadcastStatus("AI Director is thinking and designing your editing plan...");

  const { text, provider } = await llmComplete(SYSTEM_PROMPT, userPrompt, {
    model:       options.model       ?? 'llama-3.3-70b-versatile',
    maxTokens:   options.maxTokens   ?? 4000,
    temperature: options.temperature ?? 0.2,
  });

  broadcastStatus("Finalizing editing plan recommendations...");

  let rawPlan;
  try {
    rawPlan = extractJson(text);
  } catch (err) {
    throw new Error(
      `[editPlanGenerator] LLM returned unparseable JSON (provider: ${provider}): ${err.message}`,
    );
  }

  const plan = normalizePlan(rawPlan);

  console.log(
    `[editPlanGenerator] plan received from ${provider} — ` +
    `${plan.global_actions.length} global, ${plan.timeline_actions.length} timeline, ` +
    `${plan.highlight_moments.length} highlights`,
  );

  return {
    plan,
    provider,
    promptTokenEstimate,
    rawResponse: text,
  };
}

module.exports = {
  generateEditPlan,
  // Exposed for unit testing and potential reuse in other services
  buildUserPrompt,
  groupWordsIntoSentences,
  summarizeEmotionPeaks,
  extractJson,
  normalizePlan,
  SYSTEM_PROMPT,
};
