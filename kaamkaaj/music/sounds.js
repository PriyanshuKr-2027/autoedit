const express = require('express');
const { v4: uuid } = require('uuid');
const path = require('path');
const { searchSounds, downloadSound } = require('../services/freesoundService.js');

const router = express.Router();
const tempDir = path.join(__dirname, '..', '..', 'temp');

// GET /api/sounds/search?q=whoosh
router.get('/search', async (req, res) => {
  try {
    const results = await searchSounds(req.query.q, { limit: req.query.limit });
    res.json({ results });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// POST /api/sounds/download  { soundId }
router.post('/download', async (req, res) => {
  try {
    const name = `sfx_${uuid()}.mp3`;
    const outputPath = path.join(tempDir, name);
    await downloadSound(req.body.soundId, outputPath);
    res.json({ filePath: outputPath, audioUrl: `/temp/${name}` });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

module.exports = router;
