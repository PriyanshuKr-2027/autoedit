const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');

const tempDir = path.join(__dirname, '..', '..', 'temp');

if (!fs.existsSync(tempDir)) {
  fs.mkdirSync(tempDir, { recursive: true });
}

/**
 * Ensures that the video is locally accessible on the server.
 * If the input path is an HTTP/HTTPS URL, it downloads the video using yt-dlp
 * to a hashed local file in the temp directory, caching it for subsequent calls.
 * 
 * @param {string} videoPath - Local path or HTTP URL to the video
 * @param {function} [onProgress] - Optional progress callback
 * @returns {Promise<string>} - The absolute local path to the video
 */
async function ensureLocalVideo(videoPath, onProgress) {
  if (!videoPath) return videoPath;

  const isUrl = videoPath.startsWith('http://') || videoPath.startsWith('https://');
  if (!isUrl) {
    return videoPath; // Already a local path
  }

  // Generate a stable local filename based on the URL hash
  const hash = crypto.createHash('md5').update(videoPath).digest('hex');
  const localFilename = `downloaded_${hash}.mp4`;
  const localPath = path.join(tempDir, localFilename);

  if (fs.existsSync(localPath)) {
    console.log(`[videoStorage] Local cache hit for URL: ${localPath}`);
    return localPath;
  }

  console.log(`[videoStorage] Downloading remote video to local cache: ${localPath}`);
  
  return new Promise((resolve, reject) => {
    // Limit to 720p to save bandwidth/disk space and speed up download
    const args = [
      '-f', 'bestvideo[height<=720]+bestaudio/best[height<=720]/best',
      '--merge-output-format', 'mp4',
      '-o', localPath,
      videoPath
    ];

    const ytDlp = spawn('yt-dlp', args);
    let errorOutput = '';

    ytDlp.stderr.on('data', (data) => {
      errorOutput += data.toString();
    });

    ytDlp.stdout.on('data', (data) => {
      const text = data.toString();
      const match = text.match(/\[download\]\s+(\d+(?:\.\d+)?)%/);
      if (match && onProgress) {
        const percent = Math.round(parseFloat(match[1]));
        onProgress(percent);
      }
    });

    ytDlp.on('close', (code) => {
      if (code === 0 && fs.existsSync(localPath)) {
        console.log(`[videoStorage] Download completed successfully: ${localPath}`);
        resolve(localPath);
      } else {
        reject(new Error(`yt-dlp download failed with code ${code}. Error: ${errorOutput}`));
      }
    });
  });
}

module.exports = {
  ensureLocalVideo
};
