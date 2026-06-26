import { Track } from '../../shared/types/timeline';
import { RULER_HEIGHT, getTrackLayout, TRACK_HEIGHT } from './timelineRenderer';

export type HitTestResult =
  | { type: 'ruler'; frame: number }
  | { type: 'clipTrimLeft'; clipId: string; trackId: string; frame: number }
  | { type: 'clipTrimRight'; clipId: string; trackId: string; frame: number }
  | { type: 'clipBody'; clipId: string; trackId: string; frame: number }
  | { type: 'fadeIn'; clipId: string; trackId: string; frame: number }
  | { type: 'fadeOut'; clipId: string; trackId: string; frame: number }
  | { type: 'volumeKeyframe'; clipId: string; trackId: string; keyframeIndex: number; frame: number }
  | { type: 'transition'; transitionId: string; trackId: string; frame: number }
  | { type: 'transitionCut'; clipAId: string; clipBId: string; trackId: string; frame: number }
  | { type: 'transitionOverlap'; clipAId: string; clipBId: string }
  | { type: 'trackEmpty'; trackId: string; frame: number }
  | { type: 'empty' };

export function hitTest(
  x: number,
  y: number,
  tracks: Track[],
  pixelsPerFrame: number,
  scrollX: number,
  scrollY: number
): HitTestResult {
  const frame = scrollX + x / pixelsPerFrame;

  // 1. Check Ruler hit
  if (y < RULER_HEIGHT) {
    return { type: 'ruler', frame };
  }

  const paddingY = 4;
  const clipHeight = TRACK_HEIGHT - paddingY * 2;
  const wedgeHeight = 16;

  // 1.5 Check Transition overlap zones hit
  const transitions = (window as any).__transitionStoreState?.transitions || [];
  if (transitions.length > 0) {
    for (let index = 0; index < tracks.length; index++) {
      const track = tracks[index];
      const layout = getTrackLayout(tracks, index);
      const trackTop = layout.top - scrollY;
      const trackBottom = trackTop + layout.height;

      if (y >= trackTop && y < trackBottom) {
        const trackTransitions = transitions.filter((t: any) => t.trackId === track.id);
        for (const t of trackTransitions) {
          const clipA = track.clips.find((c) => c.id === t.betweenClipA);
          const clipB = track.clips.find((c) => c.id === t.betweenClipB);
          if (!clipA || !clipB) continue;

          const leftPx = (clipB.startFrame - scrollX) * pixelsPerFrame;
          const rightPx = (clipA.startFrame + clipA.durationFrames - scrollX) * pixelsPerFrame;

          if (x >= leftPx && x < rightPx) {
            return {
              type: 'transitionOverlap',
              clipAId: clipA.id,
              clipBId: clipB.id
            };
          }
        }
      }
    }
  }

  // 1.75 Check Adjacent Cut Point hits (to create new transitions)
  for (let index = 0; index < tracks.length; index++) {
    const track = tracks[index];
    const layout = getTrackLayout(tracks, index);
    const trackTop = layout.top - scrollY;
    const trackBottom = trackTop + layout.height;

    if (y >= trackTop && y < trackBottom) {
      const sorted = [...track.clips].sort((a, b) => a.startFrame - b.startFrame);
      for (let i = 0; i < sorted.length - 1; i++) {
        const clipA = sorted[i];
        const clipB = sorted[i + 1];
        if (clipB.startFrame === clipA.startFrame + clipA.durationFrames) {
          const cutX = (clipB.startFrame - scrollX) * pixelsPerFrame;
          if (Math.abs(x - cutX) <= 8) {
            return {
              type: 'transitionCut',
              clipAId: clipA.id,
              clipBId: clipB.id,
              trackId: track.id,
              frame
            };
          }
        }
      }
    }
  }

  // 2. Check Track hits
  for (let index = 0; index < tracks.length; index++) {
    const track = tracks[index];
    const layout = getTrackLayout(tracks, index);
    const trackTop = layout.top - scrollY;
    const trackBottom = trackTop + layout.height;

    const currentTrackHeight = layout.height;
    const clipHeight = currentTrackHeight - paddingY * 2;

    if (y >= trackTop && y < trackBottom) {
      // Find if we hit a clip in this track
      for (const clip of track.clips) {
        const clipLeftPx = (clip.startFrame - scrollX) * pixelsPerFrame;
        const clipRightPx = clipLeftPx + clip.durationFrames * pixelsPerFrame;

        if (x >= clipLeftPx && x < clipRightPx) {
          const clipY = trackTop + paddingY;

          // A. Check Volume Keyframes (only for audio tracks)
          if (track.type === 'audio' && clip.volumeTrack?.keyframes) {
            const keyframes = clip.volumeTrack.keyframes;
            for (let kfIdx = 0; kfIdx < keyframes.length; kfIdx++) {
              const kf = keyframes[kfIdx];
              const x_kf = (clip.startFrame + kf.frame - scrollX) * pixelsPerFrame;
              const y_kf = clipY + clipHeight * (1 - kf.value / 2);
              
              if (Math.abs(x - x_kf) <= 6 && Math.abs(y - y_kf) <= 6) {
                return {
                  type: 'volumeKeyframe',
                  clipId: clip.id,
                  trackId: track.id,
                  keyframeIndex: kfIdx,
                  frame: kf.frame
                };
              }
            }
          }

          // B. Check Fade Handles
          const fadeInPx = (clip.fadeInFrames ?? 0) * pixelsPerFrame;
          const fadeOutPx = (clip.fadeOutFrames ?? 0) * pixelsPerFrame;

          // Fade-in triangle pointing right
          const wIn = Math.max(8, fadeInPx);
          if (x >= clipLeftPx && x <= clipLeftPx + wIn) {
            const relX = x - clipLeftPx;
            const maxVal = wedgeHeight * (1 - relX / wIn);
            if (y >= clipY && y <= clipY + maxVal) {
              return { type: 'fadeIn', clipId: clip.id, trackId: track.id, frame };
            }
          }

          // Fade-out triangle pointing left
          const wOut = Math.max(8, fadeOutPx);
          if (x <= clipRightPx && x >= clipRightPx - wOut) {
            const relX = clipRightPx - x;
            const maxVal = wedgeHeight * (1 - relX / wOut);
            if (y >= clipY && y <= clipY + maxVal) {
              return { type: 'fadeOut', clipId: clip.id, trackId: track.id, frame };
            }
          }

          // C. Check Trim Handles (within 6px of borders)
          if (x - clipLeftPx <= 6) {
            return { type: 'clipTrimLeft', clipId: clip.id, trackId: track.id, frame };
          } else if (clipRightPx - x <= 6) {
            return { type: 'clipTrimRight', clipId: clip.id, trackId: track.id, frame };
          }

          // D. Fallback to Clip Body
          return { type: 'clipBody', clipId: clip.id, trackId: track.id, frame };
        }
      }

      // Hit track background
      return { type: 'trackEmpty', trackId: track.id, frame };
    }
  }

  return { type: 'empty' };
}
