import React, { useState, useEffect, useRef } from 'react';
import { useTimelineStore } from '../store/timelineStore';
import { Clip, KeyframeTrack } from '../../shared/types/timeline';
import { sample } from '../../shared/utils/keyframeInterpolator';

const animatableProps = [
  { label: 'Opacity', key: 'opacityTrack', type: 'opacity' },
  { label: 'Position', key: 'positionTrack', type: 'position' },
  { label: 'Scale', key: 'scaleTrack', type: 'scale' },
  { label: 'Rotation', key: 'rotationTrack', type: 'rotation' },
  { label: 'Volume', key: 'volumeTrack', type: 'volume' },
] as const;

function getInterpolatedValue(clip: Clip, propKey: string, localFrame: number): any {
  switch (propKey) {
    case 'opacityTrack':
      return sample(clip.opacityTrack, localFrame, clip.opacity !== undefined ? clip.opacity : 1.0);
    case 'positionTrack':
      return sample(clip.positionTrack, localFrame, {
        x: clip.transform.centerX,
        y: clip.transform.centerY,
      });
    case 'scaleTrack':
      return sample(clip.scaleTrack, localFrame, {
        w: clip.transform.width,
        h: clip.transform.height,
      });
    case 'rotationTrack':
      return sample(clip.rotationTrack, localFrame, clip.transform.rotation);
    case 'volumeTrack':
      return sample(clip.volumeTrack, localFrame, clip.volume !== undefined ? clip.volume : 1.0);
    default:
      return 0;
  }
}

