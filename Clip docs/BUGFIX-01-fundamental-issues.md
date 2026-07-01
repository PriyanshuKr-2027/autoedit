# ClipAI — Bug Fix Plan: 4 Fundamental Issues

> These are real bugs found after implementing IMPL-01 through IMPL-07.
> Each section has a root cause diagnosis, then an exact fix prompt for agents.
> Fix one at a time, verify each before moving to the next.

---

## Bug 1 — Video Import Not Going to Timeline

### Root Cause Diagnosis

This is almost always one of three things:
1. **Media Panel import fires `window.api.importMedia` but the result only goes to `mediaStore`, not to the timeline.** There is no "drag from media panel to timeline" bridge wired up.
2. **Drag-and-drop from the OS file system onto the timeline canvas is not listening for `dragover`/`drop` events on the canvas element.**
3. **Double-click on a media asset in LibraryTab calls import but has no handler to place the clip at the current playhead.**

The most common mistake: agents implement the media library (asset list) and the timeline separately, but never wire the bridge between them — the "add this asset to timeline" action.

### Fix Prompt

```
Fix the video import-to-timeline flow in ClipAI. There are two broken surfaces:
(A) drag from OS file system onto the timeline canvas
(B) double-click an asset in the Media Library to place it at the playhead

─── FIX A: OS Drag-and-Drop onto Timeline Canvas ───────────────────────────

In TimelineCanvas.tsx (or TimelinePanel.tsx), add these event handlers to the
canvas container <div>:

onDragOver={(e) => {
  e.preventDefault()
  e.dataTransfer.dropEffect = 'copy'
  setDragOverTimeline(true)  // show a blue highlight on the canvas
}}

onDragLeave={() => setDragOverTimeline(false)}

onDrop={async (e) => {
  e.preventDefault()
  setDragOverTimeline(false)
  
  const files = Array.from(e.dataTransfer.files).filter(f =>
    f.type.startsWith('video/') || f.type.startsWith('audio/') || f.type.startsWith('image/')
  )
  if (!files.length) return
  
  // Get file paths (Electron gives real paths on drop)
  const filePaths = files.map(f => f.path).filter(Boolean)
  if (!filePaths.length) {
    // Fallback: use webkitGetAsEntry for path
    console.warn('No file paths available from drop')
    return
  }
  
  // Import and place at drop position
  const dropFrame = Math.round(
    (e.clientX - canvasRef.current.getBoundingClientRect().left) / pixelsPerFrame + scrollX
  )
  
  for (const filePath of filePaths) {
    const result = await window.api.projectImportMedia([filePath])
    if (!result?.[0]) continue
    const asset = result[0]
    
    // Find or create a track
    const timeline = useTimelineStore.getState().timeline
    const targetTrack = timeline.tracks.find(t =>
      t.type === (asset.mediaType === 'audio' ? 'audio' : 'video') && !t.hidden
    )
    const trackId = targetTrack?.id ?? (
      await window.api.addTrack(asset.mediaType === 'audio' ? 'audio' : 'video')
    ).id
    
    // Add to timeline at drop position
    useTimelineStore.getState().addClip(trackId, {
      id: crypto.randomUUID(),
      mediaRef: asset.id,
      mediaType: asset.mediaType,
      startFrame: Math.max(0, dropFrame),
      durationFrames: asset.fps
        ? Math.round(asset.duration * asset.fps)
        : Math.round(asset.duration * useTimelineStore.getState().timeline.fps),
      trimStartFrame: 0,
      speed: 1,
      transform: { centerX: 0.5, centerY: 0.5, width: 1, height: 1, rotation: 0 },
      crop: { x: 0, y: 0, width: 1, height: 1 },
      opacity: 1,
      volume: 1,
      fadeInFrames: 0,
      fadeOutFrames: 0,
    })
  }
}}

Visual feedback: when dragOverTimeline is true, show a 2px blue border on the
canvas container and a semi-transparent blue overlay: 'rgba(59,130,246,0.08)'.

─── FIX B: Double-click asset in LibraryTab → place at playhead ─────────────

In LibraryTab.tsx, each asset card/row needs an onDoubleClick handler:

onDoubleClick={async () => {
  const { timeline, playheadFrame, addClip } = useTimelineStore.getState()
  const fps = timeline.fps
  
  // Find first available track of matching type
  const trackType = asset.mediaType === 'audio' ? 'audio' : 'video'
  let track = timeline.tracks.find(t => t.type === trackType)
  
  // Create track if none exists
  if (!track) {
    const newTrack = await window.api.addTrack(trackType, trackType === 'video' ? 'Video 1' : 'Audio 1')
    track = newTrack
  }
  
  // Check for overlaps — find a startFrame that doesn't overlap existing clips
  let startFrame = playheadFrame
  const overlapping = track.clips.find(c =>
    startFrame < c.startFrame + c.durationFrames && startFrame + Math.round(asset.duration * fps) > c.startFrame
  )
  if (overlapping) {
    // Place after the last clip on this track
    startFrame = Math.max(...track.clips.map(c => c.startFrame + c.durationFrames), 0)
  }
  
  addClip(track.id, {
    id: crypto.randomUUID(),
    mediaRef: asset.id,
    mediaType: asset.mediaType,
    startFrame,
    durationFrames: Math.round(asset.duration * fps),
    trimStartFrame: 0,
    speed: 1,
    transform: { centerX: 0.5, centerY: 0.5, width: 1, height: 1, rotation: 0 },
    crop: { x: 0, y: 0, width: 1, height: 1 },
    opacity: 1, volume: 1, fadeInFrames: 0, fadeOutFrames: 0,
  })
  
  // Show a brief toast: "Added to timeline"
}}

Also add a single-click → select asset (so user knows it's selected before double-clicking).
Add a small "+" button on each asset card as an alternative to double-click.

─── FIX C: preload.ts — add missing API methods ──────────────────────────────

Make sure preload.ts exposes addTrack so the renderer can create tracks:

addTrack: (type, name) => ipcRenderer.invoke('timeline:addTrack', { type, name }),

And in the main process ipc handler (timeline.ipc.ts):
ipcMain.handle('timeline:addTrack', (_e, { type, name }) => {
  return timelineExecutor.addTrack(type, name)
})

The timelineExecutor.addTrack must broadcast 'timeline:updated' after adding
so the renderer re-renders with the new track.

Verify:
1. Drag a video file from Windows Explorer onto the timeline → clip appears on the timeline canvas
2. Import a video via Media Panel → double-click the asset → clip appears at playhead position
3. If no tracks exist when importing, a new track is auto-created
```

