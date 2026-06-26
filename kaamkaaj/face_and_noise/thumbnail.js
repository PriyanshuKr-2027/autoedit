const express = require('express');
const fs = require('fs');
const path = require('path');
const { runPythonScript } = require('../services/pythonBridge');
const sharpService = require('../services/sharpService');
const ffmpegService = require('../services/ffmpeg');
const { v4: uuid } = require('uuid');

const router = express.Router();
const tempDir = path.join(__dirname, '..', '..', 'temp');

const { ensureLocalVideo } = require('../services/videoStorage');
async function ensureLocalVideoMiddleware(req, res, next) {
  let { videoPath } = req.body;
  if (!videoPath) return next();
  try {
    req.body.videoPath = await ensureLocalVideo(videoPath);
    next();
  } catch (err) {
    console.error('[thumbnail/middleware] Failed to resolve video path:', err);
    res.status(500).json({ error: `Failed to download remote video: ${err.message}` });
  }
}
router.use(ensureLocalVideoMiddleware);

function tempUrlFor(filePath) {
  return `http://localhost:3001/temp/${path.basename(filePath)}`;
}

// POST /api/thumb/generate
router.post('/generate', async (req, res) => {
  try {
    const { videoPath, timestamp } = req.body;
    if (!videoPath) {
      return res.status(400).json({ error: 'videoPath is required' });
    }
    if (!fs.existsSync(videoPath)) {
      return res.status(400).json({ error: `Video file not found: ${videoPath}` });
    }

    const ts = timestamp !== undefined ? parseFloat(timestamp) : 1.0;
    const rawFrameFilename = `${uuid()}_raw_frame.jpg`;
    const rawFramePath = path.join(tempDir, rawFrameFilename);

    // Extract frame at timestamp using FFmpeg
    await ffmpegService.thumbnail(videoPath, ts, rawFramePath);

    const optimizedFilename = `${uuid()}_optimized_thumb.jpg`;
    const optimizedPath = path.join(tempDir, optimizedFilename);

    // Optimize with sharp
    await sharpService.optimizeThumbnail(rawFramePath, optimizedPath);

    // Clean up raw frame
    try {
      if (fs.existsSync(rawFramePath)) {
        fs.unlinkSync(rawFramePath);
      }
    } catch (err) {
      console.error('Failed to delete temporary raw frame:', err);
    }

    res.json({
      thumbPath: optimizedPath,
      thumbUrl: tempUrlFor(optimizedPath)
    });
  } catch (err) {
    console.error('Error in /generate:', err);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/thumb/best-frame
router.post('/best-frame', async (req, res) => {
  try {
    const { videoPath, startTime, endTime } = req.body;
    if (!videoPath) {
      return res.status(400).json({ error: 'videoPath is required' });
    }
    if (!fs.existsSync(videoPath)) {
      return res.status(400).json({ error: `Video file not found: ${videoPath}` });
    }
    if (startTime === undefined || endTime === undefined) {
      return res.status(400).json({ error: 'startTime and endTime are required' });
    }

    const bestFrame = await sharpService.extractBestFrame(
      videoPath,
      parseFloat(startTime),
      parseFloat(endTime),
      tempDir
    );

    res.json({
      thumbPath: bestFrame.thumbPath,
      thumbUrl: tempUrlFor(bestFrame.thumbPath),
      timestamp: bestFrame.timestamp,
      sharpnessScore: bestFrame.sharpnessScore
    });
  } catch (err) {
    console.error('Error in /best-frame:', err);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/thumb/insightface
router.post('/insightface', async (req, res) => {
  try {
    const { videoPath, startTime, endTime } = req.body;
    if (!videoPath) {
      return res.status(400).json({ error: 'videoPath is required' });
    }
    if (!fs.existsSync(videoPath)) {
      return res.status(400).json({ error: `Video file not found: ${videoPath}` });
    }
    if (startTime === undefined || endTime === undefined) {
      return res.status(400).json({ error: 'startTime and endTime are required' });
    }

    const hasInsightFace = global.availableFeatures && global.availableFeatures.insightface;

    if (hasInsightFace) {
      try {
        const result = await runPythonScript(
          'insightface_thumb.py',
          [videoPath, String(startTime), String(endTime), tempDir],
          300000
        );

        const unoptimizedPath = result.thumbPath;
        const optimizedFilename = `${uuid()}_insightface_optimized.jpg`;
        const optimizedPath = path.join(tempDir, optimizedFilename);

        // Optimize result with sharp
        await sharpService.optimizeThumbnail(unoptimizedPath, optimizedPath);

        // Clean up unoptimized image
        try {
          if (fs.existsSync(unoptimizedPath)) {
            fs.unlinkSync(unoptimizedPath);
          }
        } catch (cleanupErr) {
          console.error('Failed to cleanup unoptimized InsightFace image:', cleanupErr);
        }

        return res.json({
          thumbPath: optimizedPath,
          thumbUrl: tempUrlFor(optimizedPath),
          timestamp: result.timestamp,
          faceScore: result.faceScore
        });
      } catch (pythonErr) {
        console.warn('InsightFace Python script execution failed, falling back to best-frame:', pythonErr);
      }
    }

    // Fall back to best-frame
    console.log('InsightFace not available or failed. Using best-frame fallback.');
    const bestFrame = await sharpService.extractBestFrame(
      videoPath,
      parseFloat(startTime),
      parseFloat(endTime),
      tempDir
    );

    const optimizedFilename = `${uuid()}_fallback_optimized.jpg`;
    const optimizedPath = path.join(tempDir, optimizedFilename);

    // Optimize best-frame result with sharp
    await sharpService.optimizeThumbnail(bestFrame.thumbPath, optimizedPath);

    // Clean up original best frame
    try {
      if (fs.existsSync(bestFrame.thumbPath)) {
        fs.unlinkSync(bestFrame.thumbPath);
      }
    } catch (cleanupErr) {
      console.error('Failed to cleanup unoptimized best frame:', cleanupErr);
    }

    res.json({
      thumbPath: optimizedPath,
      thumbUrl: tempUrlFor(optimizedPath),
      timestamp: bestFrame.timestamp,
      faceScore: null,
      sharpnessScore: bestFrame.sharpnessScore
    });

  } catch (err) {
    console.error('Error in /insightface:', err);
    res.status(500).json({ error: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/thumb/export-with-caption
// Downloads a JPEG frame at a given offset, optionally with a text overlay.
// Body: { videoPath, timeOffset, caption?, fontSize?, fontColor? }
// ─────────────────────────────────────────────────────────────────────────────
router.post('/export-with-caption', async (req, res) => {
  const {
    videoPath,
    timeOffset = 0,
    caption = '',
    fontSize = 48,
    fontColor = '#FFFFFF',
  } = req.body;

  if (!videoPath) return res.status(400).json({ error: 'videoPath is required' });
  if (!fs.existsSync(videoPath)) return res.status(404).json({ error: `Video not found: ${videoPath}` });

  const frameFilename = `${uuid()}_export_frame.jpg`;
  const frameFile = path.join(tempDir, frameFilename);

  try {
    await ffmpegService.thumbnail(videoPath, parseFloat(timeOffset) || 0, frameFile);
    if (!fs.existsSync(frameFile)) return res.status(500).json({ error: 'Frame extraction failed' });

    const sharp = require('sharp');
    let image = sharp(frameFile);
    const meta = await image.metadata();
    const { width = 1080, height = 1920 } = meta;

    if (caption && caption.trim()) {
      const safe = caption.trim()
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
      const barH = Math.round(fontSize * 2.4);
      const barY = height - barH - Math.round(height * 0.08);
      const svgText = `<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">
  <rect x="0" y="${barY}" width="${width}" height="${barH}" fill="rgba(0,0,0,0.58)"/>
  <text x="${width / 2}" y="${barY + barH / 2 + fontSize * 0.35}"
    font-family="Arial,Helvetica,sans-serif" font-size="${fontSize}" font-weight="bold"
    fill="${fontColor}" text-anchor="middle">${safe}</text>
</svg>`;
      image = image.composite([{ input: Buffer.from(svgText), top: 0, left: 0 }]);
    }

    const buf = await image.jpeg({ quality: 90 }).toBuffer();
    fs.unlink(frameFile, () => {});
    res.set('Content-Type', 'image/jpeg');
    res.set('Content-Disposition', `attachment; filename="thumbnail_${Date.now()}.jpg"`);
    res.send(buf);
  } catch (err) {
    if (fs.existsSync(frameFile)) fs.unlink(frameFile, () => {});
    console.error('[thumbnail/export-with-caption]', err);
    res.status(500).json({ error: err.message || 'Failed to generate thumbnail' });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/thumb/frame-preview
// Returns a base64 data URL of a frame (with optional overlay) for live preview.
// Body: { videoPath, timeOffset, caption?, fontSize?, fontColor? }
// Returns: { dataUrl: "data:image/jpeg;base64,..." }
// ─────────────────────────────────────────────────────────────────────────────
router.post('/frame-preview', async (req, res) => {
  const {
    videoPath,
    timeOffset = 0,
    caption = '',
    fontSize = 48,
    fontColor = '#FFFFFF',
  } = req.body;

  if (!videoPath) return res.status(400).json({ error: 'videoPath is required' });
  if (!fs.existsSync(videoPath)) return res.status(404).json({ error: `Video not found: ${videoPath}` });

  const frameFilename = `${uuid()}_preview_frame.jpg`;
  const frameFile = path.join(tempDir, frameFilename);

  try {
    await ffmpegService.thumbnail(videoPath, parseFloat(timeOffset) || 0, frameFile);
    if (!fs.existsSync(frameFile)) return res.status(500).json({ error: 'Frame extraction failed' });

    const sharp = require('sharp');
    let image = sharp(frameFile);
    const meta = await image.metadata();
    const { width = 1080, height = 1920 } = meta;

    if (caption && caption.trim()) {
      const safe = caption.trim()
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
      const barH = Math.round(fontSize * 2.4);
      const barY = height - barH - Math.round(height * 0.08);
      const svgText = `<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">
  <rect x="0" y="${barY}" width="${width}" height="${barH}" fill="rgba(0,0,0,0.58)"/>
  <text x="${width / 2}" y="${barY + barH / 2 + fontSize * 0.35}"
    font-family="Arial,Helvetica,sans-serif" font-size="${fontSize}" font-weight="bold"
    fill="${fontColor}" text-anchor="middle">${safe}</text>
</svg>`;
      image = image.composite([{ input: Buffer.from(svgText), top: 0, left: 0 }]);
    }

    const buf = await image.jpeg({ quality: 82 }).toBuffer();
    fs.unlink(frameFile, () => {});
    res.json({ dataUrl: `data:image/jpeg;base64,${buf.toString('base64')}` });
  } catch (err) {
    if (fs.existsSync(frameFile)) fs.unlink(frameFile, () => {});
    console.error('[thumbnail/frame-preview]', err);
    res.status(500).json({ error: err.message || 'Frame preview failed' });
  }
});

module.exports = router;
