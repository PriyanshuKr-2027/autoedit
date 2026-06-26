export type OverlayType =
  | 'color-grade'
  | 'lut'
  | 'blur'
  | 'vignette'
  | 'logo-watermark'
  | 'shape-mask'
  | 'picture-in-picture'
  | 'noise-grain'
  | 'scanlines'
  | 'chroma-key'
  | 'letterbox'
  | 'color-burn'
  | 'duotone';

export interface Overlay {
  id: string;
  type: OverlayType;
  enabled: boolean;
  opacity: number;    // 0-1 blend strength

  // Type-specific params:
  colorGrade?: {
    brightness: number;      // -100 to 100 (0 = no change)
    contrast: number;        // -100 to 100
    saturation: number;      // -100 to 100
    temperature: number;     // -100 (cool/blue) to 100 (warm/orange)
    tint: number;            // -100 (green) to 100 (pink/magenta)
    highlights: number;      // -100 to 100
    shadows: number;         // -100 to 100
    sharpen: number;         // 0 to 100
    fade: number;            // 0 to 100 (cinematic fade/lift)
  };
  lut?: {
    cubePath: string;        // path to .cube LUT file
    intensity: number;       // 0-1 (how strongly to apply)
  };
  blur?: {
    type: 'gaussian' | 'motion' | 'radial' | 'tilt-shift' | 'face-blur';
    strength: number;        // 0-100
    angle?: number;          // for motion blur
    centerX?: number;        // for radial/tilt-shift focus
    centerY?: number;
  };
  vignette?: {
    strength: number;        // 0-100
    size: number;            // 0-100 (how far in the vignette extends)
    roundness: number;       // 0-100
    color: string;           // default #000000
  };
  logoWatermark?: {
    imagePath: string;       // path to PNG/SVG
    position: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right' | 'center' | 'custom';
    x?: number;              // for 'custom' position (normalized)
    y?: number;
    scale: number;           // 0.1 to 1.0
  };
  shapeMask?: {
    shape: 'rectangle' | 'circle' | 'custom';
    x: number;
    y: number;
    width: number;
    height: number;
    feather: number;         // edge softness
    invert: boolean;         // mask inside vs outside
  };
  pictureInPicture?: {
    sourceClipId: string;    // which other clip to show as PiP
    position: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';
    scale: number;           // 0.15 to 0.4
    borderRadius: number;
    borderColor?: string;
    borderWidth?: number;
    shadow?: boolean;
  };
  chromaKey?: {
    color: string;           // hex color to key out (usually #00FF00 green)
    threshold: number;       // 0-100 similarity threshold
    smoothness: number;      // 0-100 edge blending
    spillReduction: number;  // 0-100
  };
  duotone?: {
    shadowColor: string;     // dark tone color
    highlightColor: string;  // light tone color
    contrast: number;        // 0-100
  };
  grain?: {
    strength: number;        // 0-100
    size: number;            // 1-5
    colored: boolean;        // color noise vs grayscale
  };
}