---

## Bug 2 — Demo Timeline Not Clearing on App Start

### Root Cause Diagnosis

The agent seeded the initial timeline state with mock/demo data during development to make the UI look populated. This demo data was never removed. It's either:
1. **Hardcoded in `timelineStore.ts` initial state** — the most common cause
2. **A `seedDemoData()` call somewhere in `App.tsx` or `main/index.ts`** left over from testing
3. **A demo project file being loaded from disk on startup** without the user requesting it

### Fix Prompt

```
Find and remove all demo/seed/mock data from ClipAI. The app should start
with a completely empty timeline and empty media library.

─── STEP 1: Fix timelineStore initial state ──────────────────────────────────

In src/renderer/store/timelineStore.ts, find the initial state definition.
It should look EXACTLY like this — no demo clips, no demo tracks:

const EMPTY_TIMELINE: Timeline = {
  width: 1920,
  height: 1080,
  fps: 30,
  tracks: [],   // ← MUST be empty array, not demo tracks
}

// In the store:
{
  timeline: EMPTY_TIMELINE,
  pixelsPerFrame: 3,
  scrollX: 0,
  scrollY: 0,
  playheadFrame: 0,
  selectedClipIds: new Set(),
  tool: 'pointer',
  isPlaying: false,
  // No demo clips, no demo assets
}

If you find ANY of these patterns, DELETE them:
  - tracks: [{ id: 'demo...', clips: [...] }]
  - any object with 'mock' or 'demo' or 'seed' or 'test' in variable names
  - clips: [{ mediaRef: 'placeholder-...', ... }]
  - any hardcoded clip with a fake/example filename

─── STEP 2: Find all seedDemoData calls ──────────────────────────────────────

Search the entire codebase for these patterns and DELETE the calls
(keep the function definitions only if referenced by tests, otherwise delete those too):

  grep -r "seedDemo\|mockData\|demoData\|demoTimeline\|testClips\|placeholderClip\|exampleProject" src/

Delete every call site. The app should never auto-populate with fake data.

─── STEP 3: Fix App.tsx / main entry ─────────────────────────────────────────

In src/renderer/App.tsx (or wherever the app initializes), find any useEffect
that runs on mount and loads a project or seeds data:

// DELETE or comment out any block like:
useEffect(() => {
  if (timeline.tracks.length === 0) {
    seedDemoData()         // ← DELETE
    loadLastProject()      // ← DELETE (shouldn't auto-load)
  }
}, [])

The app should start blank. Users open a project explicitly (Cmd+O) or start fresh.

─── STEP 4: Fix mediaStore initial state ─────────────────────────────────────

In src/renderer/store/mediaStore.ts:

// MUST be:
{
  assets: [],      // ← empty, not demo assets
}

Remove any hardcoded demo assets like:
  { id: 'demo-1', name: 'sample.mp4', path: '/fake/path/sample.mp4', ... }

─── STEP 5: Add a "New Project" welcome screen (replaces the confusing blank state) ──

Instead of showing an empty editor with leftover demo content, show a welcome
state when the timeline is empty:

In TimelinePanel.tsx, when timeline.tracks.length === 0:
  Show a centered empty state:
  
  <div className="flex flex-col items-center justify-center h-full gap-4 text-zinc-500">
    <div className="text-4xl">🎬</div>
    <div className="text-lg font-medium text-zinc-400">No clips yet</div>
    <div className="text-sm">Drag video files here or double-click assets in the Media Panel</div>
    <button
      className="mt-2 px-4 py-2 bg-blue-600 text-white rounded-lg text-sm hover:bg-blue-500"
      onClick={() => document.getElementById('media-import-trigger')?.click()}
    >
      Import Media
    </button>
  </div>

In PreviewPanel.tsx, when no clips exist:
  Show a dark placeholder with the ClipAI logo — NOT a demo video.

Verify:
1. Fresh app launch → timeline is completely empty, no demo clips visible
2. Media library is empty
3. Empty state message visible in timeline panel
4. Importing a real video is the ONLY way to see content
```

