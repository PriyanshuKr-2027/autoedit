# ClipAI — Real-Time MCP → Timeline Sync

> MCP tools run in the Electron MAIN process.
> The timeline UI lives in the RENDERER process (React/Zustand).
> These are separate V8 contexts — they cannot share memory directly.
> This file wires the bridge so every MCP tool call instantly updates the UI.

---

## The Architecture (How It Must Work)

```
┌─────────────────────────────────────────────────────────────────┐
│  RENDERER PROCESS (React)                                       │
│                                                                 │
│  timelineStore (Zustand)  ←──── IPC event: 'timeline:updated'  │
│         ↓                                                       │
│  TimelineCanvas re-renders                                      │
│  PreviewPanel updates                                           │
│  InspectorPanel updates                                         │
└─────────────────────────────────────────────────────────────────┘
                              ↑
                         IPC bridge
                              ↑
┌─────────────────────────────────────────────────────────────────┐
│  MAIN PROCESS (Node.js)                                         │
│                                                                 │
│  timelineExecutor.service.ts  ← single source of truth         │
│         ↑                                                       │
│  MCP tool calls (add_clip, move_clip, etc.)                     │
│  IPC calls from renderer (user drags a clip)                    │
└─────────────────────────────────────────────────────────────────┘
```

**One source of truth: `timelineExecutor` in the main process.**
Both MCP tools AND user UI actions write to it.
After every write, it broadcasts the new state to the renderer.
The renderer's Zustand store is a read replica — it only displays what the main process says.

---

## Phase 1 — timelineExecutor as Single Source of Truth

### Agent Prompt

