import { useTimelineStore } from '../store/timelineStore';
import { useMediaStore } from '../store/mediaStore';
import { Timeline, Clip } from '../../shared/types/timeline';
import { endFrame } from '../../shared/utils/timeline';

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

export class PlaybackEngine {
  private videoElement: HTMLVideoElement | null = null;
  private rafId: number | null = null;
  private lastTime: number = 0;
  private audioPlayers: Map<string, HTMLAudioElement> = new Map();

  constructor(videoElement?: HTMLVideoElement | null) {
    if (videoElement) {
      this.videoElement = videoElement;
    }
  }

  private async syncAudioPlayers(frame: number, fps: number, isPlaying: boolean) {
    const store = useTimelineStore.getState();
    const activeAudioClips = this.getActiveAudioClips(frame, store.timeline);
    
    // Remove inactive audio players
    const activeClipIds = new Set(activeAudioClips.map(c => c.id));
    for (const [id, player] of this.audioPlayers.entries()) {
      if (!activeClipIds.has(id)) {
        player.pause();
        this.audioPlayers.delete(id);
      }
    }

    // Sync active players
    for (const clip of activeAudioClips) {
      let player = this.audioPlayers.get(clip.id);
      if (!player) {
        player = new Audio();
        this.audioPlayers.set(clip.id, player);
        
        let resolvedPath = '';
        if ((window as any).api && typeof (window as any).api.resolveMediaPath === 'function') {
          try {
            resolvedPath = await (window as any).api.resolveMediaPath(clip.mediaRef);
          } catch (err) {
             const assets = useMediaStore.getState().assets;
             const found = assets.find((a) => a.id === clip.mediaRef);
             resolvedPath = found ? found.path : clip.mediaRef;
          }
        } else {
           const assets = useMediaStore.getState().assets;
           const found = assets.find((a) => a.id === clip.mediaRef);
           resolvedPath = found ? found.path : clip.mediaRef;
        }
        player.src = formatFileUrl(resolvedPath);
      }

      const localFrame = frame - clip.startFrame;
      const sourceFrame = clip.trimStartFrame + localFrame * clip.speed;
      const targetTime = sourceFrame / fps;

      const masterVolume = store.volume !== undefined ? store.volume : 100;
      const clipVolume = clip.volume !== undefined ? clip.volume : 1.0;
      player.volume = Math.max(0, Math.min(1.0, (masterVolume / 100) * clipVolume));
      
      if (player.playbackRate !== clip.speed) {
        player.playbackRate = clip.speed;
      }

      const drift = Math.abs(player.currentTime - targetTime);
      if (drift > 0.1 || (!isPlaying && drift > 0.01)) {
        player.currentTime = targetTime;
      }

      if (isPlaying) {
        if (player.paused) {
          player.play().catch(() => {});
        }
      } else {
        if (!player.paused) {
          player.pause();
        }
      }
    }
  }

  setVideoElement(element: HTMLVideoElement | null) {
    this.videoElement = element;
  }

  seek(frame: number, fps: number): void {
    if (!this.videoElement) return;

    const store = useTimelineStore.getState();
    const clip = this.getActiveClip(frame, store.timeline);
    
    let targetTime = 0;
    if (clip) {
      const localFrame = frame - clip.startFrame;
      const sourceFrame = clip.trimStartFrame + localFrame * clip.speed;
      targetTime = sourceFrame / fps;
    }

    if (Math.abs(this.videoElement.currentTime - targetTime) > 0.01) {
      this.videoElement.currentTime = targetTime;
    }

    this.syncAudioPlayers(frame, fps, false);

    if (store.playheadFrame !== frame) {
      store.setPlayheadFrame(frame);
    }
  }