---

## Bug 3 — White Screen on Button Clicks (React Crash)

### Root Cause Diagnosis

White screen = unhandled React render error. When a component throws during render and there's no Error Boundary wrapping it, React unmounts the whole tree and shows nothing.

The most common causes in this specific codebase:
1. **`window.api.X` is undefined** — preload.ts didn't expose a method that a component calls
2. **Null/undefined access** — `timeline.tracks.map(...)` when `timeline` is undefined
3. **IPC call fails and throws** — no try/catch around `await window.api.X()` calls
4. **Store state shape mismatch** — component expects `Set<string>` but store returns `Array<string>`

### Fix Prompt

```
Fix the white screen crash bug in ClipAI. This requires two things:
(1) Add Error Boundaries so crashes don't white-screen the whole app
(2) Fix the underlying null reference errors

─── FIX A: Add Error Boundaries everywhere ───────────────────────────────────

Create src/renderer/components/ErrorBoundary.tsx:

import { Component, ErrorInfo, ReactNode } from 'react'

interface Props { children: ReactNode; label?: string }
interface State { hasError: boolean; error?: Error; info?: ErrorInfo }

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(`[ErrorBoundary: ${this.props.label}]`, error, info.componentStack)
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="h-full w-full flex flex-col items-center justify-center bg-zinc-900 text-zinc-400 p-4 gap-3">
          <div className="text-red-400 text-sm font-mono">
            {this.props.label ?? 'Panel'} crashed
          </div>
          <div className="text-xs text-zinc-600 font-mono max-w-sm text-center break-all">
            {this.state.error?.message}
          </div>
          <button
            className="px-3 py-1 bg-zinc-700 rounded text-xs hover:bg-zinc-600"
            onClick={() => this.setState({ hasError: false })}
          >
            Retry
          </button>
        </div>
      )
    }
    return this.props.children
  }
}

Wrap EVERY panel in EditorShell.tsx with its own ErrorBoundary:

<Panel id="media-panel">
  <ErrorBoundary label="Media Panel">
    <MediaPanel />
  </ErrorBoundary>
</Panel>

<Panel id="preview-panel">
  <ErrorBoundary label="Preview Panel">
    <PreviewPanel />
  </ErrorBoundary>
</Panel>

<Panel id="inspector-panel">
  <ErrorBoundary label="Inspector Panel">
    <InspectorPanel />
  </ErrorBoundary>
</Panel>

<Panel id="timeline-panel">
  <ErrorBoundary label="Timeline">
    <TimelinePanel />
  </ErrorBoundary>
</Panel>

<Panel id="agent-panel">
  <ErrorBoundary label="Agent Panel">
    <AgentPanel />
  </ErrorBoundary>
</Panel>

This means a crash in one panel shows a red error card in THAT panel only —
not a white screen for the whole app.

─── FIX B: Add a global error handler + DevTools error overlay ───────────────

In src/renderer/main.tsx, add before ReactDOM.createRoot:

window.addEventListener('unhandledrejection', (e) => {
  console.error('Unhandled promise rejection:', e.reason)
  // Prevent the default which would cause white screen in some scenarios
  e.preventDefault()
})

window.addEventListener('error', (e) => {
  console.error('Global JS error:', e.error)
})

─── FIX C: Fix null safety in timelineStore ──────────────────────────────────

The most likely source of crashes is components accessing store state that's
undefined. Add defensive null checks:

In timelineStore.ts, every selector that components use:

// Replace:
const tracks = useTimelineStore(s => s.timeline.tracks)

// With (null-safe):
const tracks = useTimelineStore(s => s.timeline?.tracks ?? [])

// Replace:
const selectedClip = timeline.tracks.flatMap(t => t.clips).find(c => selectedClipIds.has(c.id))

// With:
const selectedClip = (timeline?.tracks ?? [])
  .flatMap(t => t?.clips ?? [])
  .find(c => c?.id && selectedClipIds.has(c.id))

─── FIX D: Wrap all window.api calls in try/catch ────────────────────────────

Search for every `await window.api.` call in the renderer.
Every single one needs a try/catch. No exceptions.

Pattern to apply everywhere:

// BEFORE (crashes white screens):
const result = await window.api.transcribeRun({ filePath })
setTranscript(result)

// AFTER (safe):
try {
  const result = await window.api.transcribeRun({ filePath })
  setTranscript(result)
} catch (err) {
  console.error('Transcription failed:', err)
  toast.error('Transcription failed: ' + (err as Error).message)
}

─── FIX E: Check preload.ts for missing methods ──────────────────────────────

White screen on button click = the button calls window.api.X() but X is not
defined in preload.ts. Open the browser DevTools (Ctrl+Shift+I in Electron)
and look at the console for:

  "TypeError: window.api.X is not a function"

For every missing method found, add it to preload.ts:
  missingMethod: (...args) => ipcRenderer.invoke('channel:name', ...args),

And add the matching ipcMain.handle in the relevant ipc file.

─── FIX F: Add useToast for user-visible errors ──────────────────────────────

Install: npm install sonner

In src/renderer/main.tsx (wrap the app):
import { Toaster } from 'sonner'
// Add inside the React tree: <Toaster theme="dark" position="bottom-right" />

In all catch blocks: 
import { toast } from 'sonner'
toast.error('Something went wrong: ' + err.message)

This turns silent crashes into visible error toasts instead of white screens.

Verify:
1. Open DevTools (Ctrl+Shift+I). Click every button. Watch console for errors.
2. Each error should now appear as a toast notification, NOT a white screen.
3. If one panel crashes, only that panel shows the red error card — other panels keep working.
4. console.error logs should clearly show which component crashed and why.
```

