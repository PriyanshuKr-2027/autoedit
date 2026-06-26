import React, { useState, useEffect, useRef } from 'react';

interface ScrubbableNumberProps {
  value: number | 'Mixed';
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  className?: string;
}

export default function ScrubbableNumber({
  value,
  onChange,
  min = -Infinity,
  max = Infinity,
  step = 1,
  unit = '',
  className = '',
}: ScrubbableNumberProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [inputValue, setInputValue] = useState('');
  const labelRef = useRef<HTMLSpanElement>(null);
  
  const isMixed = value === 'Mixed';
  const numericValue = isMixed ? 0 : value;

  const getPrecision = (num: number) => {
    const parts = num.toString().split('.');
    return parts[1] ? parts[1].length : 0;
  };
  const precision = getPrecision(step);

  const dragInfo = useRef<{
    startX: number;
    startValue: number;
    hasMoved: boolean;
  } | null>(null);

  const handleMouseDown = (e: React.MouseEvent) => {
    if (isEditing) return;
    e.preventDefault();
    
    dragInfo.current = {
      startX: e.clientX,
      startValue: numericValue,
      hasMoved: false,
    };

    const handleMouseMove = (moveEvent: MouseEvent) => {
      if (!dragInfo.current) return;
      const dx = moveEvent.clientX - dragInfo.current.startX;
      
      if (Math.abs(dx) > 3) {
        dragInfo.current.hasMoved = true;
      }

      if (dragInfo.current.hasMoved) {
        let multiplier = 1;
        if (moveEvent.shiftKey) multiplier = 10;
        else if (moveEvent.altKey) multiplier = 0.1;

        const delta = dx * step * multiplier * 0.5;
        const rawNewVal = dragInfo.current.startValue + delta;
        const clampedVal = Math.max(min, Math.min(max, rawNewVal));
        onChange(parseFloat(clampedVal.toFixed(precision)));
      }
    };

    const handleMouseUp = () => {
      if (dragInfo.current && !dragInfo.current.hasMoved) {
        setIsEditing(true);
        setInputValue(isMixed ? '' : numericValue.toString());
      }
      dragInfo.current = null;
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      commitValue();
    } else if (e.key === 'Escape') {
      setIsEditing(false);
    }
  };

  const commitValue = () => {
    setIsEditing(false);
    if (inputValue === '') return;
    
    const parsed = parseFloat(inputValue);
    if (isNaN(parsed)) return;

    const clamped = Math.max(min, Math.min(max, parsed));
    onChange(parseFloat(clamped.toFixed(precision)));
  };

  return (
    <div className={`flex items-center select-none ${className}`}>
      {isEditing ? (
        <input
          type="number"
          value={inputValue}
          onChange={(e) => setInputValue(e.target.value)}
          onBlur={commitValue}
          onKeyDown={handleKeyDown}
          autoFocus
          step={step}
          className="w-16 bg-zinc-850 border border-blue-500 text-zinc-100 text-xs rounded px-1.5 py-0.5 focus:outline-none font-mono text-right"
        />
      ) : (
        <span
          ref={labelRef}
          onMouseDown={handleMouseDown}
          className="text-xs font-mono text-blue-400 hover:text-blue-300 border-b border-dashed border-blue-500/40 hover:border-blue-400 cursor-ew-resize px-1.5 py-0.5 bg-zinc-800/40 hover:bg-zinc-800/90 rounded transition-colors"
          title="Drag left/right, click to edit. Shift=Fast, Alt=Slow."
        >
          {isMixed ? 'Mixed' : `${numericValue}${unit}`}
        </span>
      )}
    </div>
  );
}
