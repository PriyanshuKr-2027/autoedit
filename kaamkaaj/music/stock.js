// server/routes/stock.js
// Express routes for searching and downloading stock video footage.

const express = require('express');
const { v4: uuid } = require('uuid');
const path = require('path');
const { searchStockFootage, downloadStockClip } = require('../services/stockFootageService.js');

const router = express.Router();

// GET /api/stock/search?q=hiking+mountains
router.get('/search', async (req, res) => {
  try {
    const results = await searchStockFootage(req.query.q, req.query.limit || 6);
    res.json({ results });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// POST /api/stock/download  { downloadUrl, source }
router.post('/download', async (req, res) => {
  try {
    const name = `stock_${uuid()}.mp4`;
    const outputPath = path.resolve('./temp', name);
    await downloadStockClip(req.body.downloadUrl, outputPath);
    res.json({ filePath: outputPath, videoUrl: `/temp/${name}` });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

module.exports = router;