---

## Bug 4 — MCP Not Connecting to Antigravity

### Root Cause Diagnosis

There are three separate issues that together break the MCP connection:

1. **Wrong MCP server transport pattern** — The current implementation creates a `new StreamableHTTPServerTransport` per request. This is wrong — it means every request creates a new session, the agent can't maintain state, and connection handshakes fail. MCP needs session persistence.

2. **Wrong Antigravity config format** — Antigravity uses the same MCP config as Claude Code. The config file path and format matters. A raw endpoint URL in the wrong field doesn't work.

3. **Missing CORS headers** — Antigravity is an external process making HTTP requests to your local server. Without proper CORS headers or binding correctly, requests get rejected.

### Fix Prompt

```
Fix the ClipAI MCP server so it connects correctly to Antigravity.
There are three parts: fixing the server, fixing the config, and adding debug logging.

─── FIX A: Rewrite the MCP server transport (critical) ──────────────────────

The current per-request transport pattern is wrong. Replace the entire
HTTP server implementation in src/main/services/mcpServer.service.ts:

npm install @modelcontextprotocol/sdk express cors uuid
npm install --save-dev @types/cors @types/uuid

REPLACE the entire httpServer creation with this:

import express from 'express'
import cors from 'cors'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { isInitializeRequest } from '@modelcontextprotocol/sdk/types.js'
import { randomUUID } from 'crypto'

// Session map — one transport per connected client
const sessions = new Map<string, StreamableHTTPServerTransport>()

const app = express()

// CORS — allow Antigravity and other local agents to connect
app.use(cors({
  origin: '*',
  methods: ['GET', 'POST', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'mcp-session-id', 'Accept'],
  exposedHeaders: ['mcp-session-id'],
}))

app.use(express.json({ limit: '10mb' }))

// Health check endpoint — Antigravity pings this to confirm the server is up
app.get('/health', (_req, res) => {
  res.json({ 
    status: 'ok', 
    name: 'clipai',
    version: '1.0.0',
    sessions: sessions.size 
  })
})

// Main MCP endpoint
app.post('/mcp', async (req, res) => {
  const sessionId = req.headers['mcp-session-id'] as string | undefined
  let transport: StreamableHTTPServerTransport

  if (sessionId && sessions.has(sessionId)) {
    // Existing session — reuse transport
    transport = sessions.get(sessionId)!
  } else if (!sessionId && isInitializeRequest(req.body)) {
    // New connection — create transport and session
    const newSessionId = randomUUID()
    transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: () => newSessionId,
      onsessioninitialized: (id) => {
        sessions.set(id, transport)
        console.log(`[MCP] New session: ${id} (total: ${sessions.size})`)
      },
    })

    // Clean up on close
    transport.onclose = () => {
      const id = transport.sessionId
      if (id) {
        sessions.delete(id)
        console.log(`[MCP] Session closed: ${id} (total: ${sessions.size})`)
      }
    }

    // Connect the McpServer to this transport
    await mcpServer.connect(transport)
  } else {
    res.status(400).json({ error: 'Bad request: missing or invalid session' })
    return
  }

  await transport.handleRequest(req, res, req.body)
})

// SSE stream for server-sent events (some clients use GET for SSE)
app.get('/mcp', async (req, res) => {
  const sessionId = req.headers['mcp-session-id'] as string
  if (!sessionId || !sessions.has(sessionId)) {
    res.status(400).json({ error: 'Invalid session' })
    return
  }
  const transport = sessions.get(sessionId)!
  await transport.handleRequest(req, res)
})

// Session cleanup via DELETE
app.delete('/mcp', async (req, res) => {
  const sessionId = req.headers['mcp-session-id'] as string
  if (sessionId && sessions.has(sessionId)) {
    const transport = sessions.get(sessionId)!
    await transport.handleRequest(req, res)
    sessions.delete(sessionId)
  } else {
    res.status(404).json({ error: 'Session not found' })
  }
})

export function startMcpServer(port = 19790) {
  const httpServer = app.listen(port, '127.0.0.1', () => {
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━')
    console.log(`ClipAI MCP Server: http://127.0.0.1:${port}/mcp`)
    console.log(`Health check:      http://127.0.0.1:${port}/health`)
    console.log('')
    console.log('Connect Antigravity:')
    console.log(`  Add MCP server → http://127.0.0.1:${port}/mcp`)
    console.log('')
    console.log('Connect Claude Code:')
    console.log(`  claude mcp add --transport http clipai http://127.0.0.1:${port}/mcp`)
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━')
  })

  httpServer.on('error', (err: NodeJS.ErrnoException) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`[MCP] Port ${port} is already in use. Is ClipAI already running?`)
      console.error(`[MCP] Try a different port: startMcpServer(${port + 1})`)
    } else {
      console.error('[MCP] Server error:', err)
    }
  })

  return httpServer
}

