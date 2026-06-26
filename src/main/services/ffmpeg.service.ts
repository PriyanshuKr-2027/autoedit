import ffmpeg from 'fluent-ffmpeg';
import ffmpegPath from 'ffmpeg-static';
import ffprobePath from 'ffprobe-static';
import * as path from 'path';
import * as fs from 'fs';
import { spawn } from 'child_process';
import { appEnv } from './appEnv.service';

ffmpeg.setFfmpegPath(ffmpegPath as string);

ffmpeg.setFfprobePath(ffprobePath.path);

export function getAtempoFilter(speed: number): string {
  let tempSpeed = speed;
  const filters = [];
  while (tempSpeed > 2.0) {
    filters.push('atempo=2.0');
    tempSpeed /= 2.0;
  }
  while (tempSpeed < 0.5) {
    filters.push('atempo=0.5');
    tempSpeed /= 0.5;
  }
  if (tempSpeed !== 1.0) {
    filters.push(`atempo=${tempSpeed.toFixed(4)}`);
  }
  return filters.join(',');
}

export function formatAssPath(filePath: string): string {
  let formatted = filePath.replace(/\\/g, '/');
  formatted = formatted.replace(':', '\\:');
  formatted = formatted.replace(/'/g, "'\\''");
  return `'${formatted}'`;
}

export function extractKeyframes(videoPath: string, outputDir: string, onProgress?: (pct: number) => void): Promise<string[]> {
  return new Promise((resolve, reject) => {
    // Output pattern: e.g., keyframe_0001.jpg
    const outputPattern = path.join(outputDir, 'keyframe_%04d.jpg');
    
    ffmpeg(videoPath)
      .videoFilters('select=gt(scene\\,0.3),scale=320:-1')
      .outputOptions('-vsync vfr')
      .output(outputPattern)
      .on('progress', (progress) => {
        if (onProgress && progress.percent) {
          onProgress(Math.round(progress.percent));
        }
      })
      .on('end', async () => {
        try {
          const files = await fs.promises.readdir(outputDir);
          const keyframes = files
            .filter(f => f.startsWith('keyframe_') && f.endsWith('.jpg'))
            .map(f => path.join(outputDir, f))
            .sort();
          resolve(keyframes);
        } catch (err) {
          reject(err);
        }
      })
      .on('error', (err) => reject(err))
      .run();
  });
}

export function burnCaptions(videoPath: string, assPath: string, outputPath: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const formattedAss = formatAssPath(assPath);
    ffmpeg(videoPath)
      .videoCodec('libx264')
      .audioCodec('aac')
      .videoFilters(`ass=${formattedAss}`)
      .outputOptions('-preset superfast')
      .output(outputPath)
      .on('end', () => resolve())
      .on('error', (err) => reject(err))
      .run();
  });
}

export function extractAudio(videoPath: string, outputPath: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const isWav = outputPath.toLowerCase().endsWith('.wav');
    const ff = ffmpeg(videoPath).noVideo();
    if (isWav) {
      ff.audioCodec('pcm_s16le');
    } else {
      ff.audioCodec('aac');
    }
    ff.output(outputPath)
      .on('end', () => resolve())
      .on('error', (err) => reject(err))
      .run();
  });
}

export function trimClip(input: string, output: string, startSec: number, durationSec: number): Promise<void> {
  return new Promise((resolve, reject) => {
    ffmpeg(input)
      .setStartTime(startSec)
      .setDuration(durationSec)
      .videoCodec('libx264')
      .audioCodec('aac')
      .outputOptions('-preset superfast')
      .output(output)
      .on('end', () => resolve())
      .on('error', (err) => reject(err))
      .run();
  });
}

export interface VideoProbeResult {
  duration: number;
  fps: number;
  width: number;
  height: number;
  hasAudio: boolean;
  codec: string;
}

