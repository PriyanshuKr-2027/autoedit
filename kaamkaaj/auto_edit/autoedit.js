// server/routes/autoedit.js
// POST /api/autoedit/run  — async pipeline that builds a complete edit in the background
// GET  /api/autoedit/result/:jobId — fetch the saved result JSON
// POST /api/autoedit/chapters      — generate chapter markers from transcript via Groq

const express = require('express');
const router = express.Router();
const path = require('path');
const fs = require('fs');
const { v4: uuid } = require('uuid');
const axios = require('axios');

const { runPythonScript } = require('../services/pythonBridge');
const transcriptionRouter = require('../services/transcriptionRouter');
const { llmComplete } = require('../services/llmRouter');
const ffmpegService = require('../services/ffmpeg');
const { exportQueue } = require('../services/bullQueue');

const tempDir = path.join(__dirname, '..', '..', 'temp');
const GROQ_API_KEY = process.env.GROQ_API_KEY || process.env.VITE_GROQ_API_KEY;
const GROQ_CHAT_URL = 'https://api.groq.com/openai/v1/chat/completions';

// ─── Helpers ──────────────────────────────────────────────────────────────────

/** Broadcast a WebSocket message to all connected clients */
function broadcast(payload) {
  if (!global.wss) return;
  const msg = JSON.stringify(payload);
  global.wss.clients.forEach((client) => {
    const ws = require('ws');
    if (client.readyState === ws.OPEN) {
      client.send(msg);
    }
  });
}