export default function KeyframeLane() {
  const selectedClipId = useTimelineStore((state) => state.selectedClipId);
  const clips = useTimelineStore((state) => state.clips);
  const playheadFrame = useTimelineStore((state) => state.playheadFrame);
  const addKeyframe = useTimelineStore((state) => state.addKeyframe);
  const removeKeyframe = useTimelineStore((state) => state.removeKeyframe);
  const updateKeyframe = useTimelineStore((state) => state.updateKeyframe);
  const moveKeyframe = useTimelineStore((state) => state.moveKeyframe);

  const selectedClip = clips.find((c) => c.id === selectedClipId);

  const [selectedKf, setSelectedKf] = useState<{ propKey: string; index: number } | null>(null);
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    propKey: 'opacityTrack' | 'positionTrack' | 'scaleTrack' | 'rotationTrack' | 'volumeTrack';
    index: number;
  } | null>(null);

  // Close context menu on click outside
  useEffect(() => {
    const handleOutsideClick = () => {
      setContextMenu(null);
    };
    window.addEventListener('click', handleOutsideClick);
    return () => window.removeEventListener('click', handleOutsideClick);
  }, []);

  if (!selectedClip) return null;

  // Filter to only show armed or active keyframe tracks
  const activeProps = animatableProps.filter(
    (p) => (selectedClip as any)[p.key] !== undefined
  );

  if (activeProps.length === 0) {
    return (
      <div className="h-[80px] w-full bg-zinc-950 border-t border-zinc-700 flex items-center justify-center text-zinc-600 text-[10px] uppercase font-semibold select-none">
        No keyframe tracks active. Arm properties above.
      </div>
    );
  }

  const duration = selectedClip.durationFrames;
  const localPlayhead = playheadFrame - selectedClip.startFrame;
  const playheadPct = Math.max(0, Math.min(100, (localPlayhead / duration) * 100));

  const handleStripClick = (e: React.MouseEvent<HTMLDivElement>, propKey: any) => {
    // Check if user clicked directly on the strip and not on a marker
    if (e.target !== e.currentTarget) return;

    const rect = e.currentTarget.getBoundingClientRect();
    const clickX = e.clientX - rect.left;
    const pct = clickX / rect.width;
    const localFrame = Math.round(pct * duration);

    const val = getInterpolatedValue(selectedClip, propKey, localFrame);
    addKeyframe(selectedClip.id, propKey, localFrame, val);
  };

  const handleMarkerMouseDown = (
    e: React.MouseEvent,
    propKey: 'opacityTrack' | 'positionTrack' | 'scaleTrack' | 'rotationTrack' | 'volumeTrack',
    kfIndex: number,
    kfFrame: number
  ) => {
    e.stopPropagation();
    e.preventDefault();
    setSelectedKf({ propKey, index: kfIndex });

    const strip = e.currentTarget.parentElement;
    if (!strip) return;

    const rect = strip.getBoundingClientRect();

    const handleMouseMove = (moveEvent: MouseEvent) => {
      const mouseX = moveEvent.clientX - rect.left;
      const pct = Math.max(0, Math.min(1, mouseX / rect.width));
      const newFrame = Math.round(pct * duration);

      // Call moveKeyframe
      moveKeyframe(selectedClip.id, propKey, kfIndex, newFrame);

      // Retrieve updated track to find new index after sorting
      const updatedClip = useTimelineStore.getState().clips.find((c) => c.id === selectedClip.id);
      if (updatedClip) {
        const track = updatedClip[propKey];
        if (track) {
          const newIdx = track.keyframes.findIndex((k) => k.frame === newFrame);
          if (newIdx !== -1) {
            setSelectedKf({ propKey, index: newIdx });
            kfIndex = newIdx; // update local pointer for continuation of drag
          }
        }
      }
    };

    const handleMouseUp = () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
  };

  const handleMarkerContextMenu = (
    e: React.MouseEvent,
    propKey: 'opacityTrack' | 'positionTrack' | 'scaleTrack' | 'rotationTrack' | 'volumeTrack',
    kfIndex: number
  ) => {
    e.preventDefault();
    e.stopPropagation();
    setContextMenu({
      x: e.clientX,
      y: e.clientY,
      propKey,
      index: kfIndex,
    });
  };

  const handleDeleteKeyframe = () => {
    if (!contextMenu) return;
    removeKeyframe(selectedClip.id, contextMenu.propKey, contextMenu.index);
    setSelectedKf(null);
    setContextMenu(null);
  };

  const handleSetInterpolation = (method: 'linear' | 'hold' | 'smooth') => {
    if (!contextMenu) return;
    updateKeyframe(selectedClip.id, contextMenu.propKey, contextMenu.index, undefined, method);
    setContextMenu(null);
  };

  return (
    <div className="h-[96px] min-h-[96px] w-full bg-zinc-950 border-t border-zinc-700 flex flex-col overflow-y-auto overflow-x-hidden scrollbar-thin select-none relative z-20">
      {activeProps.map((prop) => {
        const track = selectedClip[prop.key] as KeyframeTrack<any>;
        const keyframes = track?.keyframes || [];

        return (
          <div key={prop.key} className="h-6 min-h-[24px] w-full flex border-b border-zinc-800/60">
            {/* Label column (60px) */}
            <div className="w-[64px] min-w-[64px] h-full bg-zinc-900/60 border-r border-zinc-800 flex items-center px-2 text-zinc-500 text-[9px] uppercase font-bold tracking-wider truncate">
              {prop.label}
            </div>

            {/* Timeline Strip */}
            <div
              onClick={(e) => handleStripClick(e, prop.key)}
              className="flex-1 h-full bg-zinc-950/80 relative cursor-crosshair overflow-hidden"
            >
              {/* Playhead indicator */}
              {localPlayhead >= 0 && localPlayhead <= duration && (
                <div
                  style={{ left: `${playheadPct}%` }}
                  className="absolute top-0 bottom-0 w-[1.5px] bg-blue-500 pointer-events-none z-10"
                />
              )}

              {/* Keyframe diamonds */}
              {keyframes.map((kf, idx) => {
                const kfPct = (kf.frame / duration) * 100;
                const isSelected = selectedKf?.propKey === prop.key && selectedKf.index === idx;

                return (
                  <button
                    key={idx}
                    onMouseDown={(e) => handleMarkerMouseDown(e, prop.key, idx, kf.frame)}
                    onContextMenu={(e) => handleMarkerContextMenu(e, prop.key, idx)}
                    onClick={(e) => e.stopPropagation()}
                    style={{ left: `${kfPct}%`, transform: 'translate(-50%, -50%) rotate(45deg)' }}
                    className={`absolute top-1/2 w-2 h-2 cursor-col-resize z-20 border transition-all ${
                      isSelected
                        ? 'bg-blue-500 border-blue-400 scale-110 shadow-[0_0_6px_rgba(59,130,246,0.6)]'
                        : 'bg-zinc-950 border-zinc-200 hover:border-blue-400'
                    }`}
                    title={`Frame ${kf.frame} (${kf.interpolation || 'linear'})`}
                  />
                );
              })}
            </div>
          </div>
        );
      })}

      {/* Context Menu Overlay */}
      {contextMenu && (
        <div
          style={{ top: contextMenu.y - 100, left: contextMenu.x }}
          className="fixed bg-zinc-900 border border-zinc-700 rounded shadow-xl py-1 z-[99999] w-36 text-left"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            onClick={handleDeleteKeyframe}
            className="w-full text-left px-3 py-1.5 text-xs text-red-400 hover:bg-zinc-800 transition-colors"
          >
            Delete keyframe
          </button>
          <div className="border-t border-zinc-800 my-1" />
          <div className="px-3 py-0.5 text-[9px] uppercase tracking-wider text-zinc-500 font-bold">
            Interpolation
          </div>
          {(['linear', 'hold', 'smooth'] as const).map((method) => (
            <button
              key={method}
              onClick={() => handleSetInterpolation(method)}
              className="w-full text-left px-3 py-1 text-xs text-zinc-300 hover:bg-zinc-800 capitalize transition-colors"
            >
              {method}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
