import { ipcMain, BrowserWindow } from 'electron';
import * as modelsService from './services/models.service';
import * as crypto from 'crypto';

export function registerModelsHandlers() {
  // List all models with their download status
  ipcMain.handle('models:list', async () => {
    return modelsService.listModels();
  });

  // Download a model — streams progress events to renderer
  ipcMain.handle('models:download', async (event, modelId: string) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    const jobId = `model-dl-${modelId}-${crypto.randomUUID().slice(0, 8)}`;

    // Send initial queued event
    event.sender.send('job:queued', { jobId, type: 'model-download' });
    event.sender.send('job:started', { jobId });

    try {
      const result = await modelsService.downloadModel(modelId, (progress) => {
        event.sender.send('job:progress', {
          jobId,
          stage: `Downloading ${progress.downloadedMB} / ${progress.totalMB} MB`,
          percent: progress.percent,
          modelId: progress.modelId,
        });
        // Also send dedicated event for ModelManager component
        event.sender.send('model:downloadProgress', {
          modelId: progress.modelId,
          percent: progress.percent,
          downloadedMB: progress.downloadedMB,
          totalMB: progress.totalMB,
          jobId,
        });
      });
      event.sender.send('job:completed', { jobId, result });
      return { success: true, jobId };
    } catch (err: any) {
      event.sender.send('job:failed', { jobId, error: err.message });
      return { success: false, error: err.message, jobId };
    }
  });

  // Delete a downloaded model file
  ipcMain.handle('models:delete', async (_e, modelId: string) => {
    await modelsService.deleteModel(modelId);
    return { success: true };
  });
}
