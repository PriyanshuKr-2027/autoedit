import { useTimelineStore } from '../store/timelineStore';
import { Clip, Track } from '../../shared/types/timeline';

// Animation state
export const flashAnimations = new Map<string, number>(); // clipId -> startTime (ms)
let onFlashCallback: (() => void) | null = null;

export function setOnFlashCallback(cb: (() => void) | null) {
  onFlashCallback = cb;
}

export function triggerFlash(clipId: string) {
  flashAnimations.set(clipId, performance.now());
  if (onFlashCallback) onFlashCallback();
}

/**
 * Splits active clips at the playhead on the given trackIds (or all tracks if omitted).
 */
export function splitAtPlayhead(trackIds?: string[]): void {
  const store = useTimelineStore.getState();
  const playheadFrame = store.playheadFrame;
  const tracks = store.timeline.tracks;

  const tracksToSplit = trackIds
    ? tracks.filter((t) => trackIds.includes(t.id))
    : tracks;

  // 1. Find all clips overlapping the playhead on the selected tracks
  const clipIdsToSplit = new Set<string>();
  for (const track of tracksToSplit) {
    if (track.isGroup) continue;
    for (const clip of track.clips) {
      if (playheadFrame > clip.startFrame && playheadFrame < clip.startFrame + clip.durationFrames) {
        clipIdsToSplit.add(clip.id);
      }
    }
  }

  // 2. Find linked partners
  const allClips = tracks.flatMap((t) => t.clips);
  const checkedGroups = new Set<string>();
  for (const clipId of Array.from(clipIdsToSplit)) {
    const clip = allClips.find((c) => c.id === clipId);
    if (clip && clip.linkGroupId && !checkedGroups.has(clip.linkGroupId)) {
      checkedGroups.add(clip.linkGroupId);
      for (const otherClip of allClips) {
        if (otherClip.linkGroupId === clip.linkGroupId) {
          if (playheadFrame > otherClip.startFrame && playheadFrame < otherClip.startFrame + otherClip.durationFrames) {
            clipIdsToSplit.add(otherClip.id);
          }
        }
      }
    }
  }

  // 3. Perform splits
  let hasSplit = false;
  for (const clipId of Array.from(clipIdsToSplit)) {
    const exists = useTimelineStore.getState().timeline.tracks.some((t) => t.clips.some((c) => c.id === clipId));
    if (exists) {
      try {
        const result = useTimelineStore.getState().splitClip(clipId, playheadFrame);
        if (result && result.length === 2) {
          triggerFlash(result[0].id);
          triggerFlash(result[1].id);
          hasSplit = true;
        }
      } catch (err) {
        console.warn(`Failed to split clip ${clipId} at playhead:`, err);
      }
    }
  }
}

/**
 * Splits at both the set in-point and out-point to isolate the segment.
 */
export function splitAtInOutPoints(): void {
  const store = useTimelineStore.getState();
  const inPoint = store.inPoint;
  const outPoint = store.outPoint;

  if (inPoint === null && outPoint === null) return;

  const pointsToSplit = [inPoint, outPoint].filter((p): p is number => p !== null);

  for (const frame of pointsToSplit) {
    const allClips = useTimelineStore.getState().timeline.tracks.flatMap((t) => t.clips);
    const clipIdsToSplit = new Set<string>();

    for (const track of useTimelineStore.getState().timeline.tracks) {
      if (track.isGroup) continue;
      for (const clip of track.clips) {
        if (frame > clip.startFrame && frame < clip.startFrame + clip.durationFrames) {
          clipIdsToSplit.add(clip.id);
        }
      }
    }

    // Add linked partners
    const checkedGroups = new Set<string>();
    for (const clipId of Array.from(clipIdsToSplit)) {
      const clip = allClips.find((c) => c.id === clipId);
      if (clip && clip.linkGroupId && !checkedGroups.has(clip.linkGroupId)) {
        checkedGroups.add(clip.linkGroupId);
        for (const otherClip of allClips) {
          if (otherClip.linkGroupId === clip.linkGroupId) {
            if (frame > otherClip.startFrame && frame < otherClip.startFrame + otherClip.durationFrames) {
              clipIdsToSplit.add(otherClip.id);
            }
          }
        }
      }
    }

    // Split
    for (const clipId of Array.from(clipIdsToSplit)) {
      const exists = useTimelineStore.getState().timeline.tracks.some((t) => t.clips.some((c) => c.id === clipId));
      if (exists) {
        try {
          const result = useTimelineStore.getState().splitClip(clipId, frame);
          if (result && result.length === 2) {
            triggerFlash(result[0].id);
            triggerFlash(result[1].id);
          }
        } catch (err) {
          console.warn(`Failed to split clip ${clipId} at frame ${frame}:`, err);
        }
      }
    }
  }
}

/**
 * Splits the clip at in/out points, deletes the middle segment, and shifts remaining right clips left.
 */
