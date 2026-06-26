// server/routes/effects.js
// Visual effects pipeline using fluent-ffmpeg.

const express = require('express');
const router = express.Router();
const path = require('path');
const fs = require('fs');
const { v4: uuidv4 } = require('uuid');
const ffmpeg = require('fluent-ffmpeg');
const ffmpegPath = require('ffmpeg-static');
const ffprobePath = require('ffprobe-static').path;
const { runPythonScript } = require('../services/pythonBridge');

ffmpeg.setFfmpegPath(ffmpegPath);
ffmpeg.setFfprobePath(ffprobePath);

const tempDir = path.join(__dirname, '..', '..', 'temp');
const BASE_URL = 'http://localhost:3001';

// ─── Helpers ──────────────────────────────────────────────────────────────────

function outputUrlFor(filename) {
  return `${BASE_URL}/temp/${filename}`;
}

function sanitize(name) {
  return name ? `_${String(name).replace(/[^a-z0-9]/gi, '_')}` : '';
}

function tempMp4(label) {
  const id = uuidv4();
  const filename = `${id}${sanitize(label)}.mp4`;
  const filepath = path.join(tempDir, filename);
  return { id, filename, filepath };
}

/** Probe a video file for duration, fps, width, height using ffprobe. */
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

/** Run a fluent-ffmpeg job, resolving when done. */
function runFfmpeg(ff) {
  return new Promise((resolve, reject) => {
    ff.on('end', resolve).on('error', reject).run();
  });
}

// ─── Routes ───────────────────────────────────────────────────────────────────

/**
 * POST /api/effects/zoom
 * Body: { videoPath, outputName, zoomLevel, zoomTarget?: {x,y} }
 * FFmpeg: -vf zoompan=z='min(zoom+0.0015,{level})':d=1:x='iw/2':y='ih/2'
 */
router.post('/zoom', async (req, res) => {
  try {
    const { videoPath, outputName, zoomLevel = 1.5, zoomTarget } = req.body;
    if (!videoPath) return res.status(400).json({ error: 'videoPath is required' });

    const level = parseFloat(zoomLevel);
    const { width, height } = await probeVideo(videoPath);

    let tx = 'iw/2';
    let ty = 'ih/2';
    if (zoomTarget && zoomTarget.x !== undefined && zoomTarget.y !== undefined) {
      tx = String(zoomTarget.x);
      ty = String(zoomTarget.y);
    }

    const { filename, filepath } = tempMp4(outputName);
    const vf = `zoompan=z='min(zoom+0.0015,${level})':d=1:x='${tx}':y='${ty}':s=${width}x${height}`;

    await runFfmpeg(
      ffmpeg(videoPath)
        .videoCodec('libx264')
        .audioCodec('aac')
        .videoFilter(vf)
        .outputOptions('-preset superfast')
        .output(filepath)
    );

    res.json({ outputPath: filepath, outputUrl: outputUrlFor(filename) });
  } catch (err) {
    console.error('[effects/zoom]', err.message);
    res.status(500).json({ error: err.message });
  }
});

/**
 * POST /api/effects/blur
 * Body: { videoPath, outputName, strength }
 * FFmpeg: -vf boxblur={strength}:{strength}
 */
router.post('/blur', async (req, res) => {
  try {
    const { videoPath, outputName, strength = 5 } = req.body;
    if (!videoPath) return res.status(400).json({ error: 'videoPath is required' });

    const s = parseFloat(strength);
    const { filename, filepath } = tempMp4(outputName);
    const vf = `boxblur=${s}:${s}`;

    await runFfmpeg(
      ffmpeg(videoPath)
        .videoCodec('libx264')
        .audioCodec('aac')
        .videoFilter(vf)
        .outputOptions('-preset superfast')
        .output(filepath)
    );

    res.json({ outputPath: filepath, outputUrl: outputUrlFor(filename) });
  } catch (err) {
    console.error('[effects/blur]', err.message);
    res.status(500).json({ error: err.message });
  }
});

/**
 * POST /api/effects/fade
 * Body: { videoPath, outputName, fadeInDuration, fadeOutDuration, totalDuration }
 * FFmpeg: -vf "fade=in:0:{fadeInFrames},fade=out:{fadeOutStart}:{fadeOutFrames}"
 */
