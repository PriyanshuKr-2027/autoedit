import React from 'react';
import { useLayoutStore } from '../store/layoutStore';

interface FocusablePanelProps {
  panelId: string;
  children: React.ReactNode;
  className?: string;
}

export default function FocusablePanel({ panelId, children, className = '' }: FocusablePanelProps) {
  const focusedPanel = useLayoutStore((state) => state.focusedPanel);
  const setFocusedPanel = useLayoutStore((state) => state.setFocusedPanel);

  const handleMouseDownCapture = () => {
    setFocusedPanel(panelId);
  };

  const isFocused = focusedPanel === panelId;

  return (
    <div
      onMouseDownCapture={handleMouseDownCapture}
      className={`h-full w-full relative overflow-hidden transition-all duration-150 ${
        isFocused ? 'ring-1 ring-inset ring-blue-500' : ''
      } ${className}`}
    >
      {children}
    </div>
  );
}
