import { Timeline } from '../../shared/types/timeline';
import { totalFrames } from '../../shared/utils/timeline';

export function compressTimeline(timeline: Timeline, mode: 'summary' | 'full' = 'summary'): object {
  if (mode === 'full') return timeline;

  // Summary mode: just what the LLM needs to plan an edit
  return {
    fps: timeline.fps,
    width: timeline.width,
    height: timeline.height,
    totalSeconds: totalFrames(timeline) / timeline.fps,
    tracks: timeline.tracks.map(t => ({
      id: t.id,
      type: t.type,
      name: t.name,
      clipCount: t.clips.length,
      clips: t.clips.map(c => ({
        id: c.id,
        mediaRef: c.mediaRef,
        startSec: c.startFrame / timeline.fps,
        durationSec: c.durationFrames / timeline.fps,
        speed: c.speed !== 1 ? c.speed : undefined,
        // Omit: transform, crop, keyframes, overlays (too verbose for planning)
      }))
    }))
  };
}

export function compressTranscript(words: any[], maxWords = 500): any[] {
  // If transcript is short, return full
  if (words.length <= maxWords) return words;
  
  // Otherwise: keep first 100 words (intro), last 50 words (outro),
  // and sample the middle every N words to hit maxWords target
  const first = words.slice(0, 100);
  const last = words.slice(-50);
  const middleCount = maxWords - 150;
  const middle = words.slice(100, -50);
  const step = Math.ceil(middle.length / middleCount);
  const sampledMiddle = middle.filter((_, i) => i % step === 0);
  
  return [...first, ...sampledMiddle, ...last];
}
