import React from 'react';
import { Separator } from 'react-resizable-panels';

interface CustomResizeHandleProps {
  orientation?: 'horizontal' | 'vertical';
  className?: string;
  id?: string;
}

export default function CustomResizeHandle({ orientation = 'horizontal', className = '', id }: CustomResizeHandleProps) {
  const isHorizontal = orientation === 'horizontal';

  return (
    <Separator
      id={id}
      className={`group relative outline-none select-none transition-colors ${
        isHorizontal 
          ? 'w-[4px] h-full cursor-col-resize hover:bg-blue-500/10' 
          : 'h-[4px] w-full cursor-row-resize hover:bg-blue-500/10'
      } ${className}`}
    >
      <div
        className={`absolute bg-[#3f3f46] transition-colors duration-150 group-hover:bg-[#3b82f6] group-active:bg-[#3b82f6] ${
          isHorizontal
            ? 'top-0 bottom-0 left-1/2 -translate-x-1/2 w-[1px]'
            : 'left-0 right-0 top-1/2 -translate-y-1/2 h-[1px]'
        }`}
      />
    </Separator>
  );
}
