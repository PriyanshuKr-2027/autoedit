// server/services/piperService.js
// Local Piper TTS generation. Spawns piper binary if present.

const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

function generateSpeechLocal(text, outputPath, voice = 'en_US-amy-medium') {
  return new Promise((resolve, reject) => {
    // Piper binary location. Resolve relative to root.
    const binPath = path.resolve('./bin/piper');
    const modelPath = path.resolve(`./bin/voices/${voice}.onnx`);

    if (!fs.existsSync(binPath)) {
      return reject(new Error('Local Piper binary not found or not configured in this environment. Please ensure the binary is placed at ./bin/piper.'));
    }
    if (!fs.existsSync(modelPath)) {
      return reject(new Error(`Local voice model file not found at ${modelPath} for voice ${voice}.`));
    }

    const proc = spawn(binPath, ['--model', modelPath, '--output_file', outputPath]);
    proc.stdin.write(text);
    proc.stdin.end();

    proc.on('close', code => {
      if (code === 0) {
        resolve(outputPath);
      } else {
        reject(new Error(`Piper binary exited with code ${code}`));
      }
    });

    proc.on('error', err => {
      reject(new Error(`Failed to start Piper process: ${err.message}`));
    });
  });
}

module.exports = {
  generateSpeechLocal
};
