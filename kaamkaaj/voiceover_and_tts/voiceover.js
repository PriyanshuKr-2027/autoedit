// server/routes/voiceover.js
// Express routes for voiceover listing and generation.

const express = require('express');
const router = express.Router();
const { listVoices } = require('../services/elevenLabsService');
const { generateVoiceover } = require('../services/ttsRouter');

// GET /api/voiceover/voices
router.get('/voices', async (req, res) => {
  const localVoices = [
    { id: 'en_US-amy-medium', name: 'Piper - Amy (Medium) [Local]', provider: 'piper' },
    { id: 'en_US-ryan-medium', name: 'Piper - Ryan (Medium) [Local]', provider: 'piper' },
    { id: 'en_US-lessac-medium', name: 'Piper - Lessac (Medium) [Local]', provider: 'piper' }
  ];

  try {
    if (process.env.ELEVENLABS_API_KEY) {
      const elVoices = await listVoices();
      const formattedElVoices = elVoices.map(v => ({
        id: v.id,
        name: `${v.name} [ElevenLabs]`,
        previewUrl: v.previewUrl,
        provider: 'elevenlabs'
      }));
      return res.json([...formattedElVoices, ...localVoices]);
    }
    return res.json(localVoices);
  } catch (err) {
    console.error('Failed to list ElevenLabs voices, falling back to local list:', err);
    return res.json(localVoices);
  }
});

// POST /api/voiceover/generate
router.post('/generate', async (req, res) => {
  try {
    const { text, voiceId, provider } = req.body;
    if (!text) {
      return res.status(400).json({ error: 'Missing text parameter' });
    }

    const options = {
      provider
    };

    if (provider === 'elevenlabs') {
      options.voiceId = voiceId;
    } else {
      options.voice = voiceId;
    }

    const result = await generateVoiceover(text, options);
    res.json(result);
  } catch (err) {
    console.error('Error generating voiceover:', err);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
