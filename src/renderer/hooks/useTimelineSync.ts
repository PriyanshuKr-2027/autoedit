import { useEffect } from 'react';
import { useTimelineStore, setSuppressPush } from '../store/timelineStore';
import { useTransitionStore } from '../store/transitionStore';

export function useTimelineSync() {
  const setTimeline = useTimelineStore((s) => s.setTimeline);
  const setTransitions = useTransitionStore((s) => s.setTransitions);

  useEffect(() => {
    // 1. Fetch current state from main on mount
    if (window.api && typeof window.api.timelineSync === 'function') {
      window.api.timelineSync().then(({ timeline, transitions }) => {
        setSuppressPush(true);
        // Use preserveState = true so startup sync does not reset editing/UI state
        setTimeline(timeline, true);
        setTransitions(transitions ?? []);
        setSuppressPush(false);
      }).catch((err) => {
        setSuppressPush(false);
        console.error('Failed to sync timeline on mount:', err);
      });
    }

    // 2. Subscribe to all future updates pushed by main process
    if (window.api && typeof window.api.onTimelineUpdated === 'function') {
      const unsub = window.api.onTimelineUpdated(({ timeline, transitions }) => {
        setSuppressPush(true);
        // Use preserveState = true to preserve playhead/selection during active session updates
        setTimeline(timeline, true);
        setTransitions(transitions ?? []);
        setSuppressPush(false);
      });

      return () => unsub?.();
    }

    return undefined;
  }, [setTimeline, setTransitions]);
}
