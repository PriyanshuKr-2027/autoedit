import { callPython } from './pythonBridge.service';

export interface BeatDetectionResult {
  bpm: number;
  beatTimestamps: number[];
}

export interface VocalSeparationResult {
  vocals: string;
  instrumental: string;
}

/**
 * Detects beats in an audio file using Librosa.
 */
export async function detectBeats(audioPath: string): Promise<BeatDetectionResult> {
  const result = await callPython<{ bpm: number; beats: number[] }>('/detect-beats', {
    audioPath
  });

  return {
    bpm: result.bpm,
    beatTimestamps: result.beats || []
  };
}

/**
 * Separates vocals and instrumentals from a mixed audio file using Demucs.
 */
export async function separateVocals(
  audioPath: string,
  outputDir: string,
  onProgress?: (pct: number) => void
): Promise<VocalSeparationResult> {
  // Over HTTP, progress is not streamed in real-time, but we call the route directly.
  if (onProgress) {
    onProgress(0);
  }
  
  const result = await callPython<{ vocalsPath: string; instrumentalPath: string }>('/separate-vocals', {
    audioPath,
    outputDir
  }, 300000);

  if (onProgress) {
    onProgress(100);
  }

  return {
    vocals: result.vocalsPath,
    instrumental: result.instrumentalPath
  };
}

/**
 * Automatically duck music volume during speech segments.
 */
export async function duckAudio(
  musicPath: string,
  speechPath: string,
  outputPath: string
): Promise<void> {
  await callPython('/audio-duck', {
    speechPath,
    musicPath,
    outputPath
  });
}
