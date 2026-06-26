import * as fs from 'fs';
import * as path from 'path';
import { spawn } from 'child_process';
import { randomUUID } from 'crypto';
import ffmpeg from 'fluent-ffmpeg';
import ffmpegPath from 'ffmpeg-static';
import { appEnv } from './appEnv.service';
import { probeVideo } from './ffmpeg.service';

ffmpeg.setFfmpegPath(ffmpegPath as string);

// ─── Types ────────────────────────────────────────────────────────────────────

export interface TTSResult {
  audioPath: string;   // absolute path to generated file
  duration: number;    // seconds
  provider: 'elevenlabs' | 'piper';
}

export interface VoiceInfo {
  voiceId: string;
  name: string;
  previewUrl?: string;
  provider: 'elevenlabs' | 'piper';
}

// ─── ElevenLabs voice cache ───────────────────────────────────────────────────

let elVoiceCache: VoiceInfo[] | null = null;
let elVoiceCacheTime = 0;
const EL_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes

const EL_BASE_URL = 'https://api.elevenlabs.io/v1';
const EL_MODEL_ID = 'eleven_multilingual_v2';

// ─── Helpers ─────────────────────────────────────────────────────────────────

/** True if the voice string looks like an ElevenLabs voice ID (long alphanumeric, no path chars). */
function isElevenLabsVoiceId(voice: string): boolean {
  return voice.length >= 20 && !/[/\\.onnx]/.test(voice);
}

/** Absolute path to the directory where Piper voice models live. */
function getPiperModelsDir(): string {
  return path.join(appEnv.getModelsDir(), 'piper');
}

/** Absolute path to the Piper binary (packaged or dev). */
function getPiperBin(): string {
  if (process.env.PIPER_BIN) return process.env.PIPER_BIN;
  const resPath = process.resourcesPath;
  if (resPath) {
    const binName = process.platform === 'win32' ? 'piper.exe' : 'piper';
    return path.join(resPath, 'bin', binName);
  }
  // dev fallback — bin/ at project root
  const devBin = process.platform === 'win32' ? 'bin/piper.exe' : 'bin/piper';
  return path.resolve(devBin);
}

// ─── ElevenLabs ──────────────────────────────────────────────────────────────

export async function listElevenLabsVoices(): Promise<VoiceInfo[]> {
  const apiKey = process.env.ELEVENLABS_API_KEY;
  if (!apiKey) return [];

  const now = Date.now();
  if (elVoiceCache && now - elVoiceCacheTime < EL_CACHE_TTL_MS) {
    return elVoiceCache;
  }

  const res = await fetch(`${EL_BASE_URL}/voices`, {
    headers: { 'xi-api-key': apiKey },
  });
  if (!res.ok) {
    throw new Error(`ElevenLabs listVoices error: ${res.status} ${await res.text()}`);
  }
  const data: any = await res.json();
  const voices: VoiceInfo[] = (data.voices ?? []).map((v: any) => ({
    voiceId: v.voice_id,
    name: v.name,
    previewUrl: v.preview_url ?? undefined,
    provider: 'elevenlabs' as const,
  }));

  elVoiceCache = voices;
  elVoiceCacheTime = now;
  return voices;
}

async function generateWithElevenLabs(
  text: string,
  voiceId: string,
  opts: { stability?: number; similarityBoost?: number } = {}
): Promise<TTSResult> {
  const apiKey = process.env.ELEVENLABS_API_KEY;
  if (!apiKey) throw new Error('ELEVENLABS_API_KEY is not set');

  const outputPath = path.join(appEnv.getTempDir(), `tts_${randomUUID()}.mp3`);

  const res = await fetch(`${EL_BASE_URL}/text-to-speech/${voiceId}`, {
    method: 'POST',
    headers: {
      'xi-api-key': apiKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      text,
      model_id: EL_MODEL_ID,
      voice_settings: {
        stability: opts.stability ?? 0.5,
        similarity_boost: opts.similarityBoost ?? 0.75,
      },
    }),
  });

  if (!res.ok) {
    throw new Error(`ElevenLabs TTS error: ${res.status} ${await res.text()}`);
  }

  const buffer = await res.arrayBuffer();
  fs.writeFileSync(outputPath, Buffer.from(buffer));

  let duration = 5;
  try {
    const info = await probeVideo(outputPath);
    duration = info.duration || 5;
  } catch {
    // non-fatal — use default
  }

  return { audioPath: outputPath, duration, provider: 'elevenlabs' };
}

// ─── Piper ────────────────────────────────────────────────────────────────────

export function listPiperVoices(): VoiceInfo[] {
  const modelsDir = getPiperModelsDir();
  if (!fs.existsSync(modelsDir)) return [];

  return fs
    .readdirSync(modelsDir)
    .filter((f) => f.endsWith('.onnx'))
    .map((f) => {
      const voiceId = f.replace(/\.onnx$/, '');
      return {
        voiceId,
        name: voiceId.replace(/_/g, ' '),
        provider: 'piper' as const,
      };
    });
}

