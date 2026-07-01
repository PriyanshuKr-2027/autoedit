import { useEffect, useRef } from 'react';
import { useTimelineStore } from '../store/timelineStore';
import { useMediaStore } from '../store/mediaStore';
import { PlaybackEngine } from '../utils/playbackEngine';
import { sampleKeyframeTrack } from '../../shared/utils/timeline';
import { sample } from '../../shared/utils/keyframeInterpolator';
import { toast } from 'sonner';

function formatFileUrl(filePath: string): string {
  if (!filePath) return '';
  if (filePath.startsWith('media://') || filePath.startsWith('data:') || filePath.startsWith('blob:')) {
    return filePath;
  }
  if (filePath.startsWith('file://')) {
    return filePath.replace('file://', 'media://');
  }
  const normalized = filePath.replace(/\\/g, '/');
  if (/^[a-zA-Z]:/.test(normalized)) {
    return `media:///${normalized}`;
  }
  if (normalized.startsWith('/')) {
    return `media://${normalized}`;
  }
  return `media:///${normalized}`;
}

export function usePlayback() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const engineRef = useRef<PlaybackEngine>(new PlaybackEngine());
  const activeClipRef = useRef<string | null>(null);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    const engine = engineRef.current;
    engine.setVideoElement(video);

    // Store previous states to detect changes manually
    let prevIsPlaying = useTimelineStore.getState().isPlaying;
    let prevPlayheadFrame = useTimelineStore.getState().playheadFrame;
    let prevActiveClipJson = '';

    const applyVideoStyles = (activeClip: any, frame: number) => {
      const state = useTimelineStore.getState();
      const localFrame = frame - activeClip.startFrame;

      const sampledPos = sample(activeClip.positionTrack, localFrame, {
        x: activeClip.transform.centerX,
        y: activeClip.transform.centerY,
      });
      const sampledScale = sample(activeClip.scaleTrack, localFrame, {
        w: activeClip.transform.width,
        h: activeClip.transform.height,
      });
      const sampledRot = sample(activeClip.rotationTrack, localFrame, activeClip.transform.rotation);
      const sampledOpacity = sample(activeClip.opacityTrack, localFrame, activeClip.opacity !== undefined ? activeClip.opacity : 1.0);

      video.style.position = 'absolute';
      video.style.left = `${(sampledPos.x - sampledScale.w / 2) * 100}%`;
      video.style.top = `${(sampledPos.y - sampledScale.h / 2) * 100}%`;
      video.style.width = `${sampledScale.w * 100}%`;
      video.style.height = `${sampledScale.h * 100}%`;
      video.style.transform = `rotate(${sampledRot}deg)`;
      video.style.opacity = String(sampledOpacity);

      // Also update volume
      const masterVolume = state.volume; // 0-100
      const keyframeVolume = sampleKeyframeTrack(
        activeClip.volumeTrack,
        localFrame,
        1.0
      );
      const clipVolume = activeClip.volume !== undefined ? activeClip.volume : 1.0;
      video.volume = Math.max(0, Math.min(1.0, (masterVolume / 100) * clipVolume * keyframeVolume));
    };

    const handlePlayheadChange = async (playheadFrame: number) => {
      const state = useTimelineStore.getState();
      const activeClip = engine.getActiveClip(playheadFrame, state.timeline);

      if (activeClip) {
        if (activeClipRef.current !== activeClip.mediaRef) {
          activeClipRef.current = activeClip.mediaRef;
          
          let resolvedPath = '';
          if (window.api && typeof window.api.resolveMediaPath === 'function') {
            try {
              resolvedPath = await window.api.resolveMediaPath(activeClip.mediaRef);
            } catch (err: any) {
              console.error('Failed to resolve media path:', err);
              toast.error(`Failed to resolve media path: ${err.message || err}`);
              const assets = useMediaStore.getState().assets;
              const found = assets.find((a) => a.id === activeClip.mediaRef);
              resolvedPath = found ? found.path : activeClip.mediaRef;
            }
          } else {
            const assets = useMediaStore.getState().assets;
            const found = assets.find((a) => a.id === activeClip.mediaRef);
            resolvedPath = found ? found.path : activeClip.mediaRef;
          }

          video.src = formatFileUrl(resolvedPath);

          const handleLoadedMetadata = () => {
            const currentState = useTimelineStore.getState();
            const currentFrame = currentState.playheadFrame;
            const localFrame = currentFrame - activeClip.startFrame;
            const sourceFrame = activeClip.trimStartFrame + localFrame * activeClip.speed;
            video.currentTime = sourceFrame / currentState.fps;
            
            // If the timeline is currently playing, start playback of the new source
            if (currentState.isPlaying) {
              video.play().catch((err) => {
                console.warn('PlaybackEngine: play failed on clip transition:', err);
              });
            }
            video.removeEventListener('loadedmetadata', handleLoadedMetadata);
          };
          video.addEventListener('loadedmetadata', handleLoadedMetadata);
        }

        applyVideoStyles(activeClip, playheadFrame);

        // Live transform updates for keyframed motion
        if (activeClip.positionTrack || activeClip.scaleTrack || activeClip.rotationTrack) {
          const localFrame = playheadFrame - activeClip.startFrame;
          const sampledPos = sample(activeClip.positionTrack, localFrame, {
            x: activeClip.transform.centerX,
            y: activeClip.transform.centerY,
          });
          const sampledScale = sample(activeClip.scaleTrack, localFrame, {
            w: activeClip.transform.width,
            h: activeClip.transform.height,
          });
          const sampledRot = sample(activeClip.rotationTrack, localFrame, activeClip.transform.rotation);

          state.previewTransformUpdate(activeClip.id, {
            centerX: sampledPos.x,
            centerY: sampledPos.y,
            width: sampledScale.w,
            height: sampledScale.h,
            rotation: sampledRot,
          });
        }
      } else {
        if (activeClipRef.current !== null) {
          activeClipRef.current = null;
          video.src = '';
          video.style.position = '';
          video.style.left = '';
          video.style.top = '';
          video.style.width = '';
          video.style.height = '';
          video.style.transform = '';
          video.style.opacity = '';
        }
      }

      if (!state.isPlaying) {
        engine.seek(playheadFrame, state.fps);
      }
    };

    // Initialize playhead state on mount
    handlePlayheadChange(prevPlayheadFrame);

    const unsub = useTimelineStore.subscribe((state) => {
      const isPlaying = state.isPlaying;
      const playheadFrame = state.playheadFrame;

      if (isPlaying !== prevIsPlaying) {
        prevIsPlaying = isPlaying;
        if (isPlaying) {
          engine.play();
        } else {
          engine.pause();
        }
      }

      const activeClip = engine.getActiveClip(playheadFrame, state.timeline);
      const activeClipJson = activeClip ? JSON.stringify({
        transform: activeClip.transform,
        opacity: activeClip.opacity,
        volume: activeClip.volume,
        positionTrack: activeClip.positionTrack,
        scaleTrack: activeClip.scaleTrack,
        rotationTrack: activeClip.rotationTrack,
        opacityTrack: activeClip.opacityTrack,
        volumeTrack: activeClip.volumeTrack,
      }) : null;

      const activeClipChanged = activeClipJson !== prevActiveClipJson;

      if (playheadFrame !== prevPlayheadFrame) {
        prevPlayheadFrame = playheadFrame;
        prevActiveClipJson = activeClipJson;
        handlePlayheadChange(playheadFrame);
      } else if (activeClipChanged && activeClip) {
        prevActiveClipJson = activeClipJson;
        applyVideoStyles(activeClip, playheadFrame);
      }
    });

    return () => {
      unsub();
      engine.pause();
    };
  }, []);

  return videoRef;
}
