import * as path from 'path';
import * as fs from 'fs';
import fetch from 'node-fetch';
import { appEnv } from './appEnv.service';
import * as ffmpegService from './ffmpeg.service';
import * as transcriptionService from './transcription.service';
import * as musicService from './music.service';
import { callPython } from './pythonBridge.service';
import { llmComplete } from './llmRouter.service';
import * as contextCompressor from './contextCompressor.service';

export interface SpeakerSegment {
  start: number;
  end: number;
  speaker: string;
}

export interface SilenceRange {
  start: number;
  end: number;
}

export interface EmotionScore {
  time: number;
  emotion: string;
  score: number;
}

export interface VisualCaption {
  time: number;
  caption: string;
  tags?: string[];
}

export interface EditPlanContext {
  words: any[];
  scenes: number[];
  speakers: SpeakerSegment[];
  beats: number[];
  silences: SilenceRange[];
  emotions: EmotionScore[];
  visualCaptions: VisualCaption[];
  videoDuration: number;
  videoPath: string;
  timeline?: any;
}

export interface EditAction {
  action: string;
  params: any;
  rationale: string;
  startTime: number;
  endTime?: number;
  enabled?: boolean;
}

export interface EditPlan {
  actions: EditAction[];
  generatedAt: Date;
  context: EditPlanContext;
}

export const EDIT_ACTIONS: Record<string, { params: string[]; description: string }> = {
  CUT: { params: ['rangeStart', 'rangeEnd'], description: 'remove this time range entirely' },
  SET_SPEED: { params: ['rangeStart', 'rangeEnd', 'multiplier'], description: 'speed up/slow down a section' },
  REMOVE_SILENCE: { params: ['rangeStart', 'rangeEnd'], description: 'applies to a specific silence range (use rangeStart/rangeEnd in parameters)' },
  ADD_CAPTION: { params: ['style', 'emotionAware'], description: 'usually a global_action. set emotionAware=true for dynamic emotional styling' },
  EMPHASIZE_WORD: { params: ['word', 'style'], description: 'highlight a word with custom styles' },
  ADD_ZOOM: { params: ['scale', 'durationSeconds'], description: 'add zoom punch to the video at a timeline position' },
  REMOVE_ZOOM: { params: [], description: 'remove zoom effect' },
  ADD_BROLL: { params: ['query', 'durationSeconds'], description: 'insert stock/broll footage' },
  ADD_MUSIC: { params: ['mood', 'query'], description: 'query is a search term for Freesound/stock music' },
  CHANGE_MUSIC: { params: ['mood', 'query'], description: 'change background music track' },
  LOWER_MUSIC: { params: ['volumePercent'], description: 'duck music under dialogue' },
  ADD_SOUND_EFFECT: { params: ['query'], description: 'e.g. "whoosh", "pop", "ding"' },
  ADD_TRANSITION: { params: ['style'], description: 'apply transition style' },
  FACE_TRACK: { params: [], description: 'usually a global_action, enables dynamic face-tracked reframe' },
  AUTO_REFRAME: { params: ['aspectRatio'], description: 'usually a global_action' },
  SPLIT_SCREEN: { params: ['speakerIds'], description: 'requires speaker diarization data' },
  HIGHLIGHT_MOMENT: { params: ['score'], description: 'flags this timestamp as a candidate for a short/clip' },
  THUMBNAIL_CANDIDATE: { params: ['reason'], description: 'select thumbnail timeframe candidate' },
  ADD_VOICEOVER: { params: ['script', 'voice'], description: 'synthesize text to speech voiceover' },
  DENOISE_AUDIO: { params: ['mode'], description: 'usually a global_action' },
  ADD_CHAPTER_MARKER: { params: ['title'], description: 'add chapter marker title' },
};

function videoIdFor(videoPath: string): string {
  const base = path.basename(videoPath, path.extname(videoPath))
    .replace(/[^a-z0-9]/gi, '_')
    .slice(0, 40);
  try {
    const { size } = fs.statSync(videoPath);
    return `${base}_${size}`;
  } catch {
    return base;
  }
}

