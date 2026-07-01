# ClipAI — UI Migration Strategy & Scaffolding Code

> Companion to `04-migration-strategy.md`, focused entirely on porting the UI/UX described in `02-ui-spec.md` (Palmier Pro's SwiftUI/AppKit layout) into React running inside Electron. As with the backend migration doc: this is a structural template using a recommended stack, not a fixed prescription — if your existing ClipAI frontend already solves any of this differently and well, keep it. Swap pieces in only where they're a genuine improvement.

---

## 1. UI Stack Recommendation

| Concern | Library | Why |
|---|---|---|
| Panel layout (resizable, collapsible splits) | `react-resizable-panels` | Closest equivalent to AppKit's `NSSplitViewController` — handles drag-to-resize, min/max sizes, programmatic collapse/expand |
| App state (timeline, selection, playhead) | `zustand` | Lightweight, no boilerplate, easy to expose a single store both the UI and the IPC layer can read/write — mirrors Palmier's single `EditorViewModel` pattern |
| Timeline rendering (tracks/clips/waveforms) | `<canvas>` (2D context) | DOM nodes per clip get slow past a few hundred clips; canvas matches Palmier's performance profile and is the standard approach for NLE timelines (Premiere, Resolve UI also canvas/GPU-based) |
| Video preview | native `<video>` element + an absolutely-positioned canvas/SVG overlay for transform/crop handles | Simplest reliable cross-platform playback; overlay drawn separately on top |
| Drag/gesture handling | Custom pointer-event state machine (see §4) — **not** a generic drag library | NLE drag interactions are too specific (snapping, multi-mode, frame-quantized) for off-the-shelf libraries to help much |
| Keyboard shortcuts | Custom global key handler in the main app shell, dispatched based on focused panel | Matches Palmier's focus-aware shortcut routing |

This keeps everything in the React/TS world your agents already work well in — no native modules required for the UI layer itself.

---

## 2. Panel Layout (5-panel workspace)

### 2.1 Top-level shell

```tsx
// src/renderer/components/EditorShell.tsx
import { Panel, PanelGroup, PanelResizeHandle } from "react-resizable-panels";
import { MediaPanel } from "./MediaPanel";
import { PreviewPanel } from "./PreviewPanel";
import { InspectorPanel } from "./InspectorPanel";
import { TimelinePanel } from "./TimelinePanel";
import { AgentPanel } from "./AgentPanel";
import { useLayoutStore } from "../store/layoutStore";

export function EditorShell() {
  const { agentPanelOpen } = useLayoutStore();

  return (
    <PanelGroup direction="vertical" className="h-screen w-screen bg-zinc-900">
      {/* Top row: Media | Preview | Inspector (+ Agent) */}
      <Panel defaultSize={70} minSize={30}>
        <PanelGroup direction="horizontal">
          <Panel defaultSize={20} minSize={12} id="media-panel" order={1}>
            <MediaPanel />
          </Panel>
          <PanelResizeHandle className="w-px bg-zinc-700 hover:bg-blue-500 transition-colors" />

          <Panel defaultSize={agentPanelOpen ? 45 : 60} minSize={30} id="preview-panel" order={2}>
            <PreviewPanel />
          </Panel>
          <PanelResizeHandle className="w-px bg-zinc-700 hover:bg-blue-500 transition-colors" />

          <Panel defaultSize={20} minSize={15} id="inspector-panel" order={3}>
            <InspectorPanel />
          </Panel>

          {agentPanelOpen && (
            <>
              <PanelResizeHandle className="w-px bg-zinc-700 hover:bg-blue-500 transition-colors" />
              <Panel defaultSize={20} minSize={15} id="agent-panel" order={4}>
                <AgentPanel />
              </Panel>
            </>
          )}
        </PanelGroup>
      </Panel>

      <PanelResizeHandle className="h-px bg-zinc-700 hover:bg-blue-500 transition-colors" />

      {/* Bottom: Timeline, full width */}
      <Panel defaultSize={30} minSize={15} id="timeline-panel" order={5}>
        <TimelinePanel />
      </Panel>
    </PanelGroup>
  );
}
```

### 2.2 Layout state store (matches Palmier's `LayoutPreset` + maximize behavior)

```ts
// src/renderer/store/layoutStore.ts
import { create } from "zustand";

type LayoutPreset = "default" | "media" | "vertical";
type PanelId = "media-panel" | "preview-panel" | "inspector-panel" | "timeline-panel" | "agent-panel";

interface LayoutState {
  preset: LayoutPreset;
  agentPanelOpen: boolean;
  maximizedPanel: PanelId | null;
  focusedPanel: PanelId | null;

  setPreset: (p: LayoutPreset) => void;
  toggleAgentPanel: () => void;
  toggleMaximize: (panel: PanelId) => void;
  setFocusedPanel: (panel: PanelId) => void;
}

export const useLayoutStore = create<LayoutState>((set, get) => ({
  preset: "default",
  agentPanelOpen: true,
  maximizedPanel: null,
  focusedPanel: null,

  setPreset: (preset) => set({ preset }),
  toggleAgentPanel: () => set((s) => ({ agentPanelOpen: !s.agentPanelOpen })),

  toggleMaximize: (panel) =>
    set((s) => ({ maximizedPanel: s.maximizedPanel === panel ? null : panel })),

  setFocusedPanel: (panel) => set({ focusedPanel: panel }),
}));
```

### 2.3 Maximize-on-backtick (matches Palmier's `` ` `` shortcut)

```tsx
// src/renderer/hooks/useGlobalShortcuts.ts
import { useEffect } from "react";
import { useLayoutStore } from "../store/layoutStore";
import { useTimelineStore } from "../store/timelineStore";

export function useGlobalShortcuts() {
  const { focusedPanel, toggleMaximize } = useLayoutStore();
  const { togglePlayback, setTool, rippleDeleteSelected, trimToPlayhead } = useTimelineStore();

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      // Don't fire shortcuts while typing in a text field
      const target = e.target as HTMLElement;
      if (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable) return;

      switch (e.key) {
        case " ":
          e.preventDefault();
          togglePlayback();
          break;
        case "`":
          if (focusedPanel) toggleMaximize(focusedPanel as never);
          break;
        case "c":
          setTool("razor");
          break;
        case "v":
          setTool("pointer");
          break;
        case "[":
          trimToPlayhead("start");
          break;
        case "]":
          trimToPlayhead("end");
          break;
        case "Delete":
        case "Backspace":
          if (e.shiftKey) rippleDeleteSelected();
          break;
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [focusedPanel, toggleMaximize, togglePlayback, setTool, rippleDeleteSelected, trimToPlayhead]);
}
```

### 2.4 Focus tracking (so shortcuts know which panel is active)

```tsx
// src/renderer/components/FocusablePanel.tsx
import { useLayoutStore } from "../store/layoutStore";

