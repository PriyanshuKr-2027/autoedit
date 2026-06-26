import React, { useState, useEffect } from 'react';
import { useTimelineStore } from '../store/timelineStore';

interface TransformOverlayProps {
  canvasRef: React.RefObject<HTMLDivElement>;
}

export default function TransformOverlay({ canvasRef }: TransformOverlayProps) {
  const selectedClipId = useTimelineStore((state) => state.selectedClipId);
  const clips = useTimelineStore((state) => state.clips);
  const previewTransformUpdate = useTimelineStore((state) => state.previewTransformUpdate);

  const selectedClip = clips.find((c) => c.id === selectedClipId);
  const [dragStart, setDragStart] = useState<{ x: number; y: number; initialCenterX: number; initialCenterY: number } | null>(null);

  useEffect(() => {
    if (!dragStart || !selectedClip) return;

    const handleMouseMove = (e: MouseEvent) => {
      if (!canvasRef.current) return;
      const rect = canvasRef.current.getBoundingClientRect();

      const dx = e.clientX - dragStart.x;
      const dy = e.clientY - dragStart.y;

      const normDx = dx / rect.width;
      const normDy = dy / rect.height;

      // Restrict center to bounds (0..1)
      const newCenterX = Math.max(0, Math.min(1, dragStart.initialCenterX + normDx));
      const newCenterY = Math.max(0, Math.min(1, dragStart.initialCenterY + normDy));

      previewTransformUpdate(selectedClip.id, {
        centerX: newCenterX,
        centerY: newCenterY,
      });
    };

    const handleMouseUp = () => {
      setDragStart(null);
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);

    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [dragStart, canvasRef, selectedClip?.id, previewTransformUpdate]);

  if (!selectedClip || !selectedClip.transform || (selectedClip.mediaType !== 'video' && selectedClip.mediaType !== 'image' && selectedClip.mediaType !== 'text')) {
    return null;
  }

  const transform = selectedClip.transform;

  // Convert normalized coordinates (0 to 1) to CSS percentages
  const widthPct = transform.width * 100;
  const heightPct = transform.height * 100;
  const leftPct = (transform.centerX - transform.width / 2) * 100;
  const topPct = (transform.centerY - transform.height / 2) * 100;

  const handleCenterMouseDown = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();

    setDragStart({
      x: e.clientX,
      y: e.clientY,
      initialCenterX: transform.centerX,
      initialCenterY: transform.centerY,
    });
  };

  const handleStyle = "absolute w-[10px] h-[10px] bg-white border border-blue-500 rounded-none z-20 pointer-events-auto";

  return (
    <div
      style={{
        left: `${leftPct}%`,
        top: `${topPct}%`,
        width: `${widthPct}%`,
        height: `${heightPct}%`,
        transform: `rotate(${transform.rotation}deg)`,
      }}
      className="absolute border border-blue-500 pointer-events-none select-none z-20"
    >
      {/* Center movement area */}
      <div
        onMouseDown={handleCenterMouseDown}
        className="absolute inset-0 cursor-move pointer-events-auto"
        title="Drag to move"
      />

      {/* 8 resize handles */}
      {/* Corners */}
      <div className={`${handleStyle} -top-[5px] -left-[5px] cursor-nwse-resize`} />
      <div className={`${handleStyle} -top-[5px] -right-[5px] cursor-nesw-resize`} />
      <div className={`${handleStyle} -bottom-[5px] -left-[5px] cursor-nesw-resize`} />
      <div className={`${handleStyle} -bottom-[5px] -right-[5px] cursor-nwse-resize`} />

      {/* Edges */}
      <div className={`${handleStyle} -top-[5px] left-1/2 -translate-x-1/2 cursor-ns-resize`} />
      <div className={`${handleStyle} -bottom-[5px] left-1/2 -translate-x-1/2 cursor-ns-resize`} />
      <div className={`${handleStyle} top-1/2 -translate-y-1/2 -left-[5px] cursor-ew-resize`} />
      <div className={`${handleStyle} top-1/2 -translate-y-1/2 -right-[5px] cursor-ew-resize`} />

      {/* Center pivot visual dot */}
      <div className="absolute w-1.5 h-1.5 border border-blue-500 rounded-full bg-white left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-20 pointer-events-none" />
    </div>
  );
}
