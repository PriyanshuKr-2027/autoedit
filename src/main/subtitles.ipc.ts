import { ipcMain, dialog } from 'electron';
import * as path from 'path';
import * as os from 'os';
import * as fs from 'fs';
import {
  parseSubtitleFile,
  exportSRT,
  exportVTT,
  exportASS,
  syncToWhisper,
  resyncSegment
} from './services/subtitleSync.service';
import { burnCaptions } from './services/ffmpeg.service';
import { SubtitleSegment, SubtitleStyle } from '../shared/types/subtitle';
import { enqueueAsync } from './services/exportQueue.service';

export function registerSubtitlesHandlers(): void {
  // --- subtitles:import ---
  ipcMain.handle('subtitles:import', async (_event, params: { filePath: string }) => {
    try {
      const { filePath } = params;
      if (!filePath) {
        throw new Error('No file path provided for import');
      }
      return parseSubtitleFile(filePath);
    } catch (err: any) {
      console.error('[subtitles:import] error:', err);
      throw err;
    }
  });

  // --- subtitles:sync ---
  ipcMain.handle('subtitles:sync', async (_event, params: { clipPath: string; language?: string }) => {
    const { clipPath, language } = params;
    if (!clipPath) throw new Error('No clip path provided for transcription');

    const jobId = `subtitles-sync-${Date.now()}`;

    // Return jobId IMMEDIATELY — Whisper transcription runs in background queue
    return enqueueAsync({
      jobId,
      type: 'transcribe',
      payload: params,
      handler: async (_job, broadcast) => {
        broadcast('job:progress', { jobId, stage: 'Transcribing...', percent: 10 });
        const result = await syncToWhisper(clipPath, language);
        broadcast('job:progress', { jobId, stage: 'Done', percent: 100 });
        return result;
      },
    });
  });

  // --- subtitles:export ---
  ipcMain.handle(
    'subtitles:export',
    async (
      _event,
      params: { segments: SubtitleSegment[]; format: 'srt' | 'vtt' | 'ass'; style?: SubtitleStyle }
    ) => {
      try {
        const { segments, format, style } = params;
        if (!segments) {
          throw new Error('No segments provided for export');
        }

        switch (format) {
          case 'srt':
            return exportSRT(segments);
          case 'vtt':
            return exportVTT(segments);
          case 'ass':
            if (!style) {
              throw new Error('Style must be provided when exporting to ASS format');
            }
            return exportASS(segments, style);
          default:
            throw new Error(`Unsupported export format: ${format}`);
        }
      } catch (err: any) {
        console.error('[subtitles:export] error:', err);
        throw err;
      }
    }
  );

  // --- subtitles:resync ---
  ipcMain.handle('subtitles:resync', async (_event, params: { segment: SubtitleSegment; videoPath: string }) => {
    try {
      const { segment, videoPath } = params;
      return await resyncSegment(segment, videoPath);
    } catch (err: any) {
      console.error('[subtitles:resync] error:', err);
      throw err;
    }
  });

  // --- subtitles:bake ---
  ipcMain.handle(
    'subtitles:bake',
    async (
      _event,
      params: { videoPath: string; outputPath?: string; segments: SubtitleSegment[]; style: SubtitleStyle }
    ) => {
      const { videoPath, segments, style } = params;
      if (!videoPath || !segments || !style) {
        throw new Error('Missing parameters for subtitles:bake');
      }

      // Dialog must run synchronously on main thread before firing the job
      let outputPath = params.outputPath;
      if (!outputPath) {
        const { filePath, canceled } = await dialog.showSaveDialog({
          title: 'Save Video with Subtitles',
          defaultPath: path.join(
            path.dirname(videoPath),
            `${path.basename(videoPath, path.extname(videoPath))}_subtitled.mp4`
          ),
          filters: [{ name: 'MP4 Video', extensions: ['mp4'] }],
        });
        if (canceled || !filePath) {
          return { success: false, error: 'Cancelled by user' };
        }
        outputPath = filePath;
      }

      const resolvedOutput = outputPath;
      const jobId = `subtitles-bake-${Date.now()}`;

      // Return jobId IMMEDIATELY — FFmpeg subtitle burn runs in background queue
      return enqueueAsync({
        jobId,
        type: 'export',
        payload: { videoPath, outputPath: resolvedOutput, segments, style },
        handler: async (_job, broadcast) => {
          broadcast('job:progress', { jobId, stage: 'Preparing subtitles...', percent: 10 });

          const assContent = exportASS(segments, style);
          const workDir = path.join(os.tmpdir(), 'clipai-subtitles');
          if (!fs.existsSync(workDir)) fs.mkdirSync(workDir, { recursive: true });
          const tempAssPath = path.join(workDir, `subs_${Date.now()}.ass`);
          fs.writeFileSync(tempAssPath, assContent, 'utf8');

          broadcast('job:progress', { jobId, stage: 'Burning subtitles...', percent: 30 });
          try {
            await burnCaptions(videoPath, tempAssPath, resolvedOutput);
          } finally {
            try { fs.unlinkSync(tempAssPath); } catch { /* ignore */ }
          }

          broadcast('job:progress', { jobId, stage: 'Done', percent: 100 });
          return { success: true, outputPath: resolvedOutput };
        },
      });
    }
  );
}
