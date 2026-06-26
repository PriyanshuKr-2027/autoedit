// server/services/elevenLabsService.js
// Service layer for list voices and generate speech from ElevenLabs.

const ELEVENLABS_KEY = process.env.ELEVENLABS_API_KEY;
const BASE_URL = 'https://api.elevenlabs.io/v1';
const fs = require('fs');

async function listVoices() {
  if (!ELEVENLABS_KEY) {
    throw new Error('ElevenLabs API Key not configured');
  }
  const res = await fetch(`${BASE_URL}/voices`, {
    headers: { 'xi-api-key': ELEVENLABS_KEY }
  });
  if (!res.ok) throw new Error(`ElevenLabs error: ${res.status} ${await res.text()}`);
  const data = await res.json();
  return data.voices.map(v => ({
    id: v.voice_id,
    name: v.name,
    previewUrl: v.preview_url
  }));
}

async function generateSpeech(text, voiceId, outputPath) {
  if (!ELEVENLABS_KEY) {
    throw new Error('ElevenLabs API Key not configured');
  }
  const res = await fetch(`${BASE_URL}/text-to-speech/${voiceId}`, {
    method: 'POST',
    headers: {
      'xi-api-key': ELEVENLABS_KEY,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      text,
      model_id: 'eleven_multilingual_v2',
      voice_settings: { stability: 0.5, similarity_boost: 0.75 },
    }),
  });
  if (!res.ok) throw new Error(`ElevenLabs error: ${res.status} ${await res.text()}`);
  const buffer = await res.arrayBuffer();
  fs.writeFileSync(outputPath, Buffer.from(buffer));
  return outputPath;
}

module.exports = {
  listVoices,
  generateSpeech
};
