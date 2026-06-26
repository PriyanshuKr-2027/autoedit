import React from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Clip } from '../../shared/types/timeline';
import { MotionGraphic, MotionGraphicElement } from '../../shared/types/motionGraphic';
import MGElement from './MGElement';

interface MotionGraphicRendererProps {
  graphic: MotionGraphic;
  clip: Clip;
  currentTimeSec: number;
  fps: number;
  canvasHeight: number;
}

// Helper to convert hex to RGBA
function getRgbaColor(hex: string, opacity: number): string {
  if (!hex) return 'transparent';
  if (hex.startsWith('rgba') || hex.startsWith('hsla') || hex.startsWith('linear-gradient')) return hex;
  let cleanHex = hex.replace('#', '');
  if (cleanHex.length === 3) {
    cleanHex = cleanHex.split('').map(c => c + c).join('');
  }
  const r = parseInt(cleanHex.substring(0, 2), 16);
  const g = parseInt(cleanHex.substring(2, 4), 16);
  const b = parseInt(cleanHex.substring(4, 6), 16);
  return `rgba(${isNaN(r) ? 0 : r}, ${isNaN(g) ? 0 : g}, ${isNaN(b) ? 0 : b}, ${opacity})`;
}

export default function MotionGraphicRenderer({
  graphic,
  clip,
  currentTimeSec,
  fps = 30,
  canvasHeight,
}: MotionGraphicRendererProps) {
  // 1. Calculate timing parameters
  const localTime = currentTimeSec - clip.startFrame / fps;
  const clipDurationSec = clip.durationFrames / fps;

  // 2. Find longest exit duration among all elements for synchronized exit starting time
  const longestExitDuration = graphic.elements.reduce((max, el) => {
    const dur = el.exitAnimation?.duration ?? 0.3;
    return dur > max ? dur : max;
  }, 0) || 0.3;

  const exitStartSec = clipDurationSec - longestExitDuration;

  // 3. Determine parent container variant trigger
  const parentPhase = localTime < exitStartSec ? 'visible' : 'exit';

  const containerVariants = {
    hidden: {},
    visible: {
      transition: {
        staggerChildren: 0.08,
      },
    },
    exit: {},
  };

  // 4. Compute style for the graphic container (supporting bg fill, opacity, and blur)
  const containerStyle: React.CSSProperties = {
    position: 'absolute',
    left: 0,
    top: 0,
    width: '100%',
    height: '100%',
    backgroundColor: graphic.backgroundColor
      ? getRgbaColor(graphic.backgroundColor, graphic.backgroundOpacity ?? 1.0)
      : 'transparent',
    backdropFilter: graphic.blurBackground ? 'blur(10px)' : undefined,
    WebkitBackdropFilter: graphic.blurBackground ? 'blur(10px)' : undefined,
    pointerEvents: 'none',
  };

  // 5. Calculate phase for a single element based on local playhead time
  const getElementPhase = (el: MotionGraphicElement): 'hidden' | 'visible' | 'loop' | 'exit' => {
    const entryDelay = el.entryAnimation?.delay ?? 0;
    const entryDuration = el.entryAnimation?.duration ?? 0.4;

    if (localTime < entryDelay) {
      return 'hidden';
    }
    if (localTime < entryDelay + entryDuration) {
      return 'visible';
    }
    if (localTime < exitStartSec) {
      return 'loop';
    }
    return 'exit';
  };

  // Sort elements by zIndex so they render in correct order
  const sortedElements = [...graphic.elements].sort((a, b) => a.zIndex - b.zIndex);

  return (
    <motion.div
      style={containerStyle}
      initial="hidden"
      animate={parentPhase}
      variants={containerVariants}
    >
      <AnimatePresence>
        {sortedElements.map((element) => {
          const phase = getElementPhase(element);
          const elementKey = `${clip.id}-${element.id}`;

          // Only render elements if the playhead has reached their entry delay
          // This allows AnimatePresence to orchestrate mounting animations
          const isMounted = localTime >= (element.entryAnimation?.delay ?? 0) && localTime < clipDurationSec;

          if (!isMounted) return null;

          return (
            <MGElement
              key={elementKey}
              element={element}
              // For staggered entry, let elements inherit "visible" from parent by passing undefined
              phase={phase === 'visible' ? 'visible' : phase}
              canvasHeight={canvasHeight}
            />
          );
        })}
      </AnimatePresence>
    </motion.div>
  );
}
