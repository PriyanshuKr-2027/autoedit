// server/routes/footageSearch.js
// POST /api/footage/build-index  — build per-video search index (async, WS progress)
// POST /api/footage/search       — hybrid text+CLIP search over existing index

const express = require('express');
const router  = express.Router();
const path    = require('path');
const fs      = require('fs');
const { v4: uuid } = require('uuid');

const { runPythonScript } = require('../services/pythonBridge');

const tempDir = path.join(__dirname, '..', '..', 'temp');

// ─── helpers ──────────────────────────────────────────────────────────────────

/** Send a WebSocket message to all connected clients */
function broadcast(payload) {
  if (!global.wss) return;
  const ws = require('ws');
  const msg = JSON.stringify(payload);
  global.wss.clients.forEach((client) => {
    if (client.readyState === ws.OPEN) client.send(msg);
  });
}

/**
 * Derive a stable index path from a video path.
 * e.g. /tmp/abc.mp4  →  temp/{sha-ish}_index.json
 * We use a simple hash so the filename stays deterministic across requests.
 */
function indexPathFor(videoPath) {
  let hash = 0;
  for (let i = 0; i < videoPath.length; i++) {
    hash = Math.imul(31, hash) + videoPath.charCodeAt(i) | 0;
  }
  const id = Math.abs(hash).toString(16);
  return path.join(tempDir, `${id}_index.json`);
}

// Track in-progress build jobs so duplicate requests are deduplicated
const _buildingJobs = new Map(); // videoPath → jobId

// ─── POST /api/footage/build-index ───────────────────────────────────────────

/**
 * Body: { videoPath, wordsPath? }
 *
 * Kicks off build_footage_index.py in the background.
 * If the index already exists it returns immediately without re-building.
 * Progress is broadcast over WebSocket:
 *   { type: 'footage_index', jobId, step, ... }
 *
 * Returns: { jobId, indexPath, alreadyBuilt: bool }
 */
router.post('/build-index', async (req, res) => {
  try {
    let { videoPath, wordsPath } = req.body;

    if (!videoPath) {
      return res.status(400).json({ error: 'videoPath is required' });
    }
    const { ensureLocalVideo } = require('../services/videoStorage');
    try {
      videoPath = await ensureLocalVideo(videoPath, (percent) => {
        broadcast({ type: 'footage_index', jobId: 'index', percent, step: 'downloading_video' });
      });
    } catch (downloadErr) {
      return res.status(500).json({ error: `Failed to download remote video: ${downloadErr.message}` });
    }
    if (!fs.existsSync(videoPath)) {
      return res.status(400).json({ error: `Video file not found: ${videoPath}` });
    }

    const indexPath = indexPathFor(videoPath);

    // Already built — skip re-build
    if (fs.existsSync(indexPath)) {
      return res.json({ jobId: null, indexPath, alreadyBuilt: true });
    }

    // Already building this video — return existing job
    if (_buildingJobs.has(videoPath)) {
      return res.json({ jobId: _buildingJobs.get(videoPath), indexPath, alreadyBuilt: false });
    }

    const jobId = uuid();
    _buildingJobs.set(videoPath, jobId);

    res.json({ jobId, indexPath, alreadyBuilt: false });

    // ── run in background ────────────────────────────────────────────────────
    setImmediate(async () => {
      try {
        broadcast({ type: 'footage_index', jobId, step: 'starting', percent: 0 });

        const args = [videoPath, indexPath];
        if (wordsPath && fs.existsSync(wordsPath)) {
          args.push('--words', wordsPath);
        }

        broadcast({ type: 'footage_index', jobId, step: 'detecting_scenes', percent: 10 });

        // Timeout: 20 min — large videos with many scenes + Florence + CLIP can be slow
        const result = await runPythonScript('build_footage_index.py', args, 1200000);

        broadcast({
          type: 'footage_index_done',
          jobId,
          indexPath,
          chunkCount: result.chunkCount || 0,
          sceneCount: result.sceneCount || 0,
          percent: 100,
        });

        console.log(`[footage/build-index] Done: ${result.chunkCount} chunks for ${videoPath}`);
      } catch (err) {
        console.error(`[footage/build-index] Error for job ${jobId}:`, err.message);
        broadcast({ type: 'footage_index_error', jobId, error: err.message });
      } finally {
        _buildingJobs.delete(videoPath);
      }
    });

  } catch (err) {
    console.error('[footage/build-index]', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ─── POST /api/footage/search ─────────────────────────────────────────────────

/**
 * Body: { videoPath, query, topK? }
 *
 * Runs search_footage.py synchronously (typically < 2 s on CPU once CLIP is warm).
 *
 * Returns: { results: [{ start, end, transcript, visualCaption, score }] }
 *   or:    { needsIndex: true }  — if the index hasn't been built yet
 */
router.post('/search', async (req, res) => {
  try {
    const { videoPath, query, topK = 5 } = req.body;

    if (!videoPath) return res.status(400).json({ error: 'videoPath is required' });
    if (!query)     return res.status(400).json({ error: 'query is required' });

    const indexPath = indexPathFor(videoPath);

    if (!fs.existsSync(indexPath)) {
      return res.json({ needsIndex: true, results: [] });
    }

    const args = [indexPath, query, '--topK', String(topK)];
    const result = await runPythonScript('search_footage.py', args, 60000);

    res.json({ results: result.results || [] });

  } catch (err) {
    console.error('[footage/search]', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ─── GET /api/footage/index-status ────────────────────────────────────────────

/**
 * Query: ?videoPath=...
 * Returns: { exists: bool, indexPath, building: bool, jobId? }
 */
router.get('/index-status', (req, res) => {
  const { videoPath } = req.query;
  if (!videoPath) return res.status(400).json({ error: 'videoPath is required' });

  const indexPath = indexPathFor(videoPath);
  const exists    = fs.existsSync(indexPath);
  const building  = _buildingJobs.has(videoPath);

  res.json({
    exists,
    indexPath: exists ? indexPath : null,
    building,
    jobId: building ? _buildingJobs.get(videoPath) : null,
  });
});

module.exports = router;