/** LLM chat completion using the unified router */
async function groqChat(systemPrompt, userPrompt, maxTokens = 2000) {
  const { text } = await llmComplete(systemPrompt, userPrompt, { maxTokens });
  let content = text.trim();
  // Strip markdown code fences
  content = content.replace(/^```json\s*/i, '').replace(/^```\s*/, '').replace(/\s*```$/, '').trim();
  return content;
}

/** Parse JSON from Groq output, returning fallback on failure */
function tryParseJson(str, fallback = []) {
  try {
    return JSON.parse(str);
  } catch {
    return fallback;
  }
}

/**
 * Slice emotion results (face or speech) to a [start, end] window and
 * compute the peak non-neutral intensity/confidence within that window.
 * Returns { score, peakTime, peakEmotion }.
 */
function sliceEmotionWindow(emotionItems, start, end, type = 'face') {
  const NEUTRAL = 'neutral';
  const inWindow = emotionItems.filter(item => {
    const t = type === 'face' ? item.time : ((item.start + item.end) / 2);
    return t >= start && t <= end;
  });
  if (!inWindow.length) return { score: 0, peakTime: null, peakEmotion: null };

  let best = { score: 0, peakTime: null, peakEmotion: null };
  for (const item of inWindow) {
    if (type === 'face') {
      // item: { time, emotions: {happy, surprise, ...}, dominant }
      const dominant = item.dominant || '';
      if (dominant.toLowerCase() === NEUTRAL) continue;
      const emotions = item.emotions || {};
      const intensity = emotions[dominant] || 0;
      if (intensity > best.score) {
        best = { score: intensity, peakTime: item.time, peakEmotion: dominant };
      }
    } else {
      // item: { start, end, emotion, confidence }
      if ((item.emotion || '').toLowerCase() === NEUTRAL) continue;
      if (item.confidence > best.score) {
        best = { score: item.confidence, peakTime: (item.start + item.end) / 2, peakEmotion: item.emotion };
      }
    }
  }
  return best;
}

/**
 * Build clip segments by inverting silence ranges across the full video duration.
 * Returns an array of { id, videoPath, start, end, duration, trimStart, trimEnd, speed }.
 */
function buildClipsFromSilence(videoPath, silenceRanges, totalDuration) {
  if (!silenceRanges || silenceRanges.length === 0) {
    return [{
      id: uuid(),
      videoPath,
      start: 0, end: totalDuration, duration: totalDuration,
      trimStart: 0, trimEnd: totalDuration, speed: 1,
    }];
  }

  const sorted = [...silenceRanges].sort((a, b) => a.start - b.start);
  const segments = [];
  let cursor = 0;

  for (const silence of sorted) {
    const silStart = silence.start ?? silence.silence_start ?? 0;
    const silEnd = silence.end ?? silence.silence_end ?? silStart;
    if (silStart > cursor + 0.05) {
      segments.push({ start: cursor, end: silStart });
    }
    cursor = silEnd;
  }
  if (cursor < totalDuration - 0.05) {
    segments.push({ start: cursor, end: totalDuration });
  }

  return segments.map(seg => ({
    id: uuid(),
    videoPath,
    start: seg.start,
    end: seg.end,
    duration: +(seg.end - seg.start).toFixed(3),
    trimStart: seg.start,
    trimEnd: seg.end,
    speed: 1,
  }));
}

/**
 * Determine caption style from edit style string.
 */
function captionStyleFor(style) {
  const map = {
    podcast: 'MinimalClean',
    reels: 'NeonPop',
    gaming: 'BoldImpact',
    educational: 'ClassicSubtitle',
    cinematic: 'CinematicSubs',
  };
  return map[style] || 'NeonPop';
}

// ─── Background pipeline ──────────────────────────────────────────────────────

async function runAutoEditPipeline(job) {
  const { jobId, videoPath, style, language, brollDir, preferLocal, localModel } = job.data;
  const notes = [];

  const needsDemucs = ['reels', 'gaming', 'cinematic'].includes(style);
  const needsBeats  = ['reels', 'gaming'].includes(style);
  const needsScenes = ['cinematic', 'educational'].includes(style);

  let audioPath = null;
  let words = [];
  let beats = [];
  let bpm = null;
  let silenceRanges = [];
  let videoInfo = { duration: 0 };
  let chapterMarkers = [];

  // ── a. Get video info ───────────────────────────────────────────────────────
  try {
    videoInfo = await ffmpegService.getVideoInfo(videoPath);
  } catch (err) {
    notes.push(`Video info failed: ${err.message}`);
  }

  const totalDuration = videoInfo.duration || 0;

  broadcast({ type: 'autoedit', jobId, step: 'extracting_audio', percent: 5 });

  // ── b. Extract audio ────────────────────────────────────────────────────────
  const audioFilename = `${jobId}_audio.wav`;
  const audioOutPath = path.join(tempDir, audioFilename);
  await ffmpegService.extractAudio(videoPath, audioOutPath);
  audioPath = audioOutPath;
  broadcast({ type: 'autoedit', jobId, step: 'audio_extracted', percent: 12 });

  // ── b2. Denoise audio if podcast style ──────────────────────────────────────
  if (style === 'podcast') {
    broadcast({ type: 'autoedit', jobId, step: 'denoising_audio', percent: 13 });
    try {
      const modelsDir = path.join(__dirname, '..', 'models');
      const modelPath = path.join(modelsDir, 'rnnoise-default.rnnn');

      // Ensure model exists
      if (!fs.existsSync(modelPath)) {
        if (!fs.existsSync(modelsDir)) {
          fs.mkdirSync(modelsDir, { recursive: true });
        }
        console.log('AutoEdit: Downloading rnnoise model for podcast denoise...');
        const url = 'https://raw.githubusercontent.com/GregorR/rnnoise-models/master/conjoined-burgers-2018-08-28/cb.rnnn';
        const modelRes = await fetch(url);
        if (modelRes.ok) {
          const buffer = await modelRes.arrayBuffer();
          fs.writeFileSync(modelPath, Buffer.from(buffer));
        }
      }

      if (fs.existsSync(modelPath)) {
        const denoisedAudioFilename = `${jobId}_audio_denoised.wav`;
        const denoisedAudioOutPath = path.join(tempDir, denoisedAudioFilename);
        const escapedModelPath = modelPath.replace(/\\/g, '/').replace(/:/g, '\\:');

        const ffmpeg = require('fluent-ffmpeg');
        const ffmpegPath = require('ffmpeg-static');
        ffmpeg.setFfmpegPath(ffmpegPath);

        await new Promise((resolve, reject) => {
          ffmpeg(audioPath)
            .audioFilter(`arnndn=m='${escapedModelPath}'`)
            .output(denoisedAudioOutPath)
            .on('end', () => {
              // Clean up original extracted audio
              try {
                fs.unlinkSync(audioPath);
              } catch (_) {}
              audioPath = denoisedAudioOutPath;
              resolve();
            })
            .on('error', reject)
            .run();
        });
        notes.push('Applied AI Noise Removal to audio track before transcription.');
      }
    } catch (err) {
      console.warn('AI Noise Removal pre-step failed, proceeding with original audio:', err.message);
      notes.push(`AI Noise Removal failed: ${err.message}`);
    }
  }

  // ── c. Demucs (optional) ────────────────────────────────────────────────────
  broadcast({ type: 'autoedit', jobId, step: needsDemucs ? 'separating_vocals' : 'demucs_skipped', percent: 15 });
  if (needsDemucs) {
    try {
      const demucsResult = await runPythonScript('demucs_separate.py', [audioPath], 180000);
      if (demucsResult.vocals_path && fs.existsSync(demucsResult.vocals_path)) {
        audioPath = demucsResult.vocals_path;
      }
    } catch (err) {
      notes.push(`Demucs skipped: ${err.message}`);
    }
  }

  // ── d. Transcribe ───────────────────────────────────────────────────────────
  broadcast({ type: 'autoedit', jobId, step: 'transcribing', percent: 20 });
  try {
    const lang = (!language || language === 'auto') ? 'auto' : language;
    const transcribeResult = await transcriptionRouter.transcribe(audioPath, {
      language: lang,
      preferLocal,
      localModel
    });
    words = transcribeResult.words || [];
    broadcast({ type: 'autoedit', jobId, step: 'transcribed', percent: 35, wordCount: words.length });
  } catch (err) {
    notes.push(`Transcription failed: ${err.message}`);
    words = [];
  }

  // ── e. Save words JSON + spaCy sentence breaks ─────────────────────────────
  broadcast({ type: 'autoedit', jobId, step: 'sentence_breaks', percent: 38 });
  let wordsJsonPath = null;
  if (words.length > 0) {
    wordsJsonPath = path.join(tempDir, `${jobId}_words.json`);
    fs.writeFileSync(wordsJsonPath, JSON.stringify(words));
    try {
      const lang = (!language || language === 'auto') ? 'en' : language;
      const spacyResult = await runPythonScript('spacy_breaks.py', [wordsJsonPath, lang], 60000);
      if (spacyResult.words && spacyResult.words.length > 0) {
        words = spacyResult.words;
        fs.writeFileSync(wordsJsonPath, JSON.stringify(words));
      }
    } catch (err) {
      notes.push(`spaCy skipped: ${err.message}`);
    }
  }

  // ── e2. Speaker Diarization if podcast style ───────────────────────────────
  let speakerSegments = [];
  let speakerCount = 0;
  if (style === 'podcast') {
    broadcast({ type: 'autoedit', jobId, step: 'detecting_speakers', percent: 42 });
    try {
      const diarizeResult = await runPythonScript('diarize.py', [audioPath], 180000);
      speakerSegments = diarizeResult.segments || [];
      speakerCount = diarizeResult.speakerCount || 0;
      notes.push(`Diarized speakers: detected ${speakerCount} speaker(s).`);
    } catch (err) {
      console.warn('Speaker diarization pre-step failed, proceeding:', err.message);
      notes.push(`Speaker diarization failed: ${err.message}`);
    }
  }

  // ── e3. Emotion analysis — face + voice run in parallel on the full file ────
  //   Results are sliced per-clip later; never re-run per-clip.
  let faceEmotionFrames = [];
  let speechEmotionSegments = [];
  let emotionSummary = '';

  broadcast({ type: 'autoedit', jobId, step: 'analyzing_emotions', percent: 44 });
  try {
    const [faceResult, speechResult] = await Promise.allSettled([
      runPythonScript('face_emotion.py', [videoPath, '--sampleRate', '1'], 300000),
      runPythonScript('speech_emotion.py', [audioPath], 180000),
    ]);

    if (faceResult.status === 'fulfilled') {
      faceEmotionFrames = faceResult.value.frames || faceResult.value.results || [];
      notes.push(`Face emotion: analyzed ${faceEmotionFrames.length} frame(s).`);
    } else {
      notes.push(`Face emotion skipped: ${faceResult.reason?.message}`);
    }

    if (speechResult.status === 'fulfilled') {
      speechEmotionSegments = speechResult.value.segments || [];
      notes.push(`Speech emotion: analyzed ${speechEmotionSegments.length} segment(s).`);
    } else {
      notes.push(`Speech emotion skipped: ${speechResult.reason?.message}`);
    }

    // Build a short summary of top 3 emotion peaks for the LLaMA context prompt
    const allPeaks = [
      ...faceEmotionFrames
        .filter(f => (f.dominant || '').toLowerCase() !== 'neutral')
        .map(f => ({ time: f.time, emotion: f.dominant, source: 'face', score: (f.emotions || {})[f.dominant] || 0 })),
      ...speechEmotionSegments
        .filter(s => (s.emotion || '').toLowerCase() !== 'neutral')
        .map(s => ({ time: (s.start + s.end) / 2, emotion: s.emotion, source: 'voice', score: s.confidence || 0 })),
    ].sort((a, b) => b.score - a.score).slice(0, 3);

    if (allPeaks.length > 0) {
      const peakDescriptions = allPeaks
        .map(p => `${p.emotion} spike at ${p.time.toFixed(1)}s (${p.source})`)
        .join(', ');
      emotionSummary = `Emotion analysis detected: ${peakDescriptions}. Weight clips containing these timestamps higher.`;
    }
  } catch (err) {
    notes.push(`Emotion analysis failed: ${err.message}`);
  }

  // ── f. Groq LLaMA clip detection ────────────────────────────────────────────
  broadcast({ type: 'autoedit', jobId, step: 'analyzing', percent: 50 });
  let clipSuggestions = [];
  if (words.length > 0 && GROQ_API_KEY) {
    try {
      const transcriptStr = words.map(w => w.word || w.text || '').join(' ');
      const systemPrompt = `You are a viral short-form content expert. Find 5-8 engaging 30-60 second segments.
Return ONLY a valid JSON array, no markdown.
Format: [{"start": number, "end": number, "title": "string", "hook": "string", "score": number}]
start/end in seconds, score 1-10.`;
      
      let speakerPromptContext = "";
      if (style === 'podcast') {
        const count = speakerCount || 2;
        speakerPromptContext = `\nThis video has ${count} speakers. Prioritize clips where both speakers are engaged in dialogue.`;
      }

      const emotionContext = emotionSummary ? `\n\n${emotionSummary}` : '';
      
      const userPrompt = `Duration: ${totalDuration}s${speakerPromptContext}${emotionContext}\n\nTranscript:\n${transcriptStr}`;
      const raw = await groqChat(systemPrompt, userPrompt, 2000);
      const parsed = tryParseJson(raw, []);
      clipSuggestions = Array.isArray(parsed)
        ? parsed.filter(c => typeof c.start === 'number' && typeof c.end === 'number' && c.start < c.end)
        : [];
    } catch (err) {
      notes.push(`Clip detection skipped: ${err.message}`);
    }
  }
  broadcast({ type: 'autoedit', jobId, step: 'clips_detected', percent: 55, clipCount: clipSuggestions.length });

  // ── g. Beat analysis (optional) ─────────────────────────────────────────────
  broadcast({ type: 'autoedit', jobId, step: needsBeats ? 'detecting_beats' : 'beats_skipped', percent: 60 });
  if (needsBeats) {
    try {
      const beatResult = await runPythonScript('librosa_beat.py', [audioPath], 90000);
      beats = beatResult.beats || [];
      bpm   = beatResult.bpm || null;
    } catch (err) {
      notes.push(`Beat detection skipped: ${err.message}`);
    }
  }

  // ── h. Silence detection ─────────────────────────────────────────────────────
  broadcast({ type: 'autoedit', jobId, step: 'finding_silences', percent: 65 });
  try {
    const threshold  = style === 'podcast' ? -35 : -40;
    const minDuration = style === 'podcast' ? 0.3 : 0.5;
    const silResult  = await runPythonScript('librosa_silence.py', [audioPath, String(threshold), String(minDuration)], 90000);
    silenceRanges = silResult.silences || silResult.ranges || [];
  } catch (err) {
    notes.push(`Silence detection skipped: ${err.message}`);
    silenceRanges = [];
  }
  broadcast({ type: 'autoedit', jobId, step: 'silences_found', percent: 70, silenceCount: silenceRanges.length });

  // ── i. Scene detection (optional) ───────────────────────────────────────────
  let scenes = [];
  if (needsScenes) {
    broadcast({ type: 'autoedit', jobId, step: 'detecting_scenes', percent: 72 });
    try {
      const sceneResult = await runPythonScript('scenedetect.py', [videoPath], 120000);
      scenes = sceneResult.scenes || [];
    } catch (err) {
      notes.push(`Scene detection skipped: ${err.message}`);
    }
  }

  // ── i2. Educational pipeline OCR slide detection ─────────────────────────────
  if (style === 'educational' && scenes.length > 0) {
    broadcast({ type: 'autoedit', jobId, step: 'detecting_slides', percent: 74 });
    try {
      const sharpService = require('../services/sharpService');
      for (let i = 0; i < scenes.length; i++) {
        const scene = scenes[i];
        try {
          const middleTime = scene.start + (scene.duration / 2);
          const framePath = await sharpService.extractFrame(videoPath, middleTime);

          // Run OCR on the frame via florence_tag.py
          const ocrResult = await runPythonScript('florence_tag.py', [framePath, '--task', 'OCR'], 90000);
          
          // Clean up extracted frame
          try {
            if (fs.existsSync(framePath)) {
              fs.unlinkSync(framePath);
            }
          } catch (_) {}

          const key = '<OCR>';
          const data = ocrResult[key] || ocrResult[Object.keys(ocrResult)[0]] || '';
          const ocrText = typeof data === 'string' ? data : (data.ocrText || JSON.stringify(data));
          
          scene.ocrText = ocrText;

          // Check text density (character length > 60 or word count >= 10)
          const wordsCount = ocrText.trim().split(/\s+/).filter(Boolean).length;
          if (ocrText.length > 60 || wordsCount >= 10) {
            scene.isSlide = true;
            scene.brollPriority = 'low';
            // Suggest start of scene as a candidate chapter marker boundary
            chapterMarkers.push({
              time: Math.round(scene.start),
              title: `Slide Section: ${ocrText.trim().slice(0, 40)}${ocrText.trim().length > 40 ? '...' : ''}`
            });
          }
        } catch (err) {
          console.warn(`Educational slide detection failed for scene ${i}:`, err.message);
        }
      }
      notes.push(`Educational slide detection: detected ${chapterMarkers.length} slide scene(s).`);
    } catch (err) {
      console.warn('Educational slide detection pre-step failed:', err.message);
      notes.push(`Educational slide detection failed: ${err.message}`);
    }
  }

  // ── j. Build edit plan ───────────────────────────────────────────────────────
  broadcast({ type: 'autoedit', jobId, step: 'building_timeline', percent: 75 });

  const captionStyle = captionStyleFor(style);

  // Use Groq clip suggestions if available, else derive from silence
  let finalClips;
  if (clipSuggestions.length > 0) {
    finalClips = clipSuggestions.map(cs => {
      const clampEnd = Math.min(cs.end, totalDuration);
      const faceEmo = sliceEmotionWindow(faceEmotionFrames, cs.start, clampEnd, 'face');
      const speechEmo = sliceEmotionWindow(speechEmotionSegments, cs.start, clampEnd, 'speech');
      return {
        id: uuid(),
        videoPath,
        start: cs.start,
        end: clampEnd,
        duration: +(clampEnd - cs.start).toFixed(3),
        trimStart: cs.start,
        trimEnd: clampEnd,
        speed: 1,
        title: cs.title || '',
        hook: cs.hook || '',
        score: cs.score || 0,
        faceEmotionScore: +faceEmo.score.toFixed(2),
        voiceEmotionScore: +speechEmo.score.toFixed(2),
        emotionPeakTime: faceEmo.peakTime ?? speechEmo.peakTime ?? null,
        emotionPeakLabel: faceEmo.peakEmotion ?? speechEmo.peakEmotion ?? null,
      };
    });
  } else {
    // Silence-derived clips: annotate with emotion scores too
    const rawClips = buildClipsFromSilence(videoPath, silenceRanges, totalDuration);
    finalClips = rawClips.map(clip => {
      const faceEmo = sliceEmotionWindow(faceEmotionFrames, clip.start, clip.end, 'face');
      const speechEmo = sliceEmotionWindow(speechEmotionSegments, clip.start, clip.end, 'speech');
      return {
        ...clip,
        faceEmotionScore: +faceEmo.score.toFixed(2),
        voiceEmotionScore: +speechEmo.score.toFixed(2),
        emotionPeakTime: faceEmo.peakTime ?? speechEmo.peakTime ?? null,
        emotionPeakLabel: faceEmo.peakEmotion ?? speechEmo.peakEmotion ?? null,
      };
    });
  }

  broadcast({ type: 'autoedit', jobId, step: 'cutting_clips', percent: 80 });

  // ── k. Cut clips with FFmpeg ─────────────────────────────────────────────────
  const cutClips = [];
  for (let i = 0; i < finalClips.length; i++) {
    const clip = finalClips[i];
    const clipFilename = `${jobId}_clip_${i}.mp4`;
    const clipOutPath = path.join(tempDir, clipFilename);
    const clipUrl = `http://localhost:3001/temp/${clipFilename}`;

    try {
      await ffmpegService.cutClip(videoPath, clip.start, clip.end, clipOutPath);
      cutClips.push({
        ...clip,
        clipPath: clipOutPath,
        clipUrl,
        clipFilename,
        videoUrl: clipUrl,
      });
    } catch (err) {
      notes.push(`Clip ${i} cut failed: ${err.message}`);
      // Still include clip in list without cut file
      cutClips.push({ ...clip, clipUrl: null });
    }

    const pct = 80 + Math.round((i / finalClips.length) * 15);
    broadcast({ type: 'autoedit', jobId, step: 'cutting_clips', percent: pct, clipIndex: i });
  }

  // ── l. Save result JSON ──────────────────────────────────────────────────────
  const resultPayload = {
    jobId,
    style,
    language: language || 'auto',
    captionStyle,
    clips: cutClips,
    words,
    beats,
    bpm,
    silenceRanges,
    scenes,
    speakerSegments,
    speakerLabels: {},
    faceEmotionFrames,
    speechEmotionSegments,
    emotionSummary,
    videoInfo,
    processingNotes: notes,
    completedAt: new Date().toISOString(),
    chapterMarkers,
  };

  const resultPath = path.join(tempDir, `${jobId}_autoedit.json`);
  fs.writeFileSync(resultPath, JSON.stringify(resultPayload, null, 2));

  broadcast({
    type: 'autoedit_done',
    jobId,
    clips: cutClips,
    words,
    captionStyle,
    bpm,
    silenceCount: silenceRanges.length,
    speakerSegments,
    speakerLabels: {},
    faceEmotionFrames,
    speechEmotionSegments,
    emotionSummary,
    processingNotes: notes,
    chapterMarkers,
  });

  return resultPayload;
}