router.post('/fade', async (req, res) => {
  try {
    const { videoPath, outputName, fadeInDuration = 0, fadeOutDuration = 0, totalDuration } = req.body;
    if (!videoPath) return res.status(400).json({ error: 'videoPath is required' });

    const { duration, fps } = await probeVideo(videoPath);
    const finalTotalDuration = totalDuration !== undefined ? parseFloat(totalDuration) : duration;

    const fadeInFrames = Math.round(parseFloat(fadeInDuration) * fps);
    const fadeOutFrames = Math.round(parseFloat(fadeOutDuration) * fps);
    const fadeOutStart = Math.round((finalTotalDuration - parseFloat(fadeOutDuration)) * fps);

    const { filename, filepath } = tempMp4(outputName);
    const vf = `fade=in:0:${fadeInFrames},fade=out:${fadeOutStart}:${fadeOutFrames}`;

    await runFfmpeg(
      ffmpeg(videoPath)
        .videoCodec('libx264')
        .audioCodec('aac')
        .videoFilter(vf)
        .outputOptions('-preset superfast')
        .output(filepath)
    );

    res.json({ outputPath: filepath, outputUrl: outputUrlFor(filename) });
  } catch (err) {
    console.error('[effects/fade]', err.message);
    res.status(500).json({ error: err.message });
  }
});

/**
 * POST /api/effects/color
 * Body: { videoPath, outputName, brightness, contrast, saturation }
 * FFmpeg: -vf eq=brightness={b}:contrast={c}:saturation={s}
 */
router.post('/color', async (req, res) => {
  try {
    const { videoPath, outputName, brightness = 0, contrast = 1, saturation = 1 } = req.body;
    if (!videoPath) return res.status(400).json({ error: 'videoPath is required' });

    const b = parseFloat(brightness);
    const c = parseFloat(contrast);
    const s = parseFloat(saturation);

    const { filename, filepath } = tempMp4(outputName);
    const vf = `eq=brightness=${b}:contrast=${c}:saturation=${s}`;

    await runFfmpeg(
      ffmpeg(videoPath)
        .videoCodec('libx264')
        .audioCodec('aac')
        .videoFilter(vf)
        .outputOptions('-preset superfast')
        .output(filepath)
    );

    res.json({ outputPath: filepath, outputUrl: outputUrlFor(filename) });
  } catch (err) {
    console.error('[effects/color]', err.message);
    res.status(500).json({ error: err.message });
  }
});

/**
 * POST /api/effects/stabilize
 * Body: { videoPath, outputName }
 * FFmpeg: two-pass → vidstabdetect, vidstabtransform
 */
router.post('/stabilize', async (req, res) => {
  try {
    const { videoPath, outputName } = req.body;
    if (!videoPath) return res.status(400).json({ error: 'videoPath is required' });

    const { filename, filepath } = tempMp4(outputName);
    const trfPath = path.join(tempDir, `transforms_${uuidv4()}.trf`);
    const trfPathEscaped = trfPath.replace(/\\/g, '/').replace(/:/g, '\\:');
    const nullDevice = process.platform === 'win32' ? 'NUL' : '/dev/null';

    try {
      // Pass 1: detect shakiness
      await new Promise((resolve, reject) => {
        ffmpeg(videoPath)
          .videoFilter(`vidstabdetect=result='${trfPathEscaped}':shakiness=10:accuracy=15`)
          .format('null')
          .output(nullDevice)
          .on('end', resolve)
          .on('error', reject)
          .run();
      });

      // Pass 2: apply transform
      await new Promise((resolve, reject) => {
        ffmpeg(videoPath)
          .videoCodec('libx264')
          .audioCodec('aac')
          .videoFilter(`vidstabtransform=input='${trfPathEscaped}'`)
          .outputOptions('-preset superfast')
          .output(filepath)
          .on('end', resolve)
          .on('error', reject)
          .run();
      });
    } finally {
      try {
        if (fs.existsSync(trfPath)) {
          fs.unlinkSync(trfPath);
        }
      } catch (err) {
        console.error('Error cleaning up trf file:', err);
      }
    }

    res.json({ outputPath: filepath, outputUrl: outputUrlFor(filename) });
  } catch (err) {
    console.error('[effects/stabilize]', err.message);
    res.status(500).json({ error: err.message });
  }
});

const modelsDir = path.join(__dirname, '..', 'models');
const modelPath = path.join(modelsDir, 'rnnoise-default.rnnn');

