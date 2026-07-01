import React, { useEffect } from 'react';
import { Group, Panel } from 'react-resizable-panels';
import { useLayoutStore } from './store/layoutStore';
import useGlobalShortcuts from './hooks/useGlobalShortcuts';
import FocusablePanel from './components/FocusablePanel';
import CustomResizeHandle from './components/CustomResizeHandle';
import { MediaPanel, PreviewPanel, InspectorPanel, AgentPanel, TimelinePanel } from './components/Panels';
import { ErrorBoundary } from './components/ErrorBoundary';

import { KeyboardShortcutsHelp } from './components/KeyboardShortcutsHelp';
import ExportDialog from './components/ExportDialog';
import TitleBar from './components/TitleBar';
import PreferencesDialog from './components/PreferencesDialog';
import './store/projectStore'; // ensure subscription is registered

import TemplatePicker from './components/TemplatePicker';

const injectFont = (family: string, filePath: string) => {
  const id = `font-inject-${family.replace(/\s+/g, '-').toLowerCase()}`;
  if (document.getElementById(id)) return;

  const style = document.createElement('style');
  style.id = id;
  style.textContent = `@font-face { font-family: '${family}'; src: url('clipai-fonts://${encodeURIComponent(filePath.replace(/\\/g, '/'))}'); }`;
  document.head.appendChild(style);
};

import { Check, AlertCircle, Info } from 'lucide-react';

import { useTimelineSync } from './hooks/useTimelineSync';

