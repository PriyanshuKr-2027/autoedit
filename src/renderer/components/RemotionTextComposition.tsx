import React from 'react';
import { useCurrentFrame, useVideoConfig } from 'remotion';
import { TextStyle } from '../../shared/types/timeline';
import { TextAnimation } from '../../shared/types/textAnimation';
import TextAnimations from './TextAnimations';

interface RemotionTextCompositionProps {
  text: string;
  style: TextStyle;
  animation: TextAnimation;
  durationInFrames: number;
}

export default function RemotionTextComposition({
  text,
  style,
  animation,
  durationInFrames,
}: RemotionTextCompositionProps) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const currentTime = frame / fps;
  const startTime = 0;
  const endTime = durationInFrames / fps;

  return (
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        alignItems: 'center',
        justifyContent:
          style.alignment === 'left'
            ? 'flex-start'
            : style.alignment === 'right'
            ? 'flex-end'
            : 'center',
      }}
    >
      <TextAnimations
        text={text}
        style={style}
        animation={animation}
        currentTime={currentTime}
        startTime={startTime}
        endTime={endTime}
        isPlaying={true} // Remotion always renders frames actively
      />
    </div>
  );
}
