export interface SubtitleWord {
  word: string;
  startSec: number;
  endSec: number;
  confidence?: number; // 0-1, from Whisper
  highlighted?: boolean; // for karaoke mode — word currently being spoken
}

export interface SubtitleSegment {
  id: string;
  startSec: number;
  endSec: number;
  text: string; // full segment text
  words?: SubtitleWord[]; // word-level timing (from Whisper)
  speaker?: string; // from diarization: "Speaker 1", "Speaker 2"
  style?: SubtitleStyle; // per-segment style override
  locked?: boolean; // prevent auto-repositioning
}

export interface SubtitleStyle {
  preset:
    | 'default'
    | 'tiktok-bold'
    | 'karaoke'
    | 'minimal'
    | 'hormozi'
    | 'neon'
    | 'cinematic'
    | 'custom';
  fontFamily: string;
  fontSize: number; // relative to 1080px canvas height
  fontWeight: number;
  color: string;
  backgroundColor?: string;
  backgroundOpacity?: number;
  borderRadius?: number;
  padding?: number;
  position: 'top' | 'center' | 'bottom' | 'custom';
  customY?: number; // normalized 0-1
  textAlign: 'left' | 'center' | 'right';
  maxCharsPerLine?: number; // auto-wrap control
  maxLinesPerSegment?: number;
  animation?: 'word-highlight' | 'fade-in' | 'pop' | 'none';
  highlightColor?: string; // for word-highlight (karaoke) mode
  activeWordScale?: number; // 1.0-1.3, for karaoke active word
  strokeColor?: string;
  strokeWidth?: number;
  textShadow?: string;
}

export interface SubtitleTrack {
  id: string;
  name: string;
  language: string; // 'en', 'hi', 'es', etc.
  segments: SubtitleSegment[];
  defaultStyle: SubtitleStyle;
  linkedClipId: string; // which video clip this belongs to
  sourceType: 'whisper' | 'imported' | 'manual';
}
