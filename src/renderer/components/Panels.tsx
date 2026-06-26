import React, { useRef, useState, useEffect } from 'react';
import { useMediaStore } from '../store/mediaStore';
import { useTimelineStore } from '../store/timelineStore';
import { useMotionGraphicStore } from '../store/motionGraphicStore';
import { usePlayback } from '../hooks/usePlayback';
import LibraryTab from './LibraryTab';
import StockTab from './StockTab';
import CaptionsTab from './CaptionsTab';
import VoiceoverPanel from './VoiceoverPanel';
import TransformOverlay from './TransformOverlay';
import PlaybackControls from './PlaybackControls';
import InspectorTabs from './InspectorTabs';
import TimelineToolbar from './TimelineToolbar';
import TrackHeaders from './TrackHeaders';
import TimelineCanvas from './TimelineCanvas';
import JobQueueMonitor from './JobQueueMonitor';
import { Film } from 'lucide-react';
import KeyframeLane from './KeyframeLane';
import CompositorCanvas from './CompositorCanvas';
import { useSubtitleStore } from '../store/subtitleStore';
import SubtitleTimelinePanel from './SubtitleTimelinePanel';
import MotionGraphicEditor from './MotionGraphicEditor';
import MotionGraphicRenderer from './MotionGraphicRenderer';