─── FIX B: Correct Antigravity config ────────────────────────────────────────

Antigravity uses the same MCP config format as Claude Code.
The config file is at: ~/.claude/settings.json (or project-level .claude/settings.json)

Open that file and add or update the mcpServers section:

{
  "mcpServers": {
    "clipai": {
      "type": "http",
      "url": "http://127.0.0.1:19790/mcp"
    }
  }
}

IMPORTANT: 
- The key is "type": "http" — NOT "sse", NOT "stdio"
- The URL must end in /mcp (not /mcp/ with trailing slash)
- Use 127.0.0.1, not localhost (DNS resolution can fail in some environments)
- ClipAI must be running BEFORE Antigravity tries to connect

To verify the file location:
  Windows: C:\Users\{username}\.claude\settings.json
  Mac/Linux: ~/.claude/settings.json

If the file doesn't exist, create it with the content above.

Alternative — use the Claude Code CLI (works for Antigravity too):
  claude mcp add --transport http clipai http://127.0.0.1:19790/mcp

─── FIX C: Add connection test endpoint ──────────────────────────────────────

Add a /ping route so you can test if the server is reachable from a browser:

app.get('/ping', (_req, res) => {
  res.json({ pong: true, time: Date.now() })
})

Test it:
  Open Chrome/Edge → navigate to http://127.0.0.1:19790/ping
  If you see { "pong": true } → server is running and reachable
  If you see "This site can't be reached" → server not started or wrong port

