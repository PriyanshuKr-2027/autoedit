const express = require('express');
const router = express.Router();
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const { v4: uuid } = require('uuid');
const { runPythonScript } = require('../services/pythonBridge');
const { getVideoInfo } = require('../services/ffmpeg');

const tempDir = path.join(__dirname, '..', '..', 'temp');
if (!fs.existsSync(tempDir)) {
  fs.mkdirSync(tempDir, { recursive: true });
}

// Configure multer storage for audio
const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, tempDir);
  },
  filename: function (req, file, cb) {
    const id = uuid();
    const safeName = file.originalname.replace(/[^a-zA-Z0-9.\-_]/g, '_');
    cb(null, `${id}_${safeName}`);
  }
});

const upload = multer({
  storage: storage,
  limits: {
    fileSize: 500 * 1024 * 1024 // 500MB
  },
  fileFilter: function (req, file, cb) {
    const ext = path.extname(file.originalname).toLowerCase();
    const allowedExts = ['.mp3', '.wav', '.m4a', '.aac'];
    if (allowedExts.includes(ext)) {
      cb(null, true);
    } else {
      cb(new Error(`Invalid file type: ${ext}. Only MP3, WAV, M4A, and AAC are allowed.`));
    }
  }
});

// POST /api/audio/beats
router.post('/beats', async (req, res) => {
  try {
    const { audioPath } = req.body;
    if (!audioPath) {
      return res.status(400).json({ error: 'Missing audioPath' });
    }
    if (!fs.existsSync(audioPath)) {
      return res.status(400).json({ error: `Audio file not found: ${audioPath}` });
    }

    const result = await runPythonScript('librosa_beat.py', [audioPath], 60000);
    res.json({
      bpm: result.bpm,
      beats: result.beats || [],
      beatCount: (result.beats || []).length
    });
  } catch (err) {
    console.error('Error in /beats:', err);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/audio/beats-with-energy
router.post('/beats-with-energy', async (req, res) => {
  try {
    const { audioPath } = req.body;
    if (!audioPath) {
      return res.status(400).json({ error: 'Missing audioPath' });
    }
    if (!fs.existsSync(audioPath)) {
      return res.status(400).json({ error: `Audio file not found: ${audioPath}` });
    }

    const result = await runPythonScript('librosa_beat.py', [audioPath, '--energy'], 60000);
    res.json({
      bpm: result.bpm,
      beats: result.beats || [],
      energyBySecond: result.energyBySecond || []
    });
  } catch (err) {
    console.error('Error in /beats-with-energy:', err);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/audio/silence
router.post('/silence', async (req, res) => {
  try {
    const { audioPath, threshold, minDuration } = req.body;
    if (!audioPath) {
      return res.status(400).json({ error: 'Missing audioPath' });
    }
    if (!fs.existsSync(audioPath)) {
      return res.status(400).json({ error: `Audio file not found: ${audioPath}` });
    }

    const tVal = threshold !== undefined ? threshold : 0.02;
    const durVal = minDuration !== undefined ? minDuration : 0.5;

    const result = await runPythonScript('librosa_silence.py', [audioPath, String(tVal), String(durVal)], 60000);
    res.json({
      silenceRanges: result.silenceRanges || [],
      totalSilence: result.totalSilence || 0,
      count: (result.silenceRanges || []).length
    });
  } catch (err) {
    console.error('Error in /silence:', err);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/audio/pedalboard-master
router.post('/pedalboard-master', async (req, res) => {
  try {
    const { audioPath, targetLufs } = req.body;
    if (!audioPath) {
      return res.status(400).json({ error: 'Missing audioPath' });
    }
    if (!fs.existsSync(audioPath)) {
      return res.status(400).json({ error: `Audio file not found: ${audioPath}` });
    }

    const tempDir = path.join(__dirname, '..', '..', 'temp');
    if (!fs.existsSync(tempDir)) {
      fs.mkdirSync(tempDir, { recursive: true });
    }

    const masteredFilename = `${uuid()}_mastered.wav`;
    const outputPath = path.join(tempDir, masteredFilename);
    const targetLufsVal = targetLufs !== undefined ? targetLufs : -14;

    const result = await runPythonScript('pedalboard_master.py', [audioPath, outputPath, String(targetLufsVal)], 60000);
    
    res.json({
      masteredPath: outputPath,
      masteredUrl: `/temp/${masteredFilename}`,
      lufs: result.lufs
    });
  } catch (err) {
    console.error('Error in /pedalboard-master:', err);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/audio/music-upload
router.post('/music-upload', (req, res, next) => {
  upload.single('music')(req, res, function (err) {
    if (err instanceof multer.MulterError) {
      return res.status(400).json({ error: `Multer Error: ${err.message}` });
    } else if (err) {
      return res.status(400).json({ error: err.message });
    }
    next();
  });
}, async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No music file uploaded.' });
    }

    const { path: filePath, filename } = req.file;

    // Get duration using ffprobe
    const info = await getVideoInfo(filePath);

    res.json({
      filePath,
      audioUrl: `/temp/${filename}`,
      filename,
      duration: info.duration
    });
  } catch (err) {
    console.error('Music upload error:', err);
    if (req.file && req.file.path && fs.existsSync(req.file.path)) {
      try {
        fs.unlinkSync(req.file.path);
      } catch (cleanupErr) {
        console.error('Error cleaning up file after failure:', cleanupErr);
      }
    }
    res.status(500).json({ error: err.message });
  }
});

// POST /api/audio/duck
router.post('/duck', async (req, res) => {
  try {
    const { speechAudioPath, musicAudioPath, outputName, duckLevel } = req.body;
    if (!speechAudioPath || !musicAudioPath) {
      return res.status(400).json({ error: 'Missing speechAudioPath or musicAudioPath' });
    }
    if (!fs.existsSync(speechAudioPath)) {
      return res.status(400).json({ error: `Speech audio file not found: ${speechAudioPath}` });
    }
    if (!fs.existsSync(musicAudioPath)) {
      return res.status(400).json({ error: `Music audio file not found: ${musicAudioPath}` });
    }

    const uniqueId = uuid();
    const safeOutputName = outputName 
      ? outputName.replace(/[^a-zA-Z0-9.\-_]/g, '_') 
      : `ducked_${uniqueId}.wav`;
    
    // Ensure file extension is present
    const finalFilename = path.extname(safeOutputName) ? safeOutputName : `${safeOutputName}.wav`;
    const outputPath = path.join(tempDir, finalFilename);
    const duckLevelVal = duckLevel !== undefined ? duckLevel : 0.15;

    const result = await runPythonScript(
      'audio_duck.py',
      [speechAudioPath, musicAudioPath, outputPath, String(duckLevelVal)],
      60000
    );

    res.json({
      outputPath: result.outputPath,
      outputUrl: `/temp/${path.basename(result.outputPath)}`,
      duckPoints: result.duckPoints || []
    });
  } catch (err) {
    console.error('Error in /duck:', err);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
