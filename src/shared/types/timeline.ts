import { TextAnimation } from './textAnimation';
import { MotionGraphic } from './motionGraphic';
import { Overlay } from './overlay';
import { EmotionLabel } from './subtitle';

export interface Timeline {
  id: string;
  width: number;        // canvas width, e.g. 1920
  height: number;       // canvas height, e.g. 1080
  fps: number;          // e.g. 30
  tracks: Track[];
  transitions?: any[];
  linkGroups?: Record<string, LinkGroup>;
}

export interface LinkGroup {
  id: string;
  originalRelativeOffset: Record<string, number>; // clipId -> startFrame offset relative to primary
}

export interface Track {
  id: string;
  name: string;         // "Video 1", "Audio 1", etc.
  type: 'video' | 'audio';
  muted: boolean;
  hidden: boolean;
  syncLocked: boolean;  // moves with ripple ops if true
  locked: boolean;      // editing lock (prevent edits in UI)
  clips: Clip[];
  blendMode?: 'normal' | 'multiply' | 'screen' | 'overlay' | 'hard-light' | 
               'soft-light' | 'difference' | 'exclusion' | 'color-dodge' | 
               'color-burn' | 'lighten' | 'darken' | 'hue' | 'saturation' | 
               'color' | 'luminosity';
  trackOpacity?: number;          // 0-1, applies to ALL clips on this track
  solo?: boolean;                 // when any track is soloed, only soloed tracks render
  collapsed?: boolean;            // collapses track height in timeline to 24px
  color?: string;                 // track accent color (hex, shown in header)
  isGroup?: boolean;              // folder/group track
  groupedTrackIds?: string[];     // child track IDs if isGroup=true
}

export interface Clip {
  id: string;
  name?: string;        // Optional clip name for rendering overlays
  mediaRef: string;     // points to MediaAsset.id
  mediaType: 'video' | 'audio' | 'image' | 'text' | 'motionGraphic';
  startFrame: number;   // absolute position on timeline
  durationFrames: number;
  trimStartFrame: number; // frames skipped from source start
  speed: number;        // 1.0 = normal
  linkGroupId?: string; // tied clips move together
  transform: Transform;
  crop: Crop;
  opacity: number;      // 0-1
  volume: number;       // 0-2 (200%)
  fadeInFrames: number;
  fadeOutFrames: number;
  textContent?: string;
  textStyle?: TextStyle;
  textAnimation?: TextAnimation;
  motionGraphicData?: MotionGraphic;
  overlays?: Overlay[];
  emotion?: EmotionLabel; // Emotion associated with this clip
  // Keyframe tracks — null means use the scalar value above
  opacityTrack?: KeyframeTrack<number>;
  positionTrack?: KeyframeTrack<{x:number; y:number}>;
  scaleTrack?: KeyframeTrack<{w:number; h:number}>;
  rotationTrack?: KeyframeTrack<number>;
  volumeTrack?: KeyframeTrack<number>;
}

export interface Transform {
  centerX: number; centerY: number;  // normalized 0-1
  width: number; height: number;     // normalized 0-1
  rotation: number;                  // degrees
}

export interface Crop {
  x: number; y: number; width: number; height: number; // normalized 0-1
}

export interface TextStyle {
  fontFamily: string;
  fontSize: number;    // relative to 1080px canvas height
  color: string;       // hex
  backgroundColor?: string;
  alignment: 'left' | 'center' | 'right';
  bold: boolean;
  italic: boolean;
  
  // Advanced styling features for title templates
  fontWeight?: number;
  textTransform?: 'none' | 'uppercase' | 'lowercase';
  textShadow?: string;
  strokeColor?: string;
  strokeWidth?: number;
  letterSpacing?: string;
  borderBottom?: string;
  colorCycle?: string[];
  backgroundStyle?: {
    type: 'none' | 'solid' | 'gradient' | 'blur-box' | 'neon-glow' | 'outline-only';
    color?: string;
    gradient?: string;  // CSS gradient
    padding?: number;
    borderRadius?: number;
    opacity?: number;
  };
}

export interface KeyframeTrack<T> {
  keyframes: Array<{
    frame: number;
    value: T;
    interpolation: 'linear' | 'hold' | 'smooth';
  }>;
}
