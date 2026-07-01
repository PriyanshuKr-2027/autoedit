# IMPL-08: Transition Clone

Clones a transition style across adjacent cuts on the timeline to allow users to quickly apply a transition (e.g. cross-fade, wipe) to multiple cuts.

## Technical Design

### 1. IPC & Backend Service API

We will add a new method to `timelineExecutor.service.ts` to clone a transition:

```typescript
export function cloneTransitionToAllCuts(
  transitionType: string,
  durationFrames: number,
  easing?: string
): void {
  // 1. Get all video tracks
  const videoTracks = _timeline.tracks.filter(t => t.type === 'video');
  
  // 2. Loop through tracks and find adjacent clips
  for (const track of videoTracks) {
    const sortedClips = [...track.clips].sort((a, b) => a.startFrame - b.startFrame);
    for (let i = 0; i < sortedClips.length - 1; i++) {
      const clipA = sortedClips[i];
      const clipB = sortedClips[i + 1];
      
      // Determine if they are adjacent (touching)
      const gap = clipB.startFrame - (clipA.startFrame + clipA.durationFrames);
      if (Math.abs(gap) <= 2) { // 2-frame tolerance
        // Create/update transition between clipA and clipB
        const transitionId = `trans-${clipA.id}-${clipB.id}`;
        
        // Push transition to our transitions database/list
        upsertTransition({
          id: transitionId,
          betweenClipA: clipA.id,
          betweenClipB: clipB.id,
          type: transitionType,
          durationFrames,
          easing
        });
      }
    }
  }
  
  broadcast();
}
```

### 2. Frontend Store Actions

Add `cloneTransitionToAll` action to `transitionStore.ts`:

```typescript
cloneTransitionToAll: async (type: string, durationFrames: number, easing?: string) => {
  if (window.api) {
    await window.api.cloneTransitionToAll({ type, durationFrames, easing });
  } else {
    // Fallback local logic for web-only testing
  }
}
```

### 3. User Interface

We will add a "Apply to all adjacent cuts" checkbox/button in the `TransitionPicker` modal:

- A button labeled **"Apply Transition to All Cuts"** next to the active transition preview.
- Clicking it triggers `cloneTransitionToAll` with the current transition settings, showing a success toast once completed.
