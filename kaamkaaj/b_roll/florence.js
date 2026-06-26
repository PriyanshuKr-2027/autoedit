// server/routes/florence.js
// Express router for Florence-2 image tagging.

const express = require('express');
const router = express.Router();
const fs = require('fs');
const { runPythonScript } = require('../services/pythonBridge');

// POST /api/florence/tag
router.post('/tag', async (req, res) => {
  try {
    const { imagePath, task } = req.body;
    if (!imagePath) {
      return res.status(400).json({ error: 'Missing imagePath parameter' });
    }
    if (!fs.existsSync(imagePath)) {
      return res.status(400).json({ error: `Image file not found: ${imagePath}` });
    }

    const taskName = task || 'DETAILED_CAPTION';
    const result = await runPythonScript('florence_tag.py', [imagePath, '--task', taskName], 120000);

    if (result.error) {
      return res.status(500).json({ error: result.error });
    }

    // Typical Florence-2 response key is `<TASK_NAME>` (e.g. `<DETAILED_CAPTION>`)
    const key = `<${taskName}>`;
    const data = result[key] || result[Object.keys(result)[0]] || '';

    if (taskName === 'DETAILED_CAPTION' || taskName === 'CAPTION') {
      res.json({ caption: typeof data === 'string' ? data : JSON.stringify(data) });
    } else if (taskName === 'OCR') {
      res.json({ ocrText: typeof data === 'string' ? data : (data.ocrText || JSON.stringify(data)) });
    } else {
      res.json({ regions: data });
    }
  } catch (err) {
    console.error('Florence-2 tagging execution failed:', err);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