async function ensureRnnoiseModel() {
  if (fs.existsSync(modelPath)) return;

  if (!fs.existsSync(modelsDir)) {
    fs.mkdirSync(modelsDir, { recursive: true });
  }

  console.log('Downloading rnnoise model to:', modelPath);
  const url = 'https://raw.githubusercontent.com/GregorR/rnnoise-models/master/conjoined-burgers-2018-08-28/cb.rnnn';
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to download rnnoise model: ${res.status}`);
  const buffer = await res.arrayBuffer();
  fs.writeFileSync(modelPath, Buffer.from(buffer));
  console.log('rnnoise model downloaded successfully.');
}

/**
 * Extract the audio track from a video to a PCM WAV file.
 * ffmpeg -i <videoPath> -vn -acodec pcm_s16le <outputWav>
 */
function extractAudioWav(videoPath, outputWav) {
  return new Promise((resolve, reject) => {
    ffmpeg(videoPath)
      .noVideo()
      .audioCodec('pcm_s16le')
      .output(outputWav)
      .on('end', resolve)
      .on('error', reject)
      .run();
  });
}

/**
 * Remux video stream from originalVideo with an external cleaned audio track.
 * ffmpeg -i <originalVideo> -i <cleanedAudio> -map 0:v -map 1:a -c:v copy <output>
 */
function remuxAudio(originalVideo, cleanedAudio, output) {
  return new Promise((resolve, reject) => {
    ffmpeg()
      .input(originalVideo)
      .input(cleanedAudio)
      .outputOptions([
        '-map', '0:v',
        '-map', '1:a',
        '-c:v', 'copy',
      ])
      .output(output)
      .on('end', resolve)
      .on('error', reject)
      .run();
  });
}

/**
 * POST /api/effects/denoise
 * Body: { videoPath, outputName, mode? }  — mode: 'fast' | 'pro'
 *
 * fast (default): FFmpeg arnndn filter with RNNoise model (instant, re-encodes audio only).
 * pro:  Extract WAV → DeepFilterNet3 Python → remux cleaned audio back (AI, ~10 s per minute).
 */
router.post('/denoise', async (req, res) => {
  let tempFiles = [];
  try {
    const { videoPath, outputName, mode = 'fast' } = req.body;
    if (!videoPath) return res.status(400).json({ error: 'videoPath is required' });
    if (!fs.existsSync(videoPath)) return res.status(400).json({ error: `File not found: ${videoPath}` });

    const { filename, filepath } = tempMp4(outputName);

    if (mode === 'pro') {
      // ── Pro path: DeepFilterNet3 ──────────────────────────────────────────
      const audioPath  = path.join(tempDir, `extract_${uuidv4()}.wav`);
      const cleanedPath = path.join(tempDir, `clean_${uuidv4()}.wav`);
      tempFiles = [audioPath, cleanedPath];

      console.log('[effects/denoise] pro mode: extracting audio...');
      await extractAudioWav(videoPath, audioPath);

      console.log('[effects/denoise] pro mode: running DeepFilterNet3...');
      // runPythonScript expects JSON on stdout; deepfilter_denoise.py does not
      // print JSON — call it via spawn directly with a generous timeout (5 min).
      await new Promise((resolve, reject) => {
        const { spawn } = require('child_process');
        const pythonDir = path.join(__dirname, '../python');
        const venvPython = process.platform === 'win32'
          ? path.join(pythonDir, 'venv/Scripts/python.exe')
          : path.join(pythonDir, 'venv/bin/python3');
        const pythonBin = (() => {
          try { require('fs').accessSync(venvPython); return venvPython; } catch { return process.platform === 'win32' ? 'python' : 'python3'; }
        })();
        const scriptPath = path.join(pythonDir, 'deepfilter_denoise.py');
        const proc = spawn(pythonBin, [scriptPath, audioPath, cleanedPath]);
        let stderr = '';
        proc.stderr.on('data', (d) => { stderr += d.toString(); });
        const timer = setTimeout(() => { proc.kill(); reject(new Error('DeepFilterNet timed out (300 s)')); }, 300000);
        proc.on('error', (err) => { clearTimeout(timer); reject(err); });
        proc.on('close', (code) => {
          clearTimeout(timer);
          if (code !== 0) return reject(new Error(`deepfilter_denoise.py failed: ${stderr.slice(-500)}`));
          resolve();
        });
      });

      console.log('[effects/denoise] pro mode: remuxing cleaned audio...');
      await remuxAudio(videoPath, cleanedPath, filepath);
    } else {
      // ── Fast path: RNNoise / arnndn FFmpeg filter ─────────────────────────
      await ensureRnnoiseModel();
      // Escape backslashes and colons for Windows paths in FFmpeg filters
      const escapedModelPath = modelPath.replace(/\\/g, '/').replace(/:/g, '\\:');

      await runFfmpeg(
        ffmpeg(videoPath)
          .audioFilter(`arnndn=m='${escapedModelPath}'`)
          .videoCodec('copy') // copy video stream directly (fast, no re-encoding)
          .output(filepath)
      );
    }

    res.json({ outputPath: filepath, outputUrl: outputUrlFor(filename) });
  } catch (err) {
    console.error('[effects/denoise]', err.message);
    res.status(500).json({ error: err.message });
  } finally {
    // Clean up intermediate WAV files
    for (const f of tempFiles) {
      try { if (fs.existsSync(f)) fs.unlinkSync(f); } catch (_) {}
    }
  }
});

module.exports = router;
