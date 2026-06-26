import { ipcMain, BrowserWindow } from 'electron';
import * as crypto from 'crypto';
import * as path from 'path';
import { appEnv } from './services/appEnv.service';
import * as ffmpegService from './services/ffmpeg.service';
import * as transcriptionService from './services/transcription.service';
import * as mediaIndex from './mediaIndex.service';
import { getMediaManifest } from './timelineExecutor.service';
import { enqueue } from './services/exportQueue.service';

const exportQueue = { enqueue };

function assetIdFromPath(filePath: string): string {
  const manifest = getMediaManifest();
  const normalizedPath = path.normalize(filePath).toLowerCase();
  
  for (const [id, asset] of Object.entries(manifest.assets)) {
    if (asset.source.type === 'external') {
      if (path.normalize(asset.source.absolutePath).toLowerCase() === normalizedPath) {
        return id;
      }
    } else if (asset.source.type === 'project') {
      if (normalizedPath.endsWith(path.normalize(asset.source.relativePath).toLowerCase())) {
        return id;
      }
    }
  }
  return path.basename(filePath, path.extname(filePath));
}

export function registerTranscribeHandlers() {
  ipcMain.handle('transcribe:run', async (event, { filePath, language }) => {
    const win = BrowserWindow.fromWebContents(event.sender)!;
    const jobId = crypto.randomUUID();
    
    return exportQueue.enqueue({
      jobId,
      type: 'transcribe',
      payload: { filePath, language },
      handler: async (job, broadcast) => {
        broadcast('job:progress', { jobId, stage: 'Extracting audio...', percent: 10 });
        const tempAudio = path.join(appEnv.getTempDir(), `${jobId}.wav`);
        await ffmpegService.extractAudio(filePath, tempAudio);
        
        broadcast('job:progress', { jobId, stage: 'Transcribing...', percent: 30 });
        const result = await transcriptionService.transcribe(tempAudio, language);
        
        broadcast('job:progress', { jobId, stage: 'Indexing...', percent: 90 });
        // Store transcript in mediaIndex for search
        const indexSegments = result.segments.map(seg => ({
          text: seg.text,
          startSec: seg.start,
          endSec: seg.end
        }));
        mediaIndex.indexTranscript(assetIdFromPath(filePath), indexSegments);
        
        broadcast('job:progress', { jobId, stage: 'Done', percent: 100 });
        return result;
      }
    });
  });
}
