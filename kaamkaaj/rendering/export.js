const express = require('express');
const router = require('express').Router();
const path = require('path');
const fs = require('fs');
const { v4: uuidv4 } = require('uuid');
const bullQueue = require('../services/bullQueue');

const tempDir = path.join(__dirname, '..', '..', 'temp');

// POST /api/export/start-batch
router.post('/start-batch', async (req, res) => {
  try {
    const { clips = [] } = req.body;
    const jobIds = [];

    for (const clip of clips) {
      if (!bullQueue.exportQueue) {
        throw new Error('Export queue is not initialized');
      }

      let captionPath = clip.captionPath || null;

      // If client sent raw assContent, write it to a temp file
      if (clip.assContent) {
        const assFilename = `${uuidv4()}_subtitles.ass`;
        captionPath = path.join(tempDir, assFilename);
        fs.writeFileSync(captionPath, clip.assContent, 'utf8');
      }

      const job = await bullQueue.exportQueue.add({
        clipPath: clip.clipPath,
        captionPath: captionPath,
        effectsChain: clip.effectsChain,
        exportSettings: clip.exportSettings || {}
      });
      jobIds.push(job.id);
    }

    res.json({ jobIds });
  } catch (err) {
    console.error('Error in POST /api/export/start-batch:', err);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
