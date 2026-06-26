// server/services/bullQueue.js
// Bull-based job queue with transparent in-memory fallback when Redis is unavailable.
// Uses CommonJS (require/module.exports) to match server "type": "commonjs".

let Bull;
try { Bull = require('bull'); } catch (_) { Bull = null; }

let exportQueue = null;
let renderQueue = null;

const REDIS_URL = process.env.REDIS_URL || 'redis://localhost:6379';
const path = require('path');
const fs = require('fs');
const { v4: uuidv4 } = require('uuid');
const ws = require('ws');
const ffmpeg = require('fluent-ffmpeg');
const ffmpegPath = require('ffmpeg-static');
const ffprobePath = require('ffprobe-static').path;
const ffmpegService = require('./ffmpeg');

ffmpeg.setFfmpegPath(ffmpegPath);
ffmpeg.setFfprobePath(ffprobePath);

const tempDir = path.join(__dirname, '..', '..', 'temp');

/**
 * Probe Redis without throwing or leaking unhandled error events.
 * Returns true if Redis is reachable, false otherwise.
 */
async function tryRedisConnection() {
  return new Promise((resolve) => {
    let settled = false;
    const done = (result) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    let client;
    try {
      const Redis = require('ioredis');
      client = new Redis(REDIS_URL, {
        lazyConnect: true,
        maxRetriesPerRequest: 0,
        retryStrategy: () => null,  // never retry
        connectTimeout: 3000,
        enableOfflineQueue: false,
      });

      // Suppress unhandled error events from the probe client
      client.on('error', () => {});

      client.connect()
        .then(() => client.ping())
        .then(() => { client.disconnect(); done(true); })
        .catch(() => { try { client.disconnect(); } catch (_) {} done(false); });

      // Hard timeout safety net
      setTimeout(() => done(false), 4000);
    } catch {
      done(false);
    }
  });
}

/**
 * Minimal Bull-compatible in-memory queue.
 * Supports: .add(data) → job, .process(fn), .on(event, cb), .getJob(id)
 */
function createInMemoryQueue(name) {
  const jobs = new Map();
  const handlers = {};
  let idCounter = 0;

  return {
    _name: name,
    _type: 'in-memory',

    add(data, opts = {}) {
      const id = String(++idCounter);
      const job = {
        id,
        data,
        _progress: 0,
        /** Bull-compatible progress updater */
        progress(pct) {
          this._progress = pct;
          handlers.progress?.(this, pct);
          return Promise.resolve();
        },
        update(pct) {
          this._progress = pct;
          handlers.progress?.(this, pct);
          return Promise.resolve();
        }
      };
      jobs.set(id, job);

      setImmediate(async () => {
        try {
          const result = await handlers.process?.(job);
          handlers.completed?.(job, result);
        } catch (err) {
          handlers.failed?.(job, err);
        }
      });

      return Promise.resolve(job);
    },

    process(concurrency, handler) {
      if (typeof concurrency === 'function') {
        handlers.process = concurrency;
      } else {
        handlers.process = handler;
      }
    },

    on(event, cb) {
      handlers[event] = cb;
    },

    async getJob(id) {
      return jobs.get(id) || null;
    },
  };
}

// ─── WS Broadcast helper ────────────────────────────────────────────────────────
function broadcastWs(msgObj) {
  if (global.wss) {
    const payload = JSON.stringify(msgObj);
    global.wss.clients.forEach((client) => {
      if (client.readyState === ws.OPEN) {
        client.send(payload);
      }
    });
  }
}

// ─── Helpers for applyEffect and compositeBRoll ───────────────────────────────
function tempMp4(label) {
  const id = uuidv4();
  const filename = `${id}_${label}.mp4`;
  const filepath = path.join(tempDir, filename);
  return { id, filename, filepath };
}

