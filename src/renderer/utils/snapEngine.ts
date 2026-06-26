import { Track } from '../../shared/types/timeline';

export class SnapEngine {
  private snappedFrame: number | null = null;

  reset() {
    this.snappedFrame = null;
  }

  /**
   * Helper to gather all snap targets (playhead + clip start/end frames)
   */
  static getSnapTargets(
    tracks: Track[],
    playheadFrame: number,
    excludeClipIds: string[] = []
  ): number[] {
    const targets = new Set<number>();
    
    // Add playhead
    targets.add(playheadFrame);

    // Add start and end frames of all clips
    tracks.forEach((track) => {
      track.clips.forEach((clip) => {
        if (excludeClipIds.includes(clip.id)) return;
        targets.add(clip.startFrame);
        targets.add(clip.startFrame + clip.durationFrames);
      });
    });

    return Array.from(targets);
  }

  /**
   * Snap frame logic with sticky threshold
   */
  snap(
    rawFrame: number,
    targets: number[],
    pixelsPerFrame: number
  ): { snappedFrame: number; isSnapped: boolean } {
    const threshold = 8 / pixelsPerFrame; // 8px threshold in frames

    if (this.snappedFrame !== null) {
      const distance = Math.abs(rawFrame - this.snappedFrame);
      // Once snapped, must move 3x the threshold to unsnap
      if (distance > threshold * 3) {
        this.snappedFrame = null;
      } else {
        return { snappedFrame: this.snappedFrame, isSnapped: true };
      }
    }

    let closestTarget: number | null = null;
    let minDistance = threshold;

    for (const target of targets) {
      const distance = Math.abs(rawFrame - target);
      if (distance < minDistance) {
        minDistance = distance;
        closestTarget = target;
      }
    }

    if (closestTarget !== null) {
      this.snappedFrame = closestTarget;
      return { snappedFrame: closestTarget, isSnapped: true };
    }

    return { snappedFrame: rawFrame, isSnapped: false };
  }
}
