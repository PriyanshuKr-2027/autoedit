import { create } from 'zustand';

export type SettingsTab = 'general' | 'ai' | 'models' | 'about';

export interface ToastInfo {
  id: string;
  message: string;
  type: 'info' | 'success' | 'warning' | 'error';
}

interface LayoutState {
  agentPanelOpen: boolean;
  focusedPanel: string | null;
  maximizedPanel: string | null;
  shortcutsHelpOpen: boolean;
  exportDialogOpen: boolean;
  preferencesOpen: boolean;
  settingsTab: SettingsTab;
  jobQueueOpen: boolean;
  templatePickerOpen: boolean;
  toasts: ToastInfo[];
  setAgentPanelOpen: (open: boolean) => void;
  toggleAgentPanel: () => void;
  setFocusedPanel: (panelId: string | null) => void;
  setMaximizedPanel: (panelId: string | null) => void;
  toggleMaximize: (panelId: string | null) => void;
  setShortcutsHelpOpen: (open: boolean) => void;
  toggleShortcutsHelp: () => void;
  setExportDialogOpen: (open: boolean) => void;
  toggleExportDialog: () => void;
  setPreferencesOpen: (open: boolean) => void;
  togglePreferences: () => void;
  setSettingsTab: (tab: SettingsTab) => void;
  openSettingsOnTab: (tab: SettingsTab) => void;
  setJobQueueOpen: (open: boolean) => void;
  toggleJobQueue: () => void;
  setTemplatePickerOpen: (open: boolean) => void;
  toggleTemplatePicker: () => void;
  addToast: (message: string, type?: ToastInfo['type']) => void;
  removeToast: (id: string) => void;
}

export const useLayoutStore = create<LayoutState>((set) => ({
  agentPanelOpen: true,
  focusedPanel: null,
  maximizedPanel: null,
  shortcutsHelpOpen: false,
  exportDialogOpen: false,
  preferencesOpen: false,
  settingsTab: 'general',
  jobQueueOpen: false,
  templatePickerOpen: false,
  toasts: [],
  setAgentPanelOpen: (open) => set({ agentPanelOpen: open }),
  toggleAgentPanel: () => set((state) => ({ agentPanelOpen: !state.agentPanelOpen })),
  setFocusedPanel: (panelId) => set({ focusedPanel: panelId }),
  setMaximizedPanel: (panelId) => set({ maximizedPanel: panelId }),
  toggleMaximize: (panelId) =>
    set((state) => ({
      maximizedPanel: state.maximizedPanel === panelId ? null : panelId,
    })),
  setShortcutsHelpOpen: (open) => set({ shortcutsHelpOpen: open }),
  toggleShortcutsHelp: () => set((state) => ({ shortcutsHelpOpen: !state.shortcutsHelpOpen })),
  setExportDialogOpen: (open) => set({ exportDialogOpen: open }),
  toggleExportDialog: () => set((state) => ({ exportDialogOpen: !state.exportDialogOpen })),
  setPreferencesOpen: (open) => set({ preferencesOpen: open }),
  togglePreferences: () => set((state) => ({ preferencesOpen: !state.preferencesOpen })),
  setSettingsTab: (tab) => set({ settingsTab: tab }),
  openSettingsOnTab: (tab) => set({ preferencesOpen: true, settingsTab: tab }),
  setJobQueueOpen: (open) => set({ jobQueueOpen: open }),
  toggleJobQueue: () => set((state) => ({ jobQueueOpen: !state.jobQueueOpen })),
  setTemplatePickerOpen: (open) => set({ templatePickerOpen: open }),
  toggleTemplatePicker: () => set((state) => ({ templatePickerOpen: !state.templatePickerOpen })),
  addToast: (message, type = 'info') => {
    const id = Math.random().toString(36).substring(2, 9);
    set((state) => ({ toasts: [...state.toasts, { id, message, type }] }));
    setTimeout(() => {
      set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) }));
    }, 4500);
  },
  removeToast: (id) => set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) })),
}));
