import { useEffect } from 'react';
import { useLayoutStore } from '../store/layoutStore';
import { useTimelineStore } from '../store/timelineStore';

export default function useGlobalShortcuts() {
  const focusedPanel = useLayoutStore((state) => state.focusedPanel);
  const maximizedPanel = useLayoutStore((state) => state.maximizedPanel);
  const toggleMaximize = useLayoutStore((state) => state.toggleMaximize);
  const setMaximizedPanel = useLayoutStore((state) => state.setMaximizedPanel);
  const toggleAgentPanel = useLayoutStore((state) => state.toggleAgentPanel);
  const toggleShortcutsHelp = useLayoutStore((state) => state.toggleShortcutsHelp);
  const setExportDialogOpen = useLayoutStore((state) => state.setExportDialogOpen);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // 1. Don't fire shortcuts if focus is inside INPUT, TEXTAREA, or contentEditable
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }

      const isCmdOrCtrl = e.metaKey || e.ctrlKey;
      const keyLower = e.key.toLowerCase();

      // Toggle Export Dialog with Cmd+E / Ctrl+E
      if (isCmdOrCtrl && keyLower === 'e') {
        e.preventDefault();
        setExportDialogOpen(true);
        return;
      }

      // Toggle Template Picker with Cmd+M / Ctrl+M
      if (isCmdOrCtrl && keyLower === 'm') {
        e.preventDefault();
        useLayoutStore.getState().toggleTemplatePicker();
        return;
      }

      // Undo / Redo
      if (isCmdOrCtrl && keyLower === 'z') {
        e.preventDefault();
        const store = useTimelineStore.getState();
        if (e.shiftKey) {
          store.redo();
        } else {
          store.undo();
        }
        return;
      }

      // Select All
      if (isCmdOrCtrl && keyLower === 'a' && !e.shiftKey) {
        e.preventDefault();
        useTimelineStore.getState().selectAll();
        return;
      }

      // Toggle Agent Panel with Cmd+Shift+A / Ctrl+Shift+A
      if (isCmdOrCtrl && e.shiftKey && keyLower === 'a') {
        e.preventDefault();
        toggleAgentPanel();
        return;
      }

      // Toggle Shortcuts Help with Cmd+? / Cmd+/ (covers shifts automatically)
      if (isCmdOrCtrl && (e.key === '?' || e.key === '/')) {
        e.preventDefault();
        toggleShortcutsHelp();
        return;
      }

      // Playback Spacebar
      if (e.key === ' ' || e.code === 'Space') {
        e.preventDefault();
        useTimelineStore.getState().togglePlayback();
        return;
      }

      // Tool V
      if (keyLower === 'v') {
        e.preventDefault();
        useTimelineStore.getState().setTool('pointer');
        return;
      }

      // Tool C
      if (keyLower === 'c') {
        e.preventDefault();
        useTimelineStore.getState().setTool('razor');
        return;
      }

      // Trim start [
      if (e.key === '[') {
        e.preventDefault();
        useTimelineStore.getState().trimToPlayhead('start');
        return;
      }

      // Trim end ]
      if (e.key === ']') {
        e.preventDefault();
        useTimelineStore.getState().trimToPlayhead('end');
        return;
      }

      // Delete / Backspace (Ripple Delete if Shift is pressed)
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        const store = useTimelineStore.getState();
        if (e.shiftKey) {
          store.rippleDeleteSelected();
        } else {
          store.deleteSelected();
        }
        return;
      }

      // In point I / M
      if (keyLower === 'i' || keyLower === 'm') {
        e.preventDefault();
        const store = useTimelineStore.getState();
        store.setInPoint(store.playheadFrame);
        return;
      }

      // Out point O
      if (keyLower === 'o') {
        e.preventDefault();
        const store = useTimelineStore.getState();
        store.setOutPoint(store.playheadFrame);
        return;
      }

      // Toggle Maximize with Backtick `
      if (e.key === '`') {
        e.preventDefault();
        if (maximizedPanel) {
          setMaximizedPanel(null);
        } else if (focusedPanel) {
          toggleMaximize(focusedPanel);
        }
        return;
      }

      // Escape key (clear selection, cancel drag guides, close maximize)
      if (e.key === 'Escape') {
        e.preventDefault();
        const store = useTimelineStore.getState();
        store.clearSelection();
        store.setSnapTargetFrame(null);
        if (maximizedPanel) {
          setMaximizedPanel(null);
        }
        return;
      }

      // Left Arrow (step backward)
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        const delta = e.shiftKey ? -10 : -1;
        useTimelineStore.getState().stepPlayhead(delta);
        return;
      }

      // Right Arrow (step forward)
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        const delta = e.shiftKey ? 10 : 1;
        useTimelineStore.getState().stepPlayhead(delta);
        return;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [
    focusedPanel,
    maximizedPanel,
    toggleMaximize,
    setMaximizedPanel,
    toggleAgentPanel,
    toggleShortcutsHelp,
    setExportDialogOpen,
  ]);
}