export function probeVideo(filePath: string): Promise<VideoProbeResult> {
  return new Promise((resolve, reject) => {
    ffmpeg.ffprobe(filePath, (err, metadata) => {
      if (err) return reject(err);
      const format: any = metadata.format || {};
      const streams: any[] = metadata.streams || [];
      const videoStream: any = streams.find(s => s.codec_type === 'video') || {};
      const audioStream: any = streams.find(s => s.codec_type === 'audio');

      let fps = 30;
      if (videoStream && videoStream.r_frame_rate) {
        const parts = videoStream.r_frame_rate.split('/');
        if (parts.length === 2 && +parts[1] !== 0) {
          fps = +parts[0] / +parts[1];
        }
      }

      resolve({
        duration: parseFloat(String(format.duration || '0')),
        fps,
        width: parseInt(String(videoStream.width || '0'), 10),
        height: parseInt(String(videoStream.height || '0'), 10),
        hasAudio: !!audioStream,
        codec: videoStream.codec_name || '',
      });
    });
  });
}

export function generateWaveformData(filePath: string): Promise<number[]> {
  return new Promise((resolve, reject) => {
    const proc = spawn(ffmpegPath as string, [
      '-i', filePath,
      '-ac', '1',
      '-ar', '8000',
      '-f', 'f32le',
      '-vn',
      'pipe:1'
    ]);

    const chunks: Buffer[] = [];
    proc.stdout.on('data', (chunk) => chunks.push(chunk));

    proc.on('close', (code) => {
      if (code === 0 && chunks.length > 0) {
        try {
          const buffer = Buffer.concat(chunks);
          const numSamples = Math.floor(buffer.length / 4);
          const samples = new Array<number>(numSamples);
          for (let i = 0; i < numSamples; i++) {
            samples[i] = buffer.readFloatLE(i * 4);
          }
          resolve(samples);
        } catch (e) {
          reject(e);
        }
      } else {
        reject(new Error(`Waveform extraction failed with code ${code}`));
      }
    });

    proc.on('error', (err) => reject(err));
  });
}

export function extractThumbnails(filePath: string, frameNumbers: number[], outputDir: string, onProgress?: (pct: number) => void): Promise<string[]> {
  return new Promise(async (resolve, reject) => {
    const outputPaths: string[] = [];
    try {
      for (let i = 0; i < frameNumbers.length; i++) {
        const frameNum = frameNumbers[i];
        const outputPath = path.join(outputDir, `thumb_frame_${frameNum}.jpg`);
        await new Promise<void>((resolveFrame, rejectFrame) => {
          ffmpeg(filePath)
            .videoFilters(`select=eq(n\\,${frameNum})`)
            .frames(1)
            .output(outputPath)
            .on('end', () => {
              outputPaths.push(outputPath);
              if (onProgress) {
                onProgress(Math.round(((i + 1) / frameNumbers.length) * 100));
              }
              resolveFrame();
            })
            .on('error', (err) => rejectFrame(err))
            .run();
        });
      }
      resolve(outputPaths);
    } catch (err) {
      reject(err);
    }
  });
}

export function mergeClips(inputPaths: string[], outputPath: string, onProgress?: (pct: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    if (inputPaths.length === 0) {
      return reject(new Error('No input paths provided for merge.'));
    }

    const tempFileListPath = path.join(appEnv.getTempDir(), `concat_list_${Date.now()}_${Math.random().toString(36).substring(2, 9)}.txt`);

    const fileContent = inputPaths
      .map(p => `file '${p.replace(/\\/g, '/').replace(/'/g, "'\\''")}'`)
      .join('\n');

    fs.writeFile(tempFileListPath, fileContent, 'utf8', (err) => {
      if (err) return reject(err);

      ffmpeg()
        .input(tempFileListPath)
        .inputOptions(['-f concat', '-safe 0'])
        .outputOptions('-c copy')
        .output(outputPath)
        .on('progress', (progress) => {
          if (onProgress && progress.percent) {
            onProgress(Math.round(progress.percent));
          }
        })
        .on('end', () => {
          fs.unlink(tempFileListPath, () => {});
          resolve();
        })
        .on('error', (err) => {
          fs.unlink(tempFileListPath, () => {});
          reject(err);
        })
        .run();
    });
  });
}
