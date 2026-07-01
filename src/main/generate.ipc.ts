import { ipcMain, BrowserWindow } from 'electron';
import { enqueueAsync } from './services/exportQueue.service';
import { generateAsset, GenerateAssetParams } from './services/assetGenerator.service';

export function registerGenerateHandlers() {
  ipcMain.handle('generate:asset', async (event, params: GenerateAssetParams) => {
    const jobId = `generate-${Math.random().toString(36).substring(2, 9)}`;

    return enqueueAsync({
      jobId,
      type: 'broll',
      payload: params,
      handler: async (job, broadcast) => {
        broadcast('job:progress', { jobId, stage: 'Generating asset...', percent: 10 });
        const result = await generateAsset(params);
        broadcast('job:progress', { jobId, stage: 'Done', percent: 100 });
        return result;
      }
    });
  });

  ipcMain.handle('generate:brollVideo', async (event, params: Omit<GenerateAssetParams, 'type'>) => {
    const jobId = `generate-broll-${Math.random().toString(36).substring(2, 9)}`;

    return enqueueAsync({
      jobId,
      type: 'broll',
      payload: params,
      handler: async (job, broadcast) => {
        broadcast('job:progress', { jobId, stage: 'Generating B-roll video...', percent: 10 });
        const result = await generateAsset({
          ...params,
          type: 'video'
        });
        broadcast('job:progress', { jobId, stage: 'Done', percent: 100 });
        return result;
      }
    });
  });
}