function probeVideo(videoPath) {
  return new Promise((resolve, reject) => {
    ffmpeg.ffprobe(videoPath, (err, meta) => {
      if (err) return reject(err);
      const fmt = meta.format || {};
      const vs  = (meta.streams || []).find(s => s.codec_type === 'video') || {};
      let fps = 30;
      if (vs.r_frame_rate) {
        const [n, d] = vs.r_frame_rate.split('/').map(Number);
        if (d) fps = Math.round(n / d);
      }
      resolve({
        duration: parseFloat(fmt.duration || 0),
        fps,
        width: vs.width || 1920,
        height: vs.height || 1080
      });
    });
  });
}

function runFfmpeg(ff) {
  return new Promise((resolve, reject) => {
    ff.on('end', resolve).on('error', reject).run();
  });
}

async function applyEffect(effect, videoPath) {
  const type = effect.type;
  const params = effect.params || {};

  if (type === 'zoom') {
    const zoomLevel = parseFloat(params.zoomLevel || 1.5);
    const { width, height } = await probeVideo(videoPath);
    let tx = 'iw/2';
    let ty = 'ih/2';
    if (params.zoomTarget && params.zoomTarget.x !== undefined && params.zoomTarget.y !== undefined) {
      tx = String(params.zoomTarget.x);
      ty = String(params.zoomTarget.y);
    }
    const { filepath } = tempMp4('zoom');
    const vf = `zoompan=z='min(zoom+0.0015,${zoomLevel})':d=1:x='${tx}':y='${ty}':s=${width}x${height}`;
    await runFfmpeg(
      ffmpeg(videoPath)
        .videoCodec('libx264')
        .audioCodec('aac')
        .videoFilter(vf)
        .outputOptions('-preset superfast')
        .output(filepath)
    );
    return filepath;
  }

  if (type === 'crop') {
    const { x = 0, y = 0, w = 1080, h = 1920 } = params;
    const { filepath } = tempMp4('crop');
    await runFfmpeg(
      ffmpeg(videoPath)
        .videoCodec('libx264')
        .audioCodec('aac')
        .videoFilter(`crop=${w}:${h}:${x}:${y}`)
        .outputOptions('-preset superfast')
        .output(filepath)
    );
    return filepath;
  }

  if (type === 'blur') {
    const strength = parseFloat(params.strength || 5);
    const { filepath } = tempMp4('blur');
    await runFfmpeg(
      ffmpeg(videoPath)
        .videoCodec('libx264')
        .audioCodec('aac')
        .videoFilter(`boxblur=${strength}:${strength}`)
        .outputOptions('-preset superfast')
        .output(filepath)
    );
    return filepath;
  }

  if (type === 'fade') {
    const fadeInDuration = parseFloat(params.fadeIn || 0);
    const fadeOutDuration = parseFloat(params.fadeOut || 0);
    const { duration, fps } = await probeVideo(videoPath);
    const finalTotalDuration = params.totalDuration !== undefined ? parseFloat(params.totalDuration) : duration;

    const fadeInFrames = Math.round(fadeInDuration * fps);
    const fadeOutFrames = Math.round(fadeOutDuration * fps);
    const fadeOutStart = Math.round((finalTotalDuration - fadeOutDuration) * fps);

    const { filepath } = tempMp4('fade');
    const vf = `fade=in:0:${fadeInFrames},fade=out:${fadeOutStart}:${fadeOutFrames}`;
    await runFfmpeg(
      ffmpeg(videoPath)
        .videoCodec('libx264')
        .audioCodec('aac')
        .videoFilter(vf)
        .outputOptions('-preset superfast')
        .output(filepath)
    );
    return filepath;
  }

  if (type === 'color') {
    const b = parseFloat(params.brightness || 0);
    const c = parseFloat(params.contrast || 1);
    const s = parseFloat(params.saturation || 1);
    const { filepath } = tempMp4('color');
    const vf = `eq=brightness=${b}:contrast=${c}:saturation=${s}`;
    await runFfmpeg(
      ffmpeg(videoPath)
        .videoCodec('libx264')
        .audioCodec('aac')
        .videoFilter(vf)
        .outputOptions('-preset superfast')
        .output(filepath)
    );
    return filepath;
  }

  if (type === 'stabilize') {
    const { filepath } = tempMp4('stabilized');
    const trfPath = path.join(tempDir, `transforms_${uuidv4()}.trf`);
    const trfPathEscaped = trfPath.replace(/\\/g, '/').replace(/:/g, '\\:');
    const nullDevice = process.platform === 'win32' ? 'NUL' : '/dev/null';
    try {
      // Pass 1: detect shakiness
      await runFfmpeg(
        ffmpeg(videoPath)
          .videoFilter(`vidstabdetect=result='${trfPathEscaped}':shakiness=10:accuracy=15`)
          .format('null')
          .output(nullDevice)
      );
      // Pass 2: apply transform
      await runFfmpeg(
        ffmpeg(videoPath)
          .videoCodec('libx264')
          .audioCodec('aac')
          .videoFilter(`vidstabtransform=input='${trfPathEscaped}'`)
          .outputOptions('-preset superfast')
          .output(filepath)
      );
    } finally {
      try {
        if (fs.existsSync(trfPath)) {
          fs.unlinkSync(trfPath);
        }
      } catch (err) {
        console.error('Error cleaning up trf file:', err);
      }
    }
    return filepath;
  }

  return videoPath;
}

