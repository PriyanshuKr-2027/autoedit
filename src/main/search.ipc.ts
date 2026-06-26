import { ipcMain } from 'electron';
import {
  indexVideoFrames,
  indexTranscript,
  search,
  isModelDownloaded,
  downloadModel,
} from './mediaIndex.service';

export function registerSearchIpcHandlers() {
  // Index video frames (visual indexing)
  ipcMain.handle('search:indexAsset', async (_e, { assetId, filePath }: { assetId: string; filePath: string }) => {
    try {
      await indexVideoFrames(assetId, filePath);
      return { success: true };
    } catch (err: any) {
      console.error(`Failed to index asset ${assetId}:`, err);
      return { success: false, error: err.message || String(err) };
    }
  });

  // Index transcript segments
  ipcMain.handle('search:indexTranscript', async (_e, { assetId, transcript }: { assetId: string; transcript: any[] }) => {
    try {
      indexTranscript(assetId, transcript);
      return { success: true };
    } catch (err: any) {
      console.error(`Failed to index transcript for asset ${assetId}:`, err);
      return { success: false, error: err.message || String(err) };
    }
  });

  // Query unified search
  ipcMain.handle('search:query', async (_e, { query, mode }: { query: string; mode: 'visual' | 'transcript' | 'both' }) => {
    try {
      const results = await search(query, mode);
      return results;
    } catch (err: any) {
      console.error('Search query failed:', err);
      return [];
    }
  });

  // Check if CLIP ONNX model is downloaded
  ipcMain.handle('search:checkModel', async () => {
    return isModelDownloaded();
  });

  // Trigger model download
  ipcMain.handle('search:downloadModel', async () => {
    try {
      await downloadModel();
      return { success: true };
    } catch (err: any) {
      console.error('Failed to download CLIP model:', err);
      return { success: false, error: err.message || String(err) };
    }
  });
}

export const registerSearchHandlers = registerSearchIpcHandlers;

