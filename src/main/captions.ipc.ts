import { ipcMain, dialog } from 'electron';
import path from 'node:path';
import os from 'node:os';
import { renderCaptions, exportAssFile, CaptionStyleName, CaptionSegment } from './services/captionRenderer.service';

export function registerCaptionsHandlers(): void {

  /**
   * captions:burn
   * Burn captions onto a video file using ASS subtitles.
   *
   * Payload: { videoPath, outputPath?, segments, style }
   * Returns: { success: true, outputPath } | { success: false, error: string }
   */
  ipcMain.handle('captions:burn', async (_event, payload: {
    videoPath: string;
    outputPath?: string;
    segments: CaptionSegment[];
    style: CaptionStyleName;
  }) => {
    try {
      const { videoPath, segments, style } = payload;

      // Prompt for output path if not provided
      let outputPath = payload.outputPath;
      if (!outputPath) {
        const { filePath, canceled } = await dialog.showSaveDialog({
          title: 'Save Captioned Video',
          defaultPath: path.join(
            path.dirname(videoPath),
            `${path.basename(videoPath, path.extname(videoPath))}_captioned.mp4`
          ),
          filters: [{ name: 'MP4 Video', extensions: ['mp4'] }],
        });
        if (canceled || !filePath) {
          return { success: false, error: 'Cancelled by user' };
        }
        outputPath = filePath;
      }

      const result = await renderCaptions({
        videoPath,
        outputPath,
        segments,
        style,
        workDir: path.join(os.tmpdir(), 'clipai-captions'),
      });

      return { success: true, outputPath: result };
    } catch (err: any) {
      console.error('[captions:burn] error:', err);
      return { success: false, error: err.message ?? String(err) };
    }
  });

  /**
   * captions:exportAss
   * Write ASS subtitle file to disk (for external editor or preview).
   *
   * Payload: { segments, style, outputDir? }
   * Returns: { success: true, assPath } | { success: false, error: string }
   */
  ipcMain.handle('captions:exportAss', async (_event, payload: {
    segments: CaptionSegment[];
    style: CaptionStyleName;
    outputDir?: string;
  }) => {
    try {
      const outputDir = payload.outputDir ?? path.join(os.tmpdir(), 'clipai-captions');
      const assPath = await exportAssFile(payload.segments, payload.style, outputDir);
      return { success: true, assPath };
    } catch (err: any) {
      console.error('[captions:exportAss] error:', err);
      return { success: false, error: err.message ?? String(err) };
    }
  });

  /**
   * captions:saveAssDialog
   * Show a save dialog and export ASS to the chosen location.
   *
   * Payload: { segments, style }
   * Returns: { success: true, assPath } | { success: false, error: string }
   */
  ipcMain.handle('captions:saveAssDialog', async (_event, payload: {
    segments: CaptionSegment[];
    style: CaptionStyleName;
  }) => {
    try {
      const { filePath, canceled } = await dialog.showSaveDialog({
        title: 'Export Subtitles',
        defaultPath: `captions_${payload.style}.ass`,
        filters: [{ name: 'ASS Subtitles', extensions: ['ass'] }],
      });
      if (canceled || !filePath) {
        return { success: false, error: 'Cancelled by user' };
      }

      const dir = path.dirname(filePath);
      // Export directly to the chosen path by writing manually
      const assPath = await exportAssFile(payload.segments, payload.style, dir);
      // exportAssFile uses a timestamp name, so we need to rename
      const fs = await import('node:fs/promises');
      await fs.rename(assPath, filePath);

      return { success: true, assPath: filePath };
    } catch (err: any) {
      console.error('[captions:saveAssDialog] error:', err);
      return { success: false, error: err.message ?? String(err) };
    }
  });
}
