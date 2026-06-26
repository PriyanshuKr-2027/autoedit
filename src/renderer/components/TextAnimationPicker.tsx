import React, { useState } from 'react';
import { useTimelineStore } from '../store/timelineStore';
import { Clip } from '../../shared/types/timeline';
import { TextAnimationPreset } from '../../shared/types/textAnimation';
import { 
  Square, Eye, ArrowUp, ArrowDown, ArrowLeft, ArrowRight, 
  ZoomIn, Sparkles, Droplet, RefreshCw, RefreshCcw, 
  Keyboard, Type, AlignLeft, Activity, Flame, Waves, 
  ArrowUpRight, TrendingUp, Move, Zap, Tv, Shuffle, HelpCircle
} from 'lucide-react';

interface TextAnimationPickerProps {
  clip: Clip;
}

const PRESETS = [
  { preset: 'none', label: 'None', icon: Square },
  { preset: 'fade-in', label: 'Fade In', icon: Eye },
  { preset: 'slide-up', label: 'Slide Up', icon: ArrowUp },
  { preset: 'slide-down', label: 'Slide Down', icon: ArrowDown },
  { preset: 'slide-left', label: 'Slide Left', icon: ArrowLeft },
  { preset: 'slide-right', label: 'Slide Right', icon: ArrowRight },
  { preset: 'zoom-in', label: 'Zoom In', icon: ZoomIn },
  { preset: 'zoom-bounce', label: 'Zoom Bounce', icon: Sparkles },
  { preset: 'blur-in', label: 'Blur In', icon: Droplet },
  { preset: 'flip-in-x', label: 'Flip X', icon: RefreshCw },
  { preset: 'flip-in-y', label: 'Flip Y', icon: RefreshCcw },
  { preset: 'typewriter', label: 'Typewriter', icon: Keyboard },
  { preset: 'word-by-word', label: 'Word Stagger', icon: Type },
  { preset: 'letter-stagger', label: 'Letter Stagger', icon: AlignLeft },
  { preset: 'pulse', label: 'Pulse', icon: Activity },
  { preset: 'shimmer', label: 'Shimmer', icon: Flame },
  { preset: 'wave', label: 'Wave', icon: Waves },
  { preset: 'float', label: 'Float', icon: ArrowUpRight },
  { preset: 'bounce', label: 'Bounce', icon: TrendingUp },
  { preset: 'shake', label: 'Shake', icon: Move },
  { preset: 'elastic-pop', label: 'Elastic', icon: Zap },
  { preset: 'glitch', label: 'Glitch', icon: Tv },
  { preset: 'scramble', label: 'Scramble', icon: Shuffle },
] as const;

