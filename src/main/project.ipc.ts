import { ipcMain, dialog } from 'electron';
import { spawn } from 'child_process';
import * as path from 'path';
import { saveProject, loadProject, resolveMediaPath, MediaManifest } from './projectStore.service';
import { Timeline } from '../shared/types/timeline';
import { setTimeline, setMediaManifest, setProjectDir } from './timelineExecutor.service';

// Require ffprobe-static — path to the binary
// eslint-disable-next-line @typescript-eslint/no-var-requires
const ffprobePath: string = require('ffprobe-static').path;
// Require ffmpeg-static — path to the binary
// eslint-disable-next-line @typescript-eslint/no-var-requires
const ffmpegStatic = require('ffmpeg-static');
const ffmpegPath: string = (ffmpegStatic as string || ffmpegStatic || 'ffmpeg').replace('app.asar', 'app.asar.unpacked');

interface ProbeResult {
  duration: number;
  width: number;
  height: number;
  fps: number;
}

function probeMedia(filePath: string): Promise<ProbeResult> {
  return new Promise((resolve) => {
    const args = [
      '-v', 'quiet',
      '-print_format', 'json',
      '-show_streams',
      '-show_format',
      filePath,
    ];

    const proc = spawn(ffprobePath, args);
    const chunks: Buffer[] = [];

    proc.stdout.on('data', (chunk: Buffer) => chunks.push(chunk));

    proc.on('close', () => {
      try {
        const json = JSON.parse(Buffer.concat(chunks).toString('utf-8'));
        const streams: any[] = json.streams || [];
        const format: any = json.format || {};

        // Find video or audio stream
        const videoStream = streams.find((s: any) => s.codec_type === 'video');
        const audioStream = streams.find((s: any) => s.codec_type === 'audio');

        const duration = parseFloat(format.duration || '0');

        if (videoStream) {
          const width = videoStream.width || 0;
          const height = videoStream.height || 0;

          // Parse fps from avg_frame_rate e.g. "30000/1001" or "30/1"
          const fpsRaw: string = videoStream.avg_frame_rate || videoStream.r_frame_rate || '30/1';
          const [num, den] = fpsRaw.split('/').map(Number);
          const fps = den && den > 0 ? num / den : 30;

          resolve({ duration, width, height, fps });
        } else if (audioStream) {
          resolve({ duration, width: 0, height: 0, fps: 0 });
        } else {
          resolve({ duration, width: 0, height: 0, fps: 0 });
        }
      } catch {
        resolve({ duration: 0, width: 0, height: 0, fps: 30 });
      }
    });

    proc.on('error', () => {
      resolve({ duration: 0, width: 0, height: 0, fps: 30 });
    });
  });
}

function extractThumbnail(filePath: string): Promise<string | undefined> {
  return new Promise((resolve) => {
    // Extract first frame as PNG piped to stdout

    const proc = spawn(ffmpegPath, [
      '-i', filePath,
      '-vf', 'select=eq(n\\,0),scale=160:90',
      '-frames:v', '1',
      '-f', 'image2pipe',
      '-vcodec', 'png',
      'pipe:1',
    ]);

    const chunks: Buffer[] = [];
    proc.stdout.on('data', (chunk: Buffer) => chunks.push(chunk));

    proc.on('close', (code) => {
      if (code === 0 && chunks.length > 0) {
        const base64 = Buffer.concat(chunks).toString('base64');
        resolve(`data:image/png;base64,${base64}`);
      } else {
        resolve(undefined);
      }
    });

    proc.on('error', () => resolve(undefined));
  });
}

