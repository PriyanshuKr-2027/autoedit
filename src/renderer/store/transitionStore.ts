import { create } from 'zustand';
import { Transition, XfadeTransition } from '../../shared/types/transition';
import { useTimelineStore } from './timelineStore';

export interface TransitionState {
  transitions: Transition[];
  addTransition: (t: Transition) => void;
  removeTransition: (id: string) => void;
  updateTransition: (id: string, patch: Partial<Transition>) => void;
  getTransitionBetween: (clipAId: string, clipBId: string) => Transition | undefined;
}

function shiftClipStartFrame(clipId: string, delta: number) {
  const state = useTimelineStore.getState();
  const newTracks = state.timeline.tracks.map((track) => {
    const hasClip = track.clips.some((c) => c.id === clipId);
    if (!hasClip) return track;
    return {
      ...track,
      clips: track.clips.map((c) => {
        if (c.id === clipId) {
          return { ...c, startFrame: c.startFrame + delta };
        }
        return c;
      })
    };
  });

  useTimelineStore.setState({
    timeline: { ...state.timeline, tracks: newTracks },
    clips: newTracks.flatMap((t) => t.clips),
  });

  if (window.api && typeof window.api.syncTimeline === 'function') {
    window.api.syncTimeline({ ...state.timeline, tracks: newTracks });
  }
}

export const useTransitionStore = create<TransitionState>((set, get) => ({
  transitions: [],

  addTransition: (t) => {
    set((state) => {
      // Shift clipB left by durationFrames
      shiftClipStartFrame(t.betweenClipB, -t.durationFrames);
      return { transitions: [...state.transitions, t] };
    });
  },

  removeTransition: (id) => {
    set((state) => {
      const transition = state.transitions.find((t) => t.id === id);
      if (transition) {
        // Shift clipB right by durationFrames to restore adjacency
        shiftClipStartFrame(transition.betweenClipB, transition.durationFrames);
      }
      return { transitions: state.transitions.filter((t) => t.id !== id) };
    });
  },

  updateTransition: (id, patch) => {
    set((state) => {
      const transitions = state.transitions.map((t) => {
        if (t.id === id) {
          const updated = { ...t, ...patch };
          if (patch.durationFrames !== undefined && patch.durationFrames !== t.durationFrames) {
            const delta = t.durationFrames - patch.durationFrames;
            shiftClipStartFrame(t.betweenClipB, delta);
          }
          return updated;
        }
        return t;
      });
      return { transitions };
    });
  },

  getTransitionBetween: (clipAId, clipBId) => {
    return get().transitions.find(
      (t) => t.betweenClipA === clipAId && t.betweenClipB === clipBId
    );
  },
}));

// Expose state globally to avoid circular dependencies
if (typeof window !== 'undefined') {
  useTransitionStore.subscribe((state) => {
    (window as any).__transitionStoreState = state;
  });
  (window as any).__transitionStoreState = useTransitionStore.getState();
}
