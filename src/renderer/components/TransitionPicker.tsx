import React, { useState, useEffect } from 'react';
import { XfadeTransition, Transition } from '../../shared/types/transition';
import { useTransitionStore } from '../store/transitionStore';
import { useTimelineStore } from '../store/timelineStore';
import { X, Check } from 'lucide-react';
import TransitionPreviewCard from './TransitionPreviewCard';

interface TransitionPickerProps {
  transitionId?: string;
  betweenClipAId: string;
  betweenClipBId: string;
  trackId: string;
  onClose: () => void;
  x?: number;
  y?: number;
}

const ALL_TRANSITIONS: { type: XfadeTransition; label: string; group: 'Fade' | 'Wipe' | 'Slide' | 'Shape' | 'Special' }[] = [
  // Fade
  { type: 'fade', label: 'Cross Fade', group: 'Fade' },
  { type: 'fadeblack', label: 'Fade Black', group: 'Fade' },
  { type: 'fadewhite', label: 'Fade White', group: 'Fade' },
  { type: 'fadegrays', label: 'Fade Gray', group: 'Fade' },
  { type: 'dissolve', label: 'Dissolve', group: 'Fade' },

  // Wipe
  { type: 'wipeleft', label: 'Wipe Left', group: 'Wipe' },
  { type: 'wiperight', label: 'Wipe Right', group: 'Wipe' },
  { type: 'wipeup', label: 'Wipe Up', group: 'Wipe' },
  { type: 'wipedown', label: 'Wipe Down', group: 'Wipe' },
  { type: 'wipetl', label: 'Wipe TL', group: 'Wipe' },
  { type: 'wipetr', label: 'Wipe TR', group: 'Wipe' },
  { type: 'wipebl', label: 'Wipe BL', group: 'Wipe' },
  { type: 'wipebr', label: 'Wipe BR', group: 'Wipe' },
  { type: 'hlslice', label: 'H Slice L', group: 'Wipe' },
  { type: 'hrslice', label: 'H Slice R', group: 'Wipe' },
  { type: 'vuslice', label: 'V Slice U', group: 'Wipe' },
  { type: 'vdslice', label: 'V Slice D', group: 'Wipe' },

  // Slide
  { type: 'slideleft', label: 'Slide Left', group: 'Slide' },
  { type: 'slideright', label: 'Slide Right', group: 'Slide' },
  { type: 'slideup', label: 'Slide Up', group: 'Slide' },
  { type: 'slidedown', label: 'Slide Down', group: 'Slide' },
  { type: 'smoothleft', label: 'Smooth L', group: 'Slide' },
  { type: 'smoothright', label: 'Smooth R', group: 'Slide' },
  { type: 'smoothup', label: 'Smooth U', group: 'Slide' },
  { type: 'smoothdown', label: 'Smooth D', group: 'Slide' },

  // Shape
  { type: 'circleopen', label: 'Circle Open', group: 'Shape' },
  { type: 'circleclose', label: 'Circle Close', group: 'Shape' },
  { type: 'circlecrop', label: 'Circle Crop', group: 'Shape' },
  { type: 'rectcrop', label: 'Rect Crop', group: 'Shape' },
  { type: 'vertopen', label: 'Vert Open', group: 'Shape' },
  { type: 'vertclose', label: 'Vert Close', group: 'Shape' },
  { type: 'horzopen', label: 'Horz Open', group: 'Shape' },
  { type: 'horzclose', label: 'Horz Close', group: 'Shape' },
  { type: 'diagtl', label: 'Diag TL', group: 'Shape' },
  { type: 'diagtr', label: 'Diag TR', group: 'Shape' },
  { type: 'diagbl', label: 'Diag BL', group: 'Shape' },
  { type: 'diagbr', label: 'Diag BR', group: 'Shape' },

  // Special
  { type: 'pixelize', label: 'Pixelize', group: 'Special' },
  { type: 'distance', label: 'Distance', group: 'Special' },
  { type: 'radial', label: 'Radial Wipe', group: 'Special' },
  { type: 'hblur', label: 'H Blur', group: 'Special' },
  { type: 'squeezeh', label: 'Squeeze H', group: 'Special' },
  { type: 'squeezev', label: 'Squeeze V', group: 'Special' },
  { type: 'zoomin', label: 'Zoom In', group: 'Special' },
  { type: 'custom', label: 'Custom Expr', group: 'Special' },
];

