import React, { useRef, useEffect, useState, useCallback } from 'react';
import { useSubtitleStore } from '../store/subtitleStore';
import { useTimelineStore } from '../store/timelineStore';
import { useMediaStore } from '../store/mediaStore';
import { SubtitleSegment } from '../../shared/types/subtitle';
import { RefreshCw, Plus, Lock, Unlock, Trash2 } from 'lucide-react';

function formatRulerTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  const ms = Math.floor((sec % 1) * 10);
  return `${m}:${String(s).padStart(2, '0')}.${ms}`;
}

export default function SubtitleTimelinePanel() {
  const containerRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(800);
  const [panelHeight, setPanelHeight] = useState(130);
  const [nudgeVal, setNudgeVal] = useState(0.0);
  const [editingSegId, setEditingSegId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');

  // Subtitle Store
  const tracks = useSubtitleStore((s) => s.tracks);
  const activeTrackId = useSubtitleStore((s) => s.activeTrackId);
  const selectedSegmentId = useSubtitleStore((s) => s.selectedSegmentId);
  const isSyncing = useSubtitleStore((s) => s.isSyncing);
  const karaokeMode = useSubtitleStore((s) => s.karaokeMode);
  
  const setSelectedSegmentId = useSubtitleStore((s) => s.setSelectedSegmentId);
  const updateSegment = useSubtitleStore((s) => s.updateSegment);
  const removeSegment = useSubtitleStore((s) => s.removeSegment);
  const addSegment = useSubtitleStore((s) => s.addSegment);
  const shiftAllSegments = useSubtitleStore((s) => s.shiftAllSegments);
  const syncWhisper = useSubtitleStore((s) => s.syncWhisper);

  // Timeline Store
  const scrollX = useTimelineStore((s) => s.scrollX);
  const pixelsPerFrame = useTimelineStore((s) => s.pixelsPerFrame);
  const playheadFrame = useTimelineStore((s) => s.playheadFrame);
  const setCurrentFrame = useTimelineStore((s) => s.setCurrentFrame);
  const fps = useTimelineStore((s) => s.fps) || 30;

  // Media Store
  const assets = useMediaStore((s) => s.assets);
  const videoAsset = assets.find((a) => a.mediaType === 'video');

  const activeTrack = activeTrackId ? tracks[activeTrackId] : null;
  const segments = activeTrack?.segments ?? [];

  // Track resizing of the panel width
  useEffect(() => {
    if (!containerRef.current) return;
    const observer = new ResizeObserver((entries) => {
      for (let entry of entries) {
        setWidth(entry.contentRect.width);
      }
    });
    observer.observe(containerRef.current);
    return () => observer.disconnect();
  }, []);

  // Panel Height Resizing
  const handleResizeMouseDown = (e: React.MouseEvent) => {
    e.preventDefault();
    const startY = e.clientY;
    const startHeight = panelHeight;

    const handleMouseMove = (moveEvent: MouseEvent) => {
      const deltaY = moveEvent.clientY - startY;
      const newHeight = Math.max(80, Math.min(300, startHeight - deltaY));
      setPanelHeight(newHeight);
    };

    const handleMouseUp = () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };

    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);
  };

  // Drag Segment Move/Resize
  const handleSegmentMouseDown = useCallback(
    (e: React.MouseEvent, seg: SubtitleSegment, edge: 'move' | 'start' | 'end') => {
      e.stopPropagation();
      setSelectedSegmentId(seg.id);
      
      const startX = e.clientX;
      const origStart = seg.startSec;
      const origEnd = seg.endSec;
      const pixelsPerSecond = pixelsPerFrame * fps;

      const onMove = (mv: MouseEvent) => {
        const dx = mv.clientX - startX;
        const dt = dx / pixelsPerSecond;

        if (edge === 'move') {
          const newStart = Math.max(0, origStart + dt);
          const newEnd = newStart + (origEnd - origStart);
          updateSegment(activeTrackId!, seg.id, { startSec: newStart, endSec: newEnd });
        } else if (edge === 'start') {
          const newStart = Math.max(0, Math.min(origStart + dt, origEnd - 0.1));
          updateSegment(activeTrackId!, seg.id, { startSec: newStart });
        } else {
          const newEnd = Math.max(origEnd + dt, origStart + 0.1);
          updateSegment(activeTrackId!, seg.id, { endSec: newEnd });
        }
      };

      const onUp = () => {
        document.removeEventListener('mousemove', onMove);
        document.removeEventListener('mouseup', onUp);
      };

      document.addEventListener('mousemove', onMove);
      document.addEventListener('mouseup', onUp);
    },
    [activeTrackId, pixelsPerFrame, fps, updateSegment, setSelectedSegmentId]
  );

  // Ruler Seeking
  const handleRulerClick = (e: React.MouseEvent) => {
    if (!containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const clickedFrame = scrollX + x / pixelsPerFrame;
    setCurrentFrame(Math.round(clickedFrame));
  };

  // Add Segment at Playhead
  const handleAddSegment = () => {
    if (!activeTrackId) return;
    const playheadSec = playheadFrame / fps;
    const newSeg: SubtitleSegment = {
      id: `seg-${Math.random().toString(36).substring(2, 9)}`,
      startSec: playheadSec,
      endSec: playheadSec + 2.0,
      text: 'New subtitle segment',
    };
    addSegment(activeTrackId, newSeg);
  };

  // Re-sync whole track
  const handleAutoResync = async () => {
    if (!videoAsset || isSyncing) return;
    await syncWhisper(videoAsset.id, videoAsset.path);
  };

  // Calculations for visible Ruler Ticks
  const pixelsPerSecond = pixelsPerFrame * fps;
  const startSec = scrollX / fps;
  const endSec = (scrollX + width / pixelsPerFrame) / fps;

  let tickInterval = 5;
  if (pixelsPerSecond > 120) tickInterval = 1;
  else if (pixelsPerSecond > 60) tickInterval = 2;
  else if (pixelsPerSecond < 15) tickInterval = 10;
  else if (pixelsPerSecond < 5) tickInterval = 30;

  const firstTick = Math.ceil(startSec / tickInterval) * tickInterval;
  const ticks = [];
  for (let t = firstTick; t <= endSec; t += tickInterval) {
    const x = (t * fps - scrollX) * pixelsPerFrame;
    ticks.push({ time: t, x });
  }

  // Playhead coordinates
  const playheadX = (playheadFrame - scrollX) * pixelsPerFrame;
  const isPlayheadVisible = playheadX >= 0 && playheadX <= width;

  return (
    <div
      className="w-full flex flex-col bg-zinc-900 border-t border-zinc-800 relative select-none shrink-0"
      style={{ height: panelHeight }}
    >
      {/* Top resize handle */}
      <div
        className="absolute -top-1 left-0 right-0 h-2 cursor-ns-resize bg-transparent hover:bg-blue-500/40 transition-colors z-30"
        onMouseDown={handleResizeMouseDown}
      />

      {/* Panel Toolbar Header */}
      <div className="h-7 bg-zinc-950 px-3 border-b border-zinc-850 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2">
          <span className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider">Subtitles</span>
          {activeTrack && (
            <span className="text-[9px] text-zinc-600 bg-zinc-900 border border-zinc-800 px-1.5 py-0.5 rounded font-mono">
              {activeTrack.name}
            </span>
          )}
        </div>

        {activeTrackId && (
          <div className="flex items-center gap-3">
            {/* Shift all control */}
            <div className="flex items-center gap-1">
              <span className="text-[9px] text-zinc-500 font-medium">Shift All:</span>
              <input
                type="number"
                step="0.1"
                value={nudgeVal}
                onChange={(e) => setNudgeVal(parseFloat(e.target.value) || 0)}
                className="w-12 text-center text-[9px] font-mono bg-zinc-900 border border-zinc-800 rounded px-1 py-0.5 text-zinc-300 focus:outline-none"
              />
              <button
                onClick={() => {
                  if (nudgeVal !== 0) {
                    shiftAllSegments(activeTrackId, nudgeVal);
                    setNudgeVal(0.0);
                  }
                }}
                className="bg-zinc-850 hover:bg-zinc-800 text-[9px] font-bold px-2 py-0.5 rounded border border-zinc-800 transition-colors"
              >
                Apply
              </button>
            </div>

            {/* Auto-Resync */}
            <button
              onClick={handleAutoResync}
              disabled={!videoAsset || isSyncing}
              className="flex items-center gap-1 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-[9px] font-bold px-2.5 py-0.5 rounded transition-colors"
            >
              {isSyncing ? (
                <RefreshCw className="w-2.5 h-2.5 animate-spin" />
              ) : (
                <RefreshCw className="w-2.5 h-2.5" />
              )}
              {isSyncing ? 'Syncing...' : 'Auto-Resync'}
            </button>

            {/* Add Segment */}
            <button
              onClick={handleAddSegment}
              className="flex items-center gap-1 bg-zinc-850 hover:bg-zinc-800 text-zinc-200 text-[9px] font-bold px-2.5 py-0.5 rounded border border-zinc-800 transition-colors"
            >
              <Plus className="w-2.5 h-2.5" />
              Add Segment
            </button>
          </div>
        )}
      </div>

      {/* Main timeline canvas container */}
      <div ref={containerRef} className="flex-1 w-full relative overflow-hidden min-h-0 bg-zinc-950">
        
        {/* Ruler area (20px) */}
        <div
          className="h-5 w-full bg-zinc-900/50 border-b border-zinc-900 relative cursor-crosshair"
          onClick={handleRulerClick}
        >
          {ticks.map((tick, i) => (
            <div
              key={i}
              className="absolute top-0 bottom-0 border-l border-zinc-800/80 text-[8px] font-mono text-zinc-500 pl-1 pt-0.5 select-none pointer-events-none"
              style={{ left: tick.x }}
            >
              {formatRulerTime(tick.time)}
            </div>
          ))}
        </div>

        {/* Waveform placeholder area (30px) */}
        <div className="relative h-[24px] bg-zinc-950 flex items-center justify-center border-b border-zinc-900 overflow-hidden select-none pointer-events-none">
          <svg className="absolute inset-0 w-full h-full opacity-10" preserveAspectRatio="none">
            <path d="M0,12 Q50,2 100,12 T200,12 T300,12 T400,12 T500,12 T600,12 T700,12 T800,12 T900,12 T1000,12 T1100,12 T1200,12 T1300,12 T1400,12 T1500,12 T1600,12 T1700,12 T1800,12 T1900,12 T2000,12 L2000,24 L0,24 Z" fill="currentColor" className="text-blue-500" />
          </svg>
          <span className="text-[8px] uppercase tracking-widest text-zinc-700 font-bold">Audio Waveform (Reference)</span>
        </div>

        {/* Subtitle track blocks area */}
        <div className="absolute top-[44px] bottom-0 left-0 right-0 overflow-hidden relative">
          
          {segments.map((seg) => {
            const left = (seg.startSec * fps - scrollX) * pixelsPerFrame;
            const blockWidth = (seg.endSec - seg.startSec) * fps * pixelsPerFrame;
            const isSelected = seg.id === selectedSegmentId;

            // Render word timing blocks in Karaoke Mode
            const hasWords = karaokeMode && seg.words && seg.words.length > 0;

            return (
              <div
                key={seg.id}
                className="absolute top-1 bottom-1 rounded flex flex-col justify-between overflow-hidden group select-none cursor-pointer"
                style={{
                  left: `${left}px`,
                  width: `${Math.max(blockWidth, 8)}px`,
                  background: isSelected
                    ? 'linear-gradient(to bottom, #1e3a8a 0%, #172554 100%)'
                    : 'linear-gradient(to bottom, #18181b 0%, #09090b 100%)',
                  border: isSelected ? '1.5px solid #3b82f6' : '1px solid border-zinc-800',
                  boxShadow: isSelected ? '0 0 10px rgba(59, 130, 246, 0.25)' : 'none',
                  zIndex: isSelected ? 10 : 2,
                }}
                onMouseDown={(e) => handleSegmentMouseDown(e, seg, 'move')}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  setEditingSegId(seg.id);
                  setEditingText(seg.text);
                }}
              >
                {/* Left trim handle */}
                <div
                  className="absolute left-0 top-0 bottom-0 w-1.5 cursor-ew-resize opacity-0 group-hover:opacity-100 bg-white/20 rounded-l transition-opacity z-20"
                  onMouseDown={(e) => {
                    e.stopPropagation();
                    handleSegmentMouseDown(e, seg, 'start');
                  }}
                />

                {/* Main Content Area */}
                {editingSegId === seg.id ? (
                  <textarea
                    autoFocus
                    value={editingText}
                    onChange={(e) => setEditingText(e.target.value)}
                    onBlur={() => {
                      updateSegment(activeTrackId!, seg.id, { text: editingText });
                      setEditingSegId(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        updateSegment(activeTrackId!, seg.id, { text: editingText });
                        setEditingSegId(null);
                      } else if (e.key === 'Escape') {
                        setEditingSegId(null);
                      }
                    }}
                    className="absolute inset-0 bg-zinc-950 text-white text-[9px] p-1 border border-blue-500 rounded z-30 focus:outline-none resize-none font-sans"
                    onClick={(e) => e.stopPropagation()}
                    onMouseDown={(e) => e.stopPropagation()}
                  />
                ) : hasWords ? (
                  <div className="flex-1 w-full h-full flex relative select-none">
                    {seg.words!.map((w, wIdx) => {
                      const wLeft = (w.startSec - seg.startSec) * fps * pixelsPerFrame;
                      const wWidth = (w.endSec - w.startSec) * fps * pixelsPerFrame;

                      // Color based on confidence
                      let confColor = 'bg-zinc-600/60 text-zinc-300';
                      if (w.confidence !== undefined) {
                        if (w.confidence >= 0.8) confColor = 'bg-emerald-600/70 text-emerald-100';
                        else if (w.confidence >= 0.5) confColor = 'bg-amber-600/70 text-amber-100';
                        else confColor = 'bg-red-600/70 text-red-100';
                      }

                      return (
                        <div
                          key={wIdx}
                          className={`absolute top-0 bottom-0 border-r border-zinc-950/45 px-0.5 flex items-center justify-center overflow-hidden font-sans ${confColor}`}
                          style={{
                            left: `${wLeft}px`,
                            width: `${Math.max(wWidth, 2)}px`,
                          }}
                          title={`Word: "${w.word}" (Confidence: ${w.confidence ? Math.round(w.confidence * 100) + '%' : 'N/A'})`}
                        >
                          <span className="text-[7.5px] font-semibold truncate select-none pointer-events-none">
                            {w.word}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="flex-1 w-full h-full px-1.5 py-0.5 flex items-center min-w-0">
                    <span className="text-[9px] text-zinc-300 truncate pointer-events-none select-none">
                      {seg.text}
                    </span>
                  </div>
                )}

                {/* Right trim handle */}
                <div
                  className="absolute right-0 top-0 bottom-0 w-1.5 cursor-ew-resize opacity-0 group-hover:opacity-100 bg-white/20 rounded-r transition-opacity z-20"
                  onMouseDown={(e) => {
                    e.stopPropagation();
                    handleSegmentMouseDown(e, seg, 'end');
                  }}
                />
              </div>
            );
          })}

        </div>

        {/* Red Playhead line */}
        {isPlayheadVisible && (
          <div
            className="absolute top-0 bottom-0 w-px bg-red-500 z-30 pointer-events-none"
            style={{ left: `${playheadX}px` }}
          >
            <div className="w-1.5 h-1.5 bg-red-500 rounded-full absolute -top-0.5 -left-[2px]" />
          </div>
        )}

      </div>
    </div>
  );
}
