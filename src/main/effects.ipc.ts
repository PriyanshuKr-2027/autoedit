import { ipcMain } from 'electron';
import * as path from 'path';
import * as os from 'os';
import { enqueueAsync } from './services/exportQueue.service';
import {
  addZoom,
  addFaceZoom,
  addSmartReframe,
  denoiseAudio,
  removeSilence,
  speedRamp,
  changeTone,
} from './services/effects.service';
import { appEnv } from './services/appEnv.service';

function makeTempOutputPath(label: string): string {
  const tempDir = appEnv.getTempDir();
  return path.join(tempDir, `${label}-${Date.now()}.mp4`);
}

function makeJobId(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).substring(2, 9)}`;
}

export function registerEffectsHandlers() {
  // ── effects:zoom ──────────────────────────────────────────────────────────
  // Synchronous-ish: zoom is fast enough to call directly (or enqueue for
  // consistency). Returns the output path on completion.
  ipcMain.handle('effects:zoom', async (_e, params: {
    inputPath: string;
    outputPath?: string;
    startTime: number;
    duration: number;
    scale: number;
    zoomType: 'in' | 'out' | 'punch';
  }) => {
    const jobId = makeJobId('zoom');
    const outputPath = params.outputPath ?? makeTempOutputPath('zoom');
    return enqueueAsync({
      jobId,
      type: 'export',
      payload: params,
      handler: async (_job, broadcast) => {
        broadcast('job:progress', { jobId, pct: 10, stage: 'applying zoom' });
        await addZoom(params.inputPath, outputPath, {
          startTime: params.startTime,
          duration: params.duration,
          scale: params.scale,
          zoomType: params.zoomType,
        });
        broadcast('job:progress', { jobId, pct: 100, stage: 'done' });
        return { success: true, outputPath };
      },
    });
  });

  // ── effects:faceZoom ──────────────────────────────────────────────────────
  ipcMain.handle('effects:faceZoom', async (_e, params: {
    inputPath: string;
    outputPath?: string;
    scale?: number;
    padding?: number;
    smoothing?: number;
  }) => {
    const jobId = makeJobId('faceZoom');
    const outputPath = params.outputPath ?? makeTempOutputPath('facezoom');
    return enqueueAsync({
      jobId,
      type: 'autoedit',
      payload: params,
      handler: async (_job, broadcast) => {
        broadcast('job:progress', { jobId, pct: 5, stage: 'detecting faces' });
        await addFaceZoom(params.inputPath, outputPath, {
          scale: params.scale ?? 1.4,
          padding: params.padding ?? 0.1,
          smoothing: params.smoothing ?? 0.5,
        });
        broadcast('job:progress', { jobId, pct: 100, stage: 'done' });
        return { success: true, outputPath };
      },
    });
  });

  // ── effects:smartReframe ──────────────────────────────────────────────────
  ipcMain.handle('effects:smartReframe', async (_e, params: {
    inputPath: string;
    outputPath?: string;
    targetAspect: '9:16' | '1:1' | '4:3';
  }) => {
    const jobId = makeJobId('reframe');
    const outputPath = params.outputPath ?? makeTempOutputPath('reframe');
    return enqueueAsync({
      jobId,
      type: 'autoedit',
      payload: params,
      handler: async (_job, broadcast) => {
        broadcast('job:progress', { jobId, pct: 5, stage: 'analyzing video' });
        await addSmartReframe(params.inputPath, outputPath, params.targetAspect);
        broadcast('job:progress', { jobId, pct: 100, stage: 'done' });
        return { success: true, outputPath };
      },
    });
  });

  // ── effects:denoise ───────────────────────────────────────────────────────
  ipcMain.handle('effects:denoise', async (_e, params: {
    inputPath: string;
    outputPath?: string;
    strength?: number;
  }) => {
    const jobId = makeJobId('denoise');
    const outputPath = params.outputPath ?? makeTempOutputPath('denoise');
    return enqueueAsync({
      jobId,
      type: 'denoise',
      payload: params,
      handler: async (_job, broadcast) => {
        broadcast('job:progress', { jobId, pct: 5, stage: 'extracting audio' });
        await denoiseAudio(params.inputPath, outputPath, params.strength ?? 0.8);
        broadcast('job:progress', { jobId, pct: 100, stage: 'done' });
        return { success: true, outputPath };
      },
    });
  });

  // ── effects:removeSilence ─────────────────────────────────────────────────
  ipcMain.handle('effects:removeSilence', async (_e, params: {
    inputPath: string;
    outputPath?: string;
    silenceThresholdDb?: number;
    minSilenceDuration?: number;
  }) => {
    const jobId = makeJobId('removeSilence');
    const outputPath = params.outputPath ?? makeTempOutputPath('nosilence');
    return enqueueAsync({
      jobId,
      type: 'autoedit',
      payload: params,
      handler: async (_job, broadcast) => {
        broadcast('job:progress', { jobId, pct: 5, stage: 'analyzing audio' });
        await removeSilence(params.inputPath, outputPath, {
          silenceThresholdDb: params.silenceThresholdDb ?? -35,
          minSilenceDuration: params.minSilenceDuration ?? 0.5,
        });
        broadcast('job:progress', { jobId, pct: 100, stage: 'done' });
        return { success: true, outputPath };
      },
    });
  });

  // ── effects:speedRamp ─────────────────────────────────────────────────────
  ipcMain.handle('effects:speedRamp', async (_e, params: {
    inputPath: string;
    outputPath?: string;
    segments: Array<{ start: number; end: number; speed: number }>;
  }) => {
    const jobId = makeJobId('speedRamp');
    const outputPath = params.outputPath ?? makeTempOutputPath('speedramp');
    return enqueueAsync({
      jobId,
      type: 'autoedit',
      payload: params,
      handler: async (_job, broadcast) => {
        broadcast('job:progress', { jobId, pct: 5, stage: 'building speed ramp' });
        await speedRamp(params.inputPath, outputPath, params.segments);
        broadcast('job:progress', { jobId, pct: 100, stage: 'done' });
        return { success: true, outputPath };
      },
    });
  });

  // ── effects:changeTone ────────────────────────────────────────────────────
  ipcMain.handle('effects:changeTone', async (_e, params: {
    inputPath: string;
    outputPath?: string;
    toneName: string;
  }) => {
    const jobId = makeJobId('changeTone');
    const outputPath = params.outputPath ?? makeTempOutputPath('tone');
    return enqueueAsync({
      jobId,
      type: 'autoedit',
      payload: params,
      handler: async (_job, broadcast) => {
        broadcast('job:progress', { jobId, pct: 5, stage: 'shifting pitch' });
        await changeTone(params.inputPath, outputPath, params.toneName);
        broadcast('job:progress', { jobId, pct: 100, stage: 'done' });
        return { success: true, outputPath };
      },
    });
  });
}
