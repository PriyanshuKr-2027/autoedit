/**
 * MotionGraphicComposition.tsx
 *
 * Remotion-style composition component for motion graphic clips.
 * Uses useCurrentFrame() / useVideoConfig() / interpolate() / spring() from
 * remotionShim so it works in both:
 *   - The offscreen baker window (globals set by motionGraphicBaker.service)
 *   - Real Remotion (if installed in future)
 *
 * All animation is deterministic: given the same frame number you always get
 * the same pixel output — no Framer Motion time-based physics.
 */

import React, { useMemo } from 'react';
import { useCurrentFrame, useVideoConfig, interpolate, spring } from '../utils/remotionShim';
import {
  MotionGraphic,
  MotionGraphicElement,
  MotionGraphicAnimPreset,
  MotionGraphicLoopPreset,
} from '../../shared/types/motionGraphic';

// ─── Props ────────────────────────────────────────────────────────────────────

interface Props {
  graphic: MotionGraphic;
  fps: number;
}

// ─── Per-element transform computation ───────────────────────────────────────

interface ElementTransform {
  opacity: number;
  translateX: number;
  translateY: number;
  scale: number;
  rotate: number;
  rotateX: number;
  rotateY: number;
  filterBlur: number; // px
}

function computeElementTransform(
  el: MotionGraphicElement,
  currentFrame: number,
  fps: number,
  durationInFrames: number
): ElementTransform {
  const entryDelay    = el.entryAnimation?.delay    ?? 0;
  const entryDuration = el.entryAnimation?.duration ?? 0.4;
  const entryPreset   = el.entryAnimation?.preset   ?? 'fade';
  const exitPreset    = el.exitAnimation?.preset    ?? 'fade';
  const exitDuration  = el.exitAnimation?.duration  ?? 0.3;
  const exitDelay     = el.exitAnimation?.delay     ?? 0;
  const loopPreset    = el.loopAnimation?.preset    ?? 'none';
  const loopDuration  = el.loopAnimation?.duration  ?? 2;
  const amplitude     = el.loopAnimation?.amplitude ?? 1;

  const entryStartF = Math.round(entryDelay * fps);
  const entryEndF   = Math.round((entryDelay + entryDuration) * fps);
  const exitStartF  = durationInFrames - Math.round((exitDuration + exitDelay) * fps);
  const exitEndF    = durationInFrames - Math.round(exitDelay * fps);

  let opacity    = 1;
  let translateX = 0;
  let translateY = 0;
  let scale      = 1;
  let rotate     = 0;
  let rotateX    = 0;
  let rotateY    = 0;
  let filterBlur = 0;

  // ── ENTRY ──────────────────────────────────────────────────────────────────
  if (currentFrame < entryEndF) {
    const ef   = Math.max(0, currentFrame - entryStartF);
    const span = Math.max(1, entryEndF - entryStartF);
    const halfSpan = Math.max(1, Math.round(span * 0.5));
    const fourTenthsSpan = Math.max(1, Math.round(span * 0.4));
    const thirdSpan = Math.max(1, Math.round(span * 0.3));
    const fifthSpan = Math.max(1, Math.round(span * 0.2));

    switch (entryPreset as MotionGraphicAnimPreset) {
      case 'fade':
        opacity = interpolate(ef, [0, span], [0, 1], { extrapolateRight: 'clamp', extrapolateLeft: 'clamp' });
        break;

      case 'slide-up': {
        const p = spring({ frame: ef, fps, config: { stiffness: 400, damping: 35 } });
        translateY = interpolate(p, [0, 1], [40, 0]);
        opacity    = interpolate(ef, [0, halfSpan], [0, 1], { extrapolateRight: 'clamp', extrapolateLeft: 'clamp' });
        break;
      }
      case 'slide-down': {
        const p = spring({ frame: ef, fps, config: { stiffness: 400, damping: 35 } });
        translateY = interpolate(p, [0, 1], [-40, 0]);
        opacity    = interpolate(ef, [0, halfSpan], [0, 1], { extrapolateRight: 'clamp', extrapolateLeft: 'clamp' });
        break;
      }
      case 'slide-left': {
        const p = spring({ frame: ef, fps, config: { stiffness: 350, damping: 30 } });
        translateX = interpolate(p, [0, 1], [60, 0]);
        opacity    = interpolate(ef, [0, halfSpan], [0, 1], { extrapolateRight: 'clamp', extrapolateLeft: 'clamp' });
        break;
      }
      case 'slide-right': {
        const p = spring({ frame: ef, fps, config: { stiffness: 350, damping: 30 } });
        translateX = interpolate(p, [0, 1], [-60, 0]);
        opacity    = interpolate(ef, [0, halfSpan], [0, 1], { extrapolateRight: 'clamp', extrapolateLeft: 'clamp' });
        break;
      }
      case 'zoom-in': {
        // per spec: spring({ stiffness: 500, damping: 35 }) → scale 0.7→1
        const p = spring({ frame: ef, fps, config: { stiffness: 500, damping: 35 } });
        scale   = interpolate(p, [0, 1], [0.7, 1]);
        opacity = interpolate(ef, [0, fourTenthsSpan], [0, 1], { extrapolateRight: 'clamp', extrapolateLeft: 'clamp' });
        break;
      }
      case 'zoom-out': {
        const p = spring({ frame: ef, fps, config: { stiffness: 400, damping: 30 } });
        scale   = interpolate(p, [0, 1], [1.3, 1]);
        opacity = interpolate(ef, [0, fourTenthsSpan], [0, 1], { extrapolateRight: 'clamp', extrapolateLeft: 'clamp' });
        break;
      }
      case 'bounce-in': {
        // per spec: high stiffness (800) + low damping (10) creates the bounce
        const p = spring({ frame: ef, fps, config: { stiffness: 800, damping: 10 } });
        scale   = interpolate(p, [0, 1], [0, 1]);
        opacity = interpolate(ef, [0, thirdSpan], [0, 1], { extrapolateRight: 'clamp', extrapolateLeft: 'clamp' });
        break;
      }
      case 'elastic-in': {
        const p = spring({ frame: ef, fps, config: { stiffness: 600, damping: 15, mass: 0.5 } });
        scale   = interpolate(p, [0, 1], [0, 1]);
        opacity = interpolate(ef, [0, fifthSpan], [0, 1], { extrapolateRight: 'clamp', extrapolateLeft: 'clamp' });
        break;
      }
      case 'flip-x': {
        const p = spring({ frame: ef, fps, config: { stiffness: 300, damping: 25 } });
        rotateX = interpolate(p, [0, 1], [90, 0]);
        opacity = interpolate(ef, [0, fourTenthsSpan], [0, 1], { extrapolateRight: 'clamp', extrapolateLeft: 'clamp' });
        break;
      }
      case 'flip-y': {
        const p = spring({ frame: ef, fps, config: { stiffness: 300, damping: 25 } });
        rotateY = interpolate(p, [0, 1], [90, 0]);
        opacity = interpolate(ef, [0, fourTenthsSpan], [0, 1], { extrapolateRight: 'clamp', extrapolateLeft: 'clamp' });
        break;
      }
      case 'blur-in':
        filterBlur = interpolate(ef, [0, span], [16, 0], { extrapolateRight: 'clamp', extrapolateLeft: 'clamp' });
        opacity    = interpolate(ef, [0, span], [0, 1],  { extrapolateRight: 'clamp', extrapolateLeft: 'clamp' });
        break;
      case 'rotate-in': {
        const p = spring({ frame: ef, fps, config: { stiffness: 200, damping: 20 } });
        rotate  = interpolate(p, [0, 1], [-180, 0]);
        scale   = interpolate(p, [0, 1], [0.5, 1]);
        opacity = interpolate(ef, [0, fourTenthsSpan], [0, 1], { extrapolateRight: 'clamp', extrapolateLeft: 'clamp' });
        break;
      }
      default:
        opacity = interpolate(ef, [0, span], [0, 1], { extrapolateRight: 'clamp', extrapolateLeft: 'clamp' });
    }

    return { opacity, translateX, translateY, scale, rotate, rotateX, rotateY, filterBlur };
  }

  // ── LOOP ───────────────────────────────────────────────────────────────────
  if (currentFrame < exitStartF) {
    const ldFrames    = Math.max(1, Math.round(loopDuration * fps));
    const loopFrame   = currentFrame % ldFrames;
    const loopProgress = loopFrame / ldFrames;

    switch (loopPreset as MotionGraphicLoopPreset) {
      case 'pulse':
        scale = 1 + 0.06 * Math.sin(loopProgress * Math.PI * 2) * amplitude;
        break;
      case 'float': {
        const y = interpolate(Math.sin(loopProgress * Math.PI * 2), [-1, 1], [-8, 0]);
        translateY = y * amplitude;
        break;
      }
      case 'rotate':
        rotate = loopProgress * 360;
        break;
      case 'blink':
        opacity = loopProgress < 0.5 ? 1 : 0;
        break;
      case 'breathe':
        scale   = 1 + 0.04 * Math.sin(loopProgress * Math.PI * 2) * amplitude;
        opacity = 1 - 0.15 * Math.abs(Math.sin(loopProgress * Math.PI)) * amplitude;
        break;
      case 'shimmer':
      case 'none':
      default:
        break;
    }

    return { opacity, translateX, translateY, scale, rotate, rotateX, rotateY, filterBlur };
  }

  // ── EXIT ───────────────────────────────────────────────────────────────────
  const ef   = Math.max(0, currentFrame - exitStartF);
  const span = Math.max(1, exitEndF - exitStartF);

  switch (exitPreset as MotionGraphicAnimPreset) {
    case 'fade':
      opacity = interpolate(ef, [0, span], [1, 0], { extrapolateRight: 'clamp', extrapolateLeft: 'clamp' });
      break;
    case 'slide-up': {
      const p = spring({ frame: ef, fps, config: { stiffness: 400, damping: 25 } });
      translateY = interpolate(p, [0, 1], [0, -30]);
      opacity    = interpolate(ef, [0, span], [1, 0], { extrapolateRight: 'clamp', extrapolateLeft: 'clamp' });
      break;
    }
    case 'slide-down': {
      const p = spring({ frame: ef, fps, config: { stiffness: 400, damping: 25 } });
      translateY = interpolate(p, [0, 1], [0, 30]);
      opacity    = interpolate(ef, [0, span], [1, 0], { extrapolateRight: 'clamp', extrapolateLeft: 'clamp' });
      break;
    }
    case 'slide-left': {
      const p = spring({ frame: ef, fps, config: { stiffness: 350, damping: 20 } });
      translateX = interpolate(p, [0, 1], [0, -50]);
      opacity    = interpolate(ef, [0, span], [1, 0], { extrapolateRight: 'clamp', extrapolateLeft: 'clamp' });
      break;
    }
    case 'slide-right': {
      const p = spring({ frame: ef, fps, config: { stiffness: 350, damping: 20 } });
      translateX = interpolate(p, [0, 1], [0, 50]);
      opacity    = interpolate(ef, [0, span], [1, 0], { extrapolateRight: 'clamp', extrapolateLeft: 'clamp' });
      break;
    }
    case 'zoom-in': {
      const p = spring({ frame: ef, fps, config: { stiffness: 500, damping: 25 } });
      scale   = interpolate(p, [0, 1], [1, 0.8]);
      opacity = interpolate(ef, [0, span], [1, 0], { extrapolateRight: 'clamp', extrapolateLeft: 'clamp' });
      break;
    }
    case 'zoom-out': {
      const p = spring({ frame: ef, fps, config: { stiffness: 400, damping: 20 } });
      scale   = interpolate(p, [0, 1], [1, 1.2]);
      opacity = interpolate(ef, [0, span], [1, 0], { extrapolateRight: 'clamp', extrapolateLeft: 'clamp' });
      break;
    }
    case 'rotate-in': {
      const p = spring({ frame: ef, fps, config: { stiffness: 200, damping: 15 } });
      rotate  = interpolate(p, [0, 1], [0, 180]);
      scale   = interpolate(p, [0, 1], [1, 0.6]);
      opacity = interpolate(ef, [0, span], [1, 0], { extrapolateRight: 'clamp', extrapolateLeft: 'clamp' });
      break;
    }
    case 'blur-in':
      filterBlur = interpolate(ef, [0, span], [0, 12], { extrapolateRight: 'clamp', extrapolateLeft: 'clamp' });
      opacity    = interpolate(ef, [0, span], [1, 0],  { extrapolateRight: 'clamp', extrapolateLeft: 'clamp' });
      break;
    default:
      opacity = interpolate(ef, [0, span], [1, 0], { extrapolateRight: 'clamp', extrapolateLeft: 'clamp' });
  }

  return { opacity, translateX, translateY, scale, rotate, rotateX, rotateY, filterBlur };
}

