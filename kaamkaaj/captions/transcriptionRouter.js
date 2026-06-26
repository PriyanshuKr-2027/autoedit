const { runPythonScript } = require('./pythonBridge.js');
const { transcribeWithWhisperCpp } = require('./whisperCppService.js');
const axios = require('axios');
const FormData = require('form-data');
const fs = require('fs');

const GROQ_API_URL = 'https://api.groq.com/openai/v1/audio/transcriptions';
const GROQ_API_KEY = process.env.GROQ_API_KEY || process.env.VITE_GROQ_API_KEY;

const CEREBRAS_API_URL = 'https://api.cerebras.ai/v1/audio/transcriptions';
const CEREBRAS_API_KEY = process.env.CEREBRAS_API_KEY;

const TIMEOUT_MS = 30000;

async function groqTranscribe(audioPath, language = 'auto') {
  const form = new FormData();
  form.append('file', fs.createReadStream(audioPath));
  form.append('model', 'whisper-large-v3-turbo');
  form.append('response_format', 'verbose_json');
  form.append('timestamp_granularities[]', 'word');
  if (language !== 'auto') form.append('language', language);

  if (language === 'hi' || language === 'auto') {
    const promptText = "Always transcribe in Hindi (Devanagari script), never Urdu script. देवनागरी में लिखें, उर्दू में नहीं।";
    form.append('prompt', promptText);
  }

  const response = await axios.post(GROQ_API_URL, form, {
    headers: { ...form.getHeaders(), Authorization: `Bearer ${GROQ_API_KEY}` },
    timeout: TIMEOUT_MS,
    maxContentLength: Infinity,
    maxBodyLength: Infinity
  });

  const data = response.data;
  return {
    words: data.words || [],
    text: data.text || '',
    language: data.language || 'en',
    duration: data.duration || 0
  };
}

async function cerebrasTranscribe(audioPath, language = 'auto') {
  const form = new FormData();
  form.append('file', fs.createReadStream(audioPath));
  form.append('model', 'whisper-large-v3');
  form.append('response_format', 'verbose_json');
  if (language !== 'auto') form.append('language', language);

  const response = await axios.post(CEREBRAS_API_URL, form, {
    headers: { ...form.getHeaders(), Authorization: `Bearer ${CEREBRAS_API_KEY}` },
    timeout: TIMEOUT_MS,
    maxContentLength: Infinity,
    maxBodyLength: Infinity
  });

  const data = response.data;
  return {
    words: data.words || [],
    text: data.text || '',
    language: data.language || 'en',
    duration: data.duration || 0
  };
}

async function transcribe(audioPath, options = {}) {
  const errors = [];
  const language = options.language || 'auto';
  const preferLocal = options.preferLocal || false;

  // 1. Groq Whisper API (fastest, requires internet + key)
  if (GROQ_API_KEY && !preferLocal) {
    try {
      const result = await withTimeout(groqTranscribe(audioPath, language), TIMEOUT_MS);
      return { ...result, provider: 'groq', model: 'whisper-large-v3-turbo' };
    } catch (e) {
      errors.push(`Groq: ${e.message}`);
    }
  }

  // 2. Cerebras Whisper API (fast, requires internet + key)
  if (CEREBRAS_API_KEY && !preferLocal) {
    try {
      const result = await withTimeout(cerebrasTranscribe(audioPath, language), TIMEOUT_MS);
      return { ...result, provider: 'cerebras', model: 'whisper-large-v3' };
    } catch (e) {
      errors.push(`Cerebras: ${e.message}`);
    }
  }

  // 3. faster-whisper (local, optional GPU, needs Python)
  try {
    const args = [audioPath, '--model', options.localModel || 'small'];
    if (language !== 'auto') {
      args.push('--language', language);
    }
    const result = await withTimeout(
      runPythonScript('faster_whisper_transcribe.py', args),
      120000  // local transcription is slower — give it 2 min
    );
    return { ...result, provider: 'faster-whisper', model: options.localModel || 'small' };
  } catch (e) {
    errors.push(`faster-whisper: ${e.message}`);
  }

  // 4. whisper.cpp (bundled binary, always available, no Python needed)
  try {
    const result = await withTimeout(transcribeWithWhisperCpp(audioPath, language), 180000);
    return { ...result, provider: 'whisper.cpp', model: 'small-q5_1' };
  } catch (e) {
    errors.push(`whisper.cpp: ${e.message}`);
  }

  throw new Error(`All transcription providers failed:\n${errors.join('\n')}`);
}

function withTimeout(promise, ms) {
  return Promise.race([
    promise,
    new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))
  ]);
}

module.exports = {
  transcribe
};
