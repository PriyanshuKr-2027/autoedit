import { ipcMain } from 'electron';
import { spawn } from 'child_process';
import ffmpegStatic from 'ffmpeg-static';

const ffmpegPath = (ffmpegStatic as string || 'ffmpeg').replace('app.asar', 'app.asar.unpacked');

export function registerMediaIpcHandlers() {
  ipcMain.handle('media:generateWaveform', async (_e, filePath: string) => {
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
            resolve(normalized);
          } catch (e) {
            console.error('Failed to parse waveform float array:', e);
            resolve([]); // Return empty — renderer will hide waveform
          }
        } else {
          console.warn(`[media:generateWaveform] FFmpeg exited with code ${code}, no waveform data`);
          resolve([]); // Return empty — renderer will hide waveform
        }
      });

      ffmpeg.on('error', (err) => {
        console.error('[media:generateWaveform] FFmpeg spawn error:', err.message);
        resolve([]); // Return empty — renderer will hide waveform
      });
    });
  });

  ipcMain.handle('media:generateThumbnails', async (_e, { filePath, frameNumbers }: { filePath: string; frameNumbers: number[] }) => {
    const limit = 4;
    
    const extractFrame = async (frameNumber: number): Promise<string> => {
      return new Promise((resolve) => {
        const ffmpeg = spawn(ffmpegPath, [
          '-i', filePath,
          '-vf', `select=eq(n\\,${frameNumber})`,
          '-frames:v', '1',
          '-f', 'image2pipe',
          '-vcodec', 'png',
          'pipe:1'
        ]);

        const chunks: Buffer[] = [];
        ffmpeg.stdout.on('data', (chunk) => chunks.push(chunk));

        ffmpeg.on('close', (code) => {
          if (code === 0 && chunks.length > 0) {
            const base64 = Buffer.concat(chunks).toString('base64');
            resolve(`data:image/png;base64,${base64}`);
          } else {
            console.warn(`[media:generateThumbnails] FFmpeg failed for frame ${frameNumber}`);
            resolve(''); // Return empty string — renderer shows placeholder icon
          }
        });

        ffmpeg.on('error', (err) => {
          console.error('[media:generateThumbnails] FFmpeg error:', err.message);
          resolve(''); // Return empty string — renderer shows placeholder icon
        });
      });
    };

    // Concurrency limited worker pool
    const results = new Array<string>(frameNumbers.length);
    let currentIndex = 0;

    const worker = async () => {
      while (currentIndex < frameNumbers.length) {
        const index = currentIndex++;
        const frameNum = frameNumbers[index];
        results[index] = await extractFrame(frameNum);
      }
    };

    const workers = Array.from({ length: Math.min(limit, frameNumbers.length) }, worker);
    await Promise.all(workers);
    return results;
  });
}

export const registerMediaHandlers = registerMediaIpcHandlers;

