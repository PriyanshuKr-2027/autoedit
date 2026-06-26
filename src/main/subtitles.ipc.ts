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
    try {
      const { clipPath, language } = params;
      if (!clipPath) {
        throw new Error('No clip path provided for transcription');
      }
      return await syncToWhisper(clipPath, language);
    } catch (err: any) {
      console.error('[subtitles:sync] error:', err);
      throw err;
    }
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
      let tempAssPath = '';
      try {
        const { videoPath, segments, style } = params;
        if (!videoPath || !segments || !style) {
          throw new Error('Missing parameters for subtitles:bake');
        }

        // Prompt for output path if not provided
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

        // Generate the ASS file content
        const assContent = exportASS(segments, style);
        
        // Write to temporary location
        const workDir = path.join(os.tmpdir(), 'clipai-subtitles');
        if (!fs.existsSync(workDir)) {
          fs.mkdirSync(workDir, { recursive: true });
        }
        tempAssPath = path.join(workDir, `subs_${Date.now()}.ass`);
        fs.writeFileSync(tempAssPath, assContent, 'utf8');

        // Burn subtitles using FFmpeg
        await burnCaptions(videoPath, tempAssPath, outputPath);

        return { success: true, outputPath };
      } catch (err: any) {
        console.error('[subtitles:bake] error:', err);
        return { success: false, error: err.message ?? String(err) };
      } finally {
        // Clean up temporary ASS file
        if (tempAssPath && fs.existsSync(tempAssPath)) {
          try {
            fs.unlinkSync(tempAssPath);
          } catch (e) {
            console.error('[subtitles:bake] Failed to delete temp ASS file:', e);
          }
        }
      }
    }
  );
}
