import { create } from 'zustand';
import { Timeline, Track, Clip, Transform, Crop, TextStyle, KeyframeTrack } from '../../shared/types/timeline';
import { Overlay } from '../../shared/types/overlay';
import { sample } from '../../shared/utils/keyframeInterpolator';
import { useTransitionStore } from './transitionStore';
import { totalFrames as calculateTotalFrames } from '../../shared/utils/timeline';

export interface TimelineState {
  // Original states
  previewSrc: string | null;
  isPlaying: boolean;
  currentFrame: number;
  totalFrames: number;
  fps: number;
  volume: number; // Master playback volume
  selectedClipId: string | null;
  selectedClipIds: string[];
  clips: Clip[];

  // Timeline layout states
  timeline: Timeline;
  pixelsPerFrame: number;
  scrollX: number; // in frames
  scrollY: number; // in pixels
  playheadFrame: number;
  tool: 'pointer' | 'razor';
  rippleEnabled: boolean;
  snapEnabled: boolean;
  snapTargetFrame: number | null; // for dragging alignment guide
  cuttingClipId: string | null;
  
  // Undo/Redo stack
  undoStack: Timeline[];
  redoStack: Timeline[];
  inPoint: number | null;
  outPoint: number | null;

  // Setters & Actions
  setIsPlaying: (playing: boolean) => void;
  togglePlay: () => void;
  togglePlayback: () => void;
  setCurrentFrame: (frame: number) => void;
  setVolume: (volume: number) => void;
  setSelectedClipId: (clipId: string | null) => void;
  setSelectedClipIds: (clipIds: string[]) => void;
  setPixelsPerFrame: (val: number) => void;
  setScrollX: (val: number) => void;
  setScrollY: (val: number) => void;
  setPlayheadFrame: (val: number) => void;
  setTool: (tool: 'pointer' | 'razor') => void;
  setRippleEnabled: (enabled: boolean) => void;
  setSnapEnabled: (enabled: boolean) => void;
  setSnapTargetFrame: (frame: number | null) => void;
  setCuttingClipId: (id: string | null) => void;

  // Track manipulation
  addTrack: (type: 'video' | 'audio', name?: string) => void;
  removeTrack: (trackId: string) => void;
  reorderTrack: (trackId: string, newIndex: number) => void;
  toggleTrackMute: (trackId: string) => void;
  toggleTrackHidden: (trackId: string) => void;
  toggleTrackLocked: (trackId: string) => void;
  updateTrackName: (trackId: string, name: string) => void;
  toggleTrackSolo: (trackId: string) => void;
  toggleTrackCollapsed: (trackId: string) => void;
  updateTrackColor: (trackId: string, color: string) => void;
  updateTrackOpacity: (trackId: string, opacity: number) => void;
  updateTrackBlendMode: (trackId: string, mode: Track['blendMode']) => void;
  groupSelectedTracks: (trackIds: string[]) => void;
  
  // Clip manipulation
  addClip: (trackId: string, clip: Clip) => void;
  removeClip: (clipId: string) => void;
  moveClip: (clipId: string, newStartFrame: number, newTrackId?: string) => void;
  trimClip: (clipId: string, edge: 'start' | 'end', newFrame: number) => void;
  splitClip: (clipId: string, atFrame: number) => [Clip, Clip];
  setClipSpeed: (clipId: string, speed: number) => void;
  updateClipTransform: (clipId: string, partial: Partial<Transform>) => void;
  updateClipCrop: (clipId: string, crop: Crop) => void;
  updateClipProperty: (clipId: string, key: keyof Clip | string, value: any) => void;
  updateClipProperties: (clipId: string, properties: Record<string, any>) => void;
  previewTransformUpdate: (clipId: string, newTransform: Partial<Transform>) => void;

  // Keyframe operations
  addKeyframe: (clipId: string, property: 'opacityTrack' | 'positionTrack' | 'scaleTrack' | 'rotationTrack' | 'volumeTrack', frame: number, value: any) => void;
  removeKeyframe: (clipId: string, property: 'opacityTrack' | 'positionTrack' | 'scaleTrack' | 'rotationTrack' | 'volumeTrack', frameIndex: number) => void;
  updateKeyframe: (clipId: string, property: 'opacityTrack' | 'positionTrack' | 'scaleTrack' | 'rotationTrack' | 'volumeTrack', frameIndex: number, value?: any, interpolation?: 'linear' | 'hold' | 'smooth') => void;
  moveKeyframe: (clipId: string, property: 'opacityTrack' | 'positionTrack' | 'scaleTrack' | 'rotationTrack' | 'volumeTrack', frameIndex: number, newFrame: number) => void;
  dragKeyframe: (clipId: string, property: 'opacityTrack' | 'positionTrack' | 'scaleTrack' | 'rotationTrack' | 'volumeTrack', frameIndex: number, newFrame: number, newValue: any) => number;

  linkClips: (clipIds: string[]) => void;
  unlinkClips: (clipIds: string[]) => void;
  toggleTrackSyncLocked: (trackId: string) => void;
  syncClipsInGroup: (clipId: string) => void;
  closeGap: (trackId: string, atFrame: number) => void;
  clipboardClips: Clip[] | null;
  copyClips: () => void;
  pasteClips: () => void;
  cutClip: (clipId: string) => void;
  
  // Overlay Actions
  addOverlay: (clipId: string, overlay: Overlay) => void;
  updateOverlay: (clipId: string, overlayId: string, patch: Partial<Overlay>) => void;
  removeOverlay: (clipId: string, overlayId: string) => void;
  reorderOverlays: (clipId: string, fromIndex: number, toIndex: number) => void;

  // Undo Actions
  pushUndo: () => void;
  pushUndoSnapshot: () => void; // legacy alias
  undo: () => void;
  redo: () => void;

  // Keyboard shortcut actions
  trimToPlayhead: (side: 'start' | 'end') => void;
  rippleDeleteSelected: () => void;
  deleteSelected: () => void;
  selectAll: () => void;
  clearSelection: () => void;
  setInPoint: (frame: number | null) => void;
  setOutPoint: (frame: number | null) => void;
  stepPlayhead: (delta: number) => void;

  // Ripple
  rippleDelete: (clipId: string) => void;
  rippleInsert: (trackId: string, atFrame: number, gapFrames: number) => void;

  // Waveform & Thumbnail Caches
  waveformCache: Record<string, number[]>;
  thumbnailCache: Record<string, Record<number, ImageBitmap>>;
  loadingWaveforms: Record<string, boolean>;
  loadingThumbnails: Record<string, Record<number, boolean>>;
  generateWaveformForClip: (clipId: string, filePath: string) => Promise<void>;
  generateThumbnailsForClip: (clipId: string, filePath: string, frameNumbers: number[]) => Promise<void>;

  // Project load — replaces entire timeline state
  setTimeline: (timeline: Timeline, preserveState?: boolean) => void;
  updateTimelineFps: (fps: number) => void;
}


function isOverlapCollision(
  c1: { id: string; startFrame: number; durationFrames: number },
  c2: { id: string; startFrame: number; durationFrames: number },
  transitions: any[]
): boolean {
  if (c1.id === c2.id) return false;
  const [left, right] = c1.startFrame <= c2.startFrame ? [c1, c2] : [c2, c1];
  const overlap = (left.startFrame + left.durationFrames) - right.startFrame;
  if (overlap <= 0) return false;

  // Check if there is a transition between them on the same track
  const transition = transitions.find(
    (t: any) => t.betweenClipA === left.id && t.betweenClipB === right.id
  );
  if (transition) {
    return overlap > transition.durationFrames;
  }
  return true;
}

function hasOverlap(
  track: { clips: { id: string; startFrame: number; durationFrames: number }[] },
  startFrame: number,
  durationFrames: number,
  excludeClipId: string | null = null
): boolean {
  const transitions = useTransitionStore.getState().transitions;
  const tempClip = { id: excludeClipId || 'temp-check', startFrame, durationFrames };
  for (const clip of track.clips) {
    if (clip.id === excludeClipId) continue;
    if (isOverlapCollision(tempClip, clip, transitions)) {
      return true;
    }
  }
  return false;
}

const EMPTY_TIMELINE: Timeline = {
  id: 'timeline-main',
  width: 1920,
  height: 1080,
  fps: 30,
  tracks: [],
};

export let _suppressPush = false;
export function setSuppressPush(val: boolean) {
  _suppressPush = val;
}

function pushToMain(get: () => TimelineState) {
  const { timeline } = get();
  let transitions: any[] = [];
  try {
    const transitionStoreState = (window as any).__transitionStoreState;
    if (transitionStoreState && Array.isArray(transitionStoreState.transitions)) {
      transitions = transitionStoreState.transitions;
    }
  } catch (err) {
    console.error('Failed to get transitions for pushToMain:', err);
  }

  if (window.api && typeof window.api.timelinePushUpdate === 'function') {
    window.api.timelinePushUpdate(timeline, transitions)
      .catch((err: any) => console.error('Timeline sync failed:', err));
  }
}

