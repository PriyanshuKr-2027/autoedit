import { ipcMain, dialog } from 'electron';
import ffmpeg from 'fluent-ffmpeg';
import {
  probeVideo,
  trimClip,
  extractAudio,
  burnCaptions,
  extractKeyframes,
  generateWaveformData,
  extractThumbnails,
  mergeClips,
  getAtempoFilter
} from './services/ffmpeg.service';
import { enqueueAsync } from './services/exportQueue.service';

export function registerFFmpegHandlers() {
  // ffmpeg:probe
  ipcMain.handle('ffmpeg:probe', async (_e, filePath: string) => {
    return probeVideo(filePath);
  });

  // ffmpeg:trim
  ipcMain.handle('ffmpeg:trim', async (_e, { input, output, startSec, durationSec }) => {
    await trimClip(input, output, startSec, durationSec);
    return { success: true };
  });

  // ffmpeg:extractAudio
  ipcMain.handle('ffmpeg:extractAudio', async (_e, { videoPath, outputPath }) => {
    await extractAudio(videoPath, outputPath);
    return { success: true };
  });

  // ffmpeg:burnCaptions
  ipcMain.handle('ffmpeg:burnCaptions', async (_e, { videoPath, assPath, outputPath }) => {
    await burnCaptions(videoPath, assPath, outputPath);
    return { success: true };
  });

  // ffmpeg:waveform
  ipcMain.handle('ffmpeg:waveform', async (_e, filePath: string) => {
    return generateWaveformData(filePath);
  });

  // ffmpeg:merge
  ipcMain.handle('ffmpeg:merge', async (_e, { inputPaths, outputPath }) => {
    await mergeClips(inputPaths, outputPath);
    return { success: true };
  });

  // ffmpeg:speed (long-running, enqueued)
  ipcMain.handle('ffmpeg:speed', async (event, { input, output, speed }) => {
    const jobId = `speed-${Math.random().toString(36).substring(2, 9)}`;
    return enqueueAsync({
      jobId,
      type: 'autoedit',
      payload: { input, output, speed },
      handler: async (job, broadcast) => {
        return new Promise<void>((resolve, reject) => {
          const videoFilter = `setpts=${(1 / speed).toFixed(4)}*PTS`;
          const audioFilter = getAtempoFilter(speed);

          let ff = ffmpeg(input)
            .videoCodec('libx264')
            .audioCodec('aac')
            .videoFilter(videoFilter)
            .outputOptions('-preset superfast');

          if (audioFilter) {
            ff = ff.audioFilter(audioFilter);
          }

          ff.output(output)
            .on('progress', (progress) => {
              if (progress.percent) {
                broadcast('job:progress', { jobId, percent: Math.round(progress.percent) });
              }
            })
            .on('end', () => resolve())
            .on('error', (err) => reject(err))
            .run();
        });
      }
    });
  });

  // ffmpeg:extractKeyframes (long-running, enqueued)
  ipcMain.handle('ffmpeg:extractKeyframes', async (event, { videoPath, outputDir }) => {
    const jobId = `keyframes-${Math.random().toString(36).substring(2, 9)}`;
    return enqueueAsync({
      jobId,
      type: 'autoedit',
      payload: { videoPath, outputDir },
      handler: async (job, broadcast) => {
        return extractKeyframes(videoPath, outputDir, (pct) => {
          broadcast('job:progress', { jobId, percent: pct });
        });
      }
    });
  });

  // ffmpeg:thumbnails (long-running, enqueued)
  ipcMain.handle('ffmpeg:thumbnails', async (event, { filePath, frameNumbers, outputDir }) => {
    const jobId = `thumbnails-${Math.random().toString(36).substring(2, 9)}`;
    return enqueueAsync({
      jobId,
      type: 'autoedit',
      payload: { filePath, frameNumbers, outputDir },
      handler: async (job, broadcast) => {
        return extractThumbnails(filePath, frameNumbers, outputDir, (pct) => {
          broadcast('job:progress', { jobId, percent: pct });
        });
      }
    });
  });

  // Keep dialog save/open handlers from initial registration
  ipcMain.handle('dialog:save', async (_e, opts: any) => {
    return dialog.showSaveDialog(opts);
  });

  ipcMain.handle('dialog:open', async (_e, opts: any) => {
    return dialog.showOpenDialog(opts);
  });
}