```
Rewrite timelineExecutor.service.ts to be the single source of truth
for the timeline. Every mutation broadcasts to the renderer immediately.

src/main/services/timelineExecutor.service.ts:

import { BrowserWindow } from 'electron'
import { v4 as uuid } from 'uuid'
import type { Timeline, Track, Clip, Transition } from '../../shared/types/timeline'

// ── State ──────────────────────────────────────────────────────────────────

let _timeline: Timeline = {
  id: uuid(),
  width: 1920,
  height: 1080,
  fps: 30,
  tracks: [],
}

let _transitions: Transition[] = []
let _mainWindow: BrowserWindow | null = null

// ── Setup ──────────────────────────────────────────────────────────────────

export function setMainWindow(win: BrowserWindow) {
  _mainWindow = win
}

// ── Broadcast ─────────────────────────────────────────────────────────────
// Called after EVERY mutation. Sends full state to renderer.

function broadcast() {
  if (!_mainWindow || _mainWindow.isDestroyed()) return
  _mainWindow.webContents.send('timeline:updated', {
    timeline: _timeline,
    transitions: _transitions,
  })
}

// ── Read ───────────────────────────────────────────────────────────────────

export function getTimeline(): Timeline {
  return _timeline
}

export function getTransitions(): Transition[] {
  return _transitions
}

export function getMediaManifest() {
  // Returns from projectStore — import that service here
  return {} // stub: wire to projectStore.getManifest()
}

// ── Timeline mutations ─────────────────────────────────────────────────────

export function setTimeline(t: Timeline) {
  _timeline = t
  broadcast()
}

export function addTrack(type: 'video' | 'audio', name?: string): Track {
  const track: Track = {
    id: uuid(),
    name: name ?? (type === 'video' ? `Video ${_timeline.tracks.filter(t => t.type === 'video').length + 1}` : `Audio ${_timeline.tracks.filter(t => t.type === 'audio').length + 1}`),
    type,
    clips: [],
    muted: false,
    hidden: false,
    solo: false,
    locked: false,
    syncLocked: false,
    collapsed: false,
    trackOpacity: 1,
    blendMode: 'normal',
    color: type === 'video' ? '#6366f1' : '#10b981',
  }
  _timeline = { ..._timeline, tracks: [..._timeline.tracks, track] }
  broadcast()
  return track
}

export function removeTrack(trackId: string) {
  _timeline = { ..._timeline, tracks: _timeline.tracks.filter(t => t.id !== trackId) }
  broadcast()
}

export function addClip(trackId: string, clipData: Partial<Clip>): Clip {
  const clip: Clip = {
    id: uuid(),
    mediaRef: '',
    mediaType: 'video',
    startFrame: 0,
    durationFrames: 150,
    trimStartFrame: 0,
    speed: 1,
    opacity: 1,
    volume: 1,
    fadeInFrames: 0,
    fadeOutFrames: 0,
    transform: { centerX: 0.5, centerY: 0.5, width: 1, height: 1, rotation: 0 },
    crop: { x: 0, y: 0, width: 1, height: 1 },
    ...clipData,
  }

  _timeline = {
    ..._timeline,
    tracks: _timeline.tracks.map(t =>
      t.id === trackId
        ? { ...t, clips: [...t.clips, clip].sort((a, b) => a.startFrame - b.startFrame) }
        : t
    ),
  }
  broadcast()
  return clip
}

export function removeClip(clipId: string) {
  _timeline = {
    ..._timeline,
    tracks: _timeline.tracks.map(t => ({
      ...t,
      clips: t.clips.filter(c => c.id !== clipId),
    })),
  }
  broadcast()
}

export function moveClip(clipId: string, newStartFrame: number, newTrackId?: string) {
  let movedClip: Clip | null = null

  // Remove from current track
  _timeline = {
    ..._timeline,
    tracks: _timeline.tracks.map(t => {
      const clip = t.clips.find(c => c.id === clipId)
      if (clip) {
        movedClip = { ...clip, startFrame: newStartFrame }
        return { ...t, clips: t.clips.filter(c => c.id !== clipId) }
      }
      return t
    }),
  }

  if (!movedClip) return

  // Add to target track (same track if newTrackId not specified)
  const targetTrackId = newTrackId ?? findTrackByClipId(clipId)?.id
  _timeline = {
    ..._timeline,
    tracks: _timeline.tracks.map(t =>
      t.id === targetTrackId
        ? { ...t, clips: [...t.clips, movedClip!].sort((a, b) => a.startFrame - b.startFrame) }
        : t
    ),
  }
  broadcast()
}

export function trimClip(clipId: string, edge: 'start' | 'end', newFrame: number) {
  _timeline = {
    ..._timeline,
    tracks: _timeline.tracks.map(t => ({
      ...t,
      clips: t.clips.map(c => {
        if (c.id !== clipId) return c
        if (edge === 'start') {
          const delta = newFrame - c.startFrame
          return {
            ...c,
            startFrame: newFrame,
            trimStartFrame: c.trimStartFrame + delta,
            durationFrames: c.durationFrames - delta,
          }
        } else {
          return { ...c, durationFrames: newFrame - c.startFrame }
        }
      }),
    })),
  }
  broadcast()
}

export function splitClip(clipId: string, atFrame: number): [Clip, Clip] | null {
  let left: Clip | null = null
  let right: Clip | null = null

  _timeline = {
    ..._timeline,
    tracks: _timeline.tracks.map(t => {
      const clip = t.clips.find(c => c.id === clipId)
      if (!clip) return t

      left = {
        ...clip,
        id: uuid(),
        durationFrames: atFrame - clip.startFrame,
      }
      right = {
        ...clip,
        id: uuid(),
        startFrame: atFrame,
        trimStartFrame: clip.trimStartFrame + (atFrame - clip.startFrame),
        durationFrames: clip.durationFrames - (atFrame - clip.startFrame),
      }

      return {
        ...t,
        clips: t.clips
          .filter(c => c.id !== clipId)
          .concat([left!, right!])
          .sort((a, b) => a.startFrame - b.startFrame),
      }
    }),
  }

  broadcast()
  return left && right ? [left, right] : null
}

export function rippleDelete(clipId: string) {
  let deletedClip: Clip | null = null
  let trackId: string | null = null

  // Find and remove the clip
  _timeline = {
    ..._timeline,
    tracks: _timeline.tracks.map(t => {
      const clip = t.clips.find(c => c.id === clipId)
      if (clip) {
        deletedClip = clip
        trackId = t.id
        return { ...t, clips: t.clips.filter(c => c.id !== clipId) }
      }
      return t
    }),
  }

  if (!deletedClip || !trackId) return

  // Shift all clips after the deleted clip left
  const gapSize = deletedClip.durationFrames
  const gapStart = deletedClip.startFrame

  _timeline = {
    ..._timeline,
    tracks: _timeline.tracks.map(t => {
      if (t.id !== trackId && !t.syncLocked) return t
      return {
        ...t,
        clips: t.clips.map(c =>
          c.startFrame >= gapStart
            ? { ...c, startFrame: c.startFrame - gapSize }
            : c
        ),
      }
    }),
  }

  broadcast()
}

export function setClipProperty(clipId: string, property: string, value: unknown) {
  _timeline = {
    ..._timeline,
    tracks: _timeline.tracks.map(t => ({
      ...t,
      clips: t.clips.map(c => {
        if (c.id !== clipId) return c
        // Handle dot notation: 'transform.centerX', 'textStyle.fontFamily', etc.
        if (property.includes('.')) {
          const [parent, child] = property.split('.')
          return { ...c, [parent]: { ...(c as any)[parent], [child]: value } }
        }
        return { ...c, [property]: value }
      }),
    })),
  }
  broadcast()
}

export function setTrackProperty(trackId: string, property: string, value: unknown) {
  _timeline = {
    ..._timeline,
    tracks: _timeline.tracks.map(t =>
      t.id === trackId ? { ...t, [property]: value } : t
    ),
  }
  broadcast()
}

export function addTransition(t: Transition) {
  _transitions = [..._transitions.filter(x => !(x.betweenClipA === t.betweenClipA && x.betweenClipB === t.betweenClipB)), t]
  broadcast()
}

export function removeTransition(transitionId: string) {
  _transitions = _transitions.filter(t => t.id !== transitionId)
  broadcast()
}

// ── Helpers ────────────────────────────────────────────────────────────────

function findTrackByClipId(clipId: string): Track | undefined {
  return _timeline.tracks.find(t => t.clips.some(c => c.id === clipId))
}

export function findClipById(clipId: string): { clip: Clip; track: Track } | null {
  for (const track of _timeline.tracks) {
    const clip = track.clips.find(c => c.id === clipId)
    if (clip) return { clip, track }
  }
  return null
}
```