export function registerProjectIpcHandlers() {
  // project:save — saves timeline and manifest to an existing projectDir
  ipcMain.handle(
    'project:save',
    async (_e, { projectDir, dir, timeline, manifest }: { projectDir?: string; dir?: string; timeline: Timeline; manifest: MediaManifest }) => {
      const finalDir = projectDir || dir;
      if (!finalDir) throw new Error('Missing project directory argument');
      await saveProject(finalDir, timeline, manifest);
      setTimeline(timeline);
      setMediaManifest(manifest);
      setProjectDir(finalDir);
    }
  );

  // project:saveAs — shows a save dialog, then saves to chosen directory
  ipcMain.handle(
    'project:saveAs',
    async (_e, { timeline, manifest }: { timeline: Timeline; manifest: MediaManifest }) => {
      const result = await dialog.showSaveDialog({
        title: 'Save Project',
        defaultPath: 'MyProject.clipai',
        buttonLabel: 'Save',
        filters: [{ name: 'ClipAI Project', extensions: ['clipai'] }],
      });

      if (result.canceled || !result.filePath) return null;

      await saveProject(result.filePath, timeline, manifest);
      setTimeline(timeline);
      setMediaManifest(manifest);
      setProjectDir(result.filePath);
      return result.filePath;
    }
  );

  // project:open — shows an open directory dialog, loads the project from the chosen directory
  ipcMain.handle('project:open', async () => {
    const result = await dialog.showOpenDialog({
      title: 'Open Project',
      filters: [{ name: 'ClipAI Project', extensions: ['clipai'] }],
      properties: ['openDirectory'],
    });

    if (result.canceled || result.filePaths.length === 0) return null;

    const loaded = await loadProject(result.filePaths[0]);
    setTimeline(loaded.timeline);
    setMediaManifest(loaded.manifest);
    setProjectDir(loaded.projectDir);
    return loaded;
  });

  // project:resolveMediaPath — resolves an asset path relative to the project directory
  ipcMain.handle(
    'project:resolveMediaPath',
    (_e, { assetId, manifest, projectDir }: { assetId: string; manifest?: MediaManifest; projectDir?: string }) => {
      const { getMediaManifest, getProjectDir } = require('./timelineExecutor.service');
      const finalManifest = manifest || getMediaManifest();
      const finalProjectDir = projectDir || getProjectDir() || '';
      
      if (!finalManifest) {
        console.warn(`[Project IPC] resolveMediaPath: No manifest found for asset ${assetId}`);
        return '';
      }
      
      return resolveMediaPath(assetId, finalManifest, finalProjectDir);
    }
  );

  ipcMain.handle('project:syncManifest', (_e, manifest: MediaManifest) => {
    setMediaManifest(manifest);
  });

  ipcMain.handle('project:syncProjectDir', (_e, projectDir: string | null) => {
    setProjectDir(projectDir);
  });

  // project:importMedia — probes media files and returns ready-to-use asset objects
  ipcMain.handle('project:importMedia', async (_e, filePaths: string[]) => {
    const results = await Promise.all(
      filePaths.map(async (filePath) => {
        const name = path.basename(filePath);
        const ext = path.extname(filePath).toLowerCase().replace('.', '');

        let mediaType: 'video' | 'audio' | 'image' = 'video';
        if (['mp3', 'wav', 'aac', 'm4a', 'flac', 'ogg'].includes(ext)) {
          mediaType = 'audio';
        } else if (['png', 'jpg', 'jpeg', 'gif', 'svg', 'webp', 'bmp'].includes(ext)) {
          mediaType = 'image';
        }

        const probe = await probeMedia(filePath);

        let thumbnailBase64: string | undefined;
        if (mediaType === 'video') {
          thumbnailBase64 = await extractThumbnail(filePath);
        }

        const id = `asset-${Math.random().toString(36).substring(2, 9)}`;

        return {
          id,
          name,
          path: filePath,
          mediaType,
          duration: probe.duration,
          fps: probe.fps,
          sourceWidth: probe.width,
          sourceHeight: probe.height,
          thumbnailBase64,
        };
      })
    );

    return results;
  });
}

export const registerProjectHandlers = registerProjectIpcHandlers;

