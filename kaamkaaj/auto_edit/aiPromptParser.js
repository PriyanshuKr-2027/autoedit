// server/services/aiPromptParser.js
// Parses free-text user prompts into structured edit action arrays using LLM Router.
// CommonJS module to match server "type": "commonjs".

const { llmComplete } = require('./llmRouter');
const { EDIT_ACTIONS } = require('./actionVocabulary');

function getActionSchemaText() {
  const schemaList = Object.entries(EDIT_ACTIONS).map(([actionName, def]) => {
    const lowerName = actionName.toLowerCase();
    const params = {};
    def.params.forEach(p => {
      if (p === 'rangeStart') params[p] = 0;
      else if (p === 'rangeEnd') params[p] = 10;
      else if (p === 'multiplier') params[p] = 1.5;
      else if (p === 'scale') params[p] = 1.3;
      else if (p === 'durationSeconds') params[p] = 2;
      else if (p === 'style') params[p] = 'NeonPop';
      else if (p === 'word') params[p] = 'fire';
      else if (p === 'query') params[p] = 'whoosh';
      else if (p === 'mood') params[p] = 'upbeat';
      else if (p === 'volumePercent') params[p] = 20;
      else if (p === 'aspectRatio') params[p] = '9:16';
      else if (p === 'speakerIds') params[p] = ['SPEAKER_00'];
      else if (p === 'score') params[p] = 9.5;
      else if (p === 'reason') params[p] = 'hook moment';
      else if (p === 'script') params[p] = 'Hello world';
      else if (p === 'voice') params[p] = 'en-US-Standard-A';
      else if (p === 'mode') params[p] = 'pro';
      else if (p === 'title') params[p] = 'Introduction';
    });
    
    const obj = { action: lowerName };
    if (Object.keys(params).length > 0) {
      obj.params = params;
    }
    return obj;
  });

  // Add simple-prompt-bar specific actions
  schemaList.push({ action: 'beat_sync_cuts' });
  schemaList.push({ action: 'translate_captions', params: { targetLang: 'hi' } });
  schemaList.push({ action: 'set_font_size', params: { size: 80 } });
  schemaList.push({ action: 'trim_start', params: { seconds: 3 } });
  schemaList.push({ action: 'trim_end', params: { seconds: 5 } });
  schemaList.push({ action: 'set_export_platform', params: { platform: 'reels' } });
  schemaList.push({ action: 'auto_edit' });
  // Explicit overrides to ensure correct param names for these actions
  schemaList.push({ action: 'add_zoom', params: { atTime: 5.0, scale: 1.3, durationSeconds: 2 } });
  schemaList.push({ action: 'add_music', params: { mood: 'upbeat', query: 'lofi chill beat' } });

  return `Available actions (return as JSON array of action objects):\n${JSON.stringify(schemaList, null, 2)}`;
}

const ACTION_SCHEMA = getActionSchemaText();

/**
 * Parses a free-text prompt into a structured array of edit actions via LLM Router.
 *
 * @param {string} promptText - User's natural language instruction
 * @param {object} currentState - { language, selectedStyle, hasBeats, hasSilences, duration }
 * @returns {Promise<Array>} Array of action objects: [{ action, params? }, ...]
 */
async function parsePromptToActions(promptText, currentState = {}) {
  // 1. Classification check: simple vs complex
  const classificationPrompt = `You are a video editing classifier. Classify if the user request is:
- "SIMPLE": A direct request for a basic edit (e.g. remove silence, speed up, add voiceover, add transition, reframe, translate subtitles, change font size, add whoosh, lower music).
- "COMPLEX": A high-level creative instruction requiring pacing, storytelling, dynamic zooms, multiple cuts, or cinematic choices (e.g. "make it punchier", "make this part more engaging", "improve pacing in the first 2 minutes", "give it a Hormozi style").
Respond with ONLY "SIMPLE" or "COMPLEX".`;

  let isComplex = false;
  try {
    const classResult = await llmComplete(classificationPrompt, promptText, {
      temperature: 0.1,
      maxTokens: 10
    });
    isComplex = classResult.text.trim().toUpperCase().includes('COMPLEX');
  } catch (err) {
    console.warn('[aiPromptParser] Prompt classification failed, defaulting to SIMPLE:', err.message);
  }

  if (isComplex) {
    return [{ action: 'complex_plan', params: { userInstruction: promptText } }];
  }

  const systemPrompt = `You are an AI video editing assistant for ClipAI.
Parse the user's editing request into a JSON array of edit actions.
Current video state: ${JSON.stringify(currentState)}
${ACTION_SCHEMA}
Return ONLY a valid JSON array. No explanation. If unclear, return the closest matching action.`;

  const { text, provider } = await llmComplete(systemPrompt, promptText, {
    temperature: 0.1,
    maxTokens: 500
  });

  // Strip markdown fences if the model wraps the JSON
  const clean = text.replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/```\s*$/i, '').trim();

  let actions;
  try {
    actions = JSON.parse(clean);
  } catch (err) {
    throw new Error(`Failed to parse LLaMA response as JSON: ${clean.slice(0, 200)}`);
  }

  if (!Array.isArray(actions)) {
    throw new Error('LLaMA did not return a JSON array of actions');
  }

  return actions; // [{ action, params? }, ...]
}

/**
 * Returns a human-readable summary of what a set of actions will do.
 * Used for the diff preview before the user confirms.
 *
 * @param {Array} actions - Array of action objects
 * @returns {string} Bullet-separated description
 */
function describeActions(actions) {
  if (!Array.isArray(actions) || actions.length === 0) return 'No actions';

  return actions.map((a) => {
    const map = {
      complex_plan: `Analyze with AI Director: "${a.params?.userInstruction || ''}"`,
      remove_silence: 'Remove all silent pauses',
      beat_sync_cuts: 'Snap clip cuts to music beats',
      translate_captions: `Translate captions to ${a.params?.targetLang || '?'}`,
      set_caption_style: `Change caption style to ${a.params?.style || '?'}`,
      set_font_size: `Set font size to ${a.params?.size || '?'}px`,
      add_zoom: `Add zoom punch at ${a.params?.atTime !== undefined ? a.params.atTime.toFixed(1) + 's' : 'current time'} (scale ${a.params?.scale || 1.3}x)`,
      trim_start: `Trim ${a.params?.seconds || '?'}s from the start`,
      trim_end: `Trim ${a.params?.seconds || '?'}s from the end`,
      set_speed: `Set playback speed to ${a.params?.multiplier || '?'}×`,
      make_cinematic: 'Apply cinematic color grade and pacing',
      add_music: `Add ${a.params?.mood || 'background'} music`,
      reframe_to_portrait: 'Reframe to 9:16 portrait with face tracking',
      set_export_platform: `Set export preset for ${a.params?.platform || '?'}`,
      add_sound_effect: `Add "${a.params?.query || 'sfx'}" sound effect at ${a.params?.atTime !== undefined ? a.params.atTime.toFixed(1) + 's' : 'current time'}`,
      auto_edit: 'Run full auto-edit pipeline',
    };
    return map[a.action] || a.action;
  }).join(' • ');
}

module.exports = { parsePromptToActions, describeActions };
