import { KeyframeTrack } from './timeline';

export type MotionGraphicAnimPreset =
  | 'fade'
  | 'slide-up'
  | 'slide-down'
  | 'slide-left'
  | 'slide-right'
  | 'zoom-in'
  | 'zoom-out'
  | 'bounce-in'
  | 'elastic-in'
  | 'flip-x'
  | 'flip-y'
  | 'blur-in'
  | 'rotate-in';

export type MotionGraphicLoopPreset =
  | 'none'
  | 'pulse'
  | 'float'
  | 'rotate'
  | 'shimmer'
  | 'blink'
  | 'breathe';

export type AnimEasing = 'linear' | 'easeOut' | 'easeIn' | 'easeInOut' | 'backOut' | 'anticipate';

export interface MotionGraphicElement {
  id: string;
  type: 'text' | 'shape' | 'icon' | 'image' | 'line' | 'arrow';
  
  // Spatial (normalized 0-1, same as clip Transform system)
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  
  // Visual
  opacity: number;
  zIndex: number;
  
  // Type-specific props
  text?: {
    content: string;
    fontFamily: string;
    fontSize: number;      // relative to 1080px canvas height
    fontWeight?: number;
    color: string;
    backgroundColor?: string;
    padding?: number;
    borderRadius?: number;
    letterSpacing?: number;
    textTransform?: 'none' | 'uppercase' | 'lowercase';
    textAlign?: 'left' | 'center' | 'right';
    textShadow?: string;
    gradientColors?: string[];  // enables gradient text
    strokeColor?: string;
    strokeWidth?: number;
  };
  shape?: {
    kind: 'rectangle' | 'circle' | 'triangle' | 'star' | 'hexagon' | 'arrow' | 'line';
    fill: string;
    stroke?: string;
    strokeWidth?: number;
    borderRadius?: number;  // for rectangle
    points?: number;        // for star
  };
  icon?: {
    name: string;           // Lucide icon name
    color: string;
    size: number;
  };
  
  // Entry animation (plays at motionGraphic clip start)
  entryAnimation?: {
    preset: MotionGraphicAnimPreset;
    duration: number;       // seconds, default 0.4
    delay: number;          // seconds, default 0
    easing?: AnimEasing;
  };
  
  // Loop animation (plays while clip is active)
  loopAnimation?: {
    preset: MotionGraphicLoopPreset;
    duration: number;
    amplitude?: number;
  };
  
  // Exit animation (plays before motionGraphic clip end)
  exitAnimation?: {
    preset: MotionGraphicAnimPreset;
    duration: number;
    delay: number;
    easing?: AnimEasing;
  };
  
  // Keyframe tracks for any property
  keyframes?: KeyframeTrack<Partial<MotionGraphicElement>>[];
}

export interface MotionGraphic {
  id: string;
  name: string;
  elements: MotionGraphicElement[];
  backgroundColor?: string;             // optional bg fill for the whole graphic
  backgroundOpacity?: number;
  blurBackground?: boolean;             // frosted glass bg effect
  templateId?: string;                  // if created from a template
}
