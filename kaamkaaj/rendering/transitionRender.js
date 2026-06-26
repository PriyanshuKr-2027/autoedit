const express = require('express');
const router = express.Router();
const { renderMedia, selectComposition } = require('@remotion/renderer');
const path = require('path');
const fs = require('fs');
const remotionBundleCache = require('../services/remotionBundleCache');

const tempDir = path.join(__dirname, '..', '..', 'temp');

router.post('/render-remotion', async (req, res) => {
  const { recipe, userMedia, outputFilename, backgroundVideoPath, jobId } = req.body;

  const sendProgress = (percent, message = '') => {
    if (jobId && global.broadcastProgress) {
      global.broadcastProgress(jobId, Math.min(100, Math.max(0, Math.round(percent))));
    }
  };

  sendProgress(5, 'Preparing Remotion renderer...');

  try {
    const bundleUrl = await remotionBundleCache.getBundleUrl((progress, status) => {
      // Map bundling progress to 5% - 40% range
      sendProgress(5 + Math.round(progress * 35), status);
    });

    const { recipeToRemotionProps } = require('../../apps/web/src/remotion/transitionClone/utils/recipeToProps');
    const inputProps = recipeToRemotionProps(recipe, userMedia);

    const composition = await selectComposition({
      serveUrl: bundleUrl,
      id: 'TransitionClone',
      inputProps
    });

    const resolvedOutputFilename = outputFilename.toLowerCase().endsWith('.mp4')
      ? outputFilename
      : `${outputFilename}.mp4`;
    const outputPath = path.join(tempDir, resolvedOutputFilename);

    await renderMedia({
      composition,
      serveUrl: bundleUrl,
      codec: 'h264',
      outputLocation: outputPath,
      inputProps,
      crf: 18,
      jpegQuality: 90,
      onProgress: ({ progress }) => {
        sendProgress(40 + Math.round(progress * 55), 'Rendering...');
      }
    });

    sendProgress(100, 'Rendering completed!');

    if (jobId && global.broadcastDone) {
      global.broadcastDone(jobId, resolvedOutputFilename);
    }

    return res.json({
      success: true,
      renderer: 'remotion',
      downloadUrl: `/temp/${resolvedOutputFilename}`
    });

  } catch (remotionError) {
    console.error('[TransitionRender] Remotion failed, falling back to FFmpeg:', remotionError.message);
    sendProgress(5, 'Switching to FFmpeg renderer...');

    try {
      const PORT = process.env.PORT || 3001;
      const response = await fetch(`http://localhost:${PORT}/api/transitions/render`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          recipe,
          userMedia,
          backgroundVideoPath,
          outputFilename,
          jobId
        })
      });

      if (!response.ok) {
        throw new Error(`FFmpeg fallback request failed with status ${response.status}`);
      }

      const result = await response.json();
      return res.json({
        success: true,
        renderer: 'ffmpeg',
        downloadUrl: result.downloadUrl
      });
    } catch (ffmpegError) {
      console.error('[TransitionRender] FFmpeg fallback failed:', ffmpegError.message);
      if (jobId && global.broadcastError) {
        global.broadcastError(jobId, ffmpegError.message);
      }
      return res.status(500).json({ success: false, error: ffmpegError.message });
    }
  }
});

module.exports = router;
