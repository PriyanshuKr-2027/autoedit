declare module 'remotion' {
  export function useCurrentFrame(): number;
  export function useVideoConfig(): {
    fps: number;
    width: number;
    height: number;
    durationInFrames: number;
  };
}
