import React from 'react';
import { useTimelineStore } from '../store/timelineStore';
import { Play, Pause, Volume2, VolumeX, Maximize2, FitToScreen, ZoomIn } from 'lucide-react';

export default function PlaybackControls() {
  const isPlaying = useTimelineStore((state) => state.isPlaying);
  const togglePlay = useTimelineStore((state) => state.togglePlay);
  const currentFrame = useTimelineStore((state) => state.currentFrame);
  const totalFrames = useTimelineStore((state) => state.totalFrames);
  const fps = useTimelineStore((state) => state.fps);
  const volume = useTimelineStore((state) => state.volume);
  const setVolume = useTimelineStore((state) => state.setVolume);

  // Helper to format frame into HH:MM:SS:FF
  const formatTimecode = (frame: number, frameRate: number) => {
    const ff = frame % frameRate;
    const totalSeconds = Math.floor(frame / frameRate);
    const ss = totalSeconds % 60;
    const totalMinutes = Math.floor(totalSeconds / 60);
    const mm = totalMinutes % 60;
    const hh = Math.floor(totalMinutes / 60);

    const pad = (num: number) => num.toString().padStart(2, '0');
    return `${pad(hh)}:${pad(mm)}:${pad(ss)}:${pad(ff)}`;
  };

  const handleFullscreen = () => {
    console.log('Fullscreen clicked (stub)');
  };

  const handleZoomToFit = () => {
    console.log('Zoom to Fit clicked (stub)');
  };

  return (
    <div className="h-[36px] w-full bg-zinc-900 border-t border-zinc-800 flex items-center justify-between px-3 text-zinc-300 select-none text-xs">
      
      {/* Left: Volume Slider */}
      <div className="flex items-center gap-2 w-1/4 min-w-[100px]">
        {volume === 0 ? (
          <VolumeX className="w-3.5 h-3.5 text-zinc-500 cursor-pointer" onClick={() => setVolume(80)} />
        ) : (
          <Volume2 className="w-3.5 h-3.5 text-zinc-400 cursor-pointer" onClick={() => setVolume(0)} />
        )}
        <input
          type="range"
          min="0"
          max="100"
          value={volume}
          onChange={(e) => setVolume(parseInt(e.target.value))}
          className="w-16 md:w-24 accent-blue-500 h-1 bg-zinc-700 rounded-lg appearance-none cursor-pointer outline-none"
        />
        <span className="text-[10px] font-mono text-zinc-500 w-6">{volume}%</span>
      </div>

      {/* Center: Play/Pause & Timecode */}
      <div className="flex items-center gap-4">
        {/* Play/Pause Button */}
        <button
          onClick={togglePlay}
          className="text-white hover:text-blue-400 transition-colors focus:outline-none flex items-center justify-center"
          title={isPlaying ? 'Pause' : 'Play'}
        >
          {isPlaying ? (
            <Pause className="w-4 h-4 fill-current" />
          ) : (
            <Play className="w-4 h-4 fill-current" />
          )}
        </button>

        {/* Timecode display currentFrame / totalFrames */}
        <div className="flex items-center gap-1 font-mono text-[11px] text-zinc-400">
          <span className="text-zinc-200">{formatTimecode(currentFrame, fps)}</span>
          <span className="text-zinc-600">/</span>
          <span>{formatTimecode(totalFrames, fps)}</span>
        </div>
      </div>

      {/* Right: Fullscreen & Zoom-to-fit */}
      <div className="flex items-center gap-3 w-1/4 justify-end">
        <button
          onClick={handleZoomToFit}
          title="Zoom to Fit"
          className="p-1 hover:bg-zinc-800 rounded text-zinc-400 hover:text-zinc-200 transition-all focus:outline-none"
        >
          <ZoomIn className="w-3.5 h-3.5" />
        </button>
        <button
          onClick={handleFullscreen}
          title="Toggle Fullscreen"
          className="p-1 hover:bg-zinc-800 rounded text-zinc-400 hover:text-zinc-200 transition-all focus:outline-none"
        >
          <Maximize2 className="w-3.5 h-3.5" />
        </button>
      </div>

    </div>
  );
}
