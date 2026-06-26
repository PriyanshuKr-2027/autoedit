// server/services/ttsRouter.js
// Voiceover generation service.

const path = require('path');
const fs = require('fs');
const { generateSpeech } = require('./elevenLabsService');
const { generateSpeechLocal } = require('./piperService');
const { convertToMp3, getVideoInfo } = require('./ffmpeg');

async function generateVoiceover(text, options = {}) {
  const name = `vo_${Date.now()}.mp3`;
  const tempDir = path.resolve('./temp');
  if (!fs.existsSync(tempDir)) {
    fs.mkdirSync(tempDir, { recursive: true });
  }
  const outputPath = path.join(tempDir, name);
  let provider = 'piper';

  if (process.env.ELEVENLABS_API_KEY && options.provider !== 'local') {
    try {
      // Use default voice id if none provided
      const voiceId = options.voiceId || '21m00Tcm4TlvDq8ikWAM'; // Rachel (default ElevenLabs voice)
      await generateSpeech(text, voiceId, outputPath);
      provider = 'elevenlabs';
    } catch (e) {
      console.warn(`ElevenLabs TTS failed, falling back to local: ${e.message}`);
      /* fall through to local */
    }
  }

  if (provider === 'piper') {
    const wavPath = outputPath.replace('.mp3', '.wav');
    await generateSpeechLocal(text, wavPath, options.voice || 'en_US-amy-medium');
    // convert to mp3 via existing ffmpeg pipeline
    await convertToMp3(wavPath, outputPath);

    // Clean up the temporary wav file
    try {
      if (fs.existsSync(wavPath)) {
        fs.unlinkSync(wavPath);
      }
    } catch (err) {
      console.error('Failed to unlink temporary wav file:', err);
    }
  }

  // Retrieve duration using ffprobe
  let duration = 5;
  try {
    const info = await getVideoInfo(outputPath);
    duration = info.duration || 5;
  } catch (err) {
    console.error('Failed to get voiceover audio duration:', err);
  }

  return { filePath: outputPath, audioUrl: `/temp/${name}`, provider, duration };
}

module.exports = {
  generateVoiceover
};
