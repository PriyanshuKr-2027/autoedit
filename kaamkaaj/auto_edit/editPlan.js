const express = require('express');
const { buildEditPlanContext } = require('../services/editPlanContext');
const { generateEditPlan } = require('../services/editPlanGenerator');

const router = express.Router();

// POST /api/editplan/generate
// Body: { videoPath, contentType, editingStyle, userInstruction, scopeStart, scopeEnd }
router.post('/generate', async (req, res) => {
  try {
    const { videoPath, contentType, editingStyle, userInstruction, scopeStart, scopeEnd } = req.body;
    if (!videoPath) {
      return res.status(400).json({ error: 'videoPath is required' });
    }
    const context = await buildEditPlanContext(videoPath, { contentType, editingStyle, userInstruction });
    const { plan, provider } = await generateEditPlan(context, { scopeStart, scopeEnd });
    res.json({ plan, provider, contextSummary: summarizeContextForUI(context) });
  } catch (e) {
    console.error('[editplan/generate] Error:', e);
    res.status(500).json({ error: e.message });
  }
});

function summarizeContextForUI(context) {
  // Tells the Plan Review UI which signals were actually available
  return {
    hasTranscript: !!context.transcript,
    hasScenes: !!context.scenes,
    hasSpeakers: !!context.speakers,
    hasBeats: !!context.beats,
    hasEmotion: !!(context.faceEmotion || context.voiceEmotion),
    hasSceneCaptions: !!context.sceneCaptions,
  };
}

module.exports = router;
