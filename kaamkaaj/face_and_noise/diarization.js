// server/routes/diarization.js
// Express router for speaker diarization.

const express = require('express');
const router = express.Router();
const path = require('path');
const fs = require('fs');
const { runPythonScript } = require('../services/pythonBridge');

// POST /api/diarization/run
router.post('/run', async (req, res) => {
  try {
    const { audioPath, minSpeakers, maxSpeakers } = req.body;
    if (!audioPath) {
      return res.status(400).json({ error: 'Missing audioPath parameter' });
    }
    if (!fs.existsSync(audioPath)) {
      return res.status(400).json({ error: `Audio file not found: ${audioPath}` });
    }

    const flags = [];
    if (minSpeakers !== undefined && minSpeakers !== null) {
      flags.push('--minSpeakers', String(minSpeakers));
    }
    if (maxSpeakers !== undefined && maxSpeakers !== null) {
      flags.push('--maxSpeakers', String(maxSpeakers));
    }

    // Execute diarize.py Python script
    const result = await runPythonScript('diarize.py', [audioPath, ...flags], 180000);

    if (result.error) {
      return res.status(500).json({ error: result.error });
    }

    res.json({
      segments: result.segments || [],
      speakerCount: result.speakerCount || 0
    });
  } catch (err) {
    console.error('Speaker diarization execution failed:', err);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