---

## Phase 2 — IPC Handlers Wire to timelineExecutor

### Agent Prompt

```
Update src/main/ipc/timeline.ipc.ts to route ALL timeline operations
through timelineExecutor. Every handler calls the executor, which
broadcasts to the renderer automatically after each mutation.

import { ipcMain } from 'electron'
import * as executor from '../services/timelineExecutor.service'

export function registerTimelineHandlers() {

  ipcMain.handle('timeline:get', () => ({
    timeline: executor.getTimeline(),
    transitions: executor.getTransitions(),
  }))

  ipcMain.handle('timeline:addTrack', (_e, { type, name }) =>
    executor.addTrack(type, name)
  )

  ipcMain.handle('timeline:removeTrack', (_e, { trackId }) =>
    executor.removeTrack(trackId)
  )

  ipcMain.handle('timeline:addClip', (_e, { trackId, clip }) =>
    executor.addClip(trackId, clip)
  )

  ipcMain.handle('timeline:removeClip', (_e, { clipId }) =>
    executor.removeClip(clipId)
  )

  ipcMain.handle('timeline:moveClip', (_e, { clipId, newStartFrame, newTrackId }) =>
    executor.moveClip(clipId, newStartFrame, newTrackId)
  )

  ipcMain.handle('timeline:trimClip', (_e, { clipId, edge, newFrame }) =>
    executor.trimClip(clipId, edge, newFrame)
  )

  ipcMain.handle('timeline:splitClip', (_e, { clipId, atFrame }) =>
    executor.splitClip(clipId, atFrame)
  )

  ipcMain.handle('timeline:rippleDelete', (_e, { clipId }) =>
    executor.rippleDelete(clipId)
  )

  ipcMain.handle('timeline:setClipProperty', (_e, { clipId, property, value }) =>
    executor.setClipProperty(clipId, property, value)
  )

  ipcMain.handle('timeline:setTrackProperty', (_e, { trackId, property, value }) =>
    executor.setTrackProperty(trackId, property, value)
  )

  ipcMain.handle('timeline:addTransition', (_e, transition) =>
    executor.addTransition(transition)
  )

  ipcMain.handle('timeline:removeTransition', (_e, { transitionId }) =>
    executor.removeTransition(transitionId)
  )

  // Full state sync — called on renderer startup to get current state
  ipcMain.handle('timeline:sync', () => ({
    timeline: executor.getTimeline(),
    transitions: executor.getTransitions(),
  }))

  // Renderer pushes its local edit to main (user dragged a clip in UI)
  // Main updates executor, broadcast goes back to renderer (confirms the change)
  ipcMain.handle('timeline:pushUpdate', (_e, { timeline, transitions }) => {
    executor.setTimeline(timeline)
    // transitions handled separately if needed
  })
}
```

