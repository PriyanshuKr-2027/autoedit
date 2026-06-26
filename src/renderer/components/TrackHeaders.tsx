import React, { useState, useEffect } from 'react';
import { useTimelineStore } from '../store/timelineStore';
import {
  Volume2, VolumeX, Eye, EyeOff, Lock, Unlock, Plus,
  ChevronRight, ChevronDown, Folder, GripVertical
} from 'lucide-react';
import { RULER_HEIGHT } from '../utils/timelineRenderer';
import { isTrackVisible } from '../../shared/utils/timelineHeight';

// Blend Mode abbreviations
const BLEND_MODES = [
  { name: 'normal', label: 'NOR' },
  { name: 'multiply', label: 'MUL' },
  { name: 'screen', label: 'SCR' },
  { name: 'overlay', label: 'OVR' },
  { name: 'hard-light', label: 'HDL' },
  { name: 'soft-light', label: 'SFL' },
  { name: 'difference', label: 'DIF' },
  { name: 'exclusion', label: 'EXC' },
  { name: 'color-dodge', label: 'CDG' },
  { name: 'color-burn', label: 'CBN' },
  { name: 'lighten', label: 'LIT' },
  { name: 'darken', label: 'DKN' },
  { name: 'hue', label: 'HUE' },
  { name: 'saturation', label: 'SAT' },
  { name: 'color', label: 'COL' },
  { name: 'luminosity', label: 'LUM' },
] as const;