/** Convert a WAV file to MP3 using ffmpeg. */
function convertWavToMp3(wavPath: string, mp3Path: string): Promise<void> {
  return new Promise((resolve, reject) => {
    ffmpeg(wavPath)
      .noVideo()
      .audioCodec('libmp3lame')
      .output(mp3Path)
      .on('end', () => resolve())
      .on('error', (err) => reject(err))
      .run();
  });
}

async function generateWithPiper(text: string, voiceModel: string): Promise<TTSResult> {
  const piperBin = getPiperBin();
  const modelsDir = getPiperModelsDir();

  // voiceModel may be a bare name (e.g. "en_US-amy-medium") or a full path
  const modelPath = voiceModel.includes(path.sep) || voiceModel.startsWith('/')
    ? voiceModel
    : path.join(modelsDir, `${voiceModel}.onnx`);

  if (!fs.existsSync(piperBin)) {
    throw new Error(
      `Piper binary not found at ${piperBin}. ` +
      'Place it at resources/bin/piper (packaged) or bin/piper (dev).'
    );
  }
  if (!fs.existsSync(modelPath)) {
    throw new Error(
      `Piper voice model not found at ${modelPath}. ` +
      `Download a .onnx model and place it in ${modelsDir}/`
    );
  }

  const base = `tts_${randomUUID()}`;
  const wavPath = path.join(appEnv.getTempDir(), `${base}.wav`);
  const mp3Path = path.join(appEnv.getTempDir(), `${base}.mp3`);

  await new Promise<void>((resolve, reject) => {
    const proc = spawn(piperBin, ['--model', modelPath, '--output_file', wavPath]);
    proc.stdin.write(text);
    proc.stdin.end();

    proc.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`Piper exited with code ${code}`));
    });
    proc.on('error', (err) =>
      reject(new Error(`Failed to start Piper: ${err.message}`))
    );
  });

  // Convert WAV → MP3
  await convertWavToMp3(wavPath, mp3Path);
  try { fs.unlinkSync(wavPath); } catch { /* ignore */ }

  let duration = 5;
  try {
    const info = await probeVideo(mp3Path);
    duration = info.duration || 5;
  } catch { /* non-fatal */ }

  return { audioPath: mp3Path, duration, provider: 'piper' };
}

// ─── Speed adjustment ────────────────────────────────────────────────────────

/** Apply atempo speed filter. Returns path to the output file. */
export function applySpeed(inputPath: string, outputPath: string, rate: number): Promise<void> {
  // Build a chain of atempo filters — each filter only handles 0.5–2.0
  let r = rate;
  const filters: string[] = [];
  while (r > 2.0) { filters.push('atempo=2.0'); r /= 2.0; }
  while (r < 0.5) { filters.push('atempo=0.5'); r *= 2.0; }
  if (Math.abs(r - 1.0) > 0.001) filters.push(`atempo=${r.toFixed(4)}`);

  const audioFilter = filters.join(',') || 'atempo=1.0';

  return new Promise((resolve, reject) => {
    ffmpeg(inputPath)
      .noVideo()
      .audioFilter(audioFilter)
      .audioCodec('libmp3lame')
      .output(outputPath)
      .on('end', () => resolve())
      .on('error', (err) => reject(err))
      .run();
  });
}

// ─── Main generate router ────────────────────────────────────────────────────

export async function generate(
  text: string,
  voice: string,
  opts: { stability?: number; similarityBoost?: number; rate?: number } = {}
): Promise<TTSResult> {
  const apiKey = process.env.ELEVENLABS_API_KEY;
  let result: TTSResult;

  if (apiKey && isElevenLabsVoiceId(voice)) {
    try {
      result = await generateWithElevenLabs(text, voice, opts);
    } catch (e: any) {
      console.warn(`ElevenLabs TTS failed, falling back to Piper: ${e.message}`);
      result = await generateWithPiper(text, voice);
    }
  } else {
    result = await generateWithPiper(text, voice);
  }

  // Apply speed if requested
  const rate = opts.rate ?? 1.0;
  if (Math.abs(rate - 1.0) > 0.01) {
    const speedPath = result.audioPath.replace(/\.mp3$/, '_speed.mp3');
    await applySpeed(result.audioPath, speedPath, rate);
    // Only return the speed-adjusted file; clean up original
    try { fs.unlinkSync(result.audioPath); } catch { /* ignore */ }
    const speedInfo = await probeVideo(speedPath).catch(() => ({ duration: result.duration } as any));
    result = { ...result, audioPath: speedPath, duration: speedInfo.duration || result.duration };
  }

  return result;
}