---

## Phase 3 — Renderer Subscribes to timeline:updated

### Agent Prompt

```
Update the renderer so timelineStore always stays in sync with
the main process. Add a sync hook that runs on app startup and
subscribes to all future timeline:updated events.

src/renderer/hooks/useTimelineSync.ts:

import { useEffect } from 'react'
import { useTimelineStore } from '../store/timelineStore'
import { useTransitionStore } from '../store/transitionStore'

export function useTimelineSync() {
  const setTimeline = useTimelineStore(s => s.setTimeline)
  const setTransitions = useTransitionStore(s => s.setTransitions)

  useEffect(() => {
    // 1. Fetch current state from main on mount
    window.api.timelineSync().then(({ timeline, transitions }) => {
      setTimeline(timeline)
      setTransitions(transitions ?? [])
    })

    // 2. Subscribe to all future updates pushed by main process
    //    (triggered by MCP tool calls OR other IPC handlers)
    const unsub = window.api.onTimelineUpdated(({ timeline, transitions }) => {
      setTimeline(timeline)
      setTransitions(transitions ?? [])
    })

    return () => unsub?.()
  }, [])
}

Mount this hook at the ROOT of the app — in App.tsx or EditorShell.tsx:

export function EditorShell() {
  useTimelineSync()   // ← add this ONE line at the top
  // ... rest of component
}

src/renderer/store/timelineStore.ts — add setTimeline action:
  setTimeline: (t: Timeline) => set({ timeline: t }),

src/renderer/store/transitionStore.ts — add setTransitions action:
  setTransitions: (t: Transition[]) => set({ transitions: t }),

src/main/preload.ts — expose the sync API:
  timelineSync: () => ipcRenderer.invoke('timeline:sync'),
  onTimelineUpdated: (cb) => {
    const handler = (_e: any, data: any) => cb(data)
    ipcRenderer.on('timeline:updated', handler)
    // Return unsubscribe function
    return () => ipcRenderer.removeListener('timeline:updated', handler)
  },
  timelinePushUpdate: (timeline, transitions) =>
    ipcRenderer.invoke('timeline:pushUpdate', { timeline, transitions }),
```

---

## Phase 4 — UI Edits Push to Main (Bidirectional Sync)

### Agent Prompt

```
When the USER edits the timeline via drag/drop/cut/trim in the UI,
that change must also update the main process executor so MCP tools
see the latest state.

In timelineStore.ts, wrap EVERY mutation action to also push to main:

// Helper used by every mutation
function pushToMain(get: () => TimelineState) {
  const { timeline } = get()
  window.api.timelinePushUpdate(timeline, [])
    .catch(err => console.error('Timeline sync failed:', err))
}

// Example — moveClip action in timelineStore:
moveClip: (clipId, newStartFrame, newTrackId) => {
  set(state => {
    // ... existing move logic modifying state.timeline ...
  })
  pushToMain(get)   // ← add this after every set()
},

// Apply pushToMain after EVERY store mutation:
// addClip, removeClip, moveClip, trimClip, splitClip, rippleDelete,
// setClipProperty, setTrackProperty, addTrack, removeTrack,
// addTransition, removeTransition

IMPORTANT: To prevent echo loops:
The renderer pushes to main → main calls setTimeline() → main broadcasts back
→ renderer receives timeline:updated → setTimeline called again.

Prevent the double-update by adding a flag:

let _suppressBroadcast = false

// In timelineExecutor.setTimeline():
export function setTimeline(t: Timeline, opts?: { silent?: boolean }) {
  _timeline = t
  if (!opts?.silent) broadcast()
}

// In the IPC handler timeline:pushUpdate:
ipcMain.handle('timeline:pushUpdate', (_e, { timeline }) => {
  executor.setTimeline(timeline, { silent: true })  // ← don't broadcast back
  // The renderer already has this state — no need to echo it back
})
```