export default function TrackHeaders() {
  const timeline = useTimelineStore((state) => state.timeline) || { id: 'timeline-main', width: 1920, height: 1080, fps: 30, tracks: [] };
  const scrollY = useTimelineStore((state) => state.scrollY);
  const selectedClipIds = useTimelineStore((state) => state.selectedClipIds);

  const toggleTrackMute = useTimelineStore((state) => state.toggleTrackMute);
  const toggleTrackHidden = useTimelineStore((state) => state.toggleTrackHidden);
  const toggleTrackLocked = useTimelineStore((state) => state.toggleTrackLocked);
  const updateTrackName = useTimelineStore((state) => state.updateTrackName);
  const addTrack = useTimelineStore((state) => state.addTrack);

  // New setters
  const toggleTrackSolo = useTimelineStore((state) => state.toggleTrackSolo);
  const toggleTrackCollapsed = useTimelineStore((state) => state.toggleTrackCollapsed);
  const updateTrackColor = useTimelineStore((state) => state.updateTrackColor);
  const updateTrackOpacity = useTimelineStore((state) => state.updateTrackOpacity);
  const updateTrackBlendMode = useTimelineStore((state) => state.updateTrackBlendMode);
  const reorderTrack = useTimelineStore((state) => state.reorderTrack);
  const groupSelectedTracks = useTimelineStore((state) => state.groupSelectedTracks);

  // Rename states
  const [editingTrackId, setEditingTrackId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');

  // Drag and drop states for reordering
  const [draggedTrackId, setDraggedTrackId] = useState<string | null>(null);
  const [dragOverTrackId, setDragOverTrackId] = useState<string | null>(null);

  // Blend mode dropdown open state
  const [activeBlendMenuId, setActiveBlendMenuId] = useState<string | null>(null);

  // Context Menu State
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; trackId: string } | null>(null);

  // Close context menu & blend dropdown on click outside
  useEffect(() => {
    const handleClose = () => {
      setContextMenu(null);
      setActiveBlendMenuId(null);
    };
    window.addEventListener('click', handleClose);
    return () => window.removeEventListener('click', handleClose);
  }, []);

  const handleDoubleClick = (trackId: string, currentName: string) => {
    setEditingTrackId(trackId);
    setEditName(currentName);
  };

  const handleRenameCommit = (trackId: string) => {
    if (editName.trim()) {
      updateTrackName(trackId, editName.trim());
    }
    setEditingTrackId(null);
  };

  const handleKeyDown = (e: React.KeyboardEvent, trackId: string) => {
    if (e.key === 'Enter') {
      handleRenameCommit(trackId);
    } else if (e.key === 'Escape') {
      setEditingTrackId(null);
    }
  };

  const anySolo = timeline.tracks.some((t) => t.solo);

  return (
    <div className="w-[240px] h-full bg-[#141416] border-r border-zinc-850 flex flex-col overflow-hidden relative select-none font-sans shrink-0">
      {/* Spacer for ruler height */}
      <div
        style={{ height: `${RULER_HEIGHT}px` }}
        className="w-full bg-[#1b1b1f] border-b border-zinc-800 flex items-center justify-between px-3 shrink-0"
      >
        <span className="text-[9px] text-zinc-555 uppercase tracking-widest font-bold">Layers / Tracks</span>
        <button
          onClick={() => {
            const videoIds = timeline.tracks.filter(t => t.type === 'video' && !t.isGroup).map(t => t.id);
            if (videoIds.length > 0) groupSelectedTracks(videoIds);
          }}
          title="Group All Video Tracks"
          className="text-[9px] bg-zinc-800 hover:bg-zinc-700 text-zinc-300 px-1.5 py-0.5 rounded border border-zinc-700/50 transition-colors"
        >
          Group
        </button>
      </div>

      {/* Tracks column */}
      <div className="flex-1 overflow-y-auto relative scrollbar-thin">
        <div
          style={{ transform: `translateY(-${scrollY}px)` }}
          className="transition-transform duration-75"
        >
          {timeline.tracks.map((track, index) => {
            if (!isTrackVisible(track, timeline.tracks)) return null;

            const isMuted = track.muted;
            const isHidden = track.hidden;
            const isLocked = track.locked;
            const isSolo = track.solo;
            const isCollapsed = track.collapsed;
            const trackColor = track.color || (track.type === 'video' ? '#4f46e5' : '#059669');
            const trackOpacityVal = track.trackOpacity !== undefined ? Math.round(track.trackOpacity * 100) : 100;
            const currentBlendObj = BLEND_MODES.find(m => m.name === track.blendMode) || { label: 'NOR' };

            // Indentation checking
            const isChild = timeline.tracks.some(t => t.isGroup && t.groupedTrackIds?.includes(track.id));

            // Dimming check
            const shouldDim = anySolo && !track.solo;

            // Drag check
            const isDraggingOver = dragOverTrackId === track.id && draggedTrackId !== track.id;

            return (
              <div
                key={track.id}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOverTrackId(track.id);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  if (draggedTrackId && draggedTrackId !== track.id) {
                    reorderTrack(draggedTrackId, index);
                  }
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setContextMenu({
                    x: e.clientX,
                    y: e.clientY,
                    trackId: track.id,
                  });
                }}
                style={{
                  height: isCollapsed ? '24px' : '64px',
                  paddingLeft: isChild ? '12px' : '0px',
                  opacity: shouldDim ? 0.4 : 1.0,
                }}
                className={`w-full border-b border-zinc-850 flex flex-col justify-between bg-[#141416] transition-all relative ${
                  isDraggingOver ? 'bg-zinc-800' : ''
                }`}
              >
                {/* 2px Blue Line Drop Indicator */}
                {isDraggingOver && (
                  <div className="absolute top-0 left-0 right-0 h-[2px] bg-blue-500 z-10 pointer-events-none" />
                )}

                {/* Main Row */}
                <div className="flex items-center justify-between w-full h-full min-w-0 pr-1 select-none">
                  {/* Left side info */}
                  <div className="flex items-center h-full min-w-0 flex-1">
                    {/* Drag Handle */}
                    <div
                      draggable
                      onDragStart={(e) => {
                        setDraggedTrackId(track.id);
                        e.dataTransfer.setData('text/plain', track.id);
                      }}
                      onDragEnd={() => {
                        setDraggedTrackId(null);
                        setDragOverTrackId(null);
                      }}
                      className="w-4 h-full flex items-center justify-center cursor-grab active:cursor-grabbing text-zinc-600 hover:text-zinc-400 shrink-0"
                      title="Drag to reorder track"
                    >
                      <GripVertical className="w-3 h-3" />
                    </div>

                    {/* Color Accent Bar (Clickable) */}
                    <div className="relative w-1 h-full shrink-0 cursor-pointer overflow-hidden mr-1.5">
                      <input
                        type="color"
                        value={trackColor}
                        onChange={(e) => updateTrackColor(track.id, e.target.value)}
                        className="absolute inset-0 opacity-0 cursor-pointer w-full h-full scale-150"
                      />
                      <div className="w-full h-full" style={{ backgroundColor: trackColor }} />
                    </div>

                    {/* Folder Icon for Group */}
                    {track.isGroup && (
                      <Folder className="w-3.5 h-3.5 text-purple-400 mr-1 shrink-0" />
                    )}

                    {/* Track Name */}
                    <div className="min-w-0 flex-1 flex flex-col justify-center">
                      {editingTrackId === track.id ? (
                        <input
                          type="text"
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          onBlur={() => handleRenameCommit(track.id)}
                          onKeyDown={(e) => handleKeyDown(e, track.id)}
                          autoFocus
                          className="bg-zinc-800 text-zinc-100 text-[10px] px-1 py-0.5 rounded border border-blue-500 focus:outline-none w-full"
                        />
                      ) : (
                        <div className="flex flex-col min-w-0 leading-tight">
                          <span
                            onDoubleClick={() => handleDoubleClick(track.id, track.name)}
                            className="text-[10px] font-semibold text-zinc-300 truncate cursor-pointer hover:text-white"
                            title="Double click to rename"
                          >
                            {track.name}
                          </span>
                          {track.isGroup && (
                            <span className="text-[8px] text-purple-400 font-bold leading-none mt-0.5">
                              {track.groupedTrackIds?.length || 0} tracks
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Right side icon group */}
                  <div className="flex items-center gap-0.5 shrink-0 ml-1">
                    {isCollapsed ? (
                      // Only name + expand button when collapsed
                      <button
                        onClick={() => toggleTrackCollapsed(track.id)}
                        className="w-6 h-6 flex items-center justify-center text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800 rounded transition-colors"
                        title="Expand Track"
                      >
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    ) : (
                      // All controls when expanded
                      <>
                        {/* EYE (visibility) */}
                        <button
                          onClick={() => toggleTrackHidden(track.id)}
                          className={`w-6 h-6 flex items-center justify-center rounded transition-colors ${
                            isHidden
                              ? 'text-zinc-650 hover:text-zinc-400'
                              : 'text-blue-400 hover:text-blue-300'
                          }`}
                          title={isHidden ? 'Show Layer' : 'Hide Layer'}
                        >
                          {isHidden ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        </button>

                        {/* SOLO (S) */}
                        <button
                          onClick={() => toggleTrackSolo(track.id)}
                          className={`w-6 h-6 flex items-center justify-center rounded text-[10px] font-bold transition-colors ${
                            isSolo
                              ? 'bg-blue-600 text-white'
                              : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800'
                          }`}
                          title="Solo Track"
                        >
                          S
                        </button>

                        {/* LOCK */}
                        <button
                          onClick={() => toggleTrackLocked(track.id)}
                          className={`w-6 h-6 flex items-center justify-center rounded transition-colors ${
                            isLocked
                              ? 'text-amber-500 hover:text-amber-400'
                              : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800'
                          }`}
                          title={isLocked ? 'Unlock Layer' : 'Lock Layer'}
                        >
                          {isLocked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                        </button>

                        {/* M (mute) - audio only */}
                        {track.type === 'audio' && (
                          <button
                            onClick={() => toggleTrackMute(track.id)}
                            className={`w-6 h-6 flex items-center justify-center rounded transition-colors ${
                              isMuted
                                ? 'text-red-500 hover:text-red-400'
                                : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800'
                            }`}
                            title={isMuted ? 'Unmute' : 'Mute'}
                          >
                            {isMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                          </button>
                        )}

                        {/* BLEND picker dropdown - video only */}
                        {track.type === 'video' && (
                          <div className="relative" onClick={(e) => e.stopPropagation()}>
                            <button
                              onClick={() => setActiveBlendMenuId(activeBlendMenuId === track.id ? null : track.id)}
                              className={`w-10 h-6 flex items-center justify-center gap-0.5 rounded text-[8px] font-bold uppercase transition-colors border ${
                                track.blendMode && track.blendMode !== 'normal'
                                  ? 'bg-blue-900/40 border-blue-500 text-blue-300'
                                  : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800'
                              }`}
                              title="Blend Mode"
                            >
                              <span>{currentBlendObj.label}</span>
                              <span className="text-[6px]">▼</span>
                            </button>

                            {activeBlendMenuId === track.id && (
                              <div className="absolute right-0 top-full mt-1 z-50 bg-zinc-950 border border-zinc-800 p-1.5 rounded-md shadow-2xl grid grid-cols-4 gap-1 w-48">
                                {BLEND_MODES.map((mode) => (
                                  <button
                                    key={mode.name}
                                    onClick={() => {
                                      updateTrackBlendMode(track.id, mode.name);
                                      setActiveBlendMenuId(null);
                                    }}
                                    title={mode.name}
                                    className={`text-[8px] font-bold py-1 px-0.5 rounded border text-center transition-colors truncate ${
                                      track.blendMode === mode.name
                                        ? 'bg-blue-600 border-blue-500 text-white'
                                        : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200'
                                    }`}
                                  >
                                    {mode.label}
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                        )}

                        {/* COLLAPSE button */}
                        <button
                          onClick={() => toggleTrackCollapsed(track.id)}
                          className="w-6 h-6 flex items-center justify-center text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800 rounded transition-colors"
                          title="Collapse Track"
                        >
                          <ChevronDown className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {/* Opacity row - video track only (hidden when collapsed) */}
                {!isCollapsed && track.type === 'video' && (
                  <div className="w-full pl-6 pr-2 pb-1.5 flex items-center gap-1.5 shrink-0 h-4">
                    <span className="text-[8px] text-zinc-550 font-bold shrink-0">OPACITY</span>
                    <input
                      type="range"
                      min="0"
                      max="100"
                      value={trackOpacityVal}
                      onChange={(e) => updateTrackOpacity(track.id, parseFloat(e.target.value) / 100)}
                      className="flex-1 h-[4px] bg-zinc-800 rounded-lg appearance-none cursor-pointer accent-blue-500 focus:outline-none"
                      style={{ height: '4px' }}
                    />
                    <span className="text-[8px] font-mono text-zinc-400 w-6 text-right shrink-0">{trackOpacityVal}%</span>
                  </div>
                )}
              </div>
            );
          })}

          {/* Add Track Button side-by-side row */}
          <div className="grid grid-cols-2 gap-1 p-2 shrink-0 border-b border-zinc-850 bg-[#0f0f10]">
            <button
              onClick={() => addTrack('video')}
              className="h-8 flex items-center justify-center gap-1 bg-zinc-900/40 hover:bg-zinc-800 text-zinc-400 hover:text-zinc-200 transition-colors border border-zinc-800 rounded text-[9px] font-bold uppercase tracking-wider"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>+ Video</span>
            </button>
            <button
              onClick={() => addTrack('audio')}
              className="h-8 flex items-center justify-center gap-1 bg-zinc-900/40 hover:bg-zinc-800 text-zinc-400 hover:text-zinc-200 transition-colors border border-zinc-800 rounded text-[9px] font-bold uppercase tracking-wider"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>+ Audio</span>
            </button>
          </div>
        </div>
      </div>

      {/* Right Click Track Context Menu */}
      {contextMenu && (
        <div
          style={{ top: `${contextMenu.y}px`, left: `${contextMenu.x}px` }}
          className="fixed z-50 bg-zinc-900 border border-zinc-850 rounded shadow-2xl p-1 w-40 text-left font-sans select-none"
          onClick={() => setContextMenu(null)}
        >
          <button
            onClick={() => {
              const tracksWithSelectedClips = new Set<string>();
              tracksWithSelectedClips.add(contextMenu.trackId);
              
              selectedClipIds.forEach((cid) => {
                const tr = timeline.tracks.find((t) => t.clips.some((c) => c.id === cid));
                if (tr && tr.type === 'video' && !tr.isGroup) {
                  tracksWithSelectedClips.add(tr.id);
                }
              });

              const trackIds = Array.from(tracksWithSelectedClips);
              if (trackIds.length > 0) {
                groupSelectedTracks(trackIds);
              }
            }}
            className="w-full text-left px-2 py-1.5 hover:bg-blue-600 text-zinc-250 hover:text-white rounded text-[10px] font-medium transition-colors"
          >
            Group selected tracks
          </button>
        </div>
      )}
    </div>
  );
}