  play(): void {
    if (this.rafId !== null) return;

    this.lastTime = performance.now();
    
    // Play the HTML5 video element if we have an active clip
    const store = useTimelineStore.getState();
    const activeClip = this.getActiveClip(store.playheadFrame, store.timeline);
    if (this.videoElement && activeClip) {
      this.videoElement.playbackRate = activeClip.speed || 1.0;
      this.videoElement.play().catch((err) => {
        console.warn('PlaybackEngine: Video play failed (auto-play policy?):', err);
      });
    }

    const loop = (now: number) => {
      const state = useTimelineStore.getState();
      const fps = state.fps;
      const timeline = state.timeline;
      
      // Determine the next playhead frame
      let nextFrame = state.playheadFrame;
      const currentClip = this.videoElement ? this.getActiveClip(state.playheadFrame, timeline) : null;
      
      // We only drive playhead from the video element if it's active, ready, not seeking, and playing
      const isVideoActiveAndPlaying = 
        this.videoElement && 
        currentClip && 
        !this.videoElement.paused && 
        !this.videoElement.seeking &&
        this.videoElement.readyState >= 1;

      if (isVideoActiveAndPlaying) {
        const sourceTime = this.videoElement!.currentTime;
        const sourceFrame = sourceTime * fps;
        // Solve for timeline frame: sourceFrame = clip.trimStartFrame + (nextFrame - clip.startFrame) * clip.speed
        nextFrame = currentClip.startFrame + (sourceFrame - currentClip.trimStartFrame) / currentClip.speed;
      } else {
        // Fall back to elapsed time delta when no video clip is playing
        const deltaSeconds = (now - this.lastTime) / 1000;
        const deltaFrames = deltaSeconds * fps;
        nextFrame = state.playheadFrame + deltaFrames;
      }
      this.lastTime = now;

      // Stop if reached the end of the timeline
      const maxFrames = this.getTotalTimelineFrames(timeline);
      if (nextFrame >= maxFrames) {
        state.setPlayheadFrame(maxFrames);
        state.setIsPlaying(false);
        this.pause();
        return;
      }

      state.setPlayheadFrame(nextFrame);
      this.syncAudioPlayers(nextFrame, fps, true);

      // Keep video state consistent (pause if no active clip)
      if (this.videoElement) {
        if (!currentClip) {
          if (!this.videoElement.paused) {
            this.videoElement.pause();
          }
        } else {
          // Adjust playback rate if speed changed
          if (this.videoElement.playbackRate !== currentClip.speed) {
            this.videoElement.playbackRate = currentClip.speed;
          }
        }
      }

      this.rafId = requestAnimationFrame(loop);
    };

    this.rafId = requestAnimationFrame(loop);
  }

  pause(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.videoElement && !this.videoElement.paused) {
      this.videoElement.pause();
    }
    
    for (const player of this.audioPlayers.values()) {
      player.pause();
    }
  }

  getActiveClip(frame: number, timeline: Timeline): Clip | null {
    // Check if any video track is soloed
    const anySolo = timeline.tracks.some((t) => t.type === 'video' && t.solo);
    // Iterate video tracks from bottom layer (lowest index) to topmost layer (highest index)
    for (let i = 0; i < timeline.tracks.length; i++) {
      const track = timeline.tracks[i];
      if (track.type !== 'video' || track.hidden) continue;
      if (anySolo && !track.solo) continue;

      for (const clip of track.clips) {
        if (clip.mediaType === 'video') {
          const clipEnd = endFrame(clip);
          if (frame >= clip.startFrame && frame < clipEnd) {
            return clip;
          }
        }
      }
    }
    return null;
  }

  getActiveAudioClips(frame: number, timeline: Timeline): Clip[] {
    const activeClips: Clip[] = [];
    const anySolo = timeline.tracks.some((t) => (t.type === 'audio' || t.type === 'video') && t.solo);
    
    // Get the bottommost active video clip (rendered by the main video element)
    const mainVideoClip = this.getActiveClip(frame, timeline);
    const mainVideoClipId = mainVideoClip ? mainVideoClip.id : null;

    for (const track of timeline.tracks) {
      if ((track.type !== 'audio' && track.type !== 'video') || track.muted) continue;
      if (anySolo && !track.solo) continue;

      for (const clip of track.clips) {
        if (clip.mediaType === 'audio' || (clip.mediaType === 'video' && clip.id !== mainVideoClipId)) {
          const clipEnd = endFrame(clip);
          if (frame >= clip.startFrame && frame < clipEnd) {
            activeClips.push(clip);
          }
        }
      }
    }
    return activeClips;
  }

  private getTotalTimelineFrames(timeline: Timeline): number {
    let maxFrame = 0;
    for (const track of timeline.tracks) {
      for (const clip of track.clips) {
        const end = endFrame(clip);
        if (end > maxFrame) {
          maxFrame = end;
        }
      }
    }
    return Math.max(1800, maxFrame); // minimum timeline length
  }
}