// ─── Per-element React component ──────────────────────────────────────────────

function MGCompositionElement({
  element,
  currentFrame,
  fps,
  durationInFrames,
  scaleFactor,
}: {
  element: MotionGraphicElement;
  currentFrame: number;
  fps: number;
  durationInFrames: number;
  scaleFactor: number;
}) {
  // Don't mount before entry delay
  const entryStartFrame = Math.round((element.entryAnimation?.delay ?? 0) * fps);
  if (currentFrame < entryStartFrame) return null;

  const t = computeElementTransform(element, currentFrame, fps, durationInFrames);
  if (t.opacity <= 0.001) return null;

  const needsPerspective =
    element.entryAnimation?.preset === 'flip-x' ||
    element.entryAnimation?.preset === 'flip-y' ||
    element.exitAnimation?.preset === 'flip-x' ||
    element.exitAnimation?.preset === 'flip-y';

  const transformParts: string[] = [];
  if (t.translateX !== 0 || t.translateY !== 0)
    transformParts.push(`translate(${t.translateX}px,${t.translateY}px)`);
  if (t.scale !== 1)   transformParts.push(`scale(${t.scale})`);
  if (t.rotate !== 0)  transformParts.push(`rotate(${t.rotate}deg)`);
  if (t.rotateX !== 0) transformParts.push(`rotateX(${t.rotateX}deg)`);
  if (t.rotateY !== 0) transformParts.push(`rotateY(${t.rotateY}deg)`);

  const containerStyle: React.CSSProperties = {
    position: 'absolute',
    left:    `${element.x      * 100}%`,
    top:     `${element.y      * 100}%`,
    width:   `${element.width  * 100}%`,
    height:  `${element.height * 100}%`,
    zIndex: element.zIndex,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    opacity: (element.opacity ?? 1) * t.opacity,
    transform: transformParts.length > 0 ? transformParts.join(' ') : undefined,
    filter: t.filterBlur > 0 ? `blur(${t.filterBlur.toFixed(1)}px)` : undefined,
    perspective: needsPerspective ? '800px' : undefined,
    transformStyle: needsPerspective ? 'preserve-3d' : undefined,
    pointerEvents: 'none',
  };

  // ── TEXT ───────────────────────────────────────────────────────────────────
  if (element.type === 'text' && element.text) {
    const tx = element.text;
    const textStyle: React.CSSProperties = {
      fontFamily: tx.fontFamily || 'Inter, Arial, sans-serif',
      fontSize:   `${(tx.fontSize ?? 36) * scaleFactor}px`,
      fontWeight: tx.fontWeight ?? 400,
      color:      tx.color,
      backgroundColor: tx.backgroundColor ?? 'transparent',
      padding:     tx.padding     ? `${tx.padding     * scaleFactor}px` : undefined,
      borderRadius: tx.borderRadius ? `${tx.borderRadius * scaleFactor}px` : undefined,
      letterSpacing: tx.letterSpacing ? `${tx.letterSpacing * scaleFactor}px` : undefined,
      textTransform: tx.textTransform !== 'none' ? tx.textTransform : undefined,
      textAlign: tx.textAlign ?? 'center',
      textShadow: tx.textShadow,
      width: '100%',
      height: '100%',
      display: 'flex',
      alignItems: 'center',
      justifyContent:
        tx.textAlign === 'left' ? 'flex-start' : tx.textAlign === 'right' ? 'flex-end' : 'center',
    };

    if (tx.strokeColor && tx.strokeWidth) {
      (textStyle as any).WebkitTextStroke = `${tx.strokeWidth * scaleFactor}px ${tx.strokeColor}`;
    }
    if (tx.gradientColors && tx.gradientColors.length >= 2) {
      textStyle.background = `linear-gradient(135deg, ${tx.gradientColors.join(', ')})`;
      (textStyle as any).WebkitBackgroundClip = 'text';
      (textStyle as any).WebkitTextFillColor  = 'transparent';
      textStyle.backgroundClip = 'text';
      delete textStyle.color;
    }

    return (
      <div style={containerStyle}>
        <div style={textStyle}>{tx.content}</div>
      </div>
    );
  }

  // ── SHAPE ──────────────────────────────────────────────────────────────────
  if (element.type === 'shape' && element.shape) {
    const s = element.shape;
    const shapeStyle: React.CSSProperties = {
      width: '100%',
      height: '100%',
      background: s.fill,
      border:
        s.stroke && s.strokeWidth
          ? `${s.strokeWidth * scaleFactor}px solid ${s.stroke}`
          : undefined,
    };

    switch (s.kind) {
      case 'rectangle': shapeStyle.borderRadius = s.borderRadius ? `${s.borderRadius * scaleFactor}px` : undefined; break;
      case 'circle':    shapeStyle.borderRadius = '50%'; break;
      case 'triangle':  shapeStyle.clipPath = 'polygon(50% 0%, 0% 100%, 100% 100%)'; break;
      case 'star':      shapeStyle.clipPath = 'polygon(50% 0%,61% 35%,98% 35%,68% 57%,79% 91%,50% 70%,21% 91%,32% 57%,2% 35%,39% 35%)'; break;
      case 'hexagon':   shapeStyle.clipPath = 'polygon(25% 0%,75% 0%,100% 50%,75% 100%,25% 100%,0% 50%)'; break;
      case 'line':
        Object.assign(shapeStyle, {
          width: '100%',
          height: `${(s.strokeWidth || 4) * scaleFactor}px`,
          background: s.fill || s.stroke || '#fff',
          borderRadius: '2px',
          border: 'none',
        });
        break;
      case 'arrow':
        // Rendered as an SVG inside the shaped div
        return (
          <div style={containerStyle}>
            <svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none">
              <path
                d="M 10,40 L 60,40 L 60,15 L 90,50 L 60,85 L 60,60 L 10,60 Z"
                fill={s.fill}
                stroke={s.stroke || 'transparent'}
                strokeWidth={s.strokeWidth ? s.strokeWidth * scaleFactor : 0}
              />
            </svg>
          </div>
        );
    }

    return (
      <div style={containerStyle}>
        <div style={shapeStyle} />
      </div>
    );
  }

  return null;
}

