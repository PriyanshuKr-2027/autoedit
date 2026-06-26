export type TextAnimationPreset =
  | 'none'
  // Entrance (plays once at clip start)
  | 'fade-in'
  | 'slide-up'
  | 'slide-down'
  | 'slide-left'
  | 'slide-right'
  | 'zoom-in'
  | 'zoom-bounce'
  | 'blur-in'
  | 'flip-in-x'
  | 'flip-in-y'
  | 'typewriter'
  | 'word-by-word'
  | 'letter-stagger'
  // Loop (plays continuously while clip is on screen)
  | 'pulse'
  | 'shimmer'
  | 'wave'
  | 'float'
  // Emphasis
  | 'bounce'
  | 'shake'
  | 'elastic-pop'
  // Glitch/Special
  | 'glitch'
  | 'scramble';

export interface TextAnimation {
  preset: TextAnimationPreset;
  duration: number; // seconds for entrance animation (default 0.6)
  delay: number; // seconds before animation starts (default 0)
  stagger: number; // seconds between each letter/word (default 0.05)
  exitPreset?: TextAnimationPreset; // optional exit animation
  exitDuration?: number;
  loopPreset?: 'none' | 'pulse' | 'shimmer' | 'wave' | 'float';
}
