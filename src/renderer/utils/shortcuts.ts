export interface Shortcut {
  key: string;
  description: string;
  category: 'Playback' | 'Editing' | 'Tools' | 'Layout';
}

export const SHORTCUTS: Shortcut[] = [
  // Playback
  { key: 'Space', description: 'Toggle playback (play/pause)', category: 'Playback' },
  { key: 'Left Arrow', description: 'Step 1 frame backward', category: 'Playback' },
  { key: 'Right Arrow', description: 'Step 1 frame forward', category: 'Playback' },
  { key: 'Shift + Left Arrow', description: 'Step 10 frames backward', category: 'Playback' },
  { key: 'Shift + Right Arrow', description: 'Step 10 frames forward', category: 'Playback' },

  // Editing
  { key: '[', description: 'Trim clip start to playhead', category: 'Editing' },
  { key: ']', description: 'Trim clip end to playhead', category: 'Editing' },
  { key: 'I', description: 'Set In Point at playhead', category: 'Editing' },
  { key: 'O', description: 'Set Out Point at playhead', category: 'Editing' },
  { key: 'Delete / Backspace', description: 'Delete selected clips', category: 'Editing' },
  { key: 'Shift + Delete / Backspace', description: 'Ripple delete selected clips', category: 'Editing' },
  { key: 'Ctrl/Cmd + A', description: 'Select all clips', category: 'Editing' },
  { key: 'Ctrl/Cmd + Z', description: 'Undo last action', category: 'Editing' },
  { key: 'Ctrl/Cmd + Shift + Z', description: 'Redo last action', category: 'Editing' },
  { key: 'Escape', description: 'Clear selection / cancel current operation', category: 'Editing' },

  // Tools
  { key: 'V', description: 'Switch to Pointer tool', category: 'Tools' },
  { key: 'C', description: 'Switch to Razor (Split) tool', category: 'Tools' },

  // Layout
  { key: '` (Backtick)', description: 'Toggle maximize on focused panel', category: 'Layout' },
  { key: 'Ctrl/Cmd + Shift + A', description: 'Toggle Agent panel visibility', category: 'Layout' },
  { key: 'Ctrl/Cmd + ?', description: 'Toggle Keyboard Shortcuts help modal', category: 'Layout' },
];
