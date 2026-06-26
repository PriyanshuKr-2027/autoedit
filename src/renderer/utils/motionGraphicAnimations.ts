import { MotionGraphicAnimPreset, MotionGraphicLoopPreset } from '../../shared/types/motionGraphic';

// Define the structure of Framer Motion variant values
export interface AnimationState {
  opacity?: number | number[];
  x?: number | number[];
  y?: number | number[];
  scale?: number | number[];
  rotate?: number | number[];
  rotateX?: number | number[];
  rotateY?: number | number[];
  filter?: string;
  transition?: any;
}

export interface AnimationVariant {
  initial: AnimationState;
  animate: AnimationState;
  exit: AnimationState;
  containerStyle?: React.CSSProperties;
}

// ─────────────────────────────────────────────────────────────────────────────
// ENTRY PRESETS
// ─────────────────────────────────────────────────────────────────────────────
export const entryVariants: Record<MotionGraphicAnimPreset, { initial: AnimationState; animate: AnimationState }> = {
  'fade': {
    initial: { opacity: 0 },
    animate: {
      opacity: 1,
      transition: { duration: 0.3, ease: 'easeOut' }
    }
  },
  'slide-up': {
    initial: { opacity: 0, y: 40 },
    animate: {
      opacity: 1,
      y: 0,
      transition: { type: 'spring', stiffness: 400, damping: 35 }
    }
  },
  'slide-down': {
    initial: { opacity: 0, y: -40 },
    animate: {
      opacity: 1,
      y: 0,
      transition: { type: 'spring', stiffness: 400, damping: 35 }
    }
  },
  'slide-left': {
    initial: { opacity: 0, x: 60 },
    animate: {
      opacity: 1,
      x: 0,
      transition: { type: 'spring', stiffness: 350, damping: 30 }
    }
  },
  'slide-right': {
    initial: { opacity: 0, x: -60 },
    animate: {
      opacity: 1,
      x: 0,
      transition: { type: 'spring', stiffness: 350, damping: 30 }
    }
  },
  'zoom-in': {
    initial: { opacity: 0, scale: 0.7 },
    animate: {
      opacity: 1,
      scale: 1,
      transition: { type: 'spring', stiffness: 500, damping: 35 }
    }
  },
  'zoom-out': {
    initial: { opacity: 0, scale: 1.3 },
    animate: {
      opacity: 1,
      scale: 1,
      transition: { type: 'spring', stiffness: 400, damping: 30 }
    }
  },
  'bounce-in': {
    initial: { opacity: 0, scale: 0 },
    animate: {
      opacity: 1,
      scale: [0, 1.25, 0.9, 1.05, 1],
      transition: { times: [0, 0.5, 0.65, 0.8, 1], duration: 0.5 }
    }
  },
  'elastic-in': {
    initial: { opacity: 0, scale: 0 },
    animate: {
      opacity: 1,
      scale: 1,
      transition: { type: 'spring', stiffness: 600, damping: 15, mass: 0.5 }
    }
  },
  'flip-x': {
    initial: { opacity: 0, rotateX: 90 },
    animate: {
      opacity: 1,
      rotateX: 0,
      transition: { type: 'spring', stiffness: 300, damping: 25 }
    }
  },
  'flip-y': {
    initial: { opacity: 0, rotateY: 90 },
    animate: {
      opacity: 1,
      rotateY: 0,
      transition: { type: 'spring', stiffness: 300, damping: 25 }
    }
  },
  'blur-in': {
    initial: { opacity: 0, filter: 'blur(16px)' },
    animate: {
      opacity: 1,
      filter: 'blur(0px)',
      transition: { duration: 0.5, ease: 'easeOut' }
    }
  },
  'rotate-in': {
    initial: { opacity: 0, rotate: -180, scale: 0.5 },
    animate: {
      opacity: 1,
      rotate: 0,
      scale: 1,
      transition: { type: 'spring', stiffness: 200, damping: 20 }
    }
  }
};