export default function TextAnimationPicker({ clip }: TextAnimationPickerProps) {
  const updateClipProperty = useTimelineStore((state) => state.updateClipProperty);

  const anim = clip.textAnimation || {
    preset: 'none',
    duration: 0.6,
    delay: 0,
    stagger: 0.05,
    exitPreset: 'none',
    exitDuration: 0.6,
  };

  const [isExitExpanded, setIsExitExpanded] = useState(
    anim.exitPreset !== undefined && anim.exitPreset !== 'none'
  );

  const setPreset = (preset: TextAnimationPreset) => {
    updateClipProperty(clip.id, 'textAnimation.preset', preset);
  };

  const setDuration = (val: number) => {
    updateClipProperty(clip.id, 'textAnimation.duration', val);
  };

  const setDelay = (val: number) => {
    updateClipProperty(clip.id, 'textAnimation.delay', val);
  };

  const setStagger = (val: number) => {
    updateClipProperty(clip.id, 'textAnimation.stagger', val);
  };

  const setExitPreset = (preset: TextAnimationPreset) => {
    updateClipProperty(clip.id, 'textAnimation.exitPreset', preset);
  };

  const setExitDuration = (val: number) => {
    updateClipProperty(clip.id, 'textAnimation.exitDuration', val);
  };

  const setExitDelay = (val: number) => {
    updateClipProperty(clip.id, 'textAnimation.exitDelay', val);
  };

  const setExitStagger = (val: number) => {
    updateClipProperty(clip.id, 'textAnimation.exitStagger', val);
  };

  return (
    <div className="flex flex-col gap-4 font-sans text-left">
      {/* --- ENTRANCE SECTION --- */}
      <div>
        <div className="flex items-center gap-1.5 mb-2 group relative">
          <span className="text-[11px] font-semibold text-zinc-500 uppercase tracking-wider">Animation</span>
          <div className="relative cursor-help">
            <HelpCircle className="w-3.5 h-3.5 text-zinc-500 hover:text-zinc-300 transition-colors" />
            <div className="absolute left-full ml-1.5 top-1/2 -translate-y-1/2 bg-zinc-950 border border-zinc-800 text-zinc-300 text-[10px] py-1 px-2 rounded opacity-0 pointer-events-none group-hover:opacity-100 transition-opacity whitespace-nowrap z-10 font-medium">
              Plays when clip enters the scene
            </div>
          </div>
        </div>

        {/* Preset grid (3 columns, 80x44px cards) */}
        <div className="grid grid-cols-3 gap-2">
          {PRESETS.map(({ preset: p, label, icon: Icon }) => {
            const isSelected = anim.preset === p;
            return (
              <button
                key={`entrance-${p}`}
                onClick={() => setPreset(p)}
                className={`w-[80px] h-[44px] flex flex-col items-center justify-center rounded border transition-all cursor-pointer ${
                  isSelected
                    ? 'border-blue-500 bg-blue-900/20 text-blue-200'
                    : 'border-zinc-800 bg-zinc-800/40 hover:border-zinc-700 text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="text-[9px] font-medium truncate max-w-full px-1 mt-0.5 leading-none">
                  {label}
                </span>
              </button>
            );
          })}
        </div>

        {/* Entrance Sliders */}
        {anim.preset !== 'none' && (
          <div className="flex flex-col gap-2.5 mt-3 p-3 rounded bg-zinc-900/40 border border-zinc-800/80">
            <div className="flex flex-col gap-1.5">
              <div className="flex justify-between items-center text-[10px]">
                <span className="text-zinc-400 font-medium">Duration</span>
                <span className="text-zinc-200 font-mono">{(anim.duration ?? 0.6).toFixed(1)}s</span>
              </div>
              <input
                type="range"
                min="0.2"
                max="2.0"
                step="0.1"
                value={anim.duration ?? 0.6}
                onChange={(e) => setDuration(parseFloat(e.target.value))}
                className="w-full h-1 bg-zinc-805 rounded-lg appearance-none cursor-pointer accent-blue-500 focus:outline-none"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <div className="flex justify-between items-center text-[10px]">
                <span className="text-zinc-400 font-medium">Delay</span>
                <span className="text-zinc-200 font-mono">{(anim.delay ?? 0).toFixed(1)}s</span>
              </div>
              <input
                type="range"
                min="0.0"
                max="1.0"
                step="0.1"
                value={anim.delay ?? 0}
                onChange={(e) => setDelay(parseFloat(e.target.value))}
                className="w-full h-1 bg-zinc-805 rounded-lg appearance-none cursor-pointer accent-blue-500 focus:outline-none"
              />
            </div>

            {(anim.preset === 'word-by-word' || anim.preset === 'letter-stagger') && (
              <div className="flex flex-col gap-1.5">
                <div className="flex justify-between items-center text-[10px]">
                  <span className="text-zinc-400 font-medium">Stagger</span>
                  <span className="text-zinc-200 font-mono">{(anim.stagger ?? 0.05).toFixed(2)}s</span>
                </div>
                <input
                  type="range"
                  min="0.02"
                  max="0.2"
                  step="0.01"
                  value={anim.stagger ?? 0.05}
                  onChange={(e) => setStagger(parseFloat(e.target.value))}
                  className="w-full h-1 bg-zinc-805 rounded-lg appearance-none cursor-pointer accent-blue-500 focus:outline-none"
                />
              </div>
            )}
          </div>
        )}
      </div>

      {/* --- EXIT SECTION --- */}
      <div className="border-t border-zinc-800/80 pt-3">
        {!isExitExpanded ? (
          <button
            onClick={() => setIsExitExpanded(true)}
            className="text-xs text-blue-500 hover:text-blue-400 font-semibold transition-colors focus:outline-none"
          >
            + Add exit animation
          </button>
        ) : (
          <div>
            <div className="flex justify-between items-center mb-2">
              <span className={`text-xs font-semibold uppercase tracking-wider ${
                anim.exitPreset && anim.exitPreset !== 'none' ? 'text-red-400 font-bold' : 'text-zinc-500'
              }`}>
                Exit
              </span>
              <button
                onClick={() => {
                  setIsExitExpanded(false);
                  setExitPreset('none');
                }}
                className="text-[10px] text-zinc-500 hover:text-zinc-300 transition-colors focus:outline-none"
              >
                Remove
              </button>
            </div>

            {/* Exit grid (3 columns, 80x44px cards) */}
            <div className="grid grid-cols-3 gap-2">
              {PRESETS.map(({ preset: p, label, icon: Icon }) => {
                const isSelected = anim.exitPreset === p;
                return (
                  <button
                    key={`exit-${p}`}
                    onClick={() => setExitPreset(p)}
                    className={`w-[80px] h-[44px] flex flex-col items-center justify-center rounded border transition-all cursor-pointer ${
                      isSelected
                        ? 'border-blue-500 bg-blue-900/20 text-blue-200'
                        : 'border-zinc-800 bg-zinc-800/40 hover:border-zinc-700 text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="text-[9px] font-medium truncate max-w-full px-1 mt-0.5 leading-none">
                      {label}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Exit Sliders */}
            {anim.exitPreset && anim.exitPreset !== 'none' && (
              <div className="flex flex-col gap-2.5 mt-3 p-3 rounded bg-zinc-900/40 border border-zinc-800/80">
                <div className="flex flex-col gap-1.5">
                  <div className="flex justify-between items-center text-[10px]">
                    <span className="text-zinc-400 font-medium">Duration</span>
                    <span className="text-zinc-200 font-mono">{(anim.exitDuration ?? 0.6).toFixed(1)}s</span>
                  </div>
                  <input
                    type="range"
                    min="0.2"
                    max="2.0"
                    step="0.1"
                    value={anim.exitDuration ?? 0.6}
                    onChange={(e) => setExitDuration(parseFloat(e.target.value))}
                    className="w-full h-1 bg-zinc-805 rounded-lg appearance-none cursor-pointer accent-blue-500 focus:outline-none"
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <div className="flex justify-between items-center text-[10px]">
                    <span className="text-zinc-400 font-medium">Delay</span>
                    <span className="text-zinc-200 font-mono">{(anim.exitDelay ?? 0).toFixed(1)}s</span>
                  </div>
                  <input
                    type="range"
                    min="0.0"
                    max="1.0"
                    step="0.1"
                    value={anim.exitDelay ?? 0}
                    onChange={(e) => setExitDelay(parseFloat(e.target.value))}
                    className="w-full h-1 bg-zinc-805 rounded-lg appearance-none cursor-pointer accent-blue-500 focus:outline-none"
                  />
                </div>

                {(anim.exitPreset === 'word-by-word' || anim.exitPreset === 'letter-stagger') && (
                  <div className="flex flex-col gap-1.5">
                    <div className="flex justify-between items-center text-[10px]">
                      <span className="text-zinc-400 font-medium">Stagger</span>
                      <span className="text-zinc-200 font-mono">{(anim.exitStagger ?? 0.05).toFixed(2)}s</span>
                    </div>
                    <input
                      type="range"
                      min="0.02"
                      max="0.2"
                      step="0.01"
                      value={anim.exitStagger ?? 0.05}
                      onChange={(e) => setExitStagger(parseFloat(e.target.value))}
                      className="w-full h-1 bg-zinc-805 rounded-lg appearance-none cursor-pointer accent-blue-500 focus:outline-none"
                    />
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