export function MediaPanel() {
  const activeTab = useMediaStore((state) => state.activeTab);
  const setActiveTab = useMediaStore((state) => state.setActiveTab);

  const renderActiveTab = () => {
    switch (activeTab) {
      case 'library':
        return <LibraryTab />;
      case 'stock':
        return <StockTab />;
      case 'captions':
        return <CaptionsTab />;
      case 'voiceover':
        return <VoiceoverPanel />;
      default:
        return <LibraryTab />;
    }
  };

  const tabs: { id: 'library' | 'stock' | 'captions' | 'voiceover'; label: string }[] = [
    { id: 'library', label: 'Library' },
    { id: 'stock', label: 'Stock' },
    { id: 'captions', label: 'Captions' },
    { id: 'voiceover', label: 'Voiceover' },
  ];

  return (
    <div className="w-full h-full bg-zinc-900 flex flex-col overflow-hidden select-none">
      {/* Sticky Tab Bar */}
      <div className="flex border-b border-zinc-700 bg-zinc-900 sticky top-0 z-10">
        {tabs.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`text-xs uppercase tracking-wider px-3 py-2 border-b-2 font-semibold transition-all duration-150 ${
                isActive
                  ? 'border-[#3b82f6] text-[#3b82f6]'
                  : 'border-transparent text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Sub-component Area */}
      <div className="flex-1 min-h-0 relative">
        {renderActiveTab()}
      </div>
    </div>
  );
}

export function PreviewPanel() {
  const videoRef = usePlayback();
  const canvasRef = useRef<HTMLDivElement>(null);
  const hasClips = useTimelineStore((state) => state.clips.length > 0);
  const playheadFrame = useTimelineStore((state) => state.playheadFrame);
  const fps = useTimelineStore((state) => state.fps);
  const timeline = useTimelineStore((state) => state.timeline) || { id: 'timeline-main', width: 1920, height: 1080, fps: 30, tracks: [] };
  const graphics = useMotionGraphicStore((state) => state.graphics);

  const [canvasHeight, setCanvasHeight] = useState(0);

  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;

    setCanvasHeight(el.clientHeight);

    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.contentRect) {
          setCanvasHeight(entry.contentRect.height);
        }
      }
    });
    observer.observe(el);

    return () => {
      observer.disconnect();
    };
  }, []);

  const activeMotionGraphicClips = timeline.tracks.flatMap((track) => {
    if (track.hidden) return [];
    return track.clips.filter((clip) => {
      if (clip.mediaType !== 'motionGraphic') return false;
      const endFrame = clip.startFrame + clip.durationFrames;
      return playheadFrame >= clip.startFrame && playheadFrame < endFrame;
    });
  });

  return (
    <div className="w-full h-full flex flex-col bg-black overflow-hidden relative select-none">
      {/* Centered video canvas area */}
      <div className="flex-1 w-full flex items-center justify-center p-4 bg-black relative">
        <div
          ref={canvasRef}
          className="relative aspect-video max-w-[90%] max-h-[90%] w-full h-full bg-zinc-950 border border-zinc-900 flex items-center justify-center overflow-hidden shadow-2xl"
          style={{ aspectRatio: '16 / 9' }}
        >
          <video
            ref={videoRef}
            className={`w-full h-full object-contain pointer-events-none ${hasClips ? 'block' : 'hidden'}`}
          />

          {hasClips && (
            <CompositorCanvas containerRef={canvasRef} />
          )}

          {activeMotionGraphicClips.map((clip) => {
            const graphic = graphics[clip.id] || clip.motionGraphicData;
            if (!graphic) return null;
            return (
              <MotionGraphicRenderer
                key={clip.id}
                graphic={graphic}
                clip={clip}
                currentTimeSec={playheadFrame / fps}
                fps={fps}
                canvasHeight={canvasHeight}
              />
            );
          })}

          {!hasClips && (
            <div className="flex flex-col items-center justify-center gap-3 select-none pointer-events-none">
              <div
                className="flex items-center justify-center rounded-xl shadow-lg"
                style={{
                  width: 64,
                  height: 64,
                  background: 'linear-gradient(135deg, #3b82f6, #8b5cf6)',
                }}
              >
                <Film className="text-white w-8 h-8" />
              </div>
              <div className="text-lg font-bold text-zinc-200 tracking-wider">ClipAI</div>
              <div className="text-xs text-zinc-500">Active Preview Monitor</div>
            </div>
          )}

          {/* Absolutely positioned TransformOverlay on top of the video element */}
          <TransformOverlay canvasRef={canvasRef} />
        </div>
      </div>

      {/* Playback controls bar at the very bottom of the panel */}
      <PlaybackControls />
    </div>
  );
}

export function InspectorPanel() {
  const selectedClipIds = useTimelineStore((state) => state.selectedClipIds);
  const clips = useTimelineStore((state) => state.clips);
  const totalFrames = useTimelineStore((state) => state.totalFrames);
  const fps = useTimelineStore((state) => state.fps);
  const editingGraphicId = useMotionGraphicStore((state) => state.editingGraphicId);

  const [inspectorTab, setInspectorTab] = useState<'video' | 'audio' | 'text' | 'fx' | 'ai'>('video');
  const [editorMode, setEditorMode] = useState(true);

  const selectedClips = clips.filter((c) => selectedClipIds.includes(c.id));

  // Auto-enable editorMode when a motionGraphic clip is selected
  useEffect(() => {
    if (editingGraphicId) {
      setEditorMode(true);
    }
  }, [editingGraphicId]);

  // Auto-select tab when selection changes
  useEffect(() => {
    if (selectedClips.length === 0) return;
    const allAudio = selectedClips.every((c) => c.mediaType === 'audio');
    const allText = selectedClips.every((c) => c.mediaType === 'text');
    
    if (allAudio) {
      setInspectorTab('audio');
    } else if (allText) {
      setInspectorTab('text');
    } else {
      setInspectorTab('video');
    }
  }, [selectedClipIds]);

  const durationSec = Math.floor(totalFrames / fps);

  const formatDuration = (sec: number) => {
    const ss = sec % 60;
    const mm = Math.floor(sec / 60) % 60;
    const hh = Math.floor(sec / 3600);
    const pad = (num: number) => num.toString().padStart(2, '0');
    return `${pad(hh)}:${pad(mm)}:${pad(ss)}`;
  };

  // Show MotionGraphicEditor if a motionGraphic clip is selected and editorMode is on
  if (editingGraphicId && editorMode) {
    return (
      <MotionGraphicEditor onBackToInspector={() => setEditorMode(false)} />
    );
  }

  if (selectedClipIds.length === 0) {
    return (
      <div className="w-full h-full bg-zinc-900 flex flex-col p-4 text-left select-none">
        <h3 className="text-xs uppercase text-zinc-500 mb-3 font-semibold tracking-wider">Project</h3>
        <div className="flex flex-col gap-3">
          <div className="flex justify-between items-center py-1 border-b border-zinc-700/40">
            <span className="text-xs text-zinc-400">Resolution</span>
            <span className="text-xs font-mono text-zinc-300">1920 × 1080</span>
          </div>
          <div className="flex justify-between items-center py-1 border-b border-zinc-700/40">
            <span className="text-xs text-zinc-400">Frame Rate (FPS)</span>
            <span className="text-xs font-mono text-zinc-300">{fps}</span>
          </div>
          <div className="flex justify-between items-center py-1">
            <span className="text-xs text-zinc-400">Duration</span>
            <span className="text-xs font-mono text-zinc-300">{formatDuration(durationSec)}</span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full h-full flex flex-col justify-between overflow-hidden relative select-none bg-zinc-900">
      <div className="flex-1 overflow-hidden">
        <InspectorTabs activeTab={inspectorTab} setActiveTab={setInspectorTab} />
      </div>
      <KeyframeLane />
    </div>
  );
}

import { AgentPanel as AgentPanelView } from './AgentPanel';

export function AgentPanel() {
  return <AgentPanelView />;
}

export function TimelinePanel() {
  const activeTab = useMediaStore((s) => s.activeTab);
  const activeTrackId = useSubtitleStore((s) => s.activeTrackId);
  const showSubtitleStrip = activeTab === 'captions' && activeTrackId !== null;
  const timeline = useTimelineStore((state) => state.timeline) || { id: 'timeline-main', width: 1920, height: 1080, fps: 30, tracks: [] };

  return (
    <div className="w-full h-full flex flex-col bg-zinc-900 overflow-hidden relative select-none">
      {/* Top Toolbar — always visible */}
      <TimelineToolbar />

      {/* Main Track Area */}
      {timeline.tracks.length === 0 ? (
        <div className="flex-1 w-full flex flex-col items-center justify-center gap-4 text-zinc-500 bg-zinc-900 border-t border-zinc-800">
          <div className="text-4xl">🎬</div>
          <div className="text-lg font-medium text-zinc-400">No clips yet</div>
          <div className="text-sm">Drag video files here or double-click assets in the Media Panel</div>
          <button
            className="mt-2 px-4 py-2 bg-blue-600 text-white rounded-lg text-sm hover:bg-blue-500 cursor-pointer transition-colors"
            onClick={() => document.getElementById('media-import-trigger')?.click()}
          >
            Import Media
          </button>
        </div>
      ) : (
        <div className="flex-1 w-full flex overflow-hidden relative min-h-0">
          {/* Left Track Headers */}
          <TrackHeaders />

          {/* Right Canvas Area */}
          <TimelineCanvas />
        </div>
      )}

      {/* Subtitles Timeline strip at the bottom */}
      {showSubtitleStrip && <SubtitleTimelinePanel />}

      {/* Floating Job Queue Monitor */}
      <JobQueueMonitor />
    </div>
  );
}