// Perspective styles for 3D flip effects
export const containerStyles: Partial<Record<MotionGraphicAnimPreset, React.CSSProperties>> = {
  'flip-x': { perspective: '800px' },
  'flip-y': { perspective: '800px' }
};

// ─────────────────────────────────────────────────────────────────────────────
// EXIT PRESETS (reverse of entry, ease-IN — accelerated exit)
// ─────────────────────────────────────────────────────────────────────────────
export const exitVariants: Record<MotionGraphicAnimPreset, AnimationState> = {
  'fade': {
    opacity: 0,
    transition: { duration: 0.2, ease: 'easeIn' }
  },
  'slide-up': {
    opacity: 0,
    y: -30,
    transition: { type: 'spring', stiffness: 400, damping: 25 } // damping 25 (faster exit)
  },
  'slide-down': {
    opacity: 0,
    y: 30,
    transition: { type: 'spring', stiffness: 400, damping: 25 }
  },
  'slide-left': {
    opacity: 0,
    x: -50,
    transition: { type: 'spring', stiffness: 350, damping: 20 }
  },
  'slide-right': {
    opacity: 0,
    x: 50,
    transition: { type: 'spring', stiffness: 350, damping: 20 }
  },
  'zoom-in': {
    opacity: 0,
    scale: 0.8,
    transition: { type: 'spring', stiffness: 500, damping: 25 }
  },
  'zoom-out': {
    opacity: 0,
    scale: 1.2,
    transition: { type: 'spring', stiffness: 400, damping: 20 }
  },
  'bounce-in': {
    opacity: 0,
    scale: 0.8,
    transition: { duration: 0.35, ease: 'easeIn' }
  },
  'elastic-in': {
    opacity: 0,
    scale: 0,
    transition: { type: 'spring', stiffness: 600, damping: 25, mass: 0.5 }
  },
  'flip-x': {
    opacity: 0,
    rotateX: -90,
    transition: { type: 'spring', stiffness: 300, damping: 20 }
  },
  'flip-y': {
    opacity: 0,
    rotateY: -90,
    transition: { type: 'spring', stiffness: 300, damping: 20 }
  },
  'blur-in': {
    opacity: 0,
    filter: 'blur(12px)',
    transition: { duration: 0.3, ease: 'easeIn' }
  },
  'rotate-in': {
    opacity: 0,
    rotate: 180,
    scale: 0.6,
    transition: { type: 'spring', stiffness: 200, damping: 15 }
  }
};

// ─────────────────────────────────────────────────────────────────────────────
// LOOP PRESETS
// ─────────────────────────────────────────────────────────────────────────────
export const loopVariants: Record<MotionGraphicLoopPreset, AnimationState> = {
  'none': {},
  'pulse': {
    scale: [1, 1.06, 1],
    transition: { duration: 1.8, repeat: Infinity, ease: 'easeInOut' }
  },
  'float': {
    y: [0, -8, 0],
    transition: { duration: 2.5, repeat: Infinity, ease: 'easeInOut' }
  },
  'rotate': {
    rotate: 360,
    transition: { duration: 3, repeat: Infinity, ease: 'linear' }
  },
  'blink': {
    opacity: [1, 0, 1],
    transition: { duration: 1, repeat: Infinity, times: [0, 0.5, 1] }
  },
  'breathe': {
    scale: [1, 1.04, 1],
    opacity: [1, 0.85, 1],
    transition: { duration: 3, repeat: Infinity, ease: 'easeInOut' }
  },
  // Shimmer is CSS-based, return an empty animation state for Framer Motion
  'shimmer': {}
};

/**
 * Resolves the variant definition for a specific motion graphic element
 */
export function getVariantsForElement(
  entryPreset: MotionGraphicAnimPreset,
  loopPreset: MotionGraphicLoopPreset,
  exitPreset: MotionGraphicAnimPreset
) {
  const entry = entryVariants[entryPreset] || entryVariants['fade'];
  const loop = loopVariants[loopPreset] || {};
  const exit = exitVariants[exitPreset] || exitVariants['fade'];

  return {
    hidden: entry.initial,
    visible: entry.animate,
    loop: loop,
    exit: exit
  };
}