---

## Phase 5 — MCP Tools Use the Same Executor

### Agent Prompt

```
Confirm that all MCP tool handlers in mcpServer.service.ts
call timelineExecutor directly (not IPC, not a separate state).

Since the MCP server runs in the SAME main process as timelineExecutor,
they can share the module directly — no IPC hop needed:

// In mcpServer.service.ts:
import * as executor from './timelineExecutor.service'

server.tool('add_clip', { ... }, async ({ trackId, ...clipData }) => {
  const clip = executor.addClip(trackId, clipData)
  // executor.addClip() already calls broadcast() internally
  // The renderer updates within ~16ms (one frame)
  return { content: [{ type: 'text', text: JSON.stringify(clip) }] }
})

server.tool('move_clip', { ... }, async ({ clipId, newStartFrame, newTrackId }) => {
  executor.moveClip(clipId, newStartFrame, newTrackId)
  return { content: [{ type: 'text', text: 'OK' }] }
})

server.tool('split_clip', { ... }, async ({ clipId, atFrame }) => {
  const result = executor.splitClip(clipId, atFrame)
  return { content: [{ type: 'text', text: JSON.stringify(result) }] }
})

// Same for: removeClip, trimClip, rippleDelete, setClipProperty,
// addTransition, addTrack, setTrackProperty, etc.

No IPC. No HTTP. Direct module call → executor mutates → broadcasts to renderer.
This is why the main process executor pattern is essential.
```

---

## What the Real-Time Flow Looks Like After These Fixes

```
Antigravity calls MCP tool: add_clip
       ↓  (HTTP POST to port 19790)
MCP server receives request
       ↓  (direct module call — no IPC)
timelineExecutor.addClip(trackId, clipData)
       ↓  (mutates _timeline in memory)
executor.broadcast()
       ↓  (mainWindow.webContents.send('timeline:updated', newTimeline))
Renderer receives IPC event  ← ~1-5ms after MCP call
       ↓  (onTimelineUpdated handler fires)
useTimelineStore.setTimeline(newTimeline)
       ↓  (Zustand notifies subscribers)
TimelineCanvas re-renders   ← user sees the clip appear
PreviewPanel updates
InspectorPanel updates

Total latency from MCP call to visible UI update: ~5-20ms
```

---

## Verify It's Working

Add this temporary debug tool to the MCP server:

```ts
server.tool(
  'ping_timeline',
  'Test tool — adds a 2-second test clip to the first video track and removes it after 3 seconds. Verifies real-time sync is working.',
  {},
  async () => {
    const timeline = executor.getTimeline()
    const videoTrack = timeline.tracks.find(t => t.type === 'video')
      ?? executor.addTrack('video', 'Test Track')

    // Add test clip
    const clip = executor.addClip(videoTrack.id, {
      startFrame: 0,
      durationFrames: 60,
      mediaType: 'text',
      textContent: '⚡ MCP Connected & Working',
      textStyle: {
        fontFamily: 'Montserrat',
        fontSize: 48,
        color: '#00FFE0',
        fontWeight: 900,
        alignment: 'center',
        bold: true,
        italic: false,
      },
    })

    // Remove it after 3 seconds
    setTimeout(() => executor.removeClip(clip.id), 3000)

    return {
      content: [{
        type: 'text',
        text: 'Test clip added. You should see "⚡ MCP Connected & Working" appear on your timeline for 3 seconds.'
      }]
    }
  }
)
```

Call `ping_timeline` from Antigravity. If real-time sync is working you'll see the text clip appear on the ClipAI timeline immediately, then disappear after 3 seconds — without any manual refresh or reload.