export function FocusablePanel({
  id,
  children,
}: {
  id: "media-panel" | "preview-panel" | "inspector-panel" | "timeline-panel" | "agent-panel";
  children: React.ReactNode;
}) {
  const setFocusedPanel = useLayoutStore((s) => s.setFocusedPanel);
  return (
    <div className="h-full w-full" onMouseDownCapture={() => setFocusedPanel(id)}>
      {children}
    </div>
  );
}
```

---

## 3. Timeline Canvas Rendering

### 3.1 Core renderer

```tsx
// src/renderer/components/TimelinePanel/TimelineCanvas.tsx
import { useRef, useEffect } from "react";
import { useTimelineStore } from "../../store/timelineStore";

const TRACK_HEIGHT = 64;
const RULER_HEIGHT = 24;

export function TimelineCanvas() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const { timeline, pixelsPerFrame, scrollX, playheadFrame, selectedClipIds } = useTimelineStore();

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d")!;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = canvas.clientWidth * dpr;
    canvas.height = canvas.clientHeight * dpr;
    ctx.scale(dpr, dpr);

    draw(ctx, canvas.clientWidth, canvas.clientHeight);
  }, [timeline, pixelsPerFrame, scrollX, playheadFrame, selectedClipIds]);

  function draw(ctx: CanvasRenderingContext2D, width: number, height: number) {
    ctx.clearRect(0, 0, width, height);

    // Ruler
    ctx.fillStyle = "#27272a";
    ctx.fillRect(0, 0, width, RULER_HEIGHT);
    drawRulerTicks(ctx, width);

    // Tracks (top-down, video on top — see note in spec 02 about Palmier's inverted order)
    let y = RULER_HEIGHT;
    for (const track of timeline.tracks) {
      drawTrackBackground(ctx, y, width, track.type);
      for (const clip of track.clips) {
        drawClip(ctx, clip, y, selectedClipIds.has(clip.id));
      }
      y += TRACK_HEIGHT;
    }

    // Playhead
    const playheadX = (playheadFrame - scrollX) * pixelsPerFrame;
    ctx.strokeStyle = "#3b82f6";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(playheadX, 0);
    ctx.lineTo(playheadX, height);
    ctx.stroke();
  }

  function drawClip(ctx: CanvasRenderingContext2D, clip: { id: string; startFrame: number; durationFrames: number; mediaType: string }, trackY: number, selected: boolean) {
    const x = (clip.startFrame - scrollX) * pixelsPerFrame;
    const w = clip.durationFrames * pixelsPerFrame;

    ctx.fillStyle = selected ? "#3b82f6" : clip.mediaType === "audio" ? "#10b981" : "#6366f1";
    ctx.fillRect(x, trackY + 4, w, TRACK_HEIGHT - 8);

    if (selected) {
      ctx.strokeStyle = "#fff";
      ctx.lineWidth = 2;
      ctx.strokeRect(x, trackY + 4, w, TRACK_HEIGHT - 8);
    }
    // TODO: draw thumbnail (video) or waveform (audio) inside the clip rect
  }

  function drawTrackBackground(ctx: CanvasRenderingContext2D, y: number, width: number, type: "video" | "audio") {
    ctx.fillStyle = type === "audio" ? "#18181b" : "#1f1f23";
    ctx.fillRect(0, y, width, TRACK_HEIGHT);
    ctx.strokeStyle = "#3f3f46";
    ctx.strokeRect(0, y, width, TRACK_HEIGHT);
  }

  function drawRulerTicks(ctx: CanvasRenderingContext2D, width: number) {
    // TODO: draw frame/second tick marks scaled by pixelsPerFrame and timeline.fps
  }

  return (
    <canvas
      ref={canvasRef}
      className="w-full h-full cursor-default"
      style={{ touchAction: "none" }}
    />
  );
}
```

### 3.2 Timeline store

```ts
// src/renderer/store/timelineStore.ts
import { create } from "zustand";
import type { Timeline, Clip } from "../../shared/types";

