# IMPL-09: AI Shorts Clips Review

This plan details the curation, selection, and review of AI-generated vertical short clips from long-form video inputs. It provides a split-view workspace where users can review highlights, adjust crops, edit transcripts, and export 9:16 shorts.

## Technical Design

### 1. Highlight Detection & Segmentation

The AI Director runs interest-score and speech-density queries to detect highlight moments in the long-form video:

- **Interest Score**: Florence-2 object density + voice pitch and emotion scoring.
- **Duration**: Clips are segmented into 15s to 60s windows containing complete sentences.

Backend service endpoint `/detect-highlights` returns:
```json
{
  "highlights": [
    {
      "id": "hl_1",
      "startSec": 45.2,
      "endSec": 72.8,
      "score": 0.94,
      "transcript": "So here is the most interesting part about antigravity...",
      "focalX": 0.45,
      "focalY": 0.52
    }
  ]
}
```

### 2. Vertical Reframing (9:16)

Shorts require vertical cropping. We will use the `smart-reframe` endpoint to track faces/objects and generate active keyframes on the clip's `centerX` transform:

```typescript
export async function autoReframeClip(clip: Clip, videoPath: string): Promise<void> {
  const result = await callPython('/smart-reframe', {
    videoPath,
    startSec: clip.startFrame / 30,
    durationSec: clip.durationFrames / 30,
    targetAspect: 9/16
  });
  
  // Apply keyframes to clip.positionTrack
  clip.positionTrack = result.keyframes.map(k => ({
    frame: k.frame,
    value: { x: k.centerX, y: 0.5 }
  }));
}
```

### 3. Shorts Curation UI Panel

We will add a new **"AI Shorts Creator"** panel to the workspace.

- **Left Column: Highlights List**: Cards sorted by interest score with duration, transcript summary, and a play/preview button.
- **Center: Split Player**: Shows 9:16 portrait viewport overlaying the source 16:9 canvas. Contains a slider to manually adjust focal tracking.
- **Right Column: Subtitle Styles & Captions**: Fast styling presets (TikTokBold, NeonPop) and text editor to adjust individual subtitle words.
- **Export Action**: Single-click "Export Short" renders the highlighted segment directly to 9:16.