// ─── Routes ───────────────────────────────────────────────────────────────────

/**
 * POST /api/autoedit/run
 * Body: { videoPath, style, language?, brollDir? }
 * Returns jobId immediately; pipeline runs in background via exportQueue.
 */
router.post('/run', async (req, res) => {
  try {
    let { videoPath, style = 'reels', language = 'auto', brollDir, preferLocal = false, localModel = 'small' } = req.body;

    if (!videoPath) {
      return res.status(400).json({ error: 'videoPath is required' });
    }
    const { ensureLocalVideo } = require('../services/videoStorage');
    try {
      videoPath = await ensureLocalVideo(videoPath);
    } catch (downloadErr) {
      return res.status(500).json({ error: `Failed to download remote video: ${downloadErr.message}` });
    }
    if (!fs.existsSync(videoPath)) {
      return res.status(400).json({ error: `Video file not found: ${videoPath}` });
    }

    const jobId = uuid();

    // Respond immediately so the client can listen for WebSocket updates
    res.json({ jobId });

    // Enqueue the heavy pipeline
    const queue = exportQueue;
    if (!queue) {
      // Queue not ready yet — run inline (non-blocking)
      setImmediate(() => runAutoEditPipeline({ data: { jobId, videoPath, style, language, brollDir, preferLocal, localModel } }).catch(err => {
        console.error(`[autoedit] Pipeline error for ${jobId}:`, err.message);
        broadcast({ type: 'autoedit_error', jobId, error: err.message });
      }));
      return;
    }

    await queue.add({ jobId, videoPath, style, language, brollDir, preferLocal, localModel }, { jobId, removeOnComplete: false });

  } catch (err) {
    console.error('[autoedit/run] Error:', err.message);
    // res already sent, so just log
  }
});