interface TimelineState {
  timeline: Timeline;
  pixelsPerFrame: number;
  scrollX: number;
  playheadFrame: number;
  selectedClipIds: Set<string>;
  tool: "pointer" | "razor";
  isPlaying: boolean;

  setTool: (t: "pointer" | "razor") => void;
  togglePlayback: () => void;
  setPlayhead: (frame: number) => void;
  selectClips: (ids: string[]) => void;
  rippleDeleteSelected: () => void;
  trimToPlayhead: (edge: "start" | "end") => void;
  moveClip: (clipId: string, newStartFrame: number, newTrackId?: string) => void;
  splitClipAt: (clipId: string, atFrame: number) => void;
}

export const useTimelineStore = create<TimelineState>((set, get) => ({
  timeline: { width: 1920, height: 1080, fps: 30, tracks: [] },
  pixelsPerFrame: 2,
  scrollX: 0,
  playheadFrame: 0,
  selectedClipIds: new Set(),
  tool: "pointer",
  isPlaying: false,

  setTool: (tool) => set({ tool }),
  togglePlayback: () => set((s) => ({ isPlaying: !s.isPlaying })),
  setPlayhead: (frame) => set({ playheadFrame: Math.max(0, frame) }),
  selectClips: (ids) => set({ selectedClipIds: new Set(ids) }),

  rippleDeleteSelected: () => {
    // calls into the same shared executor pattern as the MCP server —
    // see 04-migration-strategy.md §6, timelineExecutor.service.ts
    window.api.rippleDeleteClips([...get().selectedClipIds]);
  },

  trimToPlayhead: (edge) => {
    const { selectedClipIds, playheadFrame } = get();
    for (const id of selectedClipIds) {
      window.api.trimClip(id, edge, playheadFrame);
    }
  },

  moveClip: (clipId, newStartFrame, newTrackId) => {
    window.api.moveClip(clipId, newStartFrame, newTrackId);
  },

  splitClipAt: (clipId, atFrame) => {
    window.api.splitClip(clipId, atFrame);
  },
}));
```

---

## 4. Drag Interaction State Machine

Direct port of the `DragState` enum from `02-ui-spec.md` §4 — this is the part worth keeping as a single explicit state machine rather than scattering `onMouseDown` handlers across components.

```ts
// src/renderer/lib/timelineDragController.ts
import type { useTimelineStore } from "../store/timelineStore";

