import { ipcMain } from 'electron';
import ffmpeg from 'fluent-ffmpeg';
import ffmpegPath from 'ffmpeg-static';
import ffprobePath from 'ffprobe-static';

ffmpeg.setFfmpegPath(ffmpegPath as string);
ffmpeg.setFfprobePath(ffprobePath.path);

export function registerCutHandlers() {
  ipcMain.handle('cut:extractSegment', async (_e, { inputPath, outputPath, startFrame, endFrame, fps }) => {
    const startSec = startFrame / fps;
    const durationSec = (endFrame - startFrame) / fps;

    try {
      // 1. Try fast copy first
      await new Promise<void>((resolve, reject) => {
        ffmpeg(inputPath)
          .setStartTime(startSec)
          .setDuration(durationSec)
          .outputOptions('-c copy')
          .output(outputPath)
          .on('end', () => resolve())
          .on('error', (err) => reject(err))
          .run();
      });
      return { success: true, outputPath };
    } catch (copyErr) {
      console.warn(`Fast copy failed for segment extraction, falling back to re-encoding:`, copyErr);
      // 2. Fallback to re-encoding for frame-accurate cuts
      try {
        await new Promise<void>((resolve, reject) => {
          ffmpeg(inputPath)
            .setStartTime(startSec)
            .setDuration(durationSec)
            .videoCodec('libx264')
            .audioCodec('aac')
            .outputOptions('-preset superfast', '-crf 18')
            .output(outputPath)
            .on('end', () => resolve())
            .on('error', (err) => reject(err))
            .run();
        });
        return { success: true, outputPath };
      } catch (encodeErr) {
        console.error(`Re-encoding failed for segment extraction:`, encodeErr);
        throw encodeErr;
      }
    }
  });
}
