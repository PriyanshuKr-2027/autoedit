import { ipcMain } from 'electron';
import { spawn } from 'child_process';
import ffmpegStatic from 'ffmpeg-static';
import * as fs from 'fs';
import * as fsPromises from 'fs/promises';
import * as path from 'path';
import * as crypto from 'crypto';
import * as os from 'os';
import { appEnv } from './services/appEnv.service';

const ffmpegPath = (ffmpegStatic as string || 'ffmpeg').replace('app.asar', 'app.asar.unpacked');

export function registerMediaIpcHandlers() {
  ipcMain.handle('media:generateWaveform', async (_e, filePath: string) => {
    const fileHash = crypto.createHash('md5').update(filePath).digest('hex');
    const cachePath = path.join(appEnv.getTempDir(), `waveform_${fileHash}.json`);

    if (fs.existsSync(cachePath)) {
      try {
        const cached = JSON.parse(fs.readFileSync(cachePath, 'utf-8'));
        return cached;
      } catch (err) {
        console.warn(`[media:generateWaveform] Failed to read cache: ${err}`);
      }
    }

    return new Promise((resolve) => {
      const ffmpeg = spawn(ffmpegPath, [
        '-i', filePath,
        '-ac', '1',
        '-ar', '8000',
        '-f', 'f32le',
        '-vn',
        'pipe:1'
      ]);

      const chunks: Buffer[] = [];
      ffmpeg.stdout.on('data', (chunk) => chunks.push(chunk));

      ffmpeg.on('close', (code) => {
        if (code === 0 && chunks.length > 0) {
          try {
            const floatBuffer = Buffer.concat(chunks);
            const floatArray = new Float32Array(
              floatBuffer.buffer,
              floatBuffer.byteOffset,
              floatBuffer.length / 4
            );

            const downsampled: number[] = [];
            const bucketSize = Math.max(1, Math.floor(floatArray.length / 500));
            
            for (let i = 0; i < 500; i++) {
              let maxVal = 0;
              const start = i * bucketSize;
              const end = Math.min(floatArray.length, start + bucketSize);
              for (let j = start; j < end; j++) {
                const absVal = Math.abs(floatArray[j]);
                if (absVal > maxVal) maxVal = absVal;
              }
              downsampled.push(maxVal);
            }

            const peak = Math.max(...downsampled);
            const normalized = peak > 0 ? downsampled.map((v) => v / peak) : downsampled;

            try {
              fs.writeFileSync(cachePath, JSON.stringify(normalized), 'utf-8');
            } catch (writeErr) {
              console.warn(`[media:generateWaveform] Failed to write cache: ${writeErr}`);
            }

            resolve(normalized);
          } catch (e) {
            console.error('Failed to parse waveform float array:', e);
            resolve([]);
          }
        } else {
          console.warn(`[media:generateWaveform] FFmpeg exited with code ${code}, no waveform data`);
          resolve([]);
        }
      });

      ffmpeg.on('error', (err) => {
        console.error('[media:generateWaveform] FFmpeg spawn error:', err.message);
        resolve([]);
      });
    });
  });

  ipcMain.handle('media:generateThumbnails', async (_e, { filePath, frameNumbers }: { filePath: string; frameNumbers: number[] }) => {
    if (!frameNumbers || frameNumbers.length === 0) return [];

    const fileHash = crypto.createHash('md5').update(filePath).digest('hex');
    const results = new Array<string>(frameNumbers.length);
    const uncachedFrameNumbers: number[] = [];
    const uncachedIndices: number[] = [];

    // Check disk cache first
    for (let i = 0; i < frameNumbers.length; i++) {
      const f = frameNumbers[i];
      const cachePath = path.join(appEnv.getTempDir(), `thumb_${fileHash}_${f}.png`);
      if (fs.existsSync(cachePath)) {
        try {
          const buf = fs.readFileSync(cachePath);
          results[i] = `data:image/png;base64,${buf.toString('base64')}`;
          continue;
        } catch {}
      }
      uncachedFrameNumbers.push(f);
      uncachedIndices.push(i);
    }

    if (uncachedFrameNumbers.length === 0) {
      return results;
    }

    // Batch generate for all uncached frames in a single FFmpeg process
    const tempDir = path.join(appEnv.getTempDir(), `thumbs_${fileHash}_${Date.now()}`);
    if (!fs.existsSync(tempDir)) {
      fs.mkdirSync(tempDir, { recursive: true });
    }

    const selectExpr = uncachedFrameNumbers.map(f => `eq(n\\,${f})`).join('+');
    const outputPathPattern = path.join(tempDir, 'img_%03d.png');

    await new Promise<void>((resolve) => {
      const ffmpeg = spawn(ffmpegPath, [
        '-i', filePath,
        '-vf', `select='${selectExpr}',scale=160:-1`,
        '-vsync', 'vfr',
        outputPathPattern
      ]);

      ffmpeg.on('close', (code) => {
        if (code !== 0) {
          console.warn(`[media:generateThumbnails] FFmpeg batch select failed with exit code ${code}`);
        }
        resolve();
      });

      ffmpeg.on('error', (err) => {
        console.error('[media:generateThumbnails] FFmpeg batch spawn error:', err.message);
        resolve();
      });
    });

    // Read generated files, store in cache and map back to results
    for (let i = 0; i < uncachedFrameNumbers.length; i++) {
      const f = uncachedFrameNumbers[i];
      const numStr = String(i + 1).padStart(3, '0');
      const imgPath = path.join(tempDir, `img_${numStr}.png`);
      const originalIndex = uncachedIndices[i];

      if (fs.existsSync(imgPath)) {
        try {
          const buf = fs.readFileSync(imgPath);
          results[originalIndex] = `data:image/png;base64,${buf.toString('base64')}`;
          
          // Write to cache
          const cachePath = path.join(appEnv.getTempDir(), `thumb_${fileHash}_${f}.png`);
          fs.writeFileSync(cachePath, buf);
        } catch (err: any) {
          console.warn(`[media:generateThumbnails] Failed to read/cache frame ${f}: ${err.message}`);
          results[originalIndex] = '';
        }
      } else {
        results[originalIndex] = '';
      }
    }

    // Cleanup temp directory
    try {
      await fsPromises.rm(tempDir, { recursive: true, force: true });
    } catch (cleanupErr: any) {
      console.warn('[media:generateThumbnails] Temp directory cleanup failed:', cleanupErr.message);
    }

    return results;
  });
}

export const registerMediaHandlers = registerMediaIpcHandlers;