type DragState =
  | { type: "idle" }
  | { type: "scrub" }
  | { type: "move"; clipIds: string[]; startMouseFrame: number; originalStartFrames: Record<string, number> }
  | { type: "trimLeft"; clipId: string; startMouseFrame: number; originalTrimStart: number }
  | { type: "trimRight"; clipId: string; startMouseFrame: number; originalDuration: number }
  | { type: "fadeKnee"; clipId: string; edge: "in" | "out" }
  | { type: "rangeSelection"; startFrame: number };

export class TimelineDragController {
  private state: DragState = { type: "idle" };

  constructor(private store: ReturnType<typeof useTimelineStore.getState>) {}

  onMouseDown(e: PointerEvent, hit: HitTestResult) {
    if (hit.type === "ruler") {
      this.state = { type: "scrub" };
      this.store.setPlayhead(hit.frame);
    } else if (hit.type === "clipBody") {
      this.state = {
        type: "move",
        clipIds: [...this.store.selectedClipIds],
        startMouseFrame: hit.frame,
        originalStartFrames: {}, // TODO: snapshot current startFrame per selected clip
      };
    } else if (hit.type === "trimHandleLeft") {
      this.state = { type: "trimLeft", clipId: hit.clipId, startMouseFrame: hit.frame, originalTrimStart: 0 };
    } else if (hit.type === "trimHandleRight") {
      this.state = { type: "trimRight", clipId: hit.clipId, startMouseFrame: hit.frame, originalDuration: 0 };
    } else if (hit.type === "rulerShiftDrag") {
      this.state = { type: "rangeSelection", startFrame: hit.frame };
    }
  }

  onMouseDrag(e: PointerEvent, currentFrame: number, snapEngine: SnapEngine) {
    const snapped = snapEngine.maybeSnap(currentFrame);

    switch (this.state.type) {
      case "scrub":
        this.store.setPlayhead(snapped);
        break;
      case "move": {
        const delta = snapped - this.state.startMouseFrame;
        for (const clipId of this.state.clipIds) {
          const originalStart = this.state.originalStartFrames[clipId] ?? 0;
          // live preview update only — commit happens on mouseUp
          this.store.previewMoveClip(clipId, originalStart + delta);
        }
        break;
      }
      case "trimLeft":
        this.store.previewTrim(this.state.clipId, "start", snapped);
        break;
      case "trimRight":
        this.store.previewTrim(this.state.clipId, "end", snapped);
        break;
      case "rangeSelection":
        this.store.previewRangeSelection(this.state.startFrame, snapped);
        break;
    }
  }

  onMouseUp() {
    switch (this.state.type) {
      case "move":
        // commit final positions via IPC — see moveClip in timelineStore
        for (const clipId of this.state.clipIds) {
          this.store.commitMove(clipId);
        }
        break;
      case "trimLeft":
      case "trimRight":
        this.store.commitTrim(this.state.clipId);
        break;
      // ... other commits
    }
    this.state = { type: "idle" };
  }
}