async function compositeBRoll(baseVideoPath, brollClips = []) {
  if (!brollClips || brollClips.length === 0) return baseVideoPath;

  const { width, height } = await probeVideo(baseVideoPath);
  const { filepath } = tempMp4('broll_composite');

  let ff = ffmpeg(baseVideoPath);
  for (const clip of brollClips) {
    ff = ff.input(clip.filePath);
  }

  const filterGraph = [];
  let currentOutput = '0:v';

  brollClips.forEach((clip, index) => {
    const inputLabel = `${index + 1}:v`;
    const scaledLabel = `scaled_${index}`;
    const start = parseFloat(clip.start || 0);
    const duration = parseFloat(clip.duration || 3);
    const end = start + duration;

    // Scale B-roll to match base video dimensions and shift its PTS to start time
    filterGraph.push(`[${inputLabel}]scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},setpts=PTS-STARTPTS+${start}/TB[${scaledLabel}]`);

    const nextOutput = `v_${index}`;
    filterGraph.push(`[${currentOutput}][${scaledLabel}]overlay=0:0:enable='between(t,${start},${end})'[${nextOutput}]`);
    currentOutput = nextOutput;
  });

  await new Promise((resolve, reject) => {
    ff.complexFilter(filterGraph)
      .outputOptions(`-map [${currentOutput}]`)
      .outputOptions('-map 0:a?')
      .videoCodec('libx264')
      .audioCodec('aac')
      .outputOptions('-preset superfast')
      .output(filepath)
      .on('start', (cmd) => console.log('Spawned FFmpeg compositeBRoll:', cmd))
      .on('end', () => resolve(filepath))
      .on('error', (err) => {
        console.error('compositeBRoll error:', err.message);
        reject(err);
      })
      .run();
  });

  return filepath;
}

// ─── Patch reencode on ffmpegService ──────────────────────────────────────────
const originalReencode = ffmpegService.reencode;
const originalBurnCaptions = ffmpegService.burnCaptions;

ffmpegService.reencode = async function(currentPath, exportSettings) {
  const filename = `${uuidv4()}_export.mp4`;
  const filepath = path.join(tempDir, filename);

  const crf = exportSettings.crf ?? 23;
  const resolution = exportSettings.resolution ?? 'original';
  const audioPath = exportSettings.audioPath ?? null;
  const captionPath = exportSettings.captionPath ?? null;

  if (captionPath) {
    await originalBurnCaptions(currentPath, captionPath, filepath, crf, resolution);
  } else {
    await originalReencode(currentPath, filepath, crf, resolution, null, audioPath);
  }
  return { outputFilename: filename };
};

