import React, { useState, useEffect } from 'react';
import { useTimelineStore } from '../store/timelineStore';
import { useLayoutStore } from '../store/layoutStore';
import { MousePointer, Scissors, Plus, HelpCircle, Rocket, Activity } from 'lucide-react';

export default function TimelineToolbar() {
  const tool = useTimelineStore((state) => state.tool);
  const setTool = useTimelineStore((state) => state.setTool);
  
  const pixelsPerFrame = useTimelineStore((state) => state.pixelsPerFrame);
  const setPixelsPerFrame = useTimelineStore((state) => state.setPixelsPerFrame);

  const rippleEnabled = useTimelineStore((state) => state.rippleEnabled);
  const setRippleEnabled = useTimelineStore((state) => state.setRippleEnabled);

  const addTrack = useTimelineStore((state) => state.addTrack);
  const toggleShortcutsHelp = useLayoutStore((state) => state.toggleShortcutsHelp);
  const setExportDialogOpen = useLayoutStore((state) => state.setExportDialogOpen);
  const toggleJobQueue = useLayoutStore((state) => state.toggleJobQueue);
  const jobQueueOpen = useLayoutStore((state) => state.jobQueueOpen);

  // Queue badge count — listens to job events
  const [queueCount, setQueueCount] = useState(0);

  useEffect(() => {
    if (!window.api) return;
    const cleanups: (() => void)[] = [];

    cleanups.push(
      window.api.onJobQueued?.(() => setQueueCount((n) => n + 1)) ?? (() => {})
    );
    cleanups.push(
      window.api.onJobStarted?.(() => {}) ?? (() => {})
    );
    cleanups.push(
      window.api.onJobCompleted?.(() => setQueueCount((n) => Math.max(0, n - 1))) ?? (() => {})
    );
    cleanups.push(
      window.api.onJobFailed?.(() => setQueueCount((n) => Math.max(0, n - 1))) ?? (() => {})
    );

    return () => cleanups.forEach((fn) => fn());
  }, []);

  const handleAddTrack = () => {
    const id = `track-${Math.random().toString(36).substring(2, 9)}`;
    const isVideo = Math.random() > 0.4;
    addTrack({
      id,
      name: isVideo ? 'Video' : 'Audio',
      type: isVideo ? 'video' : 'audio',
      muted: false,
      hidden: false,
      locked: false,
    });
  };

  const handleZoomChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setPixelsPerFrame(parseFloat(e.target.value));
  };

  return (
    <div className="h-[34px] w-full bg-zinc-800 border-t-2 border-[#3b82f6] border-b border-zinc-700 flex items-center justify-between px-3 text-zinc-300 select-none text-xs">
      <div className="flex items-center gap-4">
        {/* Pointer / Razor toggles with keyboard hints */}
        <div className="flex items-center bg-zinc-900 border border-zinc-750 rounded p-0.5 gap-0.5">
          <button
            onClick={() => setTool('pointer')}
            title="Pointer Tool (V)"
            className={`flex flex-col items-center justify-center px-2 py-0.5 rounded transition-colors ${
              tool === 'pointer' ? 'bg-zinc-700 text-white font-bold' : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <MousePointer className="w-3 h-3" />
            <span className={`text-[8px] font-bold block leading-none mt-0.5 ${tool === 'pointer' ? 'text-zinc-300' : 'text-zinc-500'}`}>V</span>
          </button>
          <button
            onClick={() => setTool('razor')}
            title="Razor Tool (C)"
            className={`flex flex-col items-center justify-center px-2 py-0.5 rounded transition-colors ${
              tool === 'razor' ? 'bg-zinc-700 text-white font-bold' : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Scissors className="w-3 h-3" />
            <span className={`text-[8px] font-bold block leading-none mt-0.5 ${tool === 'razor' ? 'text-zinc-300' : 'text-zinc-500'}`}>C</span>
          </button>
        </div>

        {/* Timeline Zoom */}
        <div className="flex items-center gap-1.5 border-l border-zinc-700 pl-4">
          <span className="text-[10px] text-zinc-500 uppercase tracking-wider font-semibold">Zoom</span>
          <input
            type="range"
            min="0.5"
            max="8.0"
            step="0.1"
            value={pixelsPerFrame}
            onChange={handleZoomChange}
            className="w-20 md:w-28 accent-blue-500 h-1 bg-zinc-700 rounded-lg appearance-none cursor-pointer outline-none"
          />
          <span className="text-[9px] font-mono text-zinc-400 bg-zinc-900 border border-zinc-700 rounded px-1.5 py-0.5 font-bold">
            {pixelsPerFrame.toFixed(1)}x
          </span>
        </div>

        {/* Ripple toggle */}
        <div className="flex items-center gap-2 border-l border-zinc-700 pl-4">
          <span className="text-[10px] text-zinc-500 uppercase tracking-wider font-semibold">Ripple Edit</span>
          <button
            onClick={() => setRippleEnabled(!rippleEnabled)}
            className={`px-2 py-0.5 rounded text-[10px] font-semibold border transition-colors ${
              rippleEnabled
                ? 'bg-blue-600/10 border-blue-500 text-blue-400 font-bold'
                : 'bg-zinc-900 border-zinc-700 text-zinc-500 hover:text-zinc-300'
            }`}
          >
            {rippleEnabled ? 'ON' : 'OFF'}
          </button>
        </div>

        {/* Add Track */}
        <button
          onClick={handleAddTrack}
          className="flex items-center gap-1 bg-zinc-700 hover:bg-zinc-650 text-zinc-200 text-[10px] font-semibold py-1 px-2.5 rounded border border-zinc-600 transition-colors focus:outline-none"
        >
          <Plus className="w-3 h-3" />
          Add Track
        </button>

        {/* Add Motion Graphic */}
        <button
          onClick={() => useLayoutStore.getState().setTemplatePickerOpen(true)}
          className="flex items-center gap-1 bg-indigo-700 hover:bg-indigo-650 text-indigo-100 text-[10px] font-semibold py-1 px-2.5 rounded border border-indigo-600 transition-colors focus:outline-none"
          title="Open Motion Graphic Templates (Cmd/Ctrl+M)"
        >
          <Plus className="w-3 h-3" />
          Add Motion Graphic
        </button>
      </div>

      <div className="flex items-center gap-2">
        <div className="hidden lg:flex items-center gap-1 text-[10px] text-zinc-500 mr-2">
          <span>V = Pointer</span>
          <span className="text-zinc-700">•</span>
          <span>C = Razor</span>
        </div>

        {/* Job Queue Monitor button */}
        <button
          onClick={toggleJobQueue}
          title="Job Queue Monitor"
          className={`relative p-1 rounded border transition-colors flex items-center justify-center ${
            jobQueueOpen
              ? 'bg-blue-600/15 border-blue-500/40 text-blue-400'
              : 'bg-zinc-900 hover:bg-zinc-700 text-zinc-400 hover:text-zinc-200 border-zinc-700'
          }`}
        >
          <Activity className="w-3.5 h-3.5" />
          {queueCount > 0 && (
            <span
              className="absolute -top-1 -right-1 min-w-[14px] h-[14px] flex items-center justify-center text-[8px] font-bold text-white rounded-full px-0.5"
              style={{ background: '#3b82f6', border: '1.5px solid #18181c' }}
            >
              {queueCount > 9 ? '9+' : queueCount}
            </span>
          )}
        </button>

        {/* Export Button */}
        <button
          onClick={() => setExportDialogOpen(true)}
          title="Export Video (Ctrl+E)"
          className="flex items-center gap-1.5 rounded transition-all duration-150"
          style={{
            padding: '3px 10px',
            fontSize: 10,
            fontWeight: 700,
            background: 'linear-gradient(135deg,rgba(59,130,246,0.18),rgba(139,92,246,0.18))',
            border: '1px solid rgba(99,102,241,0.45)',
            color: '#818cf8',
            cursor: 'pointer',
            letterSpacing: '0.03em',
          }}
          onMouseEnter={(e) => { (e.currentTarget as HTMLButtonElement).style.background = 'linear-gradient(135deg,rgba(59,130,246,0.3),rgba(139,92,246,0.3))'; (e.currentTarget as HTMLButtonElement).style.color = '#c7d2fe'; }}
          onMouseLeave={(e) => { (e.currentTarget as HTMLButtonElement).style.background = 'linear-gradient(135deg,rgba(59,130,246,0.18),rgba(139,92,246,0.18))'; (e.currentTarget as HTMLButtonElement).style.color = '#818cf8'; }}
        >
          <Rocket className="w-3 h-3" />
          Export
        </button>

        {/* Help Modal Button */}
        <button
          onClick={toggleShortcutsHelp}
          title="Keyboard Shortcuts (Ctrl+?)"
          className="p-1 bg-zinc-900 hover:bg-zinc-700 text-zinc-400 hover:text-zinc-200 rounded border border-zinc-700 transition-colors flex items-center justify-center"
        >
          <HelpCircle className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
