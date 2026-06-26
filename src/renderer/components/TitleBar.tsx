import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useProjectStore } from '../store/projectStore';
import { useTimelineStore } from '../store/timelineStore';
import { useLayoutStore } from '../store/layoutStore';
import { useMediaStore } from '../store/mediaStore';
import { Clip, Track } from '../../shared/types/timeline';
import AgentConnections from './AgentConnections';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import {
  Film, MousePointer, Scissors, Flag, Sparkles, Type, Square,
  Magnet, RefreshCw, Minus, Plus, HelpCircle, Settings, Rocket,
  ChevronDown
} from 'lucide-react';

export default function TitleBar() {
  const projectName = useProjectStore((s) => s.projectName);
  const isDirty = useProjectStore((s) => s.isDirty);
  const saveProject = useProjectStore((s) => s.saveProject);
  const saveProjectAs = useProjectStore((s) => s.saveProjectAs);
  const openProject = useProjectStore((s) => s.openProject);
  const newProject = useProjectStore((s) => s.newProject);
  const setProjectName = useProjectStore((s) => s.setProjectName);
  const setIsDirty = useProjectStore((s) => s.setIsDirty);

  // Timeline store states
  const tool = useTimelineStore((state) => state.tool);
  const setTool = useTimelineStore((state) => state.setTool);
  const pixelsPerFrame = useTimelineStore((state) => state.pixelsPerFrame);
  const setPixelsPerFrame = useTimelineStore((state) => state.setPixelsPerFrame);
  const snapEnabled = useTimelineStore((state) => state.snapEnabled);
  const setSnapEnabled = useTimelineStore((state) => state.setSnapEnabled);
  const rippleEnabled = useTimelineStore((state) => state.rippleEnabled);
  const setRippleEnabled = useTimelineStore((state) => state.setRippleEnabled);
  const inPoint = useTimelineStore((state) => state.inPoint);
  const setInPoint = useTimelineStore((state) => state.setInPoint);
  const outPoint = useTimelineStore((state) => state.outPoint);
  const setOutPoint = useTimelineStore((state) => state.setOutPoint);

  // Layout dialogs
  const setPreferencesOpen = useLayoutStore((s) => s.setPreferencesOpen);
  const toggleShortcutsHelp = useLayoutStore((s) => s.toggleShortcutsHelp);
  const setExportDialogOpen = useLayoutStore((s) => s.setExportDialogOpen);

  // Project Rename State
  const [isEditing, setIsEditing] = useState(false);
  const [editValue, setEditValue] = useState(projectName);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isEditing) {
      setEditValue(projectName);
      setTimeout(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      }, 50);
    }
  }, [isEditing, projectName]);

  const handleRenameCommit = () => {
    if (editValue.trim() && editValue.trim() !== projectName) {
      setProjectName(editValue.trim());
      setIsDirty(true);
    }
    setIsEditing(false);
  };

  const handleRenameKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      handleRenameCommit();
    } else if (e.key === 'Escape') {
      setIsEditing(false);
    }
  };

  // Menu action wrappers
  const handleSave = useCallback(() => {
    saveProject();
  }, [saveProject]);

  const handleSaveAs = useCallback(() => {
    saveProjectAs();
  }, [saveProjectAs]);

  const handleOpen = useCallback(() => {
    openProject();
  }, [openProject]);

  const handleNewProject = useCallback(() => {
    newProject();
  }, [newProject]);

  const handleUndo = useCallback(() => {
    useTimelineStore.getState().undo();
  }, []);

  const handleRedo = useCallback(() => {
    useTimelineStore.getState().redo();
  }, []);

  const handleSelectAll = useCallback(() => {
    useTimelineStore.getState().selectAll();
  }, []);

  const handleCopy = useCallback(() => {
    useTimelineStore.getState().copyClips();
  }, []);

  const handleCut = useCallback(() => {
    const store = useTimelineStore.getState();
    store.copyClips();
    store.deleteSelected();
  }, []);

  const handlePaste = useCallback(() => {
    useTimelineStore.getState().pasteClips();
  }, []);

  // Text and Shape addition
  const handleAddText = useCallback(() => {
    const timeline = useTimelineStore.getState().timeline || { id: 'timeline-main', width: 1920, height: 1080, fps: 30, tracks: [] };
    const playheadFrame = useTimelineStore.getState().playheadFrame;
    const fps = useTimelineStore.getState().fps;
    const duration = 3 * fps; // 3s

    // Find non-overlapping, unlocked video track
    let targetTrack = timeline.tracks.find(
      (t) =>
        t.type === 'video' &&
        !t.locked &&
        !t.clips.some(
          (c) =>
            Math.max(c.startFrame, playheadFrame) <
            Math.min(c.startFrame + c.durationFrames, playheadFrame + duration)
        )
    );

    if (!targetTrack) {
      const videoTracks = timeline.tracks.filter((t) => t.type === 'video');
      const trackId = `track-v-${Math.random().toString(36).substring(2, 9)}`;
      useTimelineStore.getState().addTrack('video', `Video ${videoTracks.length + 1}`);
      const updatedTracks = useTimelineStore.getState().timeline.tracks;
      targetTrack = updatedTracks[updatedTracks.length - 1];
    }

    const clipId = `clip-text-${Math.random().toString(36).substring(2, 9)}`;
    const newClip: Clip = {
      id: clipId,
      name: 'Text Clip',
      mediaRef: `mock-text-${clipId}`,
      mediaType: 'text',
      startFrame: playheadFrame,
      durationFrames: duration,
      trimStartFrame: 0,
      speed: 1.0,
      opacity: 1.0,
      volume: 1.0,
      fadeInFrames: 0,
      fadeOutFrames: 0,
      transform: { centerX: 0.5, centerY: 0.5, width: 0.5, height: 0.2, rotation: 0 },
      crop: { x: 0, y: 0, width: 1, height: 1 },
      textContent: 'Add Text Here',
      textStyle: {
        fontFamily: 'Inter',
        fontSize: 48,
        color: '#ffffff',
        alignment: 'center',
        bold: true,
        italic: false,
      },
    };

    useTimelineStore.getState().addClip(targetTrack.id, newClip);
    useTimelineStore.getState().setSelectedClipId(clipId);
  }, []);

  const handleAddShape = useCallback(() => {
    const timeline = useTimelineStore.getState().timeline || { id: 'timeline-main', width: 1920, height: 1080, fps: 30, tracks: [] };
    const playheadFrame = useTimelineStore.getState().playheadFrame;
    const fps = useTimelineStore.getState().fps;
    const duration = 3 * fps; // 3s

    // Find non-overlapping, unlocked video track
    let targetTrack = timeline.tracks.find(
      (t) =>
        t.type === 'video' &&
        !t.locked &&
        !t.clips.some(
          (c) =>
            Math.max(c.startFrame, playheadFrame) <
            Math.min(c.startFrame + c.durationFrames, playheadFrame + duration)
        )
    );

    if (!targetTrack) {
      const videoTracks = timeline.tracks.filter((t) => t.type === 'video');
      const trackId = `track-v-${Math.random().toString(36).substring(2, 9)}`;
      useTimelineStore.getState().addTrack('video', `Video ${videoTracks.length + 1}`);
      const updatedTracks = useTimelineStore.getState().timeline.tracks;
      targetTrack = updatedTracks[updatedTracks.length - 1];
    }

    const clipId = `clip-shape-${Math.random().toString(36).substring(2, 9)}`;
    const newClip: Clip = {
      id: clipId,
      name: 'Shape Clip',
      mediaRef: `mock-shape-${clipId}`,
      mediaType: 'motionGraphic',
      startFrame: playheadFrame,
      durationFrames: duration,
      trimStartFrame: 0,
      speed: 1.0,
      opacity: 1.0,
      volume: 1.0,
      fadeInFrames: 0,
      fadeOutFrames: 0,
      transform: { centerX: 0.5, centerY: 0.5, width: 0.3, height: 0.3, rotation: 0 },
      crop: { x: 0, y: 0, width: 1, height: 1 },
      motionGraphicData: {
        id: clipId,
        name: 'Default Rectangle',
        category: 'lower-thirds',
        elements: [
          {
            id: `shape-el-${Math.random().toString(36).substring(2, 9)}`,
            type: 'shape',
            name: 'Rectangle',
            x: 0.5,
            y: 0.5,
            width: 0.8,
            height: 0.8,
            rotation: 0,
            opacity: 1,
            zIndex: 1,
            shape: {
              kind: 'rectangle',
              fill: '#3b82f6',
              borderRadius: 0.1,
            },
          },
        ],
      },
    };

    useTimelineStore.getState().addClip(targetTrack.id, newClip);
    useTimelineStore.getState().setSelectedClipId(clipId);
  }, []);

  // Keyboard listener inside TitleBar (Cmd+S, Cmd+O, preferences)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      // Don't fire if focused on inputs
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }

      const isCmdOrCtrl = e.metaKey || e.ctrlKey;
      if (!isCmdOrCtrl) return;

      const key = e.key.toLowerCase();

      if (key === 's' && e.shiftKey) {
        e.preventDefault();
        handleSaveAs();
        return;
      }
      if (key === 's') {
        e.preventDefault();
        handleSave();
        return;
      }
      if (key === 'o') {
        e.preventDefault();
        handleOpen();
        return;
      }
      if (key === ',') {
        e.preventDefault();
        setPreferencesOpen(true);
        return;
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleSave, handleSaveAs, handleOpen, setPreferencesOpen]);

  // Dropdown style classes
  const menuTriggerStyle = "flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/40 rounded transition-all cursor-pointer outline-none select-none";
  const dropdownContentStyle = "z-[200] min-w-[180px] rounded-lg border border-zinc-800 bg-zinc-950 p-1 shadow-2xl overflow-hidden animate-in fade-in slide-in-from-top-1 duration-100";
  const dropdownItemStyle = "flex items-center justify-between px-3 py-1.5 text-[11px] font-medium text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100 rounded cursor-pointer outline-none transition-colors";
  const shortcutStyle = "text-[9px] text-zinc-650 font-mono ml-4 font-semibold uppercase";

  return (
    <div
      className="w-full flex items-center justify-between px-4 py-0 select-none z-50 bg-zinc-950 border-b border-zinc-800 relative"
      style={{
        height: '32px',
        // @ts-ignore — Electron-specific CSS property
        WebkitAppRegion: 'drag',
      }}
    >
      {/* LEFT GROUP: Logo & Menus */}
      <div
        className="flex items-center gap-1.5"
        // @ts-ignore — Electron-specific CSS property
        style={{ WebkitAppRegion: 'no-drag' }}
      >
        {/* ClipAI Logo mark */}
        <div
          className="flex items-center justify-center rounded mr-2"
          style={{
            width: 20,
            height: 20,
            background: 'linear-gradient(135deg, #3b82f6, #8b5cf6)',
          }}
        >
          <Film className="text-white" style={{ width: 11, height: 11 }} />
        </div>

        {/* [File ▾] Dropdown Menu */}
        <DropdownMenu.Root>
          <DropdownMenu.Trigger className={menuTriggerStyle}>
            File <ChevronDown className="w-3 h-3 text-zinc-500" />
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content sideOffset={4} align="start" className={dropdownContentStyle}>
              <DropdownMenu.Item className={dropdownItemStyle} onSelect={handleNewProject}>
                New Project
              </DropdownMenu.Item>
              <DropdownMenu.Item className={dropdownItemStyle} onSelect={handleOpen}>
                Open Project...
              </DropdownMenu.Item>
              <DropdownMenu.Separator className="my-1 border-t border-zinc-900" />
              <DropdownMenu.Item className={dropdownItemStyle} onSelect={handleSave}>
                <span>Save</span>
                <span className={shortcutStyle}>Cmd+S</span>
              </DropdownMenu.Item>
              <DropdownMenu.Item className={dropdownItemStyle} onSelect={handleSaveAs}>
                <span>Save As...</span>
                <span className={shortcutStyle}>Cmd+Shift+S</span>
              </DropdownMenu.Item>
              <DropdownMenu.Separator className="my-1 border-t border-zinc-900" />
              <DropdownMenu.Item className={dropdownItemStyle} onSelect={() => setExportDialogOpen(true)}>
                <span>Export Video</span>
                <span className={shortcutStyle}>Cmd+E</span>
              </DropdownMenu.Item>
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>

        {/* [Edit ▾] Dropdown Menu */}
        <DropdownMenu.Root>
          <DropdownMenu.Trigger className={menuTriggerStyle}>
            Edit <ChevronDown className="w-3 h-3 text-zinc-500" />
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content sideOffset={4} align="start" className={dropdownContentStyle}>
              <DropdownMenu.Item className={dropdownItemStyle} onSelect={handleUndo}>
                <span>Undo</span>
                <span className={shortcutStyle}>Cmd+Z</span>
              </DropdownMenu.Item>
              <DropdownMenu.Item className={dropdownItemStyle} onSelect={handleRedo}>
                <span>Redo</span>
                <span className={shortcutStyle}>Cmd+Shift+Z</span>
              </DropdownMenu.Item>
              <DropdownMenu.Separator className="my-1 border-t border-zinc-900" />
              <DropdownMenu.Item className={dropdownItemStyle} onSelect={handleSelectAll}>
                Select All
              </DropdownMenu.Item>
              <DropdownMenu.Separator className="my-1 border-t border-zinc-900" />
              <DropdownMenu.Item className={dropdownItemStyle} onSelect={handleCut}>
                <span>Cut</span>
                <span className={shortcutStyle}>Cmd+X</span>
              </DropdownMenu.Item>
              <DropdownMenu.Item className={dropdownItemStyle} onSelect={handleCopy}>
                <span>Copy</span>
                <span className={shortcutStyle}>Cmd+C</span>
              </DropdownMenu.Item>
              <DropdownMenu.Item className={dropdownItemStyle} onSelect={handlePaste}>
                <span>Paste</span>
                <span className={shortcutStyle}>Cmd+V</span>
              </DropdownMenu.Item>
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      </div>

      {/* CENTER GROUP: Tools, Actions, Zoom */}
      <div
        className="flex items-center gap-2"
        // @ts-ignore — Electron-specific CSS property
        style={{ WebkitAppRegion: 'no-drag' }}
      >
        {/* Pointer / Razor / Mark In / Mark Out pills */}
        <div className="flex items-center bg-zinc-900 border border-zinc-800 rounded px-1 py-0.5 gap-1">
          <button
            onClick={() => setTool('pointer')}
            title="Pointer Tool (V)"
            className={`flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold transition-all cursor-pointer ${
              tool === 'pointer' ? 'bg-zinc-800 text-white font-extrabold shadow-sm' : 'text-zinc-500 hover:text-zinc-300'
            }`}
          >
            <MousePointer className="w-3 h-3 text-blue-400" />
            <span>V</span>
          </button>
          <button
            onClick={() => setTool('razor')}
            title="Razor Tool (C)"
            className={`flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold transition-all cursor-pointer ${
              tool === 'razor' ? 'bg-zinc-800 text-white font-extrabold shadow-sm' : 'text-zinc-500 hover:text-zinc-300'
            }`}
          >
            <Scissors className="w-3 h-3 text-rose-400" />
            <span>C</span>
          </button>
          <button
            onClick={() => setInPoint(useTimelineStore.getState().playheadFrame)}
            title="Mark In (M)"
            className={`flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold transition-all cursor-pointer ${
              inPoint !== null ? 'text-blue-400 bg-blue-950/20' : 'text-zinc-500 hover:text-zinc-300'
            }`}
          >
            <Flag className="w-3 h-3 text-blue-500" />
            <span>M</span>
          </button>
          <button
            onClick={() => setOutPoint(useTimelineStore.getState().playheadFrame)}
            title="Mark Out (O)"
            className={`flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold transition-all cursor-pointer ${
              outPoint !== null ? 'text-purple-400 bg-purple-950/20' : 'text-zinc-500 hover:text-zinc-300'
            }`}
          >
            <Flag className="w-3 h-3 text-purple-500" />
            <span>O</span>
          </button>
        </div>

        <div className="h-3.5 w-[1px] bg-zinc-800 mx-0.5" />

        {/* Feature Actions */}
        <div className="flex items-center gap-1">
          <button
            onClick={() => useLayoutStore.getState().setTemplatePickerOpen(true)}
            className="flex items-center gap-1 bg-indigo-950/40 hover:bg-indigo-900/40 text-indigo-300 text-[10px] font-bold py-1 px-2 rounded border border-indigo-900/50 transition-all cursor-pointer"
            title="Add Motion Graphic (Cmd+M)"
          >
            <Sparkles className="w-3 h-3 text-indigo-400" />
            <span>MG</span>
            <span className="text-[8px] opacity-60 ml-0.5 font-mono">Cmd+M</span>
          </button>

          <button
            onClick={handleAddText}
            className="flex items-center gap-1 bg-zinc-900 hover:bg-zinc-850 text-zinc-300 text-[10px] font-bold py-1 px-2 rounded border border-zinc-800 transition-all cursor-pointer"
            title="Add Text Clip"
          >
            <Type className="w-3 h-3 text-zinc-400" />
            <span>Text</span>
          </button>

          <button
            onClick={handleAddShape}
            className="flex items-center gap-1 bg-zinc-900 hover:bg-zinc-850 text-zinc-300 text-[10px] font-bold py-1 px-2 rounded border border-zinc-800 transition-all cursor-pointer"
            title="Add Shape Clip"
          >
            <Square className="w-3 h-3 text-zinc-400" />
            <span>Shape</span>
          </button>

          <button
            onClick={() => setSnapEnabled(!snapEnabled)}
            className={`flex items-center gap-1 py-1 px-2 rounded border transition-all cursor-pointer text-[10px] font-bold ${
              snapEnabled
                ? 'bg-blue-950/30 border-blue-900/50 text-blue-400'
                : 'bg-zinc-900 border-zinc-800 text-zinc-500 hover:text-zinc-300'
            }`}
            title="Toggle Snapping (N)"
          >
            <Magnet className="w-3 h-3" />
            <span>Snap</span>
          </button>

          <button
            onClick={() => setRippleEnabled(!rippleEnabled)}
            className={`flex items-center gap-1 py-1 px-2 rounded border transition-all cursor-pointer text-[10px] font-bold ${
              rippleEnabled
                ? 'bg-orange-950/30 border-orange-900/50 text-orange-400'
                : 'bg-zinc-900 border-zinc-800 text-zinc-500 hover:text-zinc-300'
            }`}
            title="Toggle Ripple Edit"
          >
            <RefreshCw className="w-3 h-3" />
            <span>Ripple</span>
          </button>
        </div>

        <div className="h-3.5 w-[1px] bg-zinc-800 mx-0.5" />

        {/* Zoom Controls */}
        <div className="flex items-center gap-1 text-zinc-400">
          <button
            onClick={() => setPixelsPerFrame(Math.max(0.5, pixelsPerFrame - 0.5))}
            className="w-4 h-4 flex items-center justify-center rounded hover:bg-zinc-800 text-xs font-bold cursor-pointer"
            title="Zoom Out"
          >
            <Minus className="w-2.5 h-2.5" />
          </button>
          <input
            type="range"
            min="0.5"
            max="8.0"
            step="0.1"
            value={pixelsPerFrame}
            onChange={(e) => setPixelsPerFrame(parseFloat(e.target.value))}
            className="w-16 accent-blue-500 h-1 bg-zinc-800 rounded-lg appearance-none cursor-pointer outline-none"
          />
          <button
            onClick={() => setPixelsPerFrame(Math.min(8.0, pixelsPerFrame + 0.5))}
            className="w-4 h-4 flex items-center justify-center rounded hover:bg-zinc-800 text-xs font-bold cursor-pointer"
            title="Zoom In"
          >
            <Plus className="w-2.5 h-2.5" />
          </button>
          <span className="text-[9px] font-mono text-zinc-400 min-w-[24px] text-right font-bold">
            {pixelsPerFrame.toFixed(1)}x
          </span>
        </div>
      </div>

      {/* CENTER PROJECT RENAMER (Absolute Centered) */}
      <div
        className="flex items-center gap-2 absolute left-1/2 -translate-x-1/2 h-full"
        // @ts-ignore — Electron-specific CSS property
        style={{ WebkitAppRegion: 'no-drag' }}
      >
        {isEditing ? (
          <input
            ref={inputRef}
            type="text"
            value={editValue}
            onChange={(e) => setEditValue(e.target.value)}
            onBlur={handleRenameCommit}
            onKeyDown={handleRenameKeyDown}
            className="bg-zinc-900 border border-zinc-750 rounded px-1.5 py-0.5 text-xs text-zinc-100 text-center outline-none focus:border-blue-500 w-44 font-sans font-medium"
          />
        ) : (
          <button
            onClick={() => setIsEditing(true)}
            title="Click to rename project"
            className="text-[11px] text-zinc-350 hover:text-zinc-100 hover:bg-zinc-800/40 px-2 py-0.5 rounded transition-all font-sans font-semibold flex items-center gap-1.5 cursor-pointer max-w-[280px]"
          >
            <span className="truncate">{projectName}</span>
            {isDirty && (
              <span
                title="Unsaved changes"
                className="w-1.5 h-1.5 rounded-full bg-amber-500 shadow-[0_0_6px_#f59e0b] shrink-0"
              />
            )}
          </button>
        )}
      </div>

      {/* RIGHT GROUP: Shortcuts, Settings, Agent Indicator, Export */}
      <div
        className="flex items-center gap-2"
        // @ts-ignore — Electron-specific CSS property
        style={{ WebkitAppRegion: 'no-drag' }}
      >
        {/* Shortcuts Icon Button */}
        <button
          onClick={toggleShortcutsHelp}
          title="Keyboard Shortcuts (Cmd+?)"
          className="p-1 hover:bg-zinc-800/60 rounded text-zinc-400 hover:text-zinc-200 transition-colors cursor-pointer border-none bg-transparent"
        >
          <HelpCircle className="w-3.5 h-3.5" />
        </button>

        {/* Settings Icon Button */}
        <button
          onClick={() => setPreferencesOpen(true)}
          title="Open Settings"
          className="p-1 hover:bg-zinc-800/60 rounded text-zinc-400 hover:text-zinc-200 transition-colors cursor-pointer border-none bg-transparent"
        >
          <Settings className="w-3.5 h-3.5" />
        </button>

        <div className="h-4 w-[1px] bg-zinc-800 mx-0.5" />

        {/* Agent Connection Indicator Component */}
        <AgentConnections />

        {/* Export Button */}
        <button
          onClick={() => setExportDialogOpen(true)}
          title="Export Video (Cmd+E)"
          className="flex items-center gap-1 bg-blue-600 hover:bg-blue-500 text-white text-[10px] font-bold py-1 px-3 rounded-full shadow-sm hover:shadow-md transition-all cursor-pointer border-none"
        >
          <Rocket className="w-3 h-3" />
          <span>Export</span>
        </button>
      </div>
    </div>
  );
}