export const useTimelineStore = create<TimelineState>((rawSet, get, api) => {
  const set: typeof rawSet = (partial, replace) => {
    const prevTimeline = get().timeline;

    rawSet((state) => {
      const nextState = typeof partial === 'function' ? (partial as Function)(state) : partial;
      if (nextState && nextState.timeline) {
        const maxFrames = Math.max(1800, calculateTotalFrames(nextState.timeline));
        return {
          ...nextState,
          totalFrames: maxFrames,
        };
      }
      return nextState;
    }, replace);

    const nextTimeline = get().timeline;
    if (prevTimeline !== nextTimeline && !_suppressPush) {
      pushToMain(get);
    }
  };

  api.setState = set;

  return {
  previewSrc: null,
  isPlaying: false,
  currentFrame: 0,
  totalFrames: 1800,
  fps: 30,
  volume: 80,
  selectedClipId: null,
  selectedClipIds: [],
  clips: [],

  timeline: EMPTY_TIMELINE,
  pixelsPerFrame: 3,
  scrollX: 0,
  scrollY: 0,
  playheadFrame: 0,
  tool: 'pointer',
  rippleEnabled: false,
  snapEnabled: true,
  snapTargetFrame: null,
  cuttingClipId: null,
  undoStack: [],
  redoStack: [],
  inPoint: null,
  outPoint: null,
  clipboardClips: null,
  waveformCache: {},
  thumbnailCache: {},
  loadingWaveforms: {},
  loadingThumbnails: {},

  setIsPlaying: (playing) => set({ isPlaying: playing }),
  togglePlay: () => set((state) => ({ isPlaying: !state.isPlaying })),
  togglePlayback: () => set((state) => ({ isPlaying: !state.isPlaying })),
  setCurrentFrame: (frame) =>
    set((state) => {
      const clamped = Math.max(0, Math.min(state.totalFrames, frame));
      return {
        currentFrame: clamped,
        playheadFrame: clamped,
      };
    }),
  setVolume: (volume) => set({ volume: Math.max(0, Math.min(100, volume)) }),
  setSelectedClipId: (clipId) => set({ selectedClipId: clipId, selectedClipIds: clipId ? [clipId] : [] }),
  setSelectedClipIds: (clipIds) => set({ selectedClipIds: clipIds, selectedClipId: clipIds[0] || null }),
  
  setPixelsPerFrame: (val) => set({ pixelsPerFrame: Math.max(0.5, Math.min(15, val)) }),
  setScrollX: (val) => set({ scrollX: Math.max(0, val) }),
  setScrollY: (val) => set({ scrollY: Math.max(0, val) }),
  setPlayheadFrame: (val) =>
    set((state) => {
      const clamped = Math.max(0, Math.min(state.totalFrames, val));
      return {
        playheadFrame: clamped,
        currentFrame: clamped,
      };
    }),
  setTool: (tool) => set({ tool }),
  setRippleEnabled: (enabled) => set({ rippleEnabled: enabled }),
  setSnapEnabled: (enabled) => set({ snapEnabled: enabled }),
  setSnapTargetFrame: (frame) => set({ snapTargetFrame: frame }),
  setCuttingClipId: (id) => set({ cuttingClipId: id }),

  // Track manipulation
  addTrack: (type, name) =>
    set((state) => {
      state.pushUndo();
      const trackId = `track-${Math.random().toString(36).substring(2, 9)}`;
      const sameTypeTracksCount = state.timeline.tracks.filter((t) => t.type === type).length + 1;
      const defaultName = name || `${type === 'video' ? 'Video' : 'Audio'} ${sameTypeTracksCount}`;
      const newTrack: Track = {
        id: trackId,
        name: defaultName,
        type,
        muted: false,
        hidden: false,
        syncLocked: false,
        locked: false,
        clips: [],
        blendMode: 'normal',
        trackOpacity: 1.0,
        solo: false,
        collapsed: false,
        color: type === 'video' ? '#3b82f6' : '#10b981',
        isGroup: false,
      };
      return {
        timeline: {
          ...state.timeline,
          tracks: [...state.timeline.tracks, newTrack],
        },
      };
    }),
  removeTrack: (trackId) =>
    set((state) => {
      state.pushUndo();
      const newTracks = state.timeline.tracks.filter((t) => t.id !== trackId);
      return {
        timeline: { ...state.timeline, tracks: newTracks },
        clips: newTracks.flatMap((t) => t.clips),
      };
    }),
  reorderTrack: (trackId, newIndex) =>
    set((state) => {
      state.pushUndo();
      const tracks = [...state.timeline.tracks];
      const index = tracks.findIndex((t) => t.id === trackId);
      if (index !== -1) {
        const [track] = tracks.splice(index, 1);
        tracks.splice(newIndex, 0, track);
      }
      return {
        timeline: { ...state.timeline, tracks },
      };
    }),
  toggleTrackMute: (trackId) =>
    set((state) => ({
      timeline: {
        ...state.timeline,
        tracks: state.timeline.tracks.map((t) =>
          t.id === trackId ? { ...t, muted: !t.muted } : t
        ),
      },
    })),
  toggleTrackHidden: (trackId) =>
    set((state) => ({
      timeline: {
        ...state.timeline,
        tracks: state.timeline.tracks.map((t) =>
          t.id === trackId ? { ...t, hidden: !t.hidden } : t
        ),
      },
    })),
  toggleTrackLocked: (trackId) =>
    set((state) => ({
      timeline: {
        ...state.timeline,
        tracks: state.timeline.tracks.map((t) =>
          t.id === trackId ? { ...t, locked: !t.locked } : t
        ),
      },
    })),
  updateTrackName: (trackId, name) =>
    set((state) => ({
      timeline: {
        ...state.timeline,
        tracks: state.timeline.tracks.map((t) =>
          t.id === trackId ? { ...t, name } : t
        ),
      },
    })),
  toggleTrackSolo: (trackId) =>
    set((state) => ({
      timeline: {
        ...state.timeline,
        tracks: state.timeline.tracks.map((t) =>
          t.id === trackId ? { ...t, solo: !t.solo } : t
        ),
      },
    })),
  toggleTrackCollapsed: (trackId) =>
    set((state) => ({
      timeline: {
        ...state.timeline,
        tracks: state.timeline.tracks.map((t) =>
          t.id === trackId ? { ...t, collapsed: !t.collapsed } : t
        ),
      },
    })),
  updateTrackColor: (trackId, color) =>
    set((state) => ({
      timeline: {
        ...state.timeline,
        tracks: state.timeline.tracks.map((t) =>
          t.id === trackId ? { ...t, color } : t
        ),
      },
    })),
  updateTrackOpacity: (trackId, opacity) =>
    set((state) => ({
      timeline: {
        ...state.timeline,
        tracks: state.timeline.tracks.map((t) =>
          t.id === trackId ? { ...t, trackOpacity: opacity } : t
        ),
      },
    })),
  updateTrackBlendMode: (trackId, mode) =>
    set((state) => ({
      timeline: {
        ...state.timeline,
        tracks: state.timeline.tracks.map((t) =>
          t.id === trackId ? { ...t, blendMode: mode } : t
        ),
      },
    })),
  groupSelectedTracks: (trackIds) =>
    set((state) => {
      state.pushUndo();
      const tracks = state.timeline.tracks;
      const validIds = trackIds.filter(id => tracks.some(t => t.id === id));
      if (validIds.length === 0) return {};

      const folderTrackId = `track-group-${Math.random().toString(36).substring(2, 9)}`;
      const folderTrack: Track = {
        id: folderTrackId,
        name: 'Group Folder',
        type: 'video',
        muted: false,
        hidden: false,
        syncLocked: false,
        locked: false,
        clips: [],
        blendMode: 'normal',
        trackOpacity: 1.0,
        solo: false,
        collapsed: false,
        color: '#a855f7',
        isGroup: true,
        groupedTrackIds: validIds,
      };

      const firstIdx = tracks.findIndex(t => validIds.includes(t.id));
      const newTracks = [...tracks];
      newTracks.splice(firstIdx === -1 ? 0 : firstIdx, 0, folderTrack);

      return {
        timeline: {
          ...state.timeline,
          tracks: newTracks,
        }
      };
    }),

  // Clip manipulation
  addClip: (trackId, clip) =>
    set((state) => {
      const track = state.timeline.tracks.find((t) => t.id === trackId);
      if (!track) throw new Error(`Track with ID ${trackId} not found`);
      if (track.locked) {
        console.warn('Cannot add clip: track is locked');
        return {};
      }
      if (hasOverlap(track, clip.startFrame, clip.durationFrames)) {
        throw new Error(`Overlap detected on track ${track.name} at frame ${clip.startFrame}`);
      }

      state.pushUndo();
      const newTracks = state.timeline.tracks.map((t) => {
        if (t.id === trackId) {
          return { ...t, clips: [...t.clips, clip] };
        }
        return t;
      });
      return {
        timeline: { ...state.timeline, tracks: newTracks },
        clips: newTracks.flatMap((t) => t.clips),
      };
    }),

  removeClip: (clipId) =>
    set((state) => {
      const track = state.timeline.tracks.find((t) => t.clips.some((c) => c.id === clipId));
      if (track?.locked) {
        console.warn('Cannot remove clip: track is locked');
        return {};
      }
      state.pushUndo();
      const newTracks = state.timeline.tracks.map((t) => ({
        ...t,
        clips: t.clips.filter((c) => c.id !== clipId),
      }));
      // Cleanup broken transitions
      const transState = useTransitionStore.getState();
      const invalidIds: string[] = [];
      for (const t of transState.transitions) {
        const clipA = newTracks.flatMap((tk) => tk.clips).find((c) => c.id === t.betweenClipA);
        const clipB = newTracks.flatMap((tk) => tk.clips).find((c) => c.id === t.betweenClipB);
        if (!clipA || !clipB || (clipB.startFrame !== clipA.startFrame + clipA.durationFrames - t.durationFrames)) {
          invalidIds.push(t.id);
        }
      }
      if (invalidIds.length > 0) {
        useTransitionStore.setState({
          transitions: transState.transitions.filter((t: any) => !invalidIds.includes(t.id))
        });
      }

      return {
        timeline: { ...state.timeline, tracks: newTracks },
        clips: newTracks.flatMap((t) => t.clips),
        selectedClipId: state.selectedClipId === clipId ? null : state.selectedClipId,
        selectedClipIds: state.selectedClipIds.filter((id) => id !== clipId),
      };
    }),

  moveClip: (clipId, newStartFrame, newTrackId) =>
    set((state) => {
      const timeline = state.timeline;
      let mainClip: Clip | null = null;
      let mainTrackId = '';
      for (const t of timeline.tracks) {
        const found = t.clips.find((c) => c.id === clipId);
        if (found) {
          mainClip = found;
          mainTrackId = t.id;
          break;
        }
      }
      if (!mainClip) throw new Error(`Clip with ID ${clipId} not found`);

      const targetTrackId = newTrackId || mainTrackId;
      const delta = newStartFrame - mainClip.startFrame;

      const movingClips: { clip: Clip; currentTrackId: string; targetTrackId: string; targetStartFrame: number }[] = [];
      const linkGroupId = mainClip.linkGroupId;

      if (linkGroupId) {
        for (const t of timeline.tracks) {
          for (const c of t.clips) {
            if (c.linkGroupId === linkGroupId) {
              movingClips.push({
                clip: c,
                currentTrackId: t.id,
                targetTrackId: c.id === clipId ? targetTrackId : t.id,
                targetStartFrame: c.startFrame + delta,
              });
            }
          }
        }
      } else {
        movingClips.push({
          clip: mainClip,
          currentTrackId: mainTrackId,
          targetTrackId,
          targetStartFrame: newStartFrame,
        });
      }

      // Check if current or target tracks are locked
      for (const mc of movingClips) {
        const currentTrack = timeline.tracks.find((t) => t.id === mc.currentTrackId);
        const targetTrack = timeline.tracks.find((t) => t.id === mc.targetTrackId);
        if (currentTrack?.locked || targetTrack?.locked) {
          console.warn('Cannot move clip: track is locked');
          return {};
        }
      }

      const movingClipIds = new Set(movingClips.map((mc) => mc.clip.id));
      const transitions = (window as any).__transitionStoreState?.transitions || [];
      for (const mc of movingClips) {
        const targetTrack = timeline.tracks.find((t) => t.id === mc.targetTrackId);
        if (!targetTrack) throw new Error(`Target track ${mc.targetTrackId} not found`);

        const tempClip = { id: mc.clip.id, startFrame: mc.targetStartFrame, durationFrames: mc.clip.durationFrames };
        for (const other of targetTrack.clips) {
          if (movingClipIds.has(other.id)) continue;
          if (isOverlapCollision(tempClip, other, transitions)) {
            throw new Error(`Overlap detected on track ${targetTrack.name} at frame ${mc.targetStartFrame}`);
          }
        }
      }

      state.pushUndo();

      let updatedTracks = timeline.tracks.map((t) => ({
        ...t,
        clips: t.clips.filter((c) => !movingClipIds.has(c.id)),
      }));

      updatedTracks = updatedTracks.map((t) => {
        const clipsToAdd = movingClips
          .filter((mc) => mc.targetTrackId === t.id)
          .map((mc) => ({
            ...mc.clip,
            startFrame: mc.targetStartFrame,
          }));
        return {
          ...t,
          clips: [...t.clips, ...clipsToAdd],
        };
      });

      // Cleanup broken transitions
      const transState = useTransitionStore.getState();
      const invalidIds: string[] = [];
      for (const t of transState.transitions) {
        const clipA = updatedTracks.flatMap((tk) => tk.clips).find((c) => c.id === t.betweenClipA);
        const clipB = updatedTracks.flatMap((tk) => tk.clips).find((c) => c.id === t.betweenClipB);
        if (!clipA || !clipB || (clipB.startFrame !== clipA.startFrame + clipA.durationFrames - t.durationFrames)) {
          invalidIds.push(t.id);
        }
      }
      if (invalidIds.length > 0) {
        useTransitionStore.setState({
          transitions: transState.transitions.filter((t: any) => !invalidIds.includes(t.id))
        });
      }

      return {
        timeline: { ...timeline, tracks: updatedTracks },
        clips: updatedTracks.flatMap((t) => t.clips),
      };
    }),

  trimClip: (clipId, edge, newFrame) =>
    set((state) => {
      let mainClip: Clip | null = null;
      let mainTrack: Track | null = null;
      for (const t of state.timeline.tracks) {
        const found = t.clips.find((c) => c.id === clipId);
        if (found) {
          mainClip = found;
          mainTrack = t;
          break;
        }
      }
      if (!mainClip || !mainTrack) throw new Error(`Clip ${clipId} not found`);
      if (mainTrack.locked) {
        console.warn('Cannot trim clip: track is locked');
        return {};
      }

      const linkGroupId = mainClip.linkGroupId;
      const clipsToTrim: { clip: Clip; track: Track; proposedStart: number; proposedDuration: number; proposedTrimStart: number }[] = [];

      let delta = 0;
      if (edge === 'start') {
        delta = newFrame - mainClip.startFrame;
      } else {
        delta = newFrame - (mainClip.startFrame + mainClip.durationFrames);
      }

      if (linkGroupId) {
        for (const t of state.timeline.tracks) {
          for (const c of t.clips) {
            if (c.linkGroupId === linkGroupId) {
              let pStart = c.startFrame;
              let pDuration = c.durationFrames;
              let pTrimStart = c.trimStartFrame;

              if (edge === 'start') {
                pStart = c.startFrame + delta;
                pDuration = c.durationFrames - delta;
                pTrimStart = c.trimStartFrame + delta * c.speed;
              } else {
                pDuration = c.durationFrames + delta;
              }

              if (pDuration <= 0 || pTrimStart < 0) {
                return {}; // Reject trim if duration <= 0 or trimStart < 0
              }

              clipsToTrim.push({
                clip: c,
                track: t,
                proposedStart: pStart,
                proposedDuration: pDuration,
                proposedTrimStart: pTrimStart
              });
            }
          }
        }
      } else {
        let pStart = mainClip.startFrame;
        let pDuration = mainClip.durationFrames;
        let pTrimStart = mainClip.trimStartFrame;

        if (edge === 'start') {
          pStart = newFrame;
          pDuration = mainClip.durationFrames - delta;
          pTrimStart = mainClip.trimStartFrame + delta * mainClip.speed;
        } else {
          pDuration = mainClip.durationFrames + delta;
        }

        if (pDuration <= 0 || pTrimStart < 0) {
          return {};
        }

        clipsToTrim.push({
          clip: mainClip,
          track: mainTrack,
          proposedStart: pStart,
          proposedDuration: pDuration,
          proposedTrimStart: pTrimStart
        });
      }

      for (const item of clipsToTrim) {
        if (hasOverlap(item.track, item.proposedStart, item.proposedDuration, item.clip.id)) {
          return {}; // Reject trim if any overlap is detected
        }
      }

      state.pushUndo();
      const newTracks = state.timeline.tracks.map((t) => {
        const trimItems = clipsToTrim.filter((item) => item.track.id === t.id);
        if (trimItems.length === 0) return t;

        return {
          ...t,
          clips: t.clips.map((c) => {
            const match = trimItems.find((item) => item.clip.id === c.id);
            if (match) {
              return {
                ...c,
                startFrame: match.proposedStart,
                durationFrames: match.proposedDuration,
                trimStartFrame: match.proposedTrimStart,
              };
            }
            return c;
          }),
        };
      });

      // Cleanup broken transitions
      const transState = useTransitionStore.getState();
      const invalidIds: string[] = [];
      for (const t of transState.transitions) {
        const clipA = newTracks.flatMap((tk) => tk.clips).find((c) => c.id === t.betweenClipA);
        const clipB = newTracks.flatMap((tk) => tk.clips).find((c) => c.id === t.betweenClipB);
        if (!clipA || !clipB || (clipB.startFrame !== clipA.startFrame + clipA.durationFrames - t.durationFrames)) {
          invalidIds.push(t.id);
        }
      }
      if (invalidIds.length > 0) {
        useTransitionStore.setState({
          transitions: transState.transitions.filter((t: any) => !invalidIds.includes(t.id))
        });
      }

      return {
        timeline: { ...state.timeline, tracks: newTracks },
        clips: newTracks.flatMap((t) => t.clips),
      };
    }),

  splitClip: (clipId, atFrame) => {
    let resultClips: [Clip, Clip] | null = null;
    set((state) => {
      let targetClip: Clip | null = null;
      let parentTrack: Track | null = null;
      for (const t of state.timeline.tracks) {
        const found = t.clips.find((c) => c.id === clipId);
        if (found) {
          targetClip = found;
          parentTrack = t;
          break;
        }
      }
      if (!targetClip || !parentTrack) throw new Error(`Clip ${clipId} not found`);
      if (parentTrack.locked) {
        throw new Error('Cannot split clip: track is locked');
      }

      if (atFrame <= targetClip.startFrame || atFrame >= targetClip.startFrame + targetClip.durationFrames) {
        throw new Error(`Split frame ${atFrame} is out of bounds for clip [${targetClip.startFrame}, ${targetClip.startFrame + targetClip.durationFrames}]`);
      }

      state.pushUndo();

      const duration1 = atFrame - targetClip.startFrame;
      const duration2 = (targetClip.startFrame + targetClip.durationFrames) - atFrame;

      const clip1: Clip = {
        ...targetClip,
        durationFrames: duration1,
      };

      const clip2: Clip = {
        ...targetClip,
        id: `clip-${Math.random().toString(36).substring(2, 9)}`,
        startFrame: atFrame,
        durationFrames: duration2,
        trimStartFrame: targetClip.trimStartFrame + duration1 * targetClip.speed,
        name: targetClip.name ? `${targetClip.name} (Part 2)` : undefined,
      };

      const localSplitFrame = atFrame - targetClip.startFrame;
      const splitTrack = <T>(track: KeyframeTrack<T> | undefined, isSecondPart: boolean): KeyframeTrack<T> | undefined => {
        if (!track || !track.keyframes || track.keyframes.length === 0) return undefined;
        
        const keyframes = track.keyframes.map((k) => ({ ...k }));
        const exactMatch = keyframes.find(k => k.frame === localSplitFrame);
        const splitValue = exactMatch ? exactMatch.value : sample(track, localSplitFrame, track.keyframes[0].value);

        if (isSecondPart) {
          const secondHalf = keyframes.filter((k) => k.frame > localSplitFrame).map((k) => ({ ...k, frame: k.frame - localSplitFrame }));
          return {
            keyframes: [{ frame: 0, value: splitValue }, ...secondHalf],
          };
        } else {
          const firstHalf = keyframes.filter((k) => k.frame < localSplitFrame);
          return {
            keyframes: [...firstHalf, { frame: localSplitFrame, value: splitValue }],
          };
        }
      };

      if (targetClip.opacityTrack) {
        clip1.opacityTrack = splitTrack(targetClip.opacityTrack, false);
        clip2.opacityTrack = splitTrack(targetClip.opacityTrack, true);
      }
      if (targetClip.positionTrack) {
        clip1.positionTrack = splitTrack(targetClip.positionTrack, false);
        clip2.positionTrack = splitTrack(targetClip.positionTrack, true);
      }
      if (targetClip.scaleTrack) {
        clip1.scaleTrack = splitTrack(targetClip.scaleTrack, false);
        clip2.scaleTrack = splitTrack(targetClip.scaleTrack, true);
      }
      if (targetClip.rotationTrack) {
        clip1.rotationTrack = splitTrack(targetClip.rotationTrack, false);
        clip2.rotationTrack = splitTrack(targetClip.rotationTrack, true);
      }
      if (targetClip.volumeTrack) {
        clip1.volumeTrack = splitTrack(targetClip.volumeTrack, false);
        clip2.volumeTrack = splitTrack(targetClip.volumeTrack, true);
      }

      resultClips = [clip1, clip2];

      const newTracks = state.timeline.tracks.map((t) => {
        if (t.id === parentTrack!.id) {
          const idx = t.clips.findIndex((c) => c.id === clipId);
          const updatedClips = [...t.clips];
          updatedClips.splice(idx, 1, clip1, clip2);
          return { ...t, clips: updatedClips };
        }
        return t;
      });

      return {
        timeline: { ...state.timeline, tracks: newTracks },
        clips: newTracks.flatMap((t) => t.clips),
        selectedClipId: state.selectedClipId === clipId ? clip1.id : state.selectedClipId,
        selectedClipIds: state.selectedClipIds.map((id) => (id === clipId ? clip1.id : id)),
      };
    });
    return resultClips!;
  },

  setClipSpeed: (clipId, speed) =>
    set((state) => {
      let targetClip: Clip | null = null;
      let parentTrack: Track | null = null;
      for (const t of state.timeline.tracks) {
        const found = t.clips.find((c) => c.id === clipId);
        if (found) {
          targetClip = found;
          parentTrack = t;
          break;
        }
      }
      if (!targetClip || !parentTrack) throw new Error(`Clip ${clipId} not found`);
      if (parentTrack.locked) {
        console.warn('Cannot set speed: track is locked');
        return {};
      }
      if (speed <= 0) throw new Error('Speed must be greater than zero');

      const newDuration = Math.round(targetClip.durationFrames * (targetClip.speed / speed));
      if (hasOverlap(parentTrack, targetClip.startFrame, newDuration, clipId)) {
        throw new Error(`Speed change causes overlap at frame ${targetClip.startFrame}`);
      }

      state.pushUndo();
      const newTracks = state.timeline.tracks.map((t) => {
        if (t.id === parentTrack!.id) {
          return {
            ...t,
            clips: t.clips.map((c) =>
              c.id === clipId
                ? {
                    ...c,
                    speed,
                    durationFrames: newDuration,
                  }
                : c
            ),
          };
        }
        return t;
      });

      return {
        timeline: { ...state.timeline, tracks: newTracks },
        clips: newTracks.flatMap((t) => t.clips),
      };
    }),

  updateClipTransform: (clipId, partial) =>
    set((state) => {
      const track = state.timeline.tracks.find((t) => t.clips.some((c) => c.id === clipId));
      if (track?.locked) {
        console.warn('Cannot update clip transform: track is locked');
        return {};
      }
      state.pushUndo();
      const newTracks = state.timeline.tracks.map((t) => ({
        ...t,
        clips: t.clips.map((c) =>
          c.id === clipId
            ? { ...c, transform: { ...c.transform, ...partial } }
            : c
        ),
      }));
      return {
        timeline: { ...state.timeline, tracks: newTracks },
        clips: newTracks.flatMap((t) => t.clips),
      };
    }),

  updateClipCrop: (clipId, crop) =>
    set((state) => {
      const track = state.timeline.tracks.find((t) => t.clips.some((c) => c.id === clipId));
      if (track?.locked) {
        console.warn('Cannot update clip crop: track is locked');
        return {};
      }
      state.pushUndo();
      const newTracks = state.timeline.tracks.map((t) => ({
        ...t,
        clips: t.clips.map((c) =>
          c.id === clipId
            ? { ...c, crop: { ...crop } }
            : c
        ),
      }));
      return {
        timeline: { ...state.timeline, tracks: newTracks },
        clips: newTracks.flatMap((t) => t.clips),
      };
    }),

  updateClipProperty: (clipId, key, value) => {
    set((state) => {
      const track = state.timeline.tracks.find((t) => t.clips.some((c) => c.id === clipId));
      if (track?.locked) {
        console.warn('Cannot update clip property: track is locked');
        return {};
      }
      let isDurationOrStartFrameChange = false;
      const keyStr = key as string;
      if (keyStr === 'startFrame' || keyStr === 'durationFrames') {
        isDurationOrStartFrameChange = true;
      }

      // Pre-flight check for overlap if needed
      if (isDurationOrStartFrameChange) {
        let targetClip: Clip | null = null;
        let parentTrack: Track | null = null;
        for (const t of state.timeline.tracks) {
          const found = t.clips.find((c) => c.id === clipId);
          if (found) {
            targetClip = found;
            parentTrack = t;
            break;
          }
        }
        if (targetClip && parentTrack) {
          const proposedStart = keyStr === 'startFrame' ? value : targetClip.startFrame;
          const proposedDuration = keyStr === 'durationFrames' ? value : targetClip.durationFrames;
          if (hasOverlap(parentTrack, proposedStart, proposedDuration, clipId)) {
            throw new Error(`Property update causes overlap at frame ${proposedStart}`);
          }
        }
      }

      state.pushUndo();
      const newTracks = state.timeline.tracks.map((t) => ({
        ...t,
        clips: t.clips.map((c) => {
          if (c.id !== clipId) return c;
          const updated = { ...c } as any;
          if (keyStr.includes('.')) {
            const parts = keyStr.split('.');
            let current = updated;
            for (let i = 0; i < parts.length - 1; i++) {
              current[parts[i]] = { ...current[parts[i]] };
              current = current[parts[i]];
            }
            current[parts[parts.length - 1]] = value;
          } else {
            updated[keyStr] = value;
          }
          return updated;
        }),
      }));

      return {
        timeline: { ...state.timeline, tracks: newTracks },
        clips: newTracks.flatMap((t) => t.clips),
      };
    });
  },

  updateClipProperties: (clipId, properties) => {
    set((state) => {
      const track = state.timeline.tracks.find((t) => t.clips.some((c) => c.id === clipId));
      if (track?.locked) {
        console.warn('Cannot update clip properties: track is locked');
        return {};
      }
      state.pushUndo();
      const newTracks = state.timeline.tracks.map((t) => ({
        ...t,
        clips: t.clips.map((c) => {
          if (c.id !== clipId) return c;
          const updated = { ...c } as any;
          for (const [keyStr, value] of Object.entries(properties)) {
            if (keyStr.includes('.')) {
              const parts = keyStr.split('.');
              let current = updated;
              for (let i = 0; i < parts.length - 1; i++) {
                current[parts[i]] = { ...current[parts[i]] };
                current = current[parts[i]];
              }
              current[parts[parts.length - 1]] = value;
            } else {
              updated[keyStr] = value;
            }
          }
          return updated;
        }),
      }));

      return {
        timeline: { ...state.timeline, tracks: newTracks },
        clips: newTracks.flatMap((t) => t.clips),
      };
    });
  },

  addOverlay: (clipId, overlay) => {
    set((state) => {
      const track = state.timeline.tracks.find((t) => t.clips.some((c) => c.id === clipId));
      if (track?.locked) {
        console.warn('Cannot add overlay: track is locked');
        return {};
      }
      state.pushUndo();
      const newTracks = state.timeline.tracks.map((t) => ({
        ...t,
        clips: t.clips.map((c) => {
          if (c.id !== clipId) return c;
          const overlays = c.overlays ? [...c.overlays, overlay] : [overlay];
          return { ...c, overlays };
        }),
      }));
      return {
        timeline: { ...state.timeline, tracks: newTracks },
        clips: newTracks.flatMap((t) => t.clips),
      };
    });
  },

  updateOverlay: (clipId, overlayId, patch) => {
    set((state) => {
      const track = state.timeline.tracks.find((t) => t.clips.some((c) => c.id === clipId));
      if (track?.locked) {
        console.warn('Cannot update overlay: track is locked');
        return {};
      }
      state.pushUndo();
      const newTracks = state.timeline.tracks.map((t) => ({
        ...t,
        clips: t.clips.map((c) => {
          if (c.id !== clipId) return c;
          const overlays = (c.overlays || []).map((o) => {
            if (o.id !== overlayId) return o;
            const updated = { ...o, ...patch };
            if (patch.colorGrade && o.colorGrade) {
              updated.colorGrade = { ...o.colorGrade, ...patch.colorGrade };
            }
            if (patch.lut && o.lut) {
              updated.lut = { ...o.lut, ...patch.lut };
            }
            if (patch.blur && o.blur) {
              updated.blur = { ...o.blur, ...patch.blur };
            }
            if (patch.vignette && o.vignette) {
              updated.vignette = { ...o.vignette, ...patch.vignette };
            }
            if (patch.logoWatermark && o.logoWatermark) {
              updated.logoWatermark = { ...o.logoWatermark, ...patch.logoWatermark };
            }
            if (patch.shapeMask && o.shapeMask) {
              updated.shapeMask = { ...o.shapeMask, ...patch.shapeMask };
            }
            if (patch.pictureInPicture && o.pictureInPicture) {
              updated.pictureInPicture = { ...o.pictureInPicture, ...patch.pictureInPicture };
            }
            if (patch.chromaKey && o.chromaKey) {
              updated.chromaKey = { ...o.chromaKey, ...patch.chromaKey };
            }
            if (patch.duotone && o.duotone) {
              updated.duotone = { ...o.duotone, ...patch.duotone };
            }
            if (patch.grain && o.grain) {
              updated.grain = { ...o.grain, ...patch.grain };
            }
            return updated;
          });
          return { ...c, overlays };
        }),
      }));
      return {
        timeline: { ...state.timeline, tracks: newTracks },
        clips: newTracks.flatMap((t) => t.clips),
      };
    });
  },

  removeOverlay: (clipId, overlayId) => {
    set((state) => {
      const track = state.timeline.tracks.find((t) => t.clips.some((c) => c.id === clipId));
      if (track?.locked) {
        console.warn('Cannot remove overlay: track is locked');
        return {};
      }
      state.pushUndo();
      const newTracks = state.timeline.tracks.map((t) => ({
        ...t,
        clips: t.clips.map((c) => {
          if (c.id !== clipId) return c;
          const overlays = (c.overlays || []).filter((o) => o.id !== overlayId);
          return { ...c, overlays };
        }),
      }));
      return {
        timeline: { ...state.timeline, tracks: newTracks },
        clips: newTracks.flatMap((t) => t.clips),
      };
    });
  },

  reorderOverlays: (clipId, fromIndex, toIndex) => {
    set((state) => {
      const track = state.timeline.tracks.find((t) => t.clips.some((c) => c.id === clipId));
      if (track?.locked) {
        console.warn('Cannot reorder overlays: track is locked');
        return {};
      }
      state.pushUndo();
      const newTracks = state.timeline.tracks.map((t) => ({
        ...t,
        clips: t.clips.map((c) => {
          if (c.id !== clipId) return c;
          const overlays = c.overlays ? [...c.overlays] : [];
          if (overlays.length > 0) {
            const [removed] = overlays.splice(fromIndex, 1);
            overlays.splice(toIndex, 0, removed);
          }
          return { ...c, overlays };
        }),
      }));
      return {
        timeline: { ...state.timeline, tracks: newTracks },
        clips: newTracks.flatMap((t) => t.clips),
      };
    });
  },

  previewTransformUpdate: (clipId, newTransform) => {
    set((state) => {
      const newTracks = state.timeline.tracks.map((t) => ({
        ...t,
        clips: t.clips.map((c) =>
          c.id === clipId
            ? { ...c, transform: { ...c.transform, ...newTransform } }
            : c
        ),
      }));
      return {
        timeline: { ...state.timeline, tracks: newTracks },
        clips: newTracks.flatMap((t) => t.clips),
      };
    });
  },

  // Keyframe operations
  addKeyframe: (clipId, property, frame, value) => {
    set((state) => {
      const track = state.timeline.tracks.find((t) => t.clips.some((c) => c.id === clipId));
      if (track?.locked) {
        console.warn('Cannot add keyframe: track is locked');
        return {};
      }
      state.pushUndo();
      const newTracks = state.timeline.tracks.map((t) => ({
        ...t,
        clips: t.clips.map((c) => {
          if (c.id !== clipId) return c;
          const track = c[property] || { keyframes: [] };
          const keyframes = (track.keyframes || []).filter((k) => k.frame !== frame);
          keyframes.push({ frame, value, interpolation: 'linear' });
          keyframes.sort((a, b) => a.frame - b.frame);
          return {
            ...c,
            [property]: { keyframes },
          };
        }),
      }));
      return {
        timeline: { ...state.timeline, tracks: newTracks },
        clips: newTracks.flatMap((t) => t.clips),
      };
    });
  },

  removeKeyframe: (clipId, property, frameIndex) => {
    set((state) => {
      const track = state.timeline.tracks.find((t) => t.clips.some((c) => c.id === clipId));
      if (track?.locked) {
        console.warn('Cannot remove keyframe: track is locked');
        return {};
      }
      state.pushUndo();
      const newTracks = state.timeline.tracks.map((t) => ({
        ...t,
        clips: t.clips.map((c) => {
          if (c.id !== clipId || !c[property]) return c;
          const keyframes = [...(c[property]!.keyframes || [])];
          keyframes.splice(frameIndex, 1);
          return {
            ...c,
            [property]: { keyframes },
          };
        }),
      }));
      return {
        timeline: { ...state.timeline, tracks: newTracks },
        clips: newTracks.flatMap((t) => t.clips),
      };
    });
  },

  updateKeyframe: (clipId, property, frameIndex, value, interpolation) => {
    set((state) => {
      const track = state.timeline.tracks.find((t) => t.clips.some((c) => c.id === clipId));
      if (track?.locked) {
        console.warn('Cannot update keyframe: track is locked');
        return {};
      }
      state.pushUndo();
      const newTracks = state.timeline.tracks.map((t) => ({
        ...t,
        clips: t.clips.map((c) => {
          if (c.id !== clipId || !c[property]) return c;
          const keyframes = (c[property]!.keyframes || []).map((k, idx) => {
            if (idx === frameIndex) {
              return {
                ...k,
                value: value !== undefined ? value : k.value,
                interpolation: interpolation !== undefined ? interpolation : k.interpolation,
              };
            }
            return k;
          });
          return {
            ...c,
            [property]: { keyframes },
          };
        }),
      }));
      return {
        timeline: { ...state.timeline, tracks: newTracks },
        clips: newTracks.flatMap((t) => t.clips),
      };
    });
  },

  moveKeyframe: (clipId, property, frameIndex, newFrame) => {
    set((state) => {
      const track = state.timeline.tracks.find((t) => t.clips.some((c) => c.id === clipId));
      if (track?.locked) {
        console.warn('Cannot move keyframe: track is locked');
        return {};
      }
      state.pushUndo();
      const newTracks = state.timeline.tracks.map((t) => ({
        ...t,
        clips: t.clips.map((c) => {
          if (c.id !== clipId || !c[property]) return c;
          const keyframes = (c[property]!.keyframes || []).map((k, idx) =>
            idx === frameIndex ? { ...k, frame: newFrame } : k
          );
          keyframes.sort((a, b) => a.frame - b.frame);
          return {
            ...c,
            [property]: { keyframes },
          };
        }),
      }));
      return {
        timeline: { ...state.timeline, tracks: newTracks },
        clips: newTracks.flatMap((t) => t.clips),
      };
    });
  },

  dragKeyframe: (clipId, property, frameIndex, newFrame, newValue) => {
    let newIndex = frameIndex;
    set((state) => {
      const track = state.timeline.tracks.find((t) => t.clips.some((c) => c.id === clipId));
      if (track?.locked) {
        console.warn('Cannot drag keyframe: track is locked');
        return {};
      }
      state.pushUndo();
      const newTracks = state.timeline.tracks.map((t) => ({
        ...t,
        clips: t.clips.map((c) => {
          if (c.id !== clipId || !c[property]) return c;
          const keyframes = [...(c[property]!.keyframes || [])];
          if (frameIndex < 0 || frameIndex >= keyframes.length) return c;

          const updatedKf = { ...keyframes[frameIndex], frame: newFrame, value: newValue };
          keyframes[frameIndex] = updatedKf;
          keyframes.sort((a, b) => a.frame - b.frame);
          newIndex = keyframes.indexOf(updatedKf);

          return {
            ...c,
            [property]: { keyframes },
          };
        }),
      }));
      return {
        timeline: { ...state.timeline, tracks: newTracks },
        clips: newTracks.flatMap((t) => t.clips),
      };
    });
    return newIndex;
  },

  // Linked clips
  linkClips: (clipIds) => {
    set((state) => {
      state.pushUndo();
      const linkGroupId = `link-${Math.random().toString(36).substring(2, 9)}`;

      const groupClips = state.clips.filter((c) => clipIds.includes(c.id));
      if (groupClips.length === 0) return {};
      const sorted = [...groupClips].sort((a, b) => a.startFrame - b.startFrame);
      const primary = sorted[0];

      const originalRelativeOffset: Record<string, number> = {};
      groupClips.forEach((c) => {
        originalRelativeOffset[c.id] = c.startFrame - primary.startFrame;
      });

      const linkGroup = {
        id: linkGroupId,
        originalRelativeOffset,
      };

      const newLinkGroups = {
        ...(state.timeline.linkGroups || {}),
        [linkGroupId]: linkGroup,
      };

      const newTracks = state.timeline.tracks.map((t) => ({
        ...t,
        clips: t.clips.map((c) =>
          clipIds.includes(c.id) ? { ...c, linkGroupId } : c
        ),
      }));

      return {
        timeline: {
          ...state.timeline,
          tracks: newTracks,
          linkGroups: newLinkGroups,
        },
        clips: newTracks.flatMap((t) => t.clips),
      };
    });
  },

  unlinkClips: (clipIds) => {
    set((state) => {
      state.pushUndo();

      const groupIdsToClean = new Set<string>();
      state.clips.forEach((c) => {
        if (clipIds.includes(c.id) && c.linkGroupId) {
          groupIdsToClean.add(c.linkGroupId);
        }
      });

      const newLinkGroups = { ...(state.timeline.linkGroups || {}) };
      groupIdsToClean.forEach((gid) => {
        delete newLinkGroups[gid];
      });

      const newTracks = state.timeline.tracks.map((t) => ({
        ...t,
        clips: t.clips.map((c) => {
          if (clipIds.includes(c.id)) {
            const { linkGroupId, ...rest } = c;
            return rest as Clip;
          }
          return c;
        }),
      }));

      return {
        timeline: {
          ...state.timeline,
          tracks: newTracks,
          linkGroups: newLinkGroups,
        },
        clips: newTracks.flatMap((t) => t.clips),
      };
    });
  },

  // Undo/Redo stack
  pushUndo: () => {
    if (window.api && typeof (window.api as any).timelinePushUndoSnapshot === 'function') {
      (window.api as any).timelinePushUndoSnapshot().catch((err: any) => console.error('Failed to push undo snapshot to main:', err));
    }
    set((state) => {
      const snapshot = JSON.parse(JSON.stringify(state.timeline));
      return {
        undoStack: [...state.undoStack, snapshot].slice(-50),
        redoStack: [],
      };
    });
  },
  pushUndoSnapshot: () => get().pushUndo(),

  undo: () => {
    if (window.api && typeof (window.api as any).timelineUndo === 'function') {
      (window.api as any).timelineUndo().catch((err: any) => console.error('Undo failed:', err));
    } else {
      set((state) => {
        if (state.undoStack.length === 0) return {};
        const currentSnapshot = JSON.parse(JSON.stringify(state.timeline));
        const previousTimeline = state.undoStack[state.undoStack.length - 1];
        const newUndoStack = state.undoStack.slice(0, -1);
        return {
          timeline: previousTimeline,
          clips: previousTimeline.tracks.flatMap((t) => t.clips),
          undoStack: newUndoStack,
          redoStack: [...state.redoStack, currentSnapshot],
        };
      });
    }
  },

  redo: () => {
    if (window.api && typeof (window.api as any).timelineRedo === 'function') {
      (window.api as any).timelineRedo().catch((err: any) => console.error('Redo failed:', err));
    } else {
      set((state) => {
        if (state.redoStack.length === 0) return {};
        const currentSnapshot = JSON.parse(JSON.stringify(state.timeline));
        const nextTimeline = state.redoStack[state.redoStack.length - 1];
        const newRedoStack = state.redoStack.slice(0, -1);
        return {
          timeline: nextTimeline,
          clips: nextTimeline.tracks.flatMap((t) => t.clips),
          undoStack: [...state.undoStack, currentSnapshot],
          redoStack: newRedoStack,
        };
      });
    }
  },

  // Ripple operations
  rippleDelete: (clipId) => {
    set((state) => {
      let mainClip: Clip | null = null;
      for (const t of state.timeline.tracks) {
        const found = t.clips.find((c) => c.id === clipId);
        if (found) {
          mainClip = found;
          break;
        }
      }
      if (!mainClip) return {};

      const linkGroupId = mainClip.linkGroupId;
      const clipsToDelete: Clip[] = [];
      if (linkGroupId) {
        state.clips.forEach((c) => {
          if (c.linkGroupId === linkGroupId) {
            clipsToDelete.push(c);
          }
        });
      } else {
        clipsToDelete.push(mainClip);
      }

      const clipIdsToDelete = new Set(clipsToDelete.map((c) => c.id));

      // Check if any track containing a deleted clip is locked
      for (const c of clipsToDelete) {
        const tr = state.timeline.tracks.find((t) => t.clips.some((tc) => tc.id === c.id));
        if (tr?.locked) {
          console.warn('Cannot ripple delete: track containing clip is locked');
          return {};
        }
      }

      state.pushUndo();

      const newTracks = state.timeline.tracks.map((track) => {
        if (track.locked) return track;
        const deletedClipOnTrack = track.clips.find((c) => clipIdsToDelete.has(c.id));
        const isSyncLocked = track.syncLocked;

        let filteredClips = track.clips.filter((c) => !clipIdsToDelete.has(c.id));

        if (deletedClipOnTrack) {
          const start = deletedClipOnTrack.startFrame;
          const duration = deletedClipOnTrack.durationFrames;
          filteredClips = filteredClips.map((c) => {
            if (c.startFrame >= start) {
              return {
                ...c,
                startFrame: Math.max(0, c.startFrame - duration),
              };
            }
            return c;
          });
        } else if (isSyncLocked) {
          const start = mainClip!.startFrame;
          const duration = mainClip!.durationFrames;
          filteredClips = filteredClips.map((c) => {
            if (c.startFrame >= start) {
              return {
                ...c,
                startFrame: Math.max(0, c.startFrame - duration),
              };
            }
            return c;
          });
        }

        return {
          ...track,
          clips: filteredClips,
        };
      });

      return {
        timeline: { ...state.timeline, tracks: newTracks },
        clips: newTracks.flatMap((t) => t.clips),
        selectedClipId: clipIdsToDelete.has(state.selectedClipId || '') ? null : state.selectedClipId,
        selectedClipIds: state.selectedClipIds.filter((id) => !clipIdsToDelete.has(id)),
      };
    });
  },

  toggleTrackSyncLocked: (trackId) =>
    set((state) => {
      state.pushUndo();
      const newTracks = state.timeline.tracks.map((t) =>
        t.id === trackId ? { ...t, syncLocked: !t.syncLocked } : t
      );
      return {
        timeline: { ...state.timeline, tracks: newTracks },
      };
    }),

  syncClipsInGroup: (clipId) =>
    set((state) => {
      let targetClip: Clip | null = null;
      for (const t of state.timeline.tracks) {
        const found = t.clips.find((c) => c.id === clipId);
        if (found) {
          targetClip = found;
          break;
        }
      }
      if (!targetClip || !targetClip.linkGroupId || !state.timeline.linkGroups) return {};

      const linkGroupId = targetClip.linkGroupId;
      const group = state.timeline.linkGroups[linkGroupId];
      if (!group) return {};

      const groupClips: Clip[] = [];
      for (const t of state.timeline.tracks) {
        for (const c of t.clips) {
          if (c.linkGroupId === linkGroupId) {
            groupClips.push(c);
          }
        }
      }

      if (groupClips.length <= 1) return {};

      let primaryClipId = '';
      let minOffset = Infinity;
      for (const cid of Object.keys(group.originalRelativeOffset)) {
        const offset = group.originalRelativeOffset[cid];
        if (offset === 0 && groupClips.some((gc) => gc.id === cid)) {
          primaryClipId = cid;
          break;
        }
        if (offset < minOffset && groupClips.some((gc) => gc.id === cid)) {
          minOffset = offset;
          primaryClipId = cid;
        }
      }

      const primaryClip = groupClips.find((gc) => gc.id === primaryClipId);
      if (!primaryClip) return {};

      state.pushUndo();

      const newTracks = state.timeline.tracks.map((t) => ({
        ...t,
        clips: t.clips.map((c) => {
          if (c.linkGroupId === linkGroupId && c.id !== primaryClipId) {
            const expectedOffsetFromPrimary =
              (group.originalRelativeOffset[c.id] || 0) -
              (group.originalRelativeOffset[primaryClipId] || 0);
            return {
              ...c,
              startFrame: primaryClip.startFrame + expectedOffsetFromPrimary,
            };
          }
          return c;
        }),
      }));

      return {
        timeline: { ...state.timeline, tracks: newTracks },
        clips: newTracks.flatMap((t) => t.clips),
      };
    }),

  closeGap: (trackId, atFrame) => {
    set((state) => {
      const track = state.timeline.tracks.find((t) => t.id === trackId);
      if (!track) return {};
      if (track.locked) {
        console.warn('Cannot close gap: track is locked');
        return {};
      }

      const sortedClips = [...track.clips].sort((a, b) => a.startFrame - b.startFrame);
      if (sortedClips.length === 0) return {};

      let gap: { start: number; end: number; size: number } | null = null;
      if (sortedClips[0].startFrame > 0 && atFrame >= 0 && atFrame < sortedClips[0].startFrame) {
        gap = { start: 0, end: sortedClips[0].startFrame, size: sortedClips[0].startFrame };
      } else {
        for (let i = 0; i < sortedClips.length - 1; i++) {
          const endA = sortedClips[i].startFrame + sortedClips[i].durationFrames;
          const startB = sortedClips[i + 1].startFrame;
          if (endA < startB && atFrame >= endA && atFrame < startB) {
            gap = { start: endA, end: startB, size: startB - endA };
            break;
          }
        }
      }

      if (!gap || gap.size <= 0) return {};

      state.pushUndo();

      const newTracks = state.timeline.tracks.map((t) => {
        if (t.locked) return t;
        const isAffected = t.id === trackId || t.syncLocked;
        if (!isAffected) return t;

        return {
          ...t,
          clips: t.clips.map((c) => {
            if (c.startFrame >= gap!.end) {
              return {
                ...c,
                startFrame: Math.max(0, c.startFrame - gap!.size),
              };
            }
            return c;
          }),
        };
      });

      return {
        timeline: { ...state.timeline, tracks: newTracks },
        clips: newTracks.flatMap((t) => t.clips),
      };
    });
  },

  copyClips: () => {
    set((state) => {
      if (state.selectedClipIds.length === 0) return {};
      const copied = state.clips
        .filter((c) => state.selectedClipIds.includes(c.id))
        .map((c) => JSON.parse(JSON.stringify(c)));
      return {
        clipboardClips: copied,
      };
    });
  },

  pasteClips: () => {
    set((state) => {
      const copied = state.clipboardClips;
      if (!copied || copied.length === 0) return {};

      state.pushUndo();

      const sorted = [...copied].sort((a, b) => a.startFrame - b.startFrame);
      const primary = sorted[0];
      const ph = state.playheadFrame;

      const newTracks = state.timeline.tracks.map((track) => {
        if (track.locked) {
          return track;
        }
        const clipsToPaste = copied
          .filter((cc) => {
            const origTrackIdx = state.timeline.tracks.findIndex((t) =>
              t.clips.some((c) => c.id === cc.id)
            );
            const currentTrackIdx = state.timeline.tracks.indexOf(track);
            return origTrackIdx === currentTrackIdx || (origTrackIdx === -1 && track.type === cc.mediaType);
          })
          .map((cc) => {
            const offset = cc.startFrame - primary.startFrame;
            const newStart = Math.max(0, ph + offset);
            const newId = `clip-${Math.random().toString(36).substring(2, 9)}`;
            
            return {
              ...cc,
              id: newId,
              startFrame: newStart,
            };
          });

        return {
          ...track,
          clips: [...track.clips, ...clipsToPaste],
        };
      });

      return {
        timeline: { ...state.timeline, tracks: newTracks },
        clips: newTracks.flatMap((t) => t.clips),
      };
    });
  },

  cutClip: (clipId) => {
    set((state) => {
      let targetClip: Clip | null = null;
      let parentTrack: Track | null = null;
      for (const t of state.timeline.tracks) {
        const found = t.clips.find((c) => c.id === clipId);
        if (found) {
          targetClip = found;
          parentTrack = t;
          break;
        }
      }
      if (!targetClip) return {};
      if (parentTrack?.locked) {
        console.warn('Cannot cut clip: track is locked');
        return {};
      }

      const inPoint = state.inPoint;
      const outPoint = state.outPoint;
      const ph = state.playheadFrame;

      const splitFrames: number[] = [];
      if (inPoint !== null && outPoint !== null) {
        if (inPoint > targetClip.startFrame && inPoint < targetClip.startFrame + targetClip.durationFrames) {
          splitFrames.push(inPoint);
        }
        if (outPoint > targetClip.startFrame && outPoint < targetClip.startFrame + targetClip.durationFrames) {
          splitFrames.push(outPoint);
        }
      } else {
        if (ph > targetClip.startFrame && ph < targetClip.startFrame + targetClip.durationFrames) {
          splitFrames.push(ph);
        }
      }

      if (splitFrames.length === 0) return {};

      state.pushUndo();

      let currentTracks = JSON.parse(JSON.stringify(state.timeline.tracks)) as Track[];
      
      splitFrames.forEach((frame) => {
        currentTracks = currentTracks.map((track) => {
          const clipToSplit = track.clips.find(
            (c) => c.id === clipId && frame > c.startFrame && frame < c.startFrame + c.durationFrames
          );
          if (!clipToSplit) return track;

          const localSplitFrame = frame - clipToSplit.startFrame;

          const splitTrack = (track: any, after: boolean) => {
            if (!track) return undefined;
            const kfs = (track.keyframes || []).filter((k: any) =>
              after ? k.frame >= localSplitFrame : k.frame < localSplitFrame
            );
            if (after) {
              kfs.forEach((k: any) => {
                k.frame -= localSplitFrame;
              });
            }
            return { keyframes: kfs };
          };

          const clip1: Clip = {
            ...clipToSplit,
            id: `clip-${Math.random().toString(36).substring(2, 9)}`,
            durationFrames: localSplitFrame,
            fadeInFrames: Math.min(clipToSplit.fadeInFrames, localSplitFrame),
            fadeOutFrames: 0,
            opacityTrack: splitTrack(clipToSplit.opacityTrack, false),
            positionTrack: splitTrack(clipToSplit.positionTrack, false),
            scaleTrack: splitTrack(clipToSplit.scaleTrack, false),
            rotationTrack: splitTrack(clipToSplit.rotationTrack, false),
            volumeTrack: splitTrack(clipToSplit.volumeTrack, false),
          };

          const clip2: Clip = {
            ...clipToSplit,
            id: `clip-${Math.random().toString(36).substring(2, 9)}`,
            startFrame: frame,
            durationFrames: clipToSplit.durationFrames - localSplitFrame,
            trimStartFrame: clipToSplit.trimStartFrame + localSplitFrame * clipToSplit.speed,
            fadeInFrames: 0,
            fadeOutFrames: Math.min(clipToSplit.fadeOutFrames, clipToSplit.durationFrames - localSplitFrame),
            opacityTrack: splitTrack(clipToSplit.opacityTrack, true),
            positionTrack: splitTrack(clipToSplit.positionTrack, true),
            scaleTrack: splitTrack(clipToSplit.scaleTrack, true),
            rotationTrack: splitTrack(clipToSplit.rotationTrack, true),
            volumeTrack: splitTrack(clipToSplit.volumeTrack, true),
          };

          const idx = track.clips.findIndex((c) => c.id === clipId);
          const updatedClips = [...track.clips];
          updatedClips.splice(idx, 1, clip1, clip2);
          
          return { ...track, clips: updatedClips };
        });
      });

      return {
        timeline: { ...state.timeline, tracks: currentTracks },
        clips: currentTracks.flatMap((t) => t.clips),
        selectedClipId: null,
        selectedClipIds: [],
      };
    });
  },

  rippleInsert: (trackId, atFrame, gapFrames) => {
    set((state) => {
      state.pushUndo();
      const newTracks = state.timeline.tracks.map((track) => {
        if (track.locked) return track;
        const isAffected = track.id === trackId || track.syncLocked;
        if (!isAffected) return track;

        const updatedClips = track.clips.map((c) => {
          if (c.startFrame >= atFrame) {
            return {
              ...c,
              startFrame: c.startFrame + gapFrames,
            };
          }
          return c;
        });

        return {
          ...track,
          clips: updatedClips,
        };
      });

      return {
        timeline: { ...state.timeline, tracks: newTracks },
        clips: newTracks.flatMap((t) => t.clips),
      };
    });
  },

  // Selection
  selectAll: () => {
    set((state) => {
      const allClipIds = state.clips.map((c) => c.id);
      return {
        selectedClipIds: allClipIds,
        selectedClipId: allClipIds[0] || null,
      };
    });
  },

  clearSelection: () => {
    set({
      selectedClipId: null,
      selectedClipIds: [],
    });
  },

  deleteSelected: () => {
    set((state) => {
      if (state.selectedClipIds.length === 0) return {};
      state.pushUndo();
      const newTracks = state.timeline.tracks.map((track) => {
        if (track.locked) return track;
        return {
          ...track,
          clips: track.clips.filter((clip) => !state.selectedClipIds.includes(clip.id)),
        };
      });
      return {
        timeline: { ...state.timeline, tracks: newTracks },
        clips: newTracks.flatMap((t) => t.clips),
        selectedClipId: null,
        selectedClipIds: [],
      };
    });
  },

  rippleDeleteSelected: () => {
    set((state) => {
      if (state.selectedClipIds.length === 0) return {};
      state.pushUndo();

      const selectedClips = state.clips
        .filter((c) => state.selectedClipIds.includes(c.id))
        .sort((a, b) => b.startFrame - a.startFrame);

      let currentTracks = JSON.parse(JSON.stringify(state.timeline.tracks)) as Track[];

      for (const clipToDelete of selectedClips) {
        const clipId = clipToDelete.id;
        const start = clipToDelete.startFrame;
        const duration = clipToDelete.durationFrames;
        
        let sourceTrackId = '';
        for (const t of currentTracks) {
          if (t.clips.some((c) => c.id === clipId)) {
            sourceTrackId = t.id;
            break;
          }
        }
        
        currentTracks = currentTracks.map((track) => {
          if (track.locked) return track;
          const isAffected = track.id === sourceTrackId || track.syncLocked;
          let filteredClips = track.clips.filter((c) => c.id !== clipId);
          if (isAffected) {
            filteredClips = filteredClips.map((c) => {
              if (c.startFrame >= start) {
                return {
                  ...c,
                  startFrame: Math.max(0, c.startFrame - duration),
                };
              }
              return c;
            });
          }
          return {
            ...track,
            clips: filteredClips,
          };
        });
      }

      return {
        timeline: { ...state.timeline, tracks: currentTracks },
        clips: currentTracks.flatMap((t) => t.clips),
        selectedClipId: null,
        selectedClipIds: [],
      };
    });
  },

  // Keyboard shortcut actions
  trimToPlayhead: (side) => {
    set((state) => {
      if (state.selectedClipIds.length === 0) return {};
      state.pushUndo();

      const ph = state.playheadFrame;
      const newTracks = state.timeline.tracks.map((track) => {
        if (track.locked) return track;
        return {
          ...track,
          clips: track.clips.map((clip) => {
            if (!state.selectedClipIds.includes(clip.id)) return clip;

            const clipEnd = clip.startFrame + clip.durationFrames;
            if (ph > clip.startFrame && ph < clipEnd) {
              if (side === 'start') {
                const diff = ph - clip.startFrame;
                const proposedDuration = clip.durationFrames - diff;
                const proposedTrimStart = clip.trimStartFrame + diff * clip.speed;

                if (hasOverlap(track, ph, proposedDuration, clip.id)) {
                return clip;
              }

              return {
                ...clip,
                startFrame: ph,
                durationFrames: proposedDuration,
                trimStartFrame: proposedTrimStart,
              };
            } else {
              const proposedDuration = ph - clip.startFrame;

              if (hasOverlap(track, clip.startFrame, proposedDuration, clip.id)) {
                return clip;
              }

              return {
                ...clip,
                durationFrames: proposedDuration,
              };
            }
          }
          return clip;
        }),
      };
    });

    return {
      timeline: { ...state.timeline, tracks: newTracks },
      clips: newTracks.flatMap((t) => t.clips),
    };
  });
},

  setInPoint: (frame) => set({ inPoint: frame }),
  setOutPoint: (frame) => set({ outPoint: frame }),
  stepPlayhead: (delta) =>
    set((state) => {
      const nextFrame = Math.max(0, Math.min(state.totalFrames, state.playheadFrame + delta));
      return {
        playheadFrame: nextFrame,
        currentFrame: nextFrame,
      };
    }),

  generateWaveformForClip: async (clipId, filePath) => {
    const state = get();
    if (state.waveformCache[clipId] || state.loadingWaveforms[clipId]) {
      return;
    }

    set((state) => ({
      loadingWaveforms: { ...state.loadingWaveforms, [clipId]: true },
    }));

    try {
      if (window.api && typeof window.api.generateWaveform === 'function') {
        const samples = await window.api.generateWaveform(filePath);
        set((state) => ({
          waveformCache: { ...state.waveformCache, [clipId]: samples },
        }));
      } else {
        console.warn('generateWaveform API not available');
      }
    } catch (err) {
      console.error('Failed to generate waveform for clip:', clipId, err);
    } finally {
      set((state) => ({
        loadingWaveforms: { ...state.loadingWaveforms, [clipId]: false },
      }));
    }
  },

  generateThumbnailsForClip: async (clipId, filePath, frameNumbers) => {
    const state = get();
    const currentCache = state.thumbnailCache[clipId] || {};
    const currentLoading = state.loadingThumbnails[clipId] || {};

    const framesToLoad = frameNumbers.filter(
      (frame) => !currentCache[frame] && !currentLoading[frame]
    );

    if (framesToLoad.length === 0) {
      return;
    }

    set((state) => {
      const clipLoading = { ...(state.loadingThumbnails[clipId] || {}) };
      framesToLoad.forEach((f) => {
        clipLoading[f] = true;
      });
      return {
        loadingThumbnails: { ...state.loadingThumbnails, [clipId]: clipLoading },
      };
    });

    try {
      if (window.api && typeof window.api.generateThumbnails === 'function') {
        const base64s = await window.api.generateThumbnails(filePath, framesToLoad);
        
        const decodedMap: Record<number, ImageBitmap> = {};
        for (let i = 0; i < framesToLoad.length; i++) {
          const frameNum = framesToLoad[i];
          const base64 = base64s[i];
          if (base64) {
            try {
              const res = await fetch(base64);
              const blob = await res.blob();
              const bitmap = await createImageBitmap(blob);
              decodedMap[frameNum] = bitmap;
            } catch (decodeErr) {
              console.error('Failed to decode thumbnail for frame:', frameNum, decodeErr);
            }
          }
        }

        set((state) => {
          const clipCache = { ...(state.thumbnailCache[clipId] || {}), ...decodedMap };
          const clipLoading = { ...(state.loadingThumbnails[clipId] || {}) };
          framesToLoad.forEach((f) => {
            delete clipLoading[f];
          });
          return {
            thumbnailCache: { ...state.thumbnailCache, [clipId]: clipCache },
            loadingThumbnails: { ...state.loadingThumbnails, [clipId]: clipLoading },
          };
        });
      } else {
        console.warn('generateThumbnails API not available');
      }
    } catch (err) {
      console.error('Failed to generate thumbnails for clip:', clipId, err);
      set((state) => {
        const clipLoading = { ...(state.loadingThumbnails[clipId] || {}) };
        framesToLoad.forEach((f) => {
          delete clipLoading[f];
        });
        return {
          loadingThumbnails: { ...state.loadingThumbnails, [clipId]: clipLoading },
        };
      });
    }
  },

  // Project load — replaces entire timeline and resets editing state
  setTimeline: (timeline, preserveState = false) =>
    set((state) => {
      const clips = timeline.tracks.flatMap((t) => t.clips);
      if (preserveState) {
        return {
          timeline,
          clips,
          fps: timeline.fps,
        };
      }
      return {
        timeline,
        clips,
        fps: timeline.fps,
        selectedClipId: null,
        selectedClipIds: [],
        undoStack: [],
        redoStack: [],
        playheadFrame: 0,
        currentFrame: 0,
        isPlaying: false,
      };
    }),
  updateTimelineFps: (fps) =>
    set((state) => {
      const updatedTimeline = { ...state.timeline, fps };
      return {
        timeline: updatedTimeline,
        fps,
      };
    }),
  };
});

