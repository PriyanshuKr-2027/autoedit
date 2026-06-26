/**
 * remotionShim.ts
 *
 * Lightweight shim for Remotion's core animation APIs.
 * Used by MotionGraphicComposition.tsx in both:
 *   - The live preview (via window globals set by the offscreen baker)
 *   - Any future real-Remotion integration (re-exports from 'remotion' if available)
 *
 * If the real 'remotion' package is installed it is used transparently.
 * Otherwise pure-math equivalents are provided — same deterministic output.
 */

// ─── Try real Remotion (optional dep) ────────────────────────────────────────
let _remotion: any = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  _remotion = require('remotion');
} catch {
  // Not installed — shims below will be used
}

// ─── Frame / composition globals ─────────────────────────────────────────────

export function useCurrentFrame(): number {
  if (_remotion) return _remotion.useCurrentFrame();
  if (typeof window !== 'undefined' && (window as any).__REMOTION_FRAME__ !== undefined) {
    return (window as any).__REMOTION_FRAME__ as number;
  }
  return 0;
}

export interface VideoConfig {
  width: number;
  height: number;
  fps: number;
  durationInFrames: number;
}

export function useVideoConfig(): VideoConfig {
  if (_remotion) return _remotion.useVideoConfig();
  if (typeof window !== 'undefined' && (window as any).__REMOTION_CONFIG__) {
    return (window as any).__REMOTION_CONFIG__ as VideoConfig;
  }
  return { width: 1920, height: 1080, fps: 30, durationInFrames: 150 };
}

// ─── interpolate() ────────────────────────────────────────────────────────────

export interface InterpolateOptions {
  extrapolateLeft?: 'clamp' | 'extend' | 'wrap' | 'identity';
  extrapolateRight?: 'clamp' | 'extend' | 'wrap' | 'identity';
  easing?: (t: number) => number;
}

/**
 * Maps `input` from `inputRange` to `outputRange`.
 * Mirrors Remotion's interpolate() signature exactly.
 */
export function interpolate(
  input: number,
  inputRange: [number, number],
  outputRange: [number, number],
  options?: InterpolateOptions
): number {
  if (_remotion) return _remotion.interpolate(input, inputRange, outputRange, options);

  const [inMin, inMax] = inputRange;
  const [outMin, outMax] = outputRange;
  const clampL = options?.extrapolateLeft === 'clamp';
  const clampR = options?.extrapolateRight === 'clamp';

  const range = inMax - inMin || 1;
  let t = (input - inMin) / range;

  if (clampL && t < 0) t = 0;
  if (clampR && t > 1) t = 1;

  if (options?.easing) t = options.easing(Math.max(0, Math.min(1, t)));

  return outMin + (outMax - outMin) * t;
}

// ─── spring() ─────────────────────────────────────────────────────────────────

export interface SpringConfig {
  stiffness?: number;
  damping?: number;
  mass?: number;
  overshootClamping?: boolean;
}

export interface SpringParams {
  frame: number;
  fps: number;
  config?: SpringConfig;
  from?: number;
  to?: number;
  delay?: number;
}

/**
 * Analytically solves the spring ODE for frame `frame` at `fps`.
 * Returns a value interpolated from `from` (default 0) to `to` (default 1).
 * Mirrors Remotion's spring() API exactly.
 */
export function spring({
  frame,
  fps,
  config = {},
  from = 0,
  to = 1,
  delay = 0,
}: SpringParams): number {
  if (_remotion) return _remotion.spring({ frame, fps, config, from, to, delay });

  const adjustedFrame = Math.max(0, frame - delay);
  const t = adjustedFrame / fps;

  const stiffness = config.stiffness ?? 100;
  const damping   = config.damping   ?? 10;
  const mass      = config.mass      ?? 1;

  const omega = Math.sqrt(stiffness / mass);
  const zeta  = damping / (2 * Math.sqrt(stiffness * mass));

  let value: number;

  if (zeta < 1) {
    // Underdamped — oscillates around target
    const omegaD = omega * Math.sqrt(1 - zeta * zeta);
    value =
      1 -
      Math.exp(-zeta * omega * t) *
        (Math.cos(omegaD * t) + (zeta * omega / omegaD) * Math.sin(omegaD * t));
  } else if (zeta === 1) {
    // Critically damped — fastest without overshoot
    value = 1 - Math.exp(-omega * t) * (1 + omega * t);
  } else {
    // Overdamped — sluggish, no oscillation
    const r1 = -omega * (zeta - Math.sqrt(zeta * zeta - 1));
    const r2 = -omega * (zeta + Math.sqrt(zeta * zeta - 1));
    const A  = r2 / (r2 - r1);
    const B  = -r1 / (r2 - r1);
    value = 1 - (A * Math.exp(r1 * t) + B * Math.exp(r2 * t));
  }

  if (config.overshootClamping) value = Math.min(1, value);
  value = Math.max(-2, Math.min(3, value)); // safety clamp

  return from + (to - from) * value;
}