export default function TransitionPicker({
  transitionId,
  betweenClipAId,
  betweenClipBId,
  trackId,
  onClose,
  x,
  y,
}: TransitionPickerProps) {
  const transitions = useTransitionStore((state) => state.transitions);
  const addTransition = useTransitionStore((state) => state.addTransition);
  const removeTransition = useTransitionStore((state) => state.removeTransition);
  const updateTransition = useTransitionStore((state) => state.updateTransition);
  const clips = useTimelineStore((state) => state.clips);
  const fps = useTimelineStore((state) => state.fps);

  // Find existing transition
  const existing = transitionId
    ? transitions.find((t) => t.id === transitionId)
    : transitions.find((t) => t.betweenClipA === betweenClipAId && t.betweenClipB === betweenClipBId);

  const [selectedType, setSelectedType] = useState<XfadeTransition>(existing?.type || 'fade');
  const [duration, setDuration] = useState<number>(existing ? existing.durationFrames / fps : 0.5);
  const [easing, setEasing] = useState<Required<Transition>['easing']>(existing?.easing || 'linear');
  const [applyToAll, setApplyToAll] = useState(false);
  const [activeTab, setActiveTab] = useState<'All' | 'Fade' | 'Wipe' | 'Slide' | 'Shape' | 'Special'>('All');
  const [hoveredType, setHoveredType] = useState<string | null>(null);

  // Click outside to close handler
  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      const el = document.getElementById('transition-picker-popover');
      if (el && !el.contains(e.target as Node)) {
        onClose();
      }
    };
    // Delay slightly to prevent the click that opens the popover from immediately closing it
    const timer = setTimeout(() => {
      window.addEventListener('click', handleOutsideClick);
    }, 100);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('click', handleOutsideClick);
    };
  }, [onClose]);

  // Max duration constraint: <= min(clipA.duration, clipB.duration) / 2
  const clipA = clips.find((c) => c.id === betweenClipAId);
  const clipB = clips.find((c) => c.id === betweenClipBId);
  const maxDurationFrames = clipA && clipB
    ? Math.min(clipA.durationFrames, clipB.durationFrames) / 2
    : fps;
  const maxDurationSec = Math.max(0.2, Math.floor((maxDurationFrames / fps) * 10) / 10);

  useEffect(() => {
    if (duration > maxDurationSec) {
      setDuration(maxDurationSec);
    }
  }, [maxDurationSec]);

  const handleSave = () => {
    const durationFrames = Math.round(duration * fps);
    const transitionData: Transition = {
      id: existing?.id || `trans-${Math.random().toString(36).substring(2, 9)}`,
      type: selectedType,
      durationFrames,
      betweenClipA: betweenClipAId,
      betweenClipB: betweenClipBId,
      trackId,
      easing,
    };

    if (applyToAll) {
      // Apply to all adjacent gaps on all tracks
      const timeline = useTimelineStore.getState().timeline || { id: 'timeline-main', width: 1920, height: 1080, fps: 30, tracks: [] };
      const tracks = timeline.tracks;
      tracks.forEach((track) => {
        const sorted = [...track.clips].sort((a, b) => a.startFrame - b.startFrame);
        for (let i = 0; i < sorted.length - 1; i++) {
          const cA = sorted[i];
          const cB = sorted[i + 1];
          const currentTrans = useTransitionStore.getState().transitions.find(
            (t) => t.betweenClipA === cA.id && t.betweenClipB === cB.id
          );

          const maxFrames = Math.min(cA.durationFrames, cB.durationFrames) / 2;
          const targetFrames = Math.min(durationFrames, maxFrames);

          if (currentTrans) {
            updateTransition(currentTrans.id, {
              type: selectedType,
              durationFrames: targetFrames,
              easing,
            });
          } else {
            const isAdjacent = cB.startFrame === cA.startFrame + cA.durationFrames;
            if (isAdjacent && targetFrames > 0) {
              addTransition({
                id: `trans-${Math.random().toString(36).substring(2, 9)}`,
                type: selectedType,
                durationFrames: targetFrames,
                betweenClipA: cA.id,
                betweenClipB: cB.id,
                trackId: track.id,
                easing,
              });
            }
          }
        }
      });
    } else {
      if (existing) {
        updateTransition(existing.id, {
          type: selectedType,
          durationFrames,
          easing,
        });
      } else {
        addTransition(transitionData);
      }
    }
    onClose();
  };

  const handleRemove = () => {
    if (existing) {
      removeTransition(existing.id);
    }
    onClose();
  };

  const filteredTransitions = ALL_TRANSITIONS.filter(
    (item) => activeTab === 'All' || item.group === activeTab
  );

  // Position safety math
  const popoverW = 340;
  const popoverH = 430;
  const popoverLeft = Math.min(x || 100, window.innerWidth - popoverW - 20);
  const popoverTop = Math.min(y || 100, window.innerHeight - popoverH - 20);

  return (
    <div
      id="transition-picker-popover"
      style={{
        position: 'fixed',
        left: `${popoverLeft}px`,
        top: `${popoverTop}px`,
      }}
      className="z-50 w-[340px] rounded-lg border border-zinc-800 bg-zinc-950 p-4 shadow-2xl text-zinc-100 flex flex-col font-sans select-none backdrop-blur-md"
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b border-zinc-900 pb-2 mb-2 shrink-0">
        <span className="text-xs font-semibold uppercase tracking-wider text-zinc-300">Transition</span>
        <button onClick={onClose} className="text-zinc-500 hover:text-zinc-300 transition-colors">
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Tabs */}
      <div className="flex gap-1.5 border-b border-zinc-900 mb-2 overflow-x-auto shrink-0 scrollbar-none py-1">
        {(['All', 'Fade', 'Wipe', 'Slide', 'Shape', 'Special'] as const).map((tab) => (
          <button
            key={tab}
            onClick={() => setActiveTab(tab)}
            className={`text-[9px] font-bold uppercase tracking-wider px-2 py-1 rounded transition-colors shrink-0 ${
              activeTab === tab
                ? 'bg-blue-600/10 text-blue-400 border border-blue-500/25'
                : 'text-zinc-500 hover:text-zinc-300 border border-transparent'
            }`}
          >
            {tab}
          </button>
        ))}
      </div>

      {/* Grid container */}
      <div className="flex-1 overflow-y-auto min-h-[180px] max-h-[220px] pr-1 mb-3 scrollbar-thin">
        <div className="grid grid-cols-4 gap-2">
          {filteredTransitions.map((item) => {
            const isSelected = selectedType === item.type;
            const isHovered = hoveredType === item.type;
            return (
              <button
                key={item.type}
                onClick={() => setSelectedType(item.type)}
                onMouseEnter={() => setHoveredType(item.type)}
                onMouseLeave={() => setHoveredType(null)}
                className={`relative flex flex-col items-center p-1 rounded transition-all border ${
                  isSelected
                    ? 'border-blue-500 bg-blue-900/10'
                    : 'border-zinc-900 bg-zinc-900/30 hover:border-zinc-800'
                }`}
              >
                {/* 72x40px transition card */}
                <div className="relative w-[72px] h-[40px] rounded overflow-hidden">
                  <TransitionPreviewCard
                    transitionType={item.type}
                    width={72}
                    height={40}
                    animating={isHovered}
                  />
                  {isSelected && (
                    <div className="absolute top-1 right-1 z-30 bg-blue-600 rounded-full p-0.5 shadow-md flex items-center justify-center">
                      <Check className="w-2.5 h-2.5 text-white stroke-[3px]" />
                    </div>
                  )}
                </div>
                <span className="text-[10px] text-zinc-400 text-center mt-1 truncate w-full px-0.5">
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Duration slider */}
      <div className="flex flex-col gap-1 mb-2.5 shrink-0 border-t border-zinc-900 pt-2.5">
        <div className="flex justify-between items-center text-xs">
          <span className="text-zinc-400 text-[11px]">Duration</span>
          <span className="font-semibold text-blue-400 text-[11px]">{duration.toFixed(1)}s</span>
        </div>
        <div className="flex items-center gap-2">
          <input
            type="range"
            min="0.1"
            max={Math.min(2.0, maxDurationSec)}
            step="0.1"
            value={duration}
            onChange={(e) => setDuration(parseFloat(e.target.value))}
            className="flex-1 accent-blue-500 h-1 bg-zinc-800 rounded-lg cursor-pointer"
          />
          <span className="text-[9px] text-zinc-500 w-10 text-right shrink-0">Max {maxDurationSec.toFixed(1)}s</span>
        </div>
      </div>

      {/* Easing style */}
      <div className="flex justify-between items-center mb-3 shrink-0 text-xs">
        <span className="text-zinc-400 text-[11px]">Easing</span>
        <select
          value={easing}
          onChange={(e) => setEasing(e.target.value as any)}
          className="bg-zinc-900 border border-zinc-800 text-zinc-200 text-[11px] rounded px-1.5 py-0.5 focus:border-blue-500 focus:outline-none"
        >
          <option value="linear">Linear</option>
          <option value="ease-out">Ease Out</option>
          <option value="ease-in">Ease In</option>
          <option value="bounce">Bounce</option>
          <option value="elastic">Elastic</option>
        </select>
      </div>

      {/* Footer */}
      <div className="border-t border-zinc-900 pt-3 flex flex-col gap-2 shrink-0">
        <label className="flex items-center gap-2 cursor-pointer select-none text-[10px] text-zinc-400 hover:text-zinc-300">
          <input
            type="checkbox"
            checked={applyToAll}
            onChange={(e) => setApplyToAll(e.target.checked)}
            className="rounded border-zinc-800 bg-zinc-900 text-blue-600 focus:ring-blue-500"
          />
          <span>Apply to all gaps</span>
        </label>

        <div className="flex items-center justify-between mt-1">
          {existing ? (
            <button
              onClick={handleRemove}
              className="text-red-400 hover:text-red-300 text-[10px] font-semibold transition-colors focus:outline-none"
            >
              Remove transition
            </button>
          ) : (
            <div />
          )}

          <div className="flex gap-1.5">
            <button
              onClick={onClose}
              className="px-3 py-1 rounded border border-zinc-800 hover:bg-zinc-900 text-[10px] text-zinc-300 transition-colors"
            >
              Cancel
            </button>
            <button
              onClick={handleSave}
              className="px-3 py-1 rounded bg-blue-600 hover:bg-blue-500 text-[10px] font-semibold text-white transition-colors"
            >
              Apply
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
