const express = require('express')
const router = express.Router()
const brollService = require('../services/brollService')
const sharpService = require('../services/sharpService')
const path = require('path')

// POST /api/broll/extract-from-video
router.post('/extract-from-video', async (req, res) => {
  try {
    const { videoPath, count } = req.body
    if (!videoPath) {
      return res.status(400).json({ error: 'videoPath is required' })
    }
    const clips = await brollService.extractBRollFromVideo(videoPath, count || 10)
    res.json({ clips })
  } catch (err) {
    console.error('Error in /broll/extract-from-video:', err)
    res.status(500).json({ error: err.message })
  }
})

// POST /api/broll/match
router.post('/match', async (req, res) => {
  try {
    const { words, libraryPaths } = req.body
    if (!words || !libraryPaths) {
      return res.status(400).json({ error: 'words and libraryPaths are required' })
    }
    const suggestions = await brollService.matchBRollToTranscript(words, libraryPaths)
    res.json({ suggestions })
  } catch (err) {
    console.error('Error in /broll/match:', err)
    res.status(500).json({ error: err.message })
  }
})

// POST /api/broll/thumbnail
router.post('/thumbnail', async (req, res) => {
  try {
    const { videoPath } = req.body
    if (!videoPath) {
      return res.status(400).json({ error: 'videoPath is required' })
    }
    const thumb = await sharpService.extractFrame(videoPath, 1)
    const thumbUrl = `http://localhost:3001/temp/${path.basename(thumb)}`
    res.json({ thumbUrl })
  } catch (err) {
    console.error('Error in /broll/thumbnail:', err)
    res.status(500).json({ error: err.message })
  }
})

// POST /api/broll/tag
router.post('/tag', async (req, res) => {
  try {
    const { videoPath } = req.body
    if (!videoPath) {
      return res.status(400).json({ error: 'videoPath is required' })
    }
    const caption = await brollService.tagVideo(videoPath)
    res.json({ caption })
  } catch (err) {
    console.error('Error in /broll/tag:', err)
    res.status(500).json({ error: err.message })
  }
})

module.exports = router
