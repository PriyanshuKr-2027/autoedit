import React, { useRef, useEffect, useState } from 'react';
import { useTimelineStore } from '../store/timelineStore';
import { renderFrame } from '../utils/compositor';
import { PlaybackEngine } from '../utils/playbackEngine';
import { sample } from '../../shared/utils/keyframeInterpolator';
import TextAnimations from './TextAnimations';
import MotionGraphicRenderer from './MotionGraphicRenderer';
import SubtitleRenderer from './SubtitleRenderer';

interface CompositorCanvasProps {
  containerRef: React.RefObject<HTMLDivElement>;
}

export default function CompositorCanvas({ containerRef }: CompositorCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [dimensions, setDimensions] = useState({ width: 0, height: 0 });

  const timeline = useTimelineStore((state) => state.timeline) || { id: 'timeline-main', width: 1920, height: 1080, fps: 30, tracks: [] };
  const playheadFrame = useTimelineStore((state) => state.playheadFrame);
  const isPlaying = useTimelineStore((state) => state.isPlaying);

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    let rafId: number | null = null;

    const triggerRender = () => {
      if (rafId !== null) return;

      rafId = requestAnimationFrame(() => {
        rafId = null;
        const canvas = canvasRef.current;
        if (!canvas) return;

        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const state = useTimelineStore.getState();
        const playheadFrame = state.playheadFrame;
        const timeline = state.timeline;

        // Resolve bottommost video/image clip that's playing in the video element underneath
        const engine = new PlaybackEngine();
        const activeVideoClip = engine.getActiveClip(playheadFrame, timeline);
        const activeVideoClipId = activeVideoClip ? activeVideoClip.id : null;

        renderFrame(ctx, canvas.width, canvas.height, playheadFrame, timeline, activeVideoClipId);
      });
    };

    // Resize handler to match container dimensions
    const resizeCanvas = () => {
      const rect = container.getBoundingClientRect();
      canvas.width = rect.width;
      canvas.height = rect.height;
      setDimensions({ width: rect.width, height: rect.height });
      
      // Trigger a render immediately on resize
      triggerRender();
    };

    const resizeObserver = new ResizeObserver(resizeCanvas);
    resizeObserver.observe(container);

    // Initial resize
    resizeCanvas();

    // Subscribe to timeline changes to trigger renders
    const unsub = useTimelineStore.subscribe(() => {
      triggerRender();
    });

    return () => {
      resizeObserver.disconnect();
      unsub();
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, [containerRef]);

  // ─────────────────────────────────────────────────────────────────────────────
  // Overlay animated text clips using Framer Motion
  // ─────────────────────────────────────────────────────────────────────────────
  const renderTextClipPreviews = () => {
    if (dimensions.width === 0 || dimensions.height === 0) return null;

    const activeClips: React.ReactNode[] = [];
    const anySolo = timeline.tracks.some((t) => t.type === 'video' && t.solo);

    timeline.tracks.forEach((track) => {
      if (track.type !== 'video' || track.hidden) return;
      if (anySolo && !track.solo) return;

      // Group visibility checks
      const parentGroup = timeline.tracks.find(
        (t) => t.isGroup && t.groupedTrackIds?.includes(track.id)
      );
      if (parentGroup?.hidden) return;

      const trackOpacity = track.trackOpacity !== undefined ? track.trackOpacity : 1.0;
      const groupOpacity =
        parentGroup && parentGroup.trackOpacity !== undefined
          ? parentGroup.trackOpacity
          : 1.0;
      const finalTrackOpacity = trackOpacity * groupOpacity;

      track.clips.forEach((clip) => {
        if (clip.mediaType !== 'text' && clip.mediaType !== 'motionGraphic') return;

        if (clip.mediaType === 'motionGraphic') {
          if (!clip.motionGraphicData) return;
          const clipEnd = clip.startFrame + clip.durationFrames;
          if (playheadFrame < clip.startFrame || playheadFrame >= clipEnd) return;

          const localFrame = playheadFrame - clip.startFrame;

          // Sample position, scale, rotation, and opacity tracks
          const sampledPos = sample(clip.positionTrack, localFrame, {
            x: clip.transform.centerX,
            y: clip.transform.centerY,
          });
          const sampledScale = sample(clip.scaleTrack, localFrame, {
            w: clip.transform.width,
            h: clip.transform.height,
          });
          const sampledRot = sample(clip.rotationTrack, localFrame, clip.transform.rotation);
          const sampledOpacity = sample(
            clip.opacityTrack,
            localFrame,
            clip.opacity !== undefined ? clip.opacity : 1.0
          );

          const wrapperStyle: React.CSSProperties = {
            position: 'absolute',
            left: `${sampledPos.x * 100}%`,
            top: `${sampledPos.y * 100}%`,
            width: `${sampledScale.w * 100}%`,
            height: `${sampledScale.h * 100}%`,
            transform: `translate(-50%, -50%) rotate(${sampledRot}deg)`,
            opacity: sampledOpacity * finalTrackOpacity,
            pointerEvents: 'none',
          };

          const fps = timeline.fps || 30;

          activeClips.push(
            <div key={clip.id} style={wrapperStyle}>
              <MotionGraphicRenderer
                graphic={clip.motionGraphicData}
                clip={clip}
                currentTimeSec={playheadFrame / fps}
                fps={fps}
                canvasHeight={dimensions.height}
              />
            </div>
          );
          return;
        }

        // Only render in overlay if it has a non-none text animation
        if (!clip.textAnimation || !clip.textAnimation.preset || clip.textAnimation.preset === 'none') {
          return;
        }

        const clipEnd = clip.startFrame + clip.durationFrames;
        if (playheadFrame < clip.startFrame || playheadFrame >= clipEnd) return;

        const localFrame = playheadFrame - clip.startFrame;

        // Sample position, scale, rotation, and opacity tracks
        const sampledPos = sample(clip.positionTrack, localFrame, {
          x: clip.transform.centerX,
          y: clip.transform.centerY,
        });
        const sampledScale = sample(clip.scaleTrack, localFrame, {
          w: clip.transform.width,
          h: clip.transform.height,
        });
        const sampledRot = sample(clip.rotationTrack, localFrame, clip.transform.rotation);
        const sampledOpacity = sample(
          clip.opacityTrack,
          localFrame,
          clip.opacity !== undefined ? clip.opacity : 1.0
        );

        // Setup container layout positioning (percentage-based, centered around anchor point)
        const justify =
          clip.textStyle?.alignment === 'left'
            ? 'flex-start'
            : clip.textStyle?.alignment === 'right'
            ? 'flex-end'
            : 'center';

        const wrapperStyle: React.CSSProperties = {
          position: 'absolute',
          left: `${sampledPos.x * 100}%`,
          top: `${sampledPos.y * 100}%`,
          width: `${sampledScale.w * 100}%`,
          height: `${sampledScale.h * 100}%`,
          transform: `translate(-50%, -50%) rotate(${sampledRot}deg)`,
          opacity: sampledOpacity * finalTrackOpacity,
          display: 'flex',
          alignItems: 'center',
          justifyContent: justify,
          pointerEvents: 'none',
        };

        // Construct scaled style for font rendering matching the canvas compositor calculations
        const scaledStyle = {
          fontFamily: clip.textStyle?.fontFamily || 'Inter',
          fontSize: (clip.textStyle?.fontSize || 36) * (dimensions.height / 1080),
          color: clip.textStyle?.color || '#ffffff',
          backgroundColor: clip.textStyle?.backgroundColor || 'transparent',
          alignment: clip.textStyle?.alignment || 'center',
          bold: clip.textStyle?.bold || false,
          italic: clip.textStyle?.italic || false,
          fontWeight: clip.textStyle?.fontWeight,
          textTransform: clip.textStyle?.textTransform,
          textShadow: clip.textStyle?.textShadow,
          strokeColor: clip.textStyle?.strokeColor,
          strokeWidth: clip.textStyle?.strokeWidth,
          letterSpacing: clip.textStyle?.letterSpacing,
          borderBottom: clip.textStyle?.borderBottom,
          colorCycle: clip.textStyle?.colorCycle,
          backgroundStyle: clip.textStyle?.backgroundStyle,
        };

        const fps = timeline.fps || 30;

        activeClips.push(
          <div key={clip.id} style={wrapperStyle}>
            <TextAnimations
              text={clip.textContent || ''}
              style={scaledStyle}
              animation={clip.textAnimation}
              currentTime={playheadFrame / fps}
              startTime={clip.startFrame / fps}
              endTime={clipEnd / fps}
              isPlaying={isPlaying}
            />
          </div>
        );
      });
    });

    return activeClips;
  };

  return (
    <>
      <canvas
        ref={canvasRef}
        className="absolute top-0 left-0 w-full h-full pointer-events-none z-10"
      />
      <div className="absolute inset-0 pointer-events-none overflow-hidden z-20">
        {renderTextClipPreviews()}
      </div>
      {/* Subtitle / Karaoke overlay — always on top of motion graphics at z-30 */}
      <div className="absolute inset-0 pointer-events-none overflow-hidden z-30">
        <SubtitleRenderer
          canvasWidth={dimensions.width}
          canvasHeight={dimensions.height}
        />
      </div>
    </>
  );
}
