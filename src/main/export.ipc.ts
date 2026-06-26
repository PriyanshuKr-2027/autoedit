import { ipcMain, dialog, BrowserWindow } from 'electron';
import { exportTimeline, cancelExport, ExportSettings } from './exporter.service';
import { loadProject, MediaManifest } from './projectStore.service';
import { Timeline } from '../shared/types/timeline';
import { getQueueSize } from './services/exportQueue.service';

export function registerExportIpcHandlers() {
  // ── queue:size ───────────────────────────────────────────────────────────
  ipcMain.handle('queue:size', () => {
    return getQueueSize();
  });

  // ── export:start ────────────────────────────────────────────────────────
  ipcMain.handle(
    'export:start',
    async (
      event,
      params: {
        timeline: Timeline;
        manifest: MediaManifest;
        projectDir: string;
        outputPath: string;
        settings: ExportSettings;
        transitions?: any[];
      }
    ) => {
      const win = BrowserWindow.fromWebContents(event.sender);
      if (!win) throw new Error('No BrowserWindow found for this sender.');

      const webContentsId = event.sender.id;

      await exportTimeline(
        {
          ...params,
          onProgress: (pct: number, stage: string) => {
            // Stream progress back to the renderer
            if (!event.sender.isDestroyed()) {
              event.sender.send('export:progress', { pct, stage });
            }
          },
        },
        webContentsId
      );

      return { success: true, outputPath: params.outputPath };
    }
  );

  // ── export:cancel ────────────────────────────────────────────────────────
  ipcMain.handle('export:cancel', (event) => {
    cancelExport(event.sender.id);
  });

  // ── export:showSaveDialog ────────────────────────────────────────────────
  ipcMain.handle('export:showSaveDialog', async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    const result = await dialog.showSaveDialog(win ?? undefined!, {
      title: 'Export Video',
      defaultPath: 'export.mp4',
      buttonLabel: 'Export',
      filters: [
        { name: 'MP4 Video', extensions: ['mp4'] },
        { name: 'All Files',  extensions: ['*']   },
      ],
    });
    if (result.canceled || !result.filePath) return null;
    return result.filePath;
  });
}

export const registerExportHandlers = registerExportIpcHandlers;

