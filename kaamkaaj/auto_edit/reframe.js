// server/routes/reframe.js
const express = require('express');
const router = express.Router();
const path = require('path');
const fs = require('fs');
const { v4: uuidv4 } = require('uuid');
const { runPythonScript } = require('../services/pythonBridge');
const ffmpeg = require('fluent-ffmpeg');
const ffmpegPath = require('ffmpeg-static');
const ffprobePath = require('ffprobe-static').path;

ffmpeg.setFfmpegPath(ffmpegPath);
ffmpeg.setFfprobePath(ffprobePath);

const tempDir = path.join(__dirname, '..', '..', 'temp');
const BASE_URL = 'http://localhost:3001';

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

/** Run a fluent-ffmpeg job, resolving when done. */
function runFfmpeg(ff) {
  return new Promise((resolve, reject) => {
    ff.on('end', resolve).on('error', reject).run();
  });
}

/**
 * POST /api/reframe/analyze
 * Body: { videoPath, mode } (mode = 'static' | 'dynamic')
 */
router.post('/analyze', async (req, res) => {
  try {
    const { videoPath, mode = 'static' } = req.body;
    if (!videoPath) {
      return res.status(400).json({ error: 'videoPath is required' });
    }

    // Run Python face-detection script
    const result = await runPythonScript('smart_reframe.py', [videoPath, mode, tempDir], 60000);

    if (result.error) {
      return res.status(500).json({ error: result.error });
    }

    // Add URLs for previews
    const response = {
      ...result,
      originalPreviewUrl: outputUrlFor(result.original_preview_name),
      reframedPreviewUrl: outputUrlFor(result.reframed_preview_name)
    };

    res.json(response);
  } catch (err) {
    console.error('[reframe/analyze]', err.message);
    res.status(500).json({ error: err.message });
  }
});

/**
 * POST /api/reframe/multi-speaker
 * Body: { videoPath, audioPath }
 */
router.post('/multi-speaker', async (req, res) => {
  try {
    const { videoPath, audioPath } = req.body;
    if (!videoPath || !audioPath) {
      return res.status(400).json({ error: 'videoPath and audioPath are required' });
    }
    if (!fs.existsSync(videoPath) || !fs.existsSync(audioPath)) {
      return res.status(400).json({ error: 'Video or audio file not found' });
    }

    const result = await runPythonScript('multi_speaker_frame.py', [videoPath, audioPath, tempDir], 120000);

    if (result.error) {
      return res.status(500).json({ error: result.error });
    }

    res.json(result);
  } catch (err) {
    console.error('[reframe/multi-speaker]', err.message);
    res.status(500).json({ error: err.message });
  }
});

/**
 * POST /api/reframe/apply
 * Body: { videoPath, cropResult, outputName }
 */
router.post('/apply', async (req, res) => {
  try {
    const { videoPath, cropResult, outputName } = req.body;
    if (!videoPath) {
      return res.status(400).json({ error: 'videoPath is required' });
    }
    if (!cropResult || (cropResult.crop_x === undefined && !cropResult.segments)) {
      return res.status(400).json({ error: 'cropResult is required' });
    }

    const { filename, filepath } = tempMp4(outputName || 'reframed');

    let ff = ffmpeg(videoPath);

    if (cropResult.segments && Array.isArray(cropResult.segments)) {
      const segments = cropResult.segments;
      const filterComplexParts = [];
      const concatInputs = [];

      segments.forEach((seg, i) => {
        const start = seg.start;
        const end = seg.end;

        if (seg.mode === 'split') {
          const f0 = seg.filters[0];
          const f1 = seg.filters[1];
          // Crop speaker A (top)
          filterComplexParts.push(`[0:v]trim=start=${start}:end=${end},setpts=PTS-STARTPTS,${f0}[v${i}_top]`);
          // Crop speaker B (bottom)
          filterComplexParts.push(`[0:v]trim=start=${start}:end=${end},setpts=PTS-STARTPTS,${f1}[v${i}_bot]`);
          // Stack them vertically
          filterComplexParts.push(`[v${i}_top][v${i}_bot]vstack=inputs=2[v${i}]`);
        } else {
          const crop = seg.cropFilter;
          filterComplexParts.push(`[0:v]trim=start=${start}:end=${end},setpts=PTS-STARTPTS,${crop}[v${i}]`);
        }

        // Trim audio
        filterComplexParts.push(`[0:a]atrim=start=${start}:end=${end},asetpts=PTS-STARTPTS[a${i}]`);

        concatInputs.push(`[v${i}]`, `[a${i}]`);
      });

      const numSegments = segments.length;
      filterComplexParts.push(`${concatInputs.join('')}concat=n=${numSegments}:v=1:a=1[v_out][a_out]`);

      ff = ff.complexFilter(filterComplexParts)
        .outputOptions('-map [v_out]')
        .outputOptions('-map [a_out]');
    } else {
      const { crop_x, crop_y, crop_w, crop_h, ffmpegFilter } = cropResult;
      const vf = ffmpegFilter || `crop=${crop_w}:${crop_h}:${crop_x}:${crop_y}`;
      ff = ff.videoFilter(vf);
    }

    await runFfmpeg(
      ff.videoCodec('libx264')
        .audioCodec('aac')
        .outputOptions('-preset superfast')
        .output(filepath)
    );

    res.json({ outputPath: filepath, outputUrl: outputUrlFor(filename) });
  } catch (err) {
    console.error('[reframe/apply]', err.message);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