// Register queue processor exactly once
let _processorRegistered = false;

function registerQueueProcessor() {
  const queue = exportQueue;
  if (!queue || _processorRegistered) return;
  _processorRegistered = true;

  queue.process(async (job) => {
    const { jobId } = job.data;
    try {
      return await runAutoEditPipeline(job);
    } catch (err) {
      console.error(`[autoedit] Pipeline failed for ${jobId}:`, err.message);
      broadcast({ type: 'autoedit_error', jobId, error: err.message });
      throw err;
    }
  });
}

// Defer registration until after queue is initialised (it's async in bullQueue.js)
setImmediate(() => {
  const { initQueues } = require('../services/bullQueue');
  initQueues().then(() => registerQueueProcessor()).catch(() => {});
});

/**
 * GET /api/autoedit/result/:jobId
 * Returns the saved result JSON from temp/{jobId}_autoedit.json
 */
router.get('/result/:jobId', (req, res) => {
  const { jobId } = req.params;

  // Validate jobId is safe (UUID only)
  if (!/^[0-9a-f-]{36}$/i.test(jobId)) {
    return res.status(400).json({ error: 'Invalid jobId' });
  }

  const resultPath = path.join(tempDir, `${jobId}_autoedit.json`);
  if (!fs.existsSync(resultPath)) {
    return res.status(404).json({ error: 'Result not ready yet or jobId not found' });
  }

  try {
    const data = JSON.parse(fs.readFileSync(resultPath, 'utf8'));
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: `Failed to read result: ${err.message}` });
  }
});