interface HitTestResult {
  type: "ruler" | "clipBody" | "trimHandleLeft" | "trimHandleRight" | "rulerShiftDrag" | "empty";
  frame: number;
  clipId?: string;
}

interface SnapEngine {
  maybeSnap(frame: number): number;
}
```

### 4.1 Snap engine (sticky snapping, matches spec 02 §4)

```ts
// src/renderer/lib/snapEngine.ts
const STICKY_MULTIPLIER = 3;

export class SnapEngine {
  private heldFrame: number | null = null;

  constructor(private snapTargets: number[], private thresholdPx: number, private pixelsPerFrame: number) {}

  maybeSnap(frame: number): number {
    const thresholdFrames = this.thresholdPx / this.pixelsPerFrame;

    if (this.heldFrame !== null) {
      const distFromHeld = Math.abs(frame - this.heldFrame);
      if (distFromHeld < thresholdFrames * STICKY_MULTIPLIER) {
        return this.heldFrame; // stay snapped until mouse moves far enough away
      }
      this.heldFrame = null;
    }

    for (const target of this.snapTargets) {
      if (Math.abs(frame - target) < thresholdFrames) {
        this.heldFrame = target;
        return target;
      }
    }

    return frame;
  }

  get isSnapped() {
    return this.heldFrame !== null;
  }
}
```

---

## 5. Preview Panel with Transform/Crop Overlay

```tsx
// src/renderer/components/PreviewPanel/PreviewPanel.tsx
import { useRef } from "react";
import { TransformOverlay } from "./TransformOverlay";
import { useTimelineStore } from "../../store/timelineStore";

export function PreviewPanel() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const { selectedClipIds, timeline } = useTimelineStore();
  const selectedClip = findSelectedVisualClip(timeline, selectedClipIds);

  return (
    <div className="relative h-full w-full bg-black flex items-center justify-center">
      <div className="relative" style={{ aspectRatio: `${timeline.width} / ${timeline.height}` }}>
        <video ref={videoRef} className="w-full h-full" />
        {selectedClip && <TransformOverlay clip={selectedClip} />}
      </div>
    </div>
  );
}

function findSelectedVisualClip(timeline: import("../../../shared/types").Timeline, selectedIds: Set<string>) {
  for (const track of timeline.tracks) {
    if (track.type !== "video") continue;
    const clip = track.clips.find((c) => selectedIds.has(c.id));
    if (clip) return clip;
  }
  return null;
}
```

```tsx
// src/renderer/components/PreviewPanel/TransformOverlay.tsx
// Maps the clip's normalized (0–1) Transform to overlay pixel coordinates,
// matching Palmier's normalized coordinate system from spec 01 §2.4
import { useRef, useState } from "react";
import type { Clip } from "../../../shared/types";
import { useTimelineStore } from "../../store/timelineStore";

