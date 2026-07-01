import * as path from 'path';
import * as fs from 'fs';
import fetch from 'node-fetch';
import FormData from 'form-data';
import { callPython } from './pythonBridge.service';
import { appEnv } from './appEnv.service';
import * as ffmpegService from './ffmpeg.service';

export interface TranscriptWord {
  word: string;
  start: number;  // seconds
  end: number;
  confidence?: number;
}

export interface TranscriptResult {
  words: TranscriptWord[];
  segments: Array<{ text: string; start: number; end: number }>;
  language: string;
  provider: 'groq' | 'cerebras' | 'faster-whisper' | 'whisper-cpp';
}

async function transcribeWithGroq(audioPath: string, language?: string): Promise<TranscriptResult> {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) {
    throw new Error('GROQ_API_KEY environment variable is missing');
  }

  let finalAudioPath = audioPath;
  let isTempMp3Created = false;
  const tempMp3Path = path.join(appEnv.getTempDir(), `transcribe_${Date.now()}_temp.mp3`);

  try {
    const stats = fs.statSync(audioPath);
    const isWav = audioPath.toLowerCase().endsWith('.wav');
    if (isWav || stats.size > 20 * 1024 * 1024) {
      console.log(`[transcribeWithGroq] Audio file is ${isWav ? 'WAV' : 'large'}. Compressing to MP3 to avoid Groq payload limits.`);
      await ffmpegService.compressToMp3(audioPath, tempMp3Path, 64);
      finalAudioPath = tempMp3Path;
      isTempMp3Created = true;
      console.log(`[transcribeWithGroq] Compressed to MP3. New size: ${fs.statSync(tempMp3Path).size} bytes.`);
    }

    const form = new FormData();
    form.append('file', fs.createReadStream(finalAudioPath));
    form.append('model', 'whisper-large-v3-turbo');
    form.append('response_format', 'verbose_json');
    form.append('timestamp_granularities[]', 'word');
    if (language && language !== 'auto') {
      form.append('language', language);
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 90000); // Increased timeout to 90s

    try {
      const response = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
        method: 'POST',
        body: form as any,
        headers: {
          ...form.getHeaders(),
          Authorization: `Bearer ${apiKey}`
        },
        signal: controller.signal as any
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`Groq API responded with status ${response.status}: ${errorText}`);
      }

      const data = await response.json() as any;

      const words = (data.words || []).map((w: any) => ({
        word: w.word,
        start: w.start,
        end: w.end,
        confidence: w.probability ?? w.confidence
      }));

      const segments = (data.segments || []).map((s: any) => ({
        text: s.text,
        start: s.start,
        end: s.end
      }));

      return {
        words,
        segments,
        language: data.language || 'en',
        provider: 'groq'
      };
    } finally {
      clearTimeout(timeout);
    }
  } finally {
    if (isTempMp3Created && fs.existsSync(tempMp3Path)) {
      try {
        fs.unlinkSync(tempMp3Path);
      } catch (err: any) {
        console.warn(`[transcribeWithGroq] Failed to clean up temp MP3 file: ${err.message}`);
      }
    }
  }
}

async function transcribeWithCerebras(audioPath: string, language?: string): Promise<TranscriptResult> {
  const apiKey = process.env.CEREBRAS_API_KEY;
  if (!apiKey) {
    throw new Error('CEREBRAS_API_KEY environment variable is missing');
  }

  const form = new FormData();
  form.append('file', fs.createReadStream(audioPath));
  form.append('model', 'whisper-large-v3');
  form.append('response_format', 'verbose_json');
  form.append('timestamp_granularities[]', 'word');
  if (language && language !== 'auto') {
    form.append('language', language);
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30000);

  try {
    const response = await fetch('https://api.cerebras.ai/v1/audio/transcriptions', {
      method: 'POST',
      body: form as any,
      headers: {
        ...form.getHeaders(),
        Authorization: `Bearer ${apiKey}`
      },
      signal: controller.signal as any
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Cerebras API responded with status ${response.status}: ${errorText}`);
    }

    const data = await response.json() as any;

    const words = (data.words || []).map((w: any) => ({
      word: w.word,
      start: w.start,
      end: w.end,
      confidence: w.probability ?? w.confidence
    }));

    const segments = (data.segments || []).map((s: any) => ({
      text: s.text,
      start: s.start,
      end: s.end
    }));

    return {
      words,
      segments,
      language: data.language || 'en',
      provider: 'cerebras'
    };
  } finally {
    clearTimeout(timeout);
  }
}

async function transcribeWithFasterWhisper(audioPath: string, language?: string): Promise<TranscriptResult> {
  const result = await callPython<any>('/transcribe', {
    audioPath,
    language: language ?? 'auto'
  }, 900000);

  if (result.error) {
    throw new Error(`faster-whisper error: ${result.error}`);
  }

  return {
    words: result.words || [],
    segments: result.segments || [],
    language: result.language || 'en',
    provider: 'faster-whisper'
  };
}

async function transcribeWithWhisperCpp(audioPath: string): Promise<TranscriptResult> {
  const modelPath = path.join(appEnv.getModelsDir(), 'ggml-small-q5_1.bin');
  const result = await callPython<any>('/transcribe-cpp', {
    audioPath,
    modelPath
  }, 180000);

  if (result.error) {
    throw new Error(`whisper.cpp error: ${result.error}`);
  }

  return {
    words: result.words || [],
    segments: result.segments || [],
    language: result.language || 'en',
    provider: 'whisper-cpp'
  };
}

export async function transcribe(audioPath: string, language?: string): Promise<TranscriptResult> {
  const errors: string[] = [];

  // Try 1: Groq
  try {
    console.log('[transcribe] Attempting Groq Whisper API...');
    const result = await transcribeWithGroq(audioPath, language);
    console.log(`[transcribe] Groq transcription succeeded (Provider: ${result.provider}).`);
    return result;
  } catch (err: any) {
    console.warn(`[transcribe] Groq transcription failed: ${err.message}`);
    errors.push(`Groq: ${err.message}`);
  }

  // Try 2: Local Faster Whisper
  try {
    console.log('[transcribe] Attempting local Faster-Whisper...');
    const result = await transcribeWithFasterWhisper(audioPath, language);
    console.log(`[transcribe] Local Faster-Whisper transcription succeeded (Provider: ${result.provider}).`);
    return result;
  } catch (err: any) {
    console.warn(`[transcribe] Local Faster-Whisper transcription failed: ${err.message}`);
    errors.push(`Faster-Whisper: ${err.message}`);
  }

  // Try 3: Local Whisper.cpp
  try {
    console.log('[transcribe] Attempting local Whisper.cpp...');
    const result = await transcribeWithWhisperCpp(audioPath);
    console.log(`[transcribe] Local Whisper.cpp transcription succeeded (Provider: ${result.provider}).`);
    return result;
  } catch (err: any) {
    console.warn(`[transcribe] Local Whisper.cpp transcription failed: ${err.message}`);
    errors.push(`Whisper-CPP: ${err.message}`);
  }

  throw new Error(`All transcription providers failed:\n${errors.join('\n')}`);
}