// ─── Queue Processor Setup ───────────────────────────────────────────────────
function setupExportProcessor() {
  const EXPORT_CONCURRENCY = parseInt(process.env.EXPORT_CONCURRENCY || '3');

  exportQueue.process(EXPORT_CONCURRENCY, async (job) => {
    // Monkeypatch job.update to update progress if it is a number
    const originalUpdate = job.update;
    job.update = function(pct) {
      if (typeof pct === 'number') {
        return job.progress(pct);
      }
      return originalUpdate ? originalUpdate.apply(this, arguments) : Promise.resolve();
    };

    // Inject captionPath into exportSettings if it's not already there
    if (job.data.captionPath) {
      job.data.exportSettings = job.data.exportSettings || {};
      job.data.exportSettings.captionPath = job.data.captionPath;
    }

    const { clipPath, captionPath, effectsChain, exportSettings = {} } = job.data;

    await job.update(10);
    let currentPath = clipPath;
    for (const effect of (effectsChain || [])) {
      currentPath = await applyEffect(effect, currentPath);
      await job.update(10 + (effectsChain.indexOf(effect) / effectsChain.length) * 40);
    }

    await job.update(50);
    if (exportSettings.brollClips?.length > 0) {
      currentPath = await compositeBRoll(currentPath, exportSettings.brollClips);
    }

    await job.update(75);
    const { outputFilename } = await ffmpegService.reencode(currentPath, exportSettings);
    await job.update(100);
    return { outputFilename, outputUrl: `/temp/${outputFilename}` };
  });

  exportQueue.on('progress', (job, pct) => broadcastWs({ type: 'export_progress', jobId: job.id, percent: pct }));
  exportQueue.on('completed', (job, result) => broadcastWs({ type: 'export_done', jobId: job.id, ...result }));
  exportQueue.on('failed', (job, err) => broadcastWs({ type: 'export_failed', jobId: job.id, error: err.message }));
}

/**
 * Initialize both queues.
 * Call once at server start; safe to call multiple times.
 */
async function initQueues() {
  if (exportQueue && renderQueue) return; // already initialised

  let redisAvailable = false;
  if (Bull) {
    redisAvailable = await tryRedisConnection();
  }

  if (Bull && redisAvailable) {
    exportQueue = new Bull('export', REDIS_URL);
    renderQueue = new Bull('render', REDIS_URL);
    // Suppress unhandled Bull/ioredis error events when Redis drops
    exportQueue.on('error', (err) => console.warn('[Bull] exportQueue error:', err.message));
    renderQueue.on('error', (err) => console.warn('[Bull] renderQueue error:', err.message));
    console.log('[Bull] Using Redis queue at', REDIS_URL);
  } else {
    if (!Bull) {
      console.warn('[Bull] `bull` package not installed — using in-memory job queue');
    } else {
      console.log('[Bull] Redis unavailable — using in-memory job queue');
    }
    exportQueue = createInMemoryQueue('export');
    renderQueue = createInMemoryQueue('render');
  }

  // Set up export processor
  setupExportProcessor();
}

/**
 * Resolve job status from either a real Bull job or an in-memory job.
 * Returns: { id, status, progress, result?, error? }
 */
async function getJobStatus(jobId) {
  for (const queue of [exportQueue, renderQueue]) {
    if (!queue) continue;
    const job = await queue.getJob(String(jobId));
    if (!job) continue;

    // Real Bull job
    if (typeof job.getState === 'function') {
      const state = await job.getState();
      return {
        id: job.id,
        status: state, // 'waiting' | 'active' | 'completed' | 'failed'
        progress: job._progress ?? 0,
        result: job.returnvalue ?? undefined,
        error: job.failedReason ?? undefined,
      };
    }

    // In-memory job
    return {
      id: job.id,
      status: 'active',
      progress: job._progress ?? 0,
    };
  }

  return null;
}

// Kick off initialisation immediately on require()
initQueues().catch(console.error);

module.exports = {
  initQueues,
  getJobStatus,
  get exportQueue() { return exportQueue; },
  get renderQueue() { return renderQueue; },
};