export function TransformOverlay({ clip }: { clip: Clip }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);

  const { centerX, centerY, width, height, rotation } = clip.transform;

  function onPointerDown(e: React.PointerEvent) {
    setDragging(true);
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
  }

  function onPointerMove(e: React.PointerEvent) {
    if (!dragging || !containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const newCenterX = (e.clientX - rect.left) / rect.width;
    const newCenterY = (e.clientY - rect.top) / rect.height;
    window.api.updateClipTransform(clip.id, { centerX: newCenterX, centerY: newCenterY });
  }

  function onPointerUp() {
    setDragging(false);
  }

  return (
    <div ref={containerRef} className="absolute inset-0">
      <div
        className="absolute border-2 border-blue-500 cursor-move"
        style={{
          left: `${(centerX - width / 2) * 100}%`,
          top: `${(centerY - height / 2) * 100}%`,
          width: `${width * 100}%`,
          height: `${height * 100}%`,
          transform: `rotate(${rotation}deg)`,
        }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
      >
        {/* Corner resize handles */}
        {["nw", "ne", "sw", "se"].map((corner) => (
          <div
            key={corner}
            className={`absolute w-3 h-3 bg-white border border-blue-500 ${cornerPositionClass(corner)}`}
          />
        ))}
      </div>
    </div>
  );
}

function cornerPositionClass(corner: string) {
  const map: Record<string, string> = {
    nw: "-top-1.5 -left-1.5 cursor-nwse-resize",
    ne: "-top-1.5 -right-1.5 cursor-nesw-resize",
    sw: "-bottom-1.5 -left-1.5 cursor-nesw-resize",
    se: "-bottom-1.5 -right-1.5 cursor-nwse-resize",
  };
  return map[corner];
}
```

---

## 6. Inspector Panel (tabbed, selection-aware)

```tsx
// src/renderer/components/InspectorPanel/InspectorPanel.tsx
import { useState, useEffect } from "react";
import { useTimelineStore } from "../../store/timelineStore";
import { TextTab } from "./TextTab";
import { TransformTab } from "./TransformTab";
import { AudioTab } from "./AudioTab";
import { AIEditTab } from "./AIEditTab";

type ClipTab = "text" | "video" | "audio" | "ai";

export function InspectorPanel() {
  const { selectedClipIds, timeline } = useTimelineStore();
  const [activeTab, setActiveTab] = useState<ClipTab>("video");

  const selectedClips = getSelectedClips(timeline, selectedClipIds);

  // Auto-switch tab based on selection, matching Palmier's resolvePreferredTab()
  useEffect(() => {
    if (selectedClips.length === 1) {
      if (selectedClips[0].mediaType === "text") setActiveTab("text");
      else if (selectedClips[0].mediaType === "audio") setActiveTab("audio");
      else setActiveTab("video");
    }
  }, [selectedClipIds]);

  if (selectedClips.length === 0) {
    return <ProjectMetadataPanel timeline={timeline} />;
  }

  return (
    <div className="h-full flex flex-col bg-zinc-900 text-zinc-200">
      <div className="flex border-b border-zinc-700">
        {(["text", "video", "audio", "ai"] as ClipTab[]).map((tab) => (
          <button
            key={tab}
            className={`px-3 py-2 text-xs uppercase ${activeTab === tab ? "border-b-2 border-blue-500" : "opacity-60"}`}
            onClick={() => setActiveTab(tab)}
          >
            {tab === "ai" ? "AI Edit" : tab}
          </button>
        ))}
      </div>
      <div className="flex-1 overflow-y-auto p-3">
        {activeTab === "text" && <TextTab clips={selectedClips} />}
        {activeTab === "video" && <TransformTab clips={selectedClips} />}
        {activeTab === "audio" && <AudioTab clips={selectedClips} />}
        {activeTab === "ai" && <AIEditTab clips={selectedClips} />}
      </div>
    </div>
  );
}

function getSelectedClips(timeline: import("../../../shared/types").Timeline, ids: Set<string>) {
  return timeline.tracks.flatMap((t) => t.clips.filter((c) => ids.has(c.id)));
}

function ProjectMetadataPanel({ timeline }: { timeline: import("../../../shared/types").Timeline }) {
  return (
    <div className="p-4 text-sm text-zinc-400">
      <div>{timeline.width} × {timeline.height}</div>
      <div>{timeline.fps} fps</div>
    </div>
  );
}
```

---

## 7. Agent Panel — Plan / Edit Mode Toggle (your differentiator)

```tsx
// src/renderer/components/AgentPanel/AgentPanel.tsx
import { useState } from "react";
import { ChatMessage } from "./ChatMessage";
import { PlanReviewCard } from "./PlanReviewCard";

type Mode = "plan" | "edit";

export function AgentPanel() {
  const [mode, setMode] = useState<Mode>("plan");
  const [messages, setMessages] = useState<Array<{ role: "user" | "assistant"; content: string; plan?: unknown }>>([]);
  const [input, setInput] = useState("");

  async function send() {
    if (!input.trim()) return;
    const userMessage = input;
    setMessages((m) => [...m, { role: "user", content: userMessage }]);
    setInput("");

    const response = await window.api.sendChatMessage(mode, userMessage);

    if (response.type === "plan") {
      setMessages((m) => [...m, { role: "assistant", content: "Here's my plan:", plan: response.plan }]);
    } else {
      setMessages((m) => [...m, { role: "assistant", content: JSON.stringify(response.result) }]);
    }
  }

  return (
    <div className="h-full flex flex-col bg-zinc-900 text-zinc-200">
      {/* Mode toggle — the key UI differentiator vs Palmier's direct-execute-only agent */}
      <div className="flex p-2 gap-1 border-b border-zinc-700">
        <button
          className={`flex-1 py-1.5 rounded text-xs font-medium ${mode === "plan" ? "bg-blue-600" : "bg-zinc-800"}`}
          onClick={() => setMode("plan")}
        >
          Plan
        </button>
        <button
          className={`flex-1 py-1.5 rounded text-xs font-medium ${mode === "edit" ? "bg-blue-600" : "bg-zinc-800"}`}
          onClick={() => setMode("edit")}
        >
          Edit
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {messages.map((m, i) =>
          m.plan ? (
            <PlanReviewCard key={i} plan={m.plan} onApprove={() => window.api.executePlan(m.plan)} />
          ) : (
            <ChatMessage key={i} role={m.role} content={m.content} />
          )
        )}
      </div>

      <div className="p-2 border-t border-zinc-700">
        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              send();
            }
          }}
          placeholder={mode === "plan" ? "Describe what you want — I'll propose a plan first." : "Tell me what to do — I'll execute directly."}
          className="w-full bg-zinc-800 rounded p-2 text-sm resize-none"
          rows={3}
        />
      </div>
    </div>
  );
}
```

```tsx
// src/renderer/components/AgentPanel/PlanReviewCard.tsx
export function PlanReviewCard({ plan, onApprove }: { plan: any; onApprove: () => void }) {
  return (
    <div className="bg-zinc-800 rounded p-3 space-y-2">
      <div className="text-xs uppercase text-zinc-400">Proposed plan</div>
      <ul className="text-sm space-y-1 list-disc list-inside">
        {plan.steps.map((step: any, i: number) => (
          <li key={i}>{step.description}</li>
        ))}
      </ul>
      <div className="flex gap-2 pt-1">
        <button onClick={onApprove} className="px-3 py-1 bg-blue-600 rounded text-xs">
          Approve & Run
        </button>
        <button className="px-3 py-1 bg-zinc-700 rounded text-xs">Discard</button>
      </div>
    </div>
  );
}
```

---

## 8. Migration Checklist Mapping (web UI → desktop UI)

| Your existing web component (likely) | Desktop equivalent | Notes |
|---|---|---|
| Browser `<video>` based preview player | Same `<video>` element, just inside Electron's Chromium renderer | Should port almost unchanged |
| Timeline built with absolutely-positioned `<div>` clips | Canvas-based renderer (§3) | Worth the rewrite once clip counts grow — DOM-per-clip gets janky past ~100-200 clips |
| Any `window.location`/routing for "pages" (login, editor, export) | Electron has one window; use in-app view state instead of URL routing for the editor itself | Keep routing only if you still need a marketing/auth web surface separately |
| File upload `<input type="file">` + multipart POST | Native OS file picker via `dialog.showOpenDialog` in main process, direct `fs` read — no upload step | Genuinely simpler than the web version |
| CSS Grid/Flexbox fixed layout | `react-resizable-panels` (§2) | Only needed if you want user-resizable panels like a real NLE; skip if your current fixed layout is intentional |

---

## 9. Open Questions for the Real UI Port

1. What's ClipAI's current frontend framework — plain React, Next.js, something else? (Next.js's SSR/routing features are mostly irrelevant/unwanted in an Electron context — would need stripping down to client-only.)
2. Is your current timeline DOM-based or already canvas-based?
3. Do you have an existing design system/component library (shadcn, MUI, custom) you want to keep, or is visual design still open?
4. How is your Plan/Edit mode currently surfaced in the UI — already a toggle like above, or something else (separate views, separate buttons per action)?
