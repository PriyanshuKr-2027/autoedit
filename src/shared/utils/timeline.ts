import { Timeline, Track, Clip, KeyframeTrack } from '../types/timeline';

/**
 * Returns the end frame of a clip: startFrame + durationFrames
 */
export function endFrame(clip: Clip): number {
  return clip.startFrame + clip.durationFrames;
}

/**
 * Returns the total number of frames in the timeline, which is the maximum endFrame across all clips.
 * Returns 0 if there are no tracks or clips.
 */
export function totalFrames(timeline: Timeline): number {
  let maxFrame = 0;
  for (const track of timeline.tracks) {
    for (const clip of track.clips) {
      const end = endFrame(clip);
      if (end > maxFrame) {
        maxFrame = end;
      }
    }
  }
  return maxFrame;
}

/**
 * Converts frame count to duration in seconds.
 */
export function framesToSeconds(frames: number, fps: number): number {
  return frames / fps;
}

/**
 * Converts seconds to frame count (rounded to nearest integer).
 */
export function secondsToFrames(seconds: number, fps: number): number {
  return Math.round(seconds * fps);
}

/**
 * Samples a keyframe track at a given frame number, interpolating between nearest keyframes.
 * If the track has no keyframes, returns the fallback value.
 * Supports linear, hold, and smooth (cubic Hermite) interpolations.
 */
export function sampleKeyframeTrack<T>(
  track: KeyframeTrack<T> | undefined | null,
  frame: number,
  fallback: T
): T {
  if (!track || !track.keyframes || track.keyframes.length === 0) {
    return fallback;
  }

  // Sort keyframes by frame number to guarantee order
  const keyframes = [...track.keyframes].sort((a, b) => a.frame - b.frame);

  // If before first keyframe
  if (frame <= keyframes[0].frame) {
    return keyframes[0].value;
  }

  // If after last keyframe
  if (frame >= keyframes[keyframes.length - 1].frame) {
    return keyframes[keyframes.length - 1].value;
  }

  // Find the interval containing the frame
  for (let i = 0; i < keyframes.length - 1; i++) {
    const kfA = keyframes[i];
    const kfB = keyframes[i + 1];

    if (frame >= kfA.frame && frame <= kfB.frame) {
      if (kfA.frame === kfB.frame) {
        return kfA.value;
      }

      const t = (frame - kfA.frame) / (kfB.frame - kfA.frame);
      const method = kfA.interpolation || 'linear';

      if (method === 'hold') {
        return kfA.value;
      }

      // Smoothstep interpolation mapping: t^2 * (3 - 2t)
      const factor = method === 'smooth' ? t * t * (3 - 2 * t) : t;

      const valA = kfA.value;
      const valB = kfB.value;

      // Handle simple numeric values
      if (typeof valA === 'number' && typeof valB === 'number') {
        return (valA + (valB - valA) * factor) as unknown as T;
      }

      // Handle object values (e.g., position {x, y} or scale {w, h})
      if (typeof valA === 'object' && valA !== null && typeof valB === 'object' && valB !== null) {
        const objA = valA as any;
        const objB = valB as any;
        const res: any = {};
        for (const key of Object.keys(objA)) {
          if (typeof objA[key] === 'number' && typeof objB[key] === 'number') {
            res[key] = objA[key] + (objB[key] - objA[key]) * factor;
          } else {
            res[key] = objB[key]; // non-numeric fallback
          }
        }
        return res as T;
      }

      // Fallback
      return kfB.value;
    }
  }

  return fallback;
}

/**
 * Finds a clip by ID in the timeline and returns the clip and its parent track.
 */
export function findClipById(timeline: Timeline, clipId: string): { clip: Clip; track: Track } | null {
  for (const track of timeline.tracks) {
    const clip = track.clips.find((c) => c.id === clipId);
    if (clip) {
      return { clip, track };
    }
  }
  return null;
}

/**
 * Returns all clips in the track that intersect with the frame range [startFrame, endFrame].
 */
export function clipsInRange(track: Track, startFrame: number, rangeEnd: number): Clip[] {
  return track.clips.filter((clip) => {
    const clipEnd = endFrame(clip);
    // Intersection condition: clip starts before range ends, and clip ends after range starts
    return clip.startFrame < rangeEnd && clipEnd > startFrame;
  });
}

/**
 * Calculates the frame drift of a clip relative to the reference clip in its link group.
 * Returns 0 if the clip is not linked, or if there is no drift.
 */
export function getClipDrift(clip: Clip, timeline: Timeline): number {
  if (!clip.linkGroupId || !timeline.linkGroups) {
    return 0;
  }

  const group = timeline.linkGroups[clip.linkGroupId];
  if (!group || !group.originalRelativeOffset) {
    return 0;
  }

  // Find all clips currently in the timeline that belong to this group
  const groupClips: Clip[] = [];
  for (const track of timeline.tracks) {
    for (const c of track.clips) {
      if (c.linkGroupId === clip.linkGroupId) {
        groupClips.push(c);
      }
    }
  }

  if (groupClips.length <= 1) {
    return 0;
  }

  // Find primary/reference clip in the group (lowest originalRelativeOffset among those currently on the timeline)
  let referenceClipId = '';
  let minOffset = Infinity;
  for (const cid of Object.keys(group.originalRelativeOffset)) {
    const offset = group.originalRelativeOffset[cid];
    if (groupClips.some((gc) => gc.id === cid)) {
      if (offset < minOffset) {
        minOffset = offset;
        referenceClipId = cid;
      }
    }
  }

  if (!referenceClipId || referenceClipId === clip.id) {
    return 0;
  }

  const referenceClip = groupClips.find((gc) => gc.id === referenceClipId);
  if (!referenceClip) {
    return 0;
  }

  const currentRelativeOffset = clip.startFrame - referenceClip.startFrame;
  const originalRelativeOffsetForCurrent = group.originalRelativeOffset[clip.id] || 0;
  const originalRelativeOffsetForRef = group.originalRelativeOffset[referenceClipId] || 0;
  const expectedRelativeOffset = originalRelativeOffsetForCurrent - originalRelativeOffsetForRef;

  return currentRelativeOffset - expectedRelativeOffset;
}