─── FIX D: Add startup verification in Electron main ────────────────────────

In src/main/index.ts, after startMcpServer(), verify it actually started:

const server = startMcpServer()
server.on('listening', () => {
  // Verify by hitting the health endpoint
  fetch('http://127.0.0.1:19790/health')
    .then(r => r.json())
    .then(d => console.log('[MCP] Health check passed:', d))
    .catch(e => console.error('[MCP] Health check failed:', e.message))
})

Also broadcast to the renderer so the UI can show the correct status:
server.on('listening', () => {
  mainWindow?.webContents.send('mcp:serverStarted', { port: 19790 })
})
server.on('error', (err) => {
  mainWindow?.webContents.send('mcp:serverError', { error: err.message })
})

─── FIX E: Debugging checklist ───────────────────────────────────────────────

If still not connecting after the above fixes, run through this checklist:

1. Is ClipAI running?
   → Check for "ClipAI MCP Server: http://127.0.0.1:19790/mcp" in the Electron console

2. Is the port reachable?
   → Open http://127.0.0.1:19790/health in a browser while ClipAI is running
   → Should return JSON. If not: port blocked by firewall or server not started.

3. Is the config file correct?
   → cat ~/.claude/settings.json | grep -A5 "mcpServers"
   → Should show the clipai entry with type:http

4. Is Antigravity reading the config?
   → Restart Antigravity completely after editing the config file
   → MCP connections are established at startup, not dynamically

5. Port conflict?
   → netstat -ano | findstr 19790  (Windows)
   → lsof -i :19790  (Mac/Linux)
   → If another process is using 19790, change port to 19791 in both server and config

6. Firewall blocking local connections?
   → Windows Defender sometimes blocks local ports
   → Add an inbound rule allowing TCP 19790 from localhost

Verify final result:
1. Start ClipAI → see "ClipAI MCP Server: http://127.0.0.1:19790/mcp" in console
2. Open http://127.0.0.1:19790/health → shows { "status": "ok", "sessions": 0 }
3. Restart Antigravity → connection established → health shows { "sessions": 1 }
4. In Antigravity, call: get_capabilities → returns list of ClipAI tools
5. Call: get_timeline → returns current empty timeline JSON
```

---

## Order to Fix

Fix in this exact order — each fix unblocks the next:

```
1. Bug 3 (white screen) FIRST
   → Without error boundaries you can't see what's breaking in bugs 1 and 2
   → Fix the error boundaries, then use DevTools to diagnose everything else

2. Bug 2 (demo data) SECOND
   → Once you can see errors, clean state makes all other bugs easier to reproduce
   → Eliminates confusion between "demo clip behavior" and "real clip behavior"

3. Bug 1 (import not working) THIRD
   → Now you can actually import a real video and see if it works
   → Use DevTools console to see exactly which API call fails or which state update doesn't trigger

4. Bug 4 (MCP) LAST
   → MCP is independent of the UI — fix this separately after the UI is stable
   → Test with the /health and /ping endpoints before involving Antigravity
```