/**
 * POST /api/autoedit/chapters
 * Body: { words: [...], duration: number }
 * Returns: { markers: [{ time, title }] }
 */
router.post('/chapters', async (req, res) => {
  try {
    const { words, duration } = req.body;

    if (!words || !Array.isArray(words) || words.length === 0) {
      return res.status(400).json({ error: 'words array is required' });
    }

    if (!GROQ_API_KEY) {
      return res.status(503).json({ error: 'GROQ_API_KEY not configured' });
    }

    // Build a simplified transcript with timestamps for the LLM
    const transcriptLines = [];
    const chunkSecs = Math.max(30, Math.floor((duration || 300) / 10)); // ~10 chapters max
    let chunkStart = 0;
    let chunkWords = [];

    for (const w of words) {
      const t = w.start ?? w.startTime ?? 0;
      if (t >= chunkStart + chunkSecs && chunkWords.length > 0) {
        transcriptLines.push(`[${chunkStart.toFixed(0)}s] ${chunkWords.join(' ')}`);
        chunkStart = t;
        chunkWords = [];
      }
      chunkWords.push(w.word || w.text || '');
    }
    if (chunkWords.length > 0) {
      transcriptLines.push(`[${chunkStart.toFixed(0)}s] ${chunkWords.join(' ')}`);
    }

    const systemPrompt = `You are a YouTube chapter expert. Generate chapter markers from transcript segments.
Return ONLY a valid JSON array, no markdown fences.
Format: [{"time": number, "title": "string"}]
- time is in seconds (integer)
- title is short (3-6 words), descriptive, engaging
- generate 4-8 chapters that represent clear topic shifts`;

    const userPrompt = `Video duration: ${duration}s\n\nTranscript segments:\n${transcriptLines.join('\n')}`;

    const raw = await groqChat(systemPrompt, userPrompt, 800);
    let markers = tryParseJson(raw, []);

    if (!Array.isArray(markers)) markers = [];

    // Validate and sort
    markers = markers
      .filter(m => typeof m.time === 'number' && typeof m.title === 'string')
      .map(m => ({ time: Math.max(0, Math.round(m.time)), title: m.title.trim() }))
      .sort((a, b) => a.time - b.time);

    // Ensure first chapter starts at 0
    if (markers.length > 0 && markers[0].time > 5) {
      markers.unshift({ time: 0, title: 'Introduction' });
    }

    res.json({ markers });

  } catch (err) {
    console.error('[autoedit/chapters] Error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
