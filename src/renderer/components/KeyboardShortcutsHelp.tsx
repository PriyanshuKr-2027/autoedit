import React, { useEffect, useRef } from 'react';
import { useLayoutStore } from '../store/layoutStore';
import { SHORTCUTS, Shortcut } from '../utils/shortcuts';
import { X, Keyboard } from 'lucide-react';

export const KeyboardShortcutsHelp: React.FC = () => {
  const isOpen = useLayoutStore((state) => state.shortcutsHelpOpen);
  const setOpen = useLayoutStore((state) => state.setShortcutsHelpOpen);
  const modalRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, setOpen]);

  if (!isOpen) return null;

  // Group shortcuts by category
  const categories: Shortcut['category'][] = ['Playback', 'Editing', 'Tools', 'Layout'];
  const groupedShortcuts = categories.reduce((acc, cat) => {
    acc[cat] = SHORTCUTS.filter((s) => s.category === cat);
    return acc;
  }, {} as Record<Shortcut['category'], Shortcut[]>);

  // Close when clicking overlay
  const handleOverlayClick = (e: React.MouseEvent) => {
    if (modalRef.current && !modalRef.current.contains(e.target as Node)) {
      setOpen(false);
    }
  };

  return (
    <div
      onClick={handleOverlayClick}
      className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[9999] flex items-center justify-center p-4 select-none animate-[fadeIn_0.15s_ease-out]"
    >
      <div
        ref={modalRef}
        className="bg-zinc-900 border border-zinc-700 rounded-xl shadow-2xl w-full max-w-lg overflow-hidden flex flex-col max-h-[85vh]"
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-800 shrink-0">
          <div className="flex items-center gap-2">
            <div className="p-1.5 bg-blue-600/10 border border-blue-500/20 text-blue-400 rounded-lg">
              <Keyboard size={16} />
            </div>
            <span className="text-sm font-bold text-zinc-100 tracking-wide">
              Keyboard Shortcuts Help
            </span>
          </div>
          <button
            onClick={() => setOpen(false)}
            className="p-1 text-zinc-500 hover:text-zinc-200 hover:bg-zinc-800 rounded-lg transition-all"
            title="Close help"
          >
            <X size={16} />
          </button>
        </div>

        {/* Modal Content */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5 scrollbar-thin">
          {categories.map((category) => (
            <div key={category} className="space-y-2">
              <h4 className="text-[10px] font-bold text-zinc-500 uppercase tracking-widest border-b border-zinc-800/80 pb-1">
                {category}
              </h4>
              <div className="grid gap-2">
                {groupedShortcuts[category].map((sh, idx) => (
                  <div
                    key={idx}
                    className="flex items-center justify-between gap-4 py-1 hover:bg-zinc-800/20 px-2 rounded-lg transition-colors"
                  >
                    <span className="text-xs text-zinc-300 font-sans font-semibold leading-normal">
                      {sh.description}
                    </span>
                    <span className="bg-zinc-800 text-zinc-200 border border-zinc-700/80 rounded px-2 py-0.5 font-mono text-[10px] font-bold shadow-sm whitespace-nowrap min-w-[50px] text-center">
                      {sh.key}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-zinc-800 bg-zinc-950/40 text-[10px] text-zinc-500 text-center shrink-0 font-medium">
          Press <kbd className="font-mono bg-zinc-800 text-zinc-400 px-1 py-0.5 rounded border border-zinc-750 font-bold">Esc</kbd> to exit this modal at any time
        </div>
      </div>
    </div>
  );
};