export function rippleCut(clipId: string): void {
  const store = useTimelineStore.getState();
  let inPoint = store.inPoint;
  let outPoint = store.outPoint;

  let clip: Clip | null = null;
  for (const t of store.timeline.tracks) {
    const found = t.clips.find((c) => c.id === clipId);
    if (found) {
      clip = found;
      break;
    }
  }
  if (!clip) return;

  const clipEnd = clip.startFrame + clip.durationFrames;
  if (inPoint === null || inPoint < clip.startFrame) inPoint = clip.startFrame;
  if (outPoint === null || outPoint > clipEnd) outPoint = clipEnd;

  if (inPoint >= outPoint) return;

  // 1. Split at inPoint
  if (inPoint > clip.startFrame && inPoint < clipEnd) {
    try {
      const result = useTimelineStore.getState().splitClip(clipId, inPoint);
      if (result) {
        triggerFlash(result[0].id);
        triggerFlash(result[1].id);
      }
    } catch (e) {
      console.warn('rippleCut split at inPoint failed:', e);
    }
  }

  // Fetch updated middle segment ID
  let updatedTimeline = useTimelineStore.getState().timeline;
  let midClipId: string | null = null;
  const midFrame = (inPoint + outPoint) / 2;

  for (const t of updatedTimeline.tracks) {
    for (const c of t.clips) {
      if (midFrame >= c.startFrame && midFrame < c.startFrame + c.durationFrames) {
        midClipId = c.id;
        break;
      }
    }
    if (midClipId) break;
  }

  if (!midClipId) return;

  // 2. Split the middle segment at outPoint
  let midClip: Clip | null = null;
  updatedTimeline = useTimelineStore.getState().timeline;
  for (const t of updatedTimeline.tracks) {
    const found = t.clips.find((c) => c.id === midClipId);
    if (found) {
      midClip = found;
      break;
    }
  }

  if (midClip && outPoint > midClip.startFrame && outPoint < midClip.startFrame + midClip.durationFrames) {
    try {
      const result = useTimelineStore.getState().splitClip(midClipId, outPoint);
      if (result) {
        triggerFlash(result[0].id);
        triggerFlash(result[1].id);
        midClipId = result[0].id;
      }
    } catch (e) {
      console.warn('rippleCut split at outPoint failed:', e);
    }
  }

  // 3. Ripple delete the middle segment
  if (midClipId) {
    useTimelineStore.getState().rippleDelete(midClipId);
  }
}

/**
 * Removes the clip and leaves a gap.
 */
export function extractClip(clipId: string): void {
  useTimelineStore.getState().removeClip(clipId);
}

/**
 * Removes the clip, clears selection, and leaves a gap.
 */
export function liftClip(clipId: string): void {
  const store = useTimelineStore.getState();
  store.removeClip(clipId);
  store.clearSelection();
}

/**
 * Closes the gap at the given start frame.
 */
export function closeGap(trackId: string, gapStartFrame: number): void {
  useTimelineStore.getState().closeGap(trackId, gapStartFrame);
}

/**
 * Duplicates a clip and places it immediately after itself.
 */
export function duplicateClip(clipId: string): void {
  const store = useTimelineStore.getState();
  let sourceClip: Clip | null = null;
  let trackId = '';
  for (const t of store.timeline.tracks) {
    const found = t.clips.find((c) => c.id === clipId);
    if (found) {
      sourceClip = found;
      trackId = t.id;
      break;
    }
  }
  if (!sourceClip) return;

  const newStartFrame = sourceClip.startFrame + sourceClip.durationFrames;
  const newClip: Clip = {
    ...JSON.parse(JSON.stringify(sourceClip)),
    id: `clip-${Math.random().toString(36).substring(2, 9)}`,
    startFrame: newStartFrame,
    linkGroupId: undefined, // unlink the duplicate
  };

  try {
    store.addClip(trackId, newClip);
    triggerFlash(newClip.id);
  } catch (err) {
    console.warn('Failed to duplicate clip:', err);
  }
}

/**
 * Selects all clips on the clip's track.
 */
export function selectAllOnTrack(clipId: string): void {
  const store = useTimelineStore.getState();
  const track = store.timeline.tracks.find((t) => t.clips.some((c) => c.id === clipId));
  if (track) {
    const clipIds = track.clips.map((c) => c.id);
    store.setSelectedClipIds(clipIds);
    if (clipIds.length > 0) {
      store.setSelectedClipId(clipIds[0]);
    }
  }
}

/**
 * Selects the clip and all clips starting after it on the same track.
 */
export function selectToEnd(clipId: string): void {
  const store = useTimelineStore.getState();
  const track = store.timeline.tracks.find((t) => t.clips.some((c) => c.id === clipId));
  const clip = track?.clips.find((c) => c.id === clipId);
  if (track && clip) {
    const clipIds = track.clips
      .filter((c) => c.startFrame >= clip.startFrame)
      .map((c) => c.id);
    store.setSelectedClipIds(clipIds);
    if (clipIds.length > 0) {
      store.setSelectedClipId(clipId);
    }
  }
}
