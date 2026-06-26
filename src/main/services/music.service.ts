import { runPython } from './pythonBridge.service';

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
  const result = await runPython({
    script: 'librosa_beats.py',
    args: [audioPath]
  }) as { bpm: number; beats: number[] };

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
  const result = await runPython({
    script: 'demucs_separate.py',
    args: [audioPath, outputDir],
    timeoutMs: 300000,
    onProgress: (data: string) => {
      if (onProgress) {
        const pct = parseInt(data, 10);
        if (!isNaN(pct)) {
          onProgress(pct);
        }
      }
    }
  }) as { vocalsPath: string; instrumentalPath: string };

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
  // audio_duck.py <speechAudioPath> <musicAudioPath> <outputPath>
  await runPython({
    script: 'audio_duck.py',
    args: [speechPath, musicPath, outputPath]
  });
}
