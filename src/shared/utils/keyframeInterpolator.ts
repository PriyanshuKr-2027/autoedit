import { KeyframeTrack } from '../types/timeline';

/**
 * Linear/smooth/hold interpolation helper for keyframe values.
 * Supports numbers and object structures like {x, y} or {w, h}.
 */
export function lerpValue<T>(a: T, b: T, t: number): T {
  if (typeof a === 'number' && typeof b === 'number') {
    return (a + (b - a) * t) as unknown as T;
  }
  
  if (typeof a === 'object' && a !== null && typeof b === 'object' && b !== null) {
    const objA = a as any;
    const objB = b as any;
    const res: any = {};
    for (const key of Object.keys(objA)) {
      if (typeof objA[key] === 'number' && typeof objB[key] === 'number') {
        res[key] = objA[key] + (objB[key] - objA[key]) * t;
      } else {
        res[key] = objB[key];
      }
    }
    return res as T;
  }
  
  return b;
}

/**
 * Samples a keyframe track at a specific frame number, using linear, hold, or smooth cubic ease interpolation.
 */
export function sample<T>(track: KeyframeTrack<T> | undefined | null, frame: number, fallback: T): T {
  if (!track || !track.keyframes || track.keyframes.length === 0) {
    return fallback;
  }

  // Sort keyframes in-place copy to prevent side-effects
  const keyframes = [...track.keyframes].sort((a, b) => a.frame - b.frame);

  // Frame is before first keyframe
  if (frame <= keyframes[0].frame) {
    return keyframes[0].value;
  }

  // Frame is after last keyframe
  if (frame >= keyframes[keyframes.length - 1].frame) {
    return keyframes[keyframes.length - 1].value;
  }

  // Find surrounding keyframes
  for (let i = 0; i < keyframes.length - 1; i++) {
    const prev = keyframes[i];
    const next = keyframes[i + 1];

    if (frame >= prev.frame && frame <= next.frame) {
      if (prev.frame === next.frame) {
        return prev.value;
      }

      const t = (frame - prev.frame) / (next.frame - prev.frame);
      const method = prev.interpolation || 'linear';

      if (method === 'hold') {
        return prev.value;
      }

      // Smooth step cubic ease-in-out: t^2 * (3 - 2t)
      const factor = method === 'smooth' ? t * t * (3 - 2 * t) : t;
      return lerpValue(prev.value, next.value, factor);
    }
  }

  return fallback;
}