function withTimeout<T>(promise: Promise<T>, ms: number, label = 'operation'): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) => setTimeout(() => reject(new Error(`Timeout after ${ms}ms: ${label}`)), ms))
  ]);
}



export function validateAction(action: any): boolean {
  if (!action || typeof action.action !== 'string') return false;
  const actionUpper = action.action.toUpperCase();
  if (!(actionUpper in EDIT_ACTIONS)) return false;
  
  action.action = actionUpper;
  if (!action.params) action.params = {};
  if (typeof action.startTime !== 'number') action.startTime = 0;
  if (action.endTime !== undefined && typeof action.endTime !== 'number') {
    delete action.endTime;
  }
  if (typeof action.rationale !== 'string') action.rationale = 'No rationale provided';
  
  return true;
}

export async function collectContext(videoPath: string, opts: any = {}): Promise<EditPlanContext> {
  const vid = videoIdFor(videoPath);
  const cacheFile = path.join(appEnv.getTempDir(), `${vid}_context.json`);

  if (!opts.forceRefresh && fs.existsSync(cacheFile)) {
    try {
      console.log(`[director.service] Context cache hit for ${videoPath}`);
      const cached = JSON.parse(fs.readFileSync(cacheFile, 'utf-8'));
      cached.videoPath = videoPath;
      return cached;
    } catch (err: any) {
      console.warn(`[director.service] Failed to read context cache: ${err.message}`);
    }
  }

  console.log(`[director.service] Context cache miss. Processing signals for ${videoPath}`);

  const tempDir = path.join(appEnv.getTempDir(), `director_${vid}`);
  if (!fs.existsSync(tempDir)) {
    fs.mkdirSync(tempDir, { recursive: true });
  }

  const audioPath = path.join(appEnv.getTempDir(), `${vid}_audio.wav`);
  if (!fs.existsSync(audioPath)) {
    await ffmpegService.extractAudio(videoPath, audioPath);
  }

  const probe = await ffmpegService.probeVideo(videoPath);
  const videoDuration = probe.duration || 0;

  if (opts.signal?.aborted) throw new Error('Aborted');

  const results = await Promise.allSettled([
    withTimeout(transcriptionService.transcribe(audioPath), 45000, 'transcription'),
    withTimeout(ffmpegService.extractKeyframes(videoPath, tempDir), 60000, 'keyframe extraction'),
    withTimeout(callPython('/diarize', { audioPath }, 60000, opts.signal), 60000, 'speaker diarization'),
    withTimeout(musicService.detectBeats(audioPath), 60000, 'beat detection'),
    withTimeout(callPython('/detect-silence', { audioPath }, 60000, opts.signal), 60000, 'silence detection'),
    withTimeout(callPython('/emotion-score', { audioPath }, 60000, opts.signal), 60000, 'emotion scoring'),
    withTimeout(callPython('/florence-tag', { assetPath: videoPath }, 60000, opts.signal), 60000, 'visual tagging')
  ]);

  const words = (results[0].status === 'fulfilled' && results[0].value) ? (results[0].value as any).words : [];
  
  const keyframeFiles = results[1].status === 'fulfilled' ? (results[1].value as string[]) : [];
  const scenes: number[] = [];
  if (keyframeFiles && keyframeFiles.length > 0) {
    for (let i = 0; i < keyframeFiles.length; i++) {
      scenes.push(Number(((i + 1) * (videoDuration / (keyframeFiles.length + 1))).toFixed(2)));
    }
  }
  
  const speakersData = (results[2].status === 'fulfilled' && results[2].value) ? (results[2].value as any) : null;
  const speakers: SpeakerSegment[] = speakersData?.segments || [];
  
  const beatsData = (results[3].status === 'fulfilled' && results[3].value) ? (results[3].value as any) : null;
  const beats: number[] = beatsData?.beatTimestamps || [];
  
  const silencesData = (results[4].status === 'fulfilled' && results[4].value) ? (results[4].value as any) : null;
  const silences: SilenceRange[] = silencesData?.silenceRanges || (Array.isArray(silencesData) ? silencesData : []);
  
  const emotionsData = (results[5].status === 'fulfilled' && results[5].value) ? (results[5].value as any) : null;
  const emotions: EmotionScore[] = emotionsData?.emotions || (Array.isArray(emotionsData) ? emotionsData : []);
  
  const visualCaptionsData = (results[6].status === 'fulfilled' && results[6].value) ? (results[6].value as any) : null;
  const visualCaptions: VisualCaption[] = visualCaptionsData?.visualCaptions || (Array.isArray(visualCaptionsData) ? visualCaptionsData : []);

  const context: EditPlanContext = {
    words,
    scenes,
    speakers,
    beats,
    silences,
    emotions,
    visualCaptions,
    videoDuration,
    videoPath
  };

  try {
    fs.writeFileSync(cacheFile, JSON.stringify(context, null, 2), 'utf-8');
    console.log(`[director.service] Context cached to ${cacheFile}`);
  } catch (err: any) {
    console.warn(`[director.service] Failed to cache context: ${err.message}`);
  }

  return context;
}