export default function App() {
  // Attach timeline sync hook
  useTimelineSync();

  // Attach global keyboard shortcuts hook
  useGlobalShortcuts();

  // Load saved fonts on startup
  useEffect(() => {
    const loadSavedFonts = async () => {
      try {
        if (!window.api) return;
        const saved = await window.api.fontsListDownloaded();
        for (const font of saved) {
          injectFont(font.family, font.filePath);
        }
      } catch (err) {
        console.error('Failed to load saved fonts:', err);
      }
    };
    loadSavedFonts();
  }, []);

  const agentPanelOpen = useLayoutStore((state) => state.agentPanelOpen);
  const maximizedPanel = useLayoutStore((state) => state.maximizedPanel);
  const toasts = useLayoutStore((state) => state.toasts);
  const removeToast = useLayoutStore((state) => state.removeToast);

  const isMediaMax = maximizedPanel === 'media';
  const isPreviewMax = maximizedPanel === 'preview';
  const isInspectorMax = maximizedPanel === 'inspector';
  const isAgentMax = maximizedPanel === 'agent';
  const isAnyTopMax = isMediaMax || isPreviewMax || isInspectorMax || isAgentMax;

  // Helper for horizontal top group panels
  const getPanelProps = (id: string, defaultSize: number, minSize: number) => {
    if (maximizedPanel === id) {
      return {
        size: 100,
        minSize: 100,
        maxSize: 100,
      };
    }
    if (maximizedPanel !== null) {
      return {
        size: 0,
        minSize: 0,
        maxSize: 0,
      };
    }
    return {
      defaultSize,
      minSize,
      maxSize: 100,
    };
  };

  // Helper for vertical top/bottom panels
  const getVerticalPanelProps = (id: 'top' | 'timeline', defaultSize: number, minSize: number) => {
    if (id === 'top') {
      if (isAnyTopMax) {
        return {
          size: 100,
          minSize: 100,
          maxSize: 100,
        };
      }
      if (maximizedPanel === 'timeline') {
        return {
          size: 0,
          minSize: 0,
          maxSize: 0,
        };
      }
    } else if (id === 'timeline') {
      if (maximizedPanel === 'timeline') {
        return {
          size: 100,
          minSize: 100,
          maxSize: 100,
        };
      }
      if (isAnyTopMax) {
        return {
          size: 0,
          minSize: 0,
          maxSize: 0,
        };
      }
    }
    return {
      defaultSize,
      minSize,
      maxSize: 100,
    };
  };

  return (
    <div className="w-screen h-screen bg-[#111113] text-zinc-200 overflow-hidden select-none flex flex-col">
      <TitleBar />
      <div className="flex-1 min-h-0">
      <Group orientation="vertical" id="vertical-group">
        <Panel {...getVerticalPanelProps('top', 70, 20)} id="top-section-panel">
          <Group orientation="horizontal" id="horizontal-group">

            {/* Left: Media Panel */}
            <Panel {...getPanelProps('media', 20, 12)} id="media-panel">
              <FocusablePanel panelId="media">
                <ErrorBoundary label="Media Panel">
                  <MediaPanel />
                </ErrorBoundary>
              </FocusablePanel>
            </Panel>

            {/* Resize handle between Media and Preview */}
            {maximizedPanel === null && (
              <CustomResizeHandle orientation="horizontal" id="media-preview-handle" />
            )}

            {/* Center: Preview Panel */}
            <Panel {...getPanelProps('preview', 40, 0)} id="preview-panel">
              <FocusablePanel panelId="preview">
                <ErrorBoundary label="Preview Panel">
                  <PreviewPanel />
                </ErrorBoundary>
              </FocusablePanel>
            </Panel>

            {/* Resize handle between Preview and Inspector */}
            {maximizedPanel === null && (
              <CustomResizeHandle orientation="horizontal" id="preview-inspector-handle" />
            )}

            {/* Right: Inspector Panel */}
            <Panel {...getPanelProps('inspector', 20, 15)} id="inspector-panel">
              <FocusablePanel panelId="inspector">
                <ErrorBoundary label="Inspector Panel">
                  <InspectorPanel />
                </ErrorBoundary>
              </FocusablePanel>
            </Panel>

            {/* Render Agent Panel and Handle only if open */}
            {agentPanelOpen && (
              <>
                {maximizedPanel === null && (
                  <CustomResizeHandle orientation="horizontal" id="inspector-agent-handle" />
                )}
                {/* Far Right: Agent Panel */}
                <Panel {...getPanelProps('agent', 20, 15)} id="agent-panel">
                  <FocusablePanel panelId="agent">
                    <ErrorBoundary label="Agent Panel">
                      <AgentPanel />
                    </ErrorBoundary>
                  </FocusablePanel>
                </Panel>
              </>
            )}

          </Group>
        </Panel>

        {/* Resize handle between Top and Timeline */}
        {maximizedPanel === null && (
          <CustomResizeHandle orientation="vertical" id="top-timeline-handle" />
        )}

        {/* Bottom: Timeline Panel */}
        <Panel {...getVerticalPanelProps('timeline', 30, 10)} id="timeline-panel">
          <FocusablePanel panelId="timeline">
            <ErrorBoundary label="Timeline Panel">
              <TimelinePanel />
            </ErrorBoundary>
          </FocusablePanel>
        </Panel>
      </Group>
      </div>
      <KeyboardShortcutsHelp />
      <ExportDialog />
      <PreferencesDialog />
      <TemplatePicker />

      {/* Toast Overlay Container */}
      <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 pointer-events-none">
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className={`pointer-events-auto px-4 py-2.5 rounded-lg border text-xs shadow-lg flex items-center gap-2 max-w-sm animate-in fade-in slide-in-from-bottom-3 duration-200 ${
              toast.type === 'success'
                ? 'bg-[#0f1f18]/90 text-emerald-300 border-emerald-500/30'
                : toast.type === 'error'
                ? 'bg-[#291415]/90 text-rose-300 border-rose-500/30'
                : toast.type === 'warning'
                ? 'bg-[#241a0f]/90 text-amber-300 border-amber-500/30'
                : 'bg-zinc-900/95 text-zinc-300 border-zinc-800'
            }`}
          >
            {toast.type === 'success' && <Check className="w-4 h-4 text-emerald-400 shrink-0" />}
            {toast.type === 'error' && <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />}
            {toast.type === 'warning' && <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" />}
            {toast.type === 'info' && <Info className="w-4 h-4 text-blue-400 shrink-0" />}
            <span className="font-medium">{toast.message}</span>
            <button
              onClick={() => removeToast(toast.id)}
              className="text-zinc-500 hover:text-zinc-300 transition-colors ml-4 font-bold"
            >
              ✕
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