// ─── Root composition ─────────────────────────────────────────────────────────

export default function MotionGraphicComposition({ graphic, fps }: Props) {
  const currentFrame    = useCurrentFrame();
  const { width, height, durationInFrames } = useVideoConfig();
  const scaleFactor     = height / 1080;

  const sortedElements = useMemo(
    () => [...graphic.elements].sort((a, b) => a.zIndex - b.zIndex),
    [graphic.elements]
  );

  // Hex + opacity → rgba background color
  const bgColor: string | undefined = graphic.backgroundColor
    ? (() => {
        const hex   = graphic.backgroundColor.replace('#', '');
        const alpha = Math.round((graphic.backgroundOpacity ?? 1) * 255)
          .toString(16)
          .padStart(2, '0');
        return `#${hex}${alpha}`;
      })()
    : undefined;

  const containerStyle: React.CSSProperties = {
    position: 'relative',
    width,
    height,
    overflow: 'hidden',
    backgroundColor: bgColor ?? 'transparent',
  };

  return (
    <div style={containerStyle}>
      {sortedElements.map((el) => (
        <MGCompositionElement
          key={el.id}
          element={el}
          currentFrame={currentFrame}
          fps={fps}
          durationInFrames={durationInFrames}
          scaleFactor={scaleFactor}
        />
      ))}
    </div>
  );
}