export async function getCachedEmotionScores(videoPath: string): Promise<EmotionScore[] | null> {
  const vid = videoIdFor(videoPath);
  const cacheFile = path.join(appEnv.getTempDir(), `${vid}_context.json`);
  if (fs.existsSync(cacheFile)) {
    try {
      const cached = JSON.parse(fs.readFileSync(cacheFile, 'utf-8'));
      return cached.emotions || null;
    } catch (err) {
      return null;
    }
  }
  return null;
}

function getAvailableActionsText() {
  return Object.entries(EDIT_ACTIONS).map(([actionName, def]) => {
    return `- ${actionName}: ${JSON.stringify(def.params)} — ${def.description}`;
  }).join('\n');
}

export function buildDirectorPrompt(context: EditPlanContext, instruction: string, mode: 'full' | 'scoped'): string {
  const compressedTimeline = context.timeline
    ? contextCompressor.compressTimeline(context.timeline, 'summary')
    : null;

  const compressedWords = context.words
    ? contextCompressor.compressTranscript(context.words, 500)
    : null;

  return JSON.stringify({
    videoDuration: context.videoDuration,
    instruction,
    mode,
    timeline: compressedTimeline,
    transcript: compressedWords,
    scenes: context.scenes,
    speakers: context.speakers,
    beats: context.beats,
    silences: context.silences,
    emotions: context.emotions,
    visualCaptions: context.visualCaptions,
  });
}

export async function generatePlan(
  context: EditPlanContext,
  instruction: string,
  mode: 'full' | 'scoped',
  options: any = {}
): Promise<EditPlan> {
  const systemPrompt = `You are an expert AI video editor and content director inside ClipAI.
Your task is to analyze the provided transcription, scenes, speaker turns, music beats, silence intervals, emotions, and visual captions, and output a structured editing plan.

RULES:
1. Propose only high-confidence edits that improve engagement and pacing.
2. All times must be in seconds (floating point numbers).
3. Recommend zooms, cuts, B-rolls, caption styles, etc., from the AVAILABLE ACTIONS.
4. Output MUST be valid JSON with the exact shape specified below.
5. ALIGN EDITS WITH EMOTION TIME-SERIES:
   - SFX: Match the query tone with the emotion (e.g. use "whoosh" or "riser" for excited/urgent builds, a "pop" or "ding" for happy/surprised, a "thud" or "low rumble" for sad/serious).
   - B-ROLL: Align the stock query with the segment emotion (e.g. search "frustrated person" during angry/serious emotions, "laughing celebrating" during happy/excited emotions).
   - MUSIC: Select music moods matching the dominant overall emotions (e.g. "somber" or "melancholy" for sad, "energetic beats" for excited/happy).
   - ZOOMS & CUTS: Apply faster cuts and stronger zoom punches (scale 1.25 - 1.35) during excited, surprised, or angry peaks. Keep zooms subtle or non-existent during sad or serious sections.

AVAILABLE ACTIONS:
${getAvailableActionsText()}

JSON output schema:
{
  "actions": [
    {
      "action": "ACTION_NAME_UPPERCASE",
      "params": {},
      "rationale": "Why this edit is recommended",
      "startTime": number,
      "endTime": number
    }
  ]
}`;

  const userPrompt = buildDirectorPrompt(context, instruction, mode);

  if (options.signal?.aborted) throw new Error('Aborted');

  const { text } = await llmComplete(systemPrompt, userPrompt, {
    preferReasoning: true,
    jsonMode: true,
    maxTokens: 4000,
    temperature: 0.2,
    signal: options.signal
  });

  const clean = text.replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/```\s*$/i, '').trim();
  const rawResponse = JSON.parse(clean);
  const actions = (rawResponse.actions || []).filter(validateAction);

  return {
    actions,
    generatedAt: new Date(),
    context
  };
}

const SCHEMA_DESCRIPTION = `
Available actions (return as JSON array of action objects: [{"action": "ACTION_NAME_UPPERCASE", "params": {...}, "startTime": number, "endTime": number, "rationale": string}]):
- CUT: {"rangeStart": number, "rangeEnd": number} — remove this time range entirely
- SET_SPEED: {"rangeStart": number, "rangeEnd": number, "multiplier": number} — speed up/slow down a section
- REMOVE_SILENCE: {"rangeStart": number, "rangeEnd": number} — remove silence
- ADD_CAPTION: {"style": string, "emotionAware": boolean} — add styled captions
- EMPHASIZE_WORD: {"word": string, "style": object} — highlight a word
- ADD_ZOOM: {"scale": number, "durationSeconds": number} — add zoom punch
- REMOVE_ZOOM: {} — remove zoom
- ADD_BROLL: {"query": string, "durationSeconds": number} — insert stock B-roll
- ADD_MUSIC: {"mood": string, "query": string} — add music
- CHANGE_MUSIC: {"mood": string, "query": string} — change music
- LOWER_MUSIC: {"volumePercent": number} — duck music
- ADD_SOUND_EFFECT: {"query": string} — add SFX
- ADD_TRANSITION: {"style": string} — transition style
- FACE_TRACK: {} — face track reframe
- AUTO_REFRAME: {"aspectRatio": string} — auto reframe
- SPLIT_SCREEN: {"speakerIds": array} — split screen
- HIGHLIGHT_MOMENT: {"score": number} — highlight candidate
- THUMBNAIL_CANDIDATE: {"reason": string} — select thumbnail timeframe
- ADD_VOICEOVER: {"script": string, "voice": string} — text-to-speech voiceover
- DENOISE_AUDIO: {"mode": string} — denoise audio
- ADD_CHAPTER_MARKER: {"title": string} — chapter marker
`;

export async function parsePrompt(
  promptText: string,
  context: EditPlanContext,
  options: any = {}
): Promise<EditAction[]> {
  const systemPrompt = `You are an AI video editing assistant for ClipAI.
Parse the user's natural language request into a JSON array of edit actions.
Video Duration: ${context.videoDuration} seconds.
${SCHEMA_DESCRIPTION}
Return ONLY a valid JSON array matching the edit actions schema. No markdown fences. No conversational text.
ALIGNMENT RULES:
- SFX/B-Roll/Music: Select queries/moods that align with the emotion profile of that timestamp.
- Zooms/Cuts: Punchy scales (1.3+) for excited/surprised/angry; subtle scales or none for sad/serious.
`;

  if (options.signal?.aborted) throw new Error('Aborted');

  const { text } = await llmComplete(systemPrompt, promptText, {
    temperature: 0.1,
    maxTokens: 500,
    jsonMode: true,
    signal: options.signal
  });

  const clean = text.replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/```\s*$/i, '').trim();
  let parsed = JSON.parse(clean);
  if (!Array.isArray(parsed)) {
    if (parsed.actions) parsed = parsed.actions;
    else parsed = [parsed];
  }

  return parsed.filter(validateAction);
}
