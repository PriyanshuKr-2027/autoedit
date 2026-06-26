import React, { useRef, useEffect, useCallback, useState } from 'react';
import {
  Upload,
  Download,
  Wand2,
  Loader2,
  Plus,
  Trash2,
  Lock,
  Unlock,
  RefreshCw,
  ChevronDown,
  X,
  Check,
  AlignLeft,
  AlignCenter,
  AlignRight,
  Type,
} from 'lucide-react';
import { useSubtitleStore, STYLE_PRESETS } from '../store/subtitleStore';
import { useTimelineStore } from '../store/timelineStore';
import { useMediaStore } from '../store/mediaStore';
import { SubtitleSegment, SubtitleStyle } from '../../shared/types/subtitle';

// ── Format seconds to HH:MM:SS.ms ────────────────────────────────────────────
function fmtTime(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  const ms = Math.floor((sec % 1) * 100);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(ms).padStart(2, '0')}`;
}

function parseFmtTime(str: string): number {
  const clean = str.replace(',', '.');
  const parts = clean.split(':');
  if (parts.length === 3) {
    return parseInt(parts[0]) * 3600 + parseInt(parts[1]) * 60 + parseFloat(parts[2]);
  }
  return 0;
}

// ── Preset display labels ─────────────────────────────────────────────────────
const PRESET_LABELS: Record<string, { label: string; emoji: string; desc: string }> = {
  default: { label: 'Default', emoji: '💬', desc: 'White text, bottom' },
  'tiktok-bold': { label: 'TikTok Bold', emoji: '🔥', desc: 'Yellow word highlight, centered' },
  hormozi: { label: 'Hormozi', emoji: '💪', desc: 'Green pop, large stroke' },
  neon: { label: 'Neon Glow', emoji: '✨', desc: 'Cyan glow effect' },
  cinematic: { label: 'Cinematic', emoji: '🎬', desc: 'Serif, subtle shadow' },
  minimal: { label: 'Minimal', emoji: '⬜', desc: 'Box background, clean' },
  karaoke: { label: 'Karaoke', emoji: '🎤', desc: 'Gold word tracking' },
};

// ── Style Preset Dropdown ─────────────────────────────────────────────────────
function PresetDropdown({
  current,
  onSelect,
}: {
  current: string;
  onSelect: (name: SubtitleStyle['preset']) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [open]);

  const info = PRESET_LABELS[current] || PRESET_LABELS['default'];

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen((p) => !p)}
        className="flex items-center gap-2 bg-zinc-800 hover:bg-zinc-750 border border-zinc-700/60 rounded-lg px-3 py-1.5 text-xs text-zinc-200 transition-colors w-full"
      >
        <span>{info.emoji}</span>
        <span className="flex-1 text-left font-semibold">{info.label}</span>
        <ChevronDown className={`w-3 h-3 text-zinc-400 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className="absolute z-50 top-full mt-1 left-0 right-0 bg-[#1c1c1e] border border-zinc-700/60 rounded-xl shadow-2xl overflow-hidden">
          {Object.entries(PRESET_LABELS).map(([key, meta]) => (
            <button
              key={key}
              onClick={() => {
                onSelect(key as SubtitleStyle['preset']);
                setOpen(false);
              }}
              className={`flex items-center gap-2.5 w-full px-3 py-2.5 text-left transition-colors hover:bg-zinc-700/50 ${
                key === current ? 'bg-blue-600/10 border-l-2 border-blue-500' : ''
              }`}
            >
              <span className="text-base">{meta.emoji}</span>
              <div className="flex-1 min-w-0">
                <div className="text-xs font-semibold text-zinc-200">{meta.label}</div>
                <div className="text-[10px] text-zinc-500 truncate">{meta.desc}</div>
              </div>
              {key === current && <Check className="w-3 h-3 text-blue-400 shrink-0" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// ── Subtitle Timeline ─────────────────────────────────────────────────────────
function SubtitleTimeline({
  segments,
  totalDuration,
  playheadSec,
  activeTrackId,
  selectedSegmentId,
}: {
  segments: SubtitleSegment[];
  totalDuration: number;
  playheadSec: number;
  activeTrackId: string;
  selectedSegmentId: string | null;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const updateSegment = useSubtitleStore((s) => s.updateSegment);
  const setSelectedSegmentId = useSubtitleStore((s) => s.setSelectedSegmentId);
  const setCurrentFrame = useTimelineStore((s) => s.setCurrentFrame);
  const fps = useTimelineStore((s) => s.fps);

  const duration = totalDuration > 0 ? totalDuration : 60;

  const handleMouseDown = useCallback(
    (e: React.MouseEvent, seg: SubtitleSegment, edge: 'move' | 'start' | 'end') => {
      e.stopPropagation();
      setSelectedSegmentId(seg.id);
      const container = containerRef.current;
      if (!container) return;

      const rect = container.getBoundingClientRect();
      const startX = e.clientX;
      const origStart = seg.startSec;
      const origEnd = seg.endSec;

      const onMove = (mv: MouseEvent) => {
        const dx = mv.clientX - startX;
        const dt = (dx / rect.width) * duration;

        if (edge === 'move') {
          const newStart = Math.max(0, origStart + dt);
          const newEnd = newStart + (origEnd - origStart);
          updateSegment(activeTrackId, seg.id, { startSec: newStart, endSec: newEnd });
        } else if (edge === 'start') {
          const newStart = Math.max(0, Math.min(origStart + dt, origEnd - 0.1));
          updateSegment(activeTrackId, seg.id, { startSec: newStart });
        } else {
          const newEnd = Math.max(origEnd + dt, origStart + 0.1);
          updateSegment(activeTrackId, seg.id, { endSec: newEnd });
        }
      };

      const onUp = () => {
        document.removeEventListener('mousemove', onMove);
        document.removeEventListener('mouseup', onUp);
      };

      document.addEventListener('mousemove', onMove);
      document.addEventListener('mouseup', onUp);
    },
    [activeTrackId, duration, updateSegment, setSelectedSegmentId]
  );

  const handleTimelineClick = (e: React.MouseEvent) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const x = e.clientX - rect.left;
    const clickSec = (x / rect.width) * duration;
    setCurrentFrame(Math.round(clickSec * fps));
  };

  const playheadPct = Math.min(1, playheadSec / duration) * 100;

  return (
    <div
      ref={containerRef}
      className="relative h-10 rounded-lg overflow-hidden cursor-crosshair select-none"
      style={{ background: 'linear-gradient(to bottom, #111 0%, #1a1a2e 100%)' }}
      onClick={handleTimelineClick}
    >
      {/* Ruler tick marks */}
      {Array.from({ length: Math.ceil(duration / 5) + 1 }).map((_, i) => {
        const pct = ((i * 5) / duration) * 100;
        if (pct > 100) return null;
        return (
          <div
            key={i}
            className="absolute top-0 h-full"
            style={{ left: `${pct}%`, borderLeft: '1px solid rgba(255,255,255,0.06)' }}
          >
            <span className="absolute top-0.5 left-0.5 text-[8px] font-mono text-zinc-600">
              {i * 5}s
            </span>
          </div>
        );
      })}

      {/* Segment blocks */}
      {segments.map((seg) => {
        const left = (seg.startSec / duration) * 100;
        const width = ((seg.endSec - seg.startSec) / duration) * 100;
        const isSelected = seg.id === selectedSegmentId;

        return (
          <div
            key={seg.id}
            className="absolute top-1 bottom-1 rounded flex items-center overflow-hidden group"
            style={{
              left: `${left}%`,
              width: `${Math.max(width, 0.5)}%`,
              background: isSelected
                ? 'linear-gradient(135deg, #3b82f6 0%, #6366f1 100%)'
                : 'linear-gradient(135deg, #27272a 0%, #3f3f46 100%)',
              border: isSelected ? '1px solid #60a5fa' : '1px solid rgba(255,255,255,0.08)',
              cursor: 'grab',
              zIndex: isSelected ? 2 : 1,
            }}
            onMouseDown={(e) => handleMouseDown(e, seg, 'move')}
          >
            {/* Left resize handle */}
            <div
              className="absolute left-0 top-0 bottom-0 w-1.5 cursor-ew-resize opacity-0 group-hover:opacity-100 bg-white/20 rounded-l"
              onMouseDown={(e) => {
                e.stopPropagation();
                handleMouseDown(e, seg, 'start');
              }}
            />
            {/* Label */}
            <span className="px-1 text-[9px] text-white/80 truncate pointer-events-none select-none">
              {seg.text.substring(0, 18)}
            </span>
            {/* Right resize handle */}
            <div
              className="absolute right-0 top-0 bottom-0 w-1.5 cursor-ew-resize opacity-0 group-hover:opacity-100 bg-white/20 rounded-r"
              onMouseDown={(e) => {
                e.stopPropagation();
                handleMouseDown(e, seg, 'end');
              }}
            />
          </div>
        );
      })}

      {/* Playhead */}
      <div
        className="absolute top-0 bottom-0 w-px bg-red-400 z-10 pointer-events-none"
        style={{ left: `${playheadPct}%` }}
      >
        <div className="w-2 h-2 bg-red-400 rounded-full absolute -top-0.5 -left-[3px]" />
      </div>
    </div>
  );
}

// ── Segment Row ───────────────────────────────────────────────────────────────
function SegmentRow({
  seg,
  trackId,
  isSelected,
  isActive,
}: {
  seg: SubtitleSegment;
  trackId: string;
  isSelected: boolean;
  isActive: boolean;
}) {
  const updateSegment = useSubtitleStore((s) => s.updateSegment);
  const removeSegment = useSubtitleStore((s) => s.removeSegment);
  const setSelectedSegmentId = useSubtitleStore((s) => s.setSelectedSegmentId);
  const resyncSeg = useSubtitleStore((s) => s.resyncSegment);
  const assets = useMediaStore((s) => s.assets);
  const [startStr, setStartStr] = useState(fmtTime(seg.startSec));
  const [endStr, setEndStr] = useState(fmtTime(seg.endSec));
  const [textVal, setTextVal] = useState(seg.text);
  const [isResyncing, setIsResyncing] = useState(false);

  useEffect(() => {
    setStartStr(fmtTime(seg.startSec));
    setEndStr(fmtTime(seg.endSec));
    setTextVal(seg.text);
  }, [seg.startSec, seg.endSec, seg.text]);

  const handleResync = async () => {
    const videoAsset = assets.find((a) => a.mediaType === 'video');
    if (!videoAsset) return;
    setIsResyncing(true);
    try {
      await resyncSeg(trackId, seg.id, videoAsset.path);
    } finally {
      setIsResyncing(false);
    }
  };

  const speakerColors: Record<string, string> = {
    'Speaker 1': 'bg-blue-500',
    'Speaker 2': 'bg-emerald-500',
    'Speaker 3': 'bg-amber-500',
    'Speaker 4': 'bg-rose-500',
  };
  const speakerColor = seg.speaker ? (speakerColors[seg.speaker] || 'bg-zinc-500') : null;

  return (
    <div
      className={`group flex gap-2 items-start px-2 py-2 rounded-lg border transition-all cursor-pointer ${
        isSelected
          ? 'border-blue-500/60 bg-blue-600/8'
          : isActive
          ? 'border-zinc-600 bg-zinc-800/60'
          : 'border-transparent hover:border-zinc-700 hover:bg-zinc-800/40'
      }`}
      onClick={() => setSelectedSegmentId(isSelected ? null : seg.id)}
    >
      {/* Speaker Dot */}
      {speakerColor && (
        <div className={`w-1.5 h-1.5 rounded-full mt-2 shrink-0 ${speakerColor}`} />
      )}

      {/* Time inputs */}
      <div className="flex flex-col gap-1 shrink-0">
        <input
          type="text"
          value={startStr}
          onChange={(e) => setStartStr(e.target.value)}
          onBlur={() => {
            const t = parseFmtTime(startStr);
            if (!isNaN(t)) updateSegment(trackId, seg.id, { startSec: t });
            else setStartStr(fmtTime(seg.startSec));
          }}
          onClick={(e) => e.stopPropagation()}
          className="w-20 text-[9px] font-mono bg-zinc-900 border border-zinc-700/60 rounded px-1.5 py-0.5 text-zinc-300 focus:border-blue-500 focus:outline-none"
        />
        <input
          type="text"
          value={endStr}
          onChange={(e) => setEndStr(e.target.value)}
          onBlur={() => {
            const t = parseFmtTime(endStr);
            if (!isNaN(t)) updateSegment(trackId, seg.id, { endSec: t });
            else setEndStr(fmtTime(seg.endSec));
          }}
          onClick={(e) => e.stopPropagation()}
          className="w-20 text-[9px] font-mono bg-zinc-900 border border-zinc-700/60 rounded px-1.5 py-0.5 text-zinc-300 focus:border-blue-500 focus:outline-none"
        />
      </div>

      {/* Text area */}
      <textarea
        value={textVal}
        onChange={(e) => setTextVal(e.target.value)}
        onBlur={() => updateSegment(trackId, seg.id, { text: textVal })}
        onClick={(e) => e.stopPropagation()}
        rows={2}
        className="flex-1 text-xs bg-zinc-900 border border-zinc-700/60 rounded px-2 py-1 text-zinc-200 resize-none focus:border-blue-500 focus:outline-none leading-relaxed"
      />

      {/* Action buttons (visible on hover or selected) */}
      <div className={`flex flex-col gap-1 shrink-0 transition-opacity ${isSelected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'}`}>
        <button
          title={seg.locked ? 'Unlock' : 'Lock'}
          onClick={(e) => { e.stopPropagation(); updateSegment(trackId, seg.id, { locked: !seg.locked }); }}
          className="p-1 rounded hover:bg-zinc-700 text-zinc-500 hover:text-zinc-200 transition-colors"
        >
          {seg.locked ? <Lock className="w-3 h-3 text-amber-400" /> : <Unlock className="w-3 h-3" />}
        </button>
        {seg.words && seg.words.length > 0 && (
          <button
            title="Re-sync this segment"
            onClick={(e) => { e.stopPropagation(); handleResync(); }}
            disabled={isResyncing}
            className="p-1 rounded hover:bg-zinc-700 text-zinc-500 hover:text-zinc-200 transition-colors"
          >
            {isResyncing ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
          </button>
        )}
        <button
          title="Delete"
          onClick={(e) => { e.stopPropagation(); removeSegment(trackId, seg.id); }}
          className="p-1 rounded hover:bg-red-600/20 text-zinc-500 hover:text-red-400 transition-colors"
        >
          <Trash2 className="w-3 h-3" />
        </button>
      </div>
    </div>
  );
}

// ── Export Format Dropdown ────────────────────────────────────────────────────
function ExportMenu({ trackId }: { trackId: string }) {
  const [open, setOpen] = useState(false);
  const exportSubtitles = useSubtitleStore((s) => s.exportSubtitles);

  const handleExport = async (format: 'srt' | 'vtt' | 'ass') => {
    setOpen(false);
    const content = await exportSubtitles(trackId, format);
    if (!content) return;
    const blob = new Blob([content], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `subtitles.${format}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="relative">
      <button
        onClick={() => setOpen((p) => !p)}
        className="flex items-center gap-1.5 bg-zinc-700 hover:bg-zinc-600 border border-zinc-600 rounded-lg px-2.5 py-1.5 text-xs text-zinc-200 transition-colors"
      >
        <Download className="w-3.5 h-3.5" />
        Export
        <ChevronDown className={`w-3 h-3 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="absolute z-50 top-full mt-1 right-0 bg-[#1c1c1e] border border-zinc-700/60 rounded-xl shadow-2xl overflow-hidden min-w-[120px]">
          {(['srt', 'vtt', 'ass'] as const).map((fmt) => (
            <button
              key={fmt}
              onClick={() => handleExport(fmt)}
              className="block w-full text-left px-3 py-2 text-xs text-zinc-200 hover:bg-zinc-700 uppercase font-mono"
            >
              .{fmt}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// ── Main SubtitleEditor ───────────────────────────────────────────────────────
export default function SubtitleEditor() {
  const tracks = useSubtitleStore((s) => s.tracks);
  const activeTrackId = useSubtitleStore((s) => s.activeTrackId);
  const selectedSegmentId = useSubtitleStore((s) => s.selectedSegmentId);
  const isSyncing = useSubtitleStore((s) => s.isSyncing);
  const setEditorOpen = useSubtitleStore((s) => s.setEditorOpen);
  const syncWhisper = useSubtitleStore((s) => s.syncWhisper);
  const importSubtitles = useSubtitleStore((s) => s.importSubtitles);
  const bakeSubtitles = useSubtitleStore((s) => s.bakeSubtitles);
  const applyStylePreset = useSubtitleStore((s) => s.applyStylePreset);
  const addSegment = useSubtitleStore((s) => s.addSegment);
  const setActiveTrackId = useSubtitleStore((s) => s.setActiveTrackId);

  const assets = useMediaStore((s) => s.assets);
  const playheadFrame = useTimelineStore((s) => s.playheadFrame);
  const fps = useTimelineStore((s) => s.fps);

  const [isBaking, setIsBaking] = useState(false);
  const [bakeError, setBakeError] = useState<string | null>(null);
  const [bakeSuccess, setBakeSuccess] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const activeTrack = activeTrackId ? tracks[activeTrackId] : null;
  const segments = activeTrack?.segments ?? [];
  const playheadSec = playheadFrame / fps;
  const videoAsset = assets.find((a) => a.mediaType === 'video');

  // Estimate total duration from segments or clip
  const totalDuration = segments.length > 0
    ? Math.max(...segments.map((s) => s.endSec)) + 2
    : videoAsset?.duration ?? 60;

  // Active segment is one whose time range contains the playhead
  const activeSegmentId = segments.find(
    (s) => playheadSec >= s.startSec && playheadSec <= s.endSec
  )?.id ?? null;

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !videoAsset) return;
    await importSubtitles(videoAsset.id, (file as any).path || file.name);
  };

  const handleSync = async () => {
    if (!videoAsset) return;
    await syncWhisper(videoAsset.id, videoAsset.path);
  };

  const handleBake = async () => {
    if (!activeTrackId || !videoAsset) return;
    setIsBaking(true);
    setBakeError(null);
    setBakeSuccess(false);
    const result = await bakeSubtitles(activeTrackId, videoAsset.path);
    setIsBaking(false);
    if (result.success) {
      setBakeSuccess(true);
      setTimeout(() => setBakeSuccess(false), 3000);
    } else {
      setBakeError(result.error ?? 'Unknown error');
    }
  };

  const handleAddSegment = () => {
    if (!activeTrackId) return;
    const newSeg: SubtitleSegment = {
      id: `seg-${Math.random().toString(36).substring(2, 9)}`,
      startSec: playheadSec,
      endSec: playheadSec + 2,
      text: 'New subtitle',
    };
    addSegment(activeTrackId, newSeg);
  };

  // ── No tracks ────────────────────────────────────────────────────────────────
  const renderEmptyState = () => (
    <div className="flex-1 flex flex-col items-center justify-center gap-4 py-12 px-4">
      <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-blue-600/30 to-purple-600/20 flex items-center justify-center border border-blue-500/20">
        <Type className="w-6 h-6 text-blue-400" />
      </div>
      <div className="text-center">
        <p className="text-sm font-semibold text-zinc-200 mb-1">No Subtitle Track</p>
        <p className="text-xs text-zinc-500">Auto-sync with Whisper or import an SRT / VTT file to get started.</p>
      </div>
      <div className="flex gap-2">
        <button
          onClick={handleSync}
          disabled={!videoAsset || isSyncing}
          className="flex items-center gap-1.5 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 rounded-lg px-3 py-2 text-xs font-semibold text-white transition-colors"
        >
          {isSyncing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Wand2 className="w-3.5 h-3.5" />}
          {isSyncing ? 'Syncing…' : 'Auto-Sync'}
        </button>
        <button
          onClick={() => fileInputRef.current?.click()}
          disabled={!videoAsset}
          className="flex items-center gap-1.5 bg-zinc-700 hover:bg-zinc-600 disabled:opacity-50 rounded-lg px-3 py-2 text-xs font-semibold text-zinc-200 transition-colors"
        >
          <Upload className="w-3.5 h-3.5" />
          Import File
        </button>
      </div>
      <input ref={fileInputRef} type="file" accept=".srt,.vtt,.ass,.ssa" className="hidden" onChange={handleImport} />
    </div>
  );

  return (
    <div className="flex flex-col h-full bg-[#18181b] text-zinc-200 select-none">
      {/* ── Header Toolbar ── */}
      <div className="flex items-center gap-2 px-3 py-2 border-b border-zinc-800 bg-zinc-900/50 shrink-0">
        <span className="text-xs font-bold text-zinc-300 uppercase tracking-wider mr-1">Subtitle Editor</span>

        {/* Track tabs */}
        {Object.values(tracks).length > 0 && (
          <div className="flex gap-1 mr-auto flex-wrap">
            {Object.values(tracks).map((t) => (
              <button
                key={t.id}
                onClick={() => setActiveTrackId(t.id)}
                className={`text-[10px] px-2 py-0.5 rounded-full border transition-colors ${
                  t.id === activeTrackId
                    ? 'border-blue-500 text-blue-300 bg-blue-600/15'
                    : 'border-zinc-700 text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {t.name.length > 16 ? t.name.slice(0, 16) + '…' : t.name}
              </button>
            ))}
          </div>
        )}

        <div className="flex items-center gap-1.5 ml-auto">
          {/* Auto-sync */}
          <button
            onClick={handleSync}
            disabled={!videoAsset || isSyncing}
            title="Auto-sync with Whisper"
            className="flex items-center gap-1 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-white transition-colors"
          >
            {isSyncing ? <Loader2 className="w-3 h-3 animate-spin" /> : <Wand2 className="w-3 h-3" />}
            {isSyncing ? 'Syncing…' : 'Auto-Sync'}
          </button>

          {/* Import */}
          <button
            onClick={() => fileInputRef.current?.click()}
            disabled={!videoAsset}
            title="Import SRT / VTT / ASS"
            className="flex items-center gap-1 bg-zinc-700 hover:bg-zinc-600 disabled:opacity-50 rounded-lg px-2.5 py-1.5 text-xs text-zinc-200 transition-colors"
          >
            <Upload className="w-3 h-3" />
          </button>
          <input ref={fileInputRef} type="file" accept=".srt,.vtt,.ass,.ssa" className="hidden" onChange={handleImport} />

          {/* Export dropdown */}
          {activeTrackId && <ExportMenu trackId={activeTrackId} />}

          {/* Add segment */}
          {activeTrackId && (
            <button
              onClick={handleAddSegment}
              title="Add segment at playhead"
              className="flex items-center gap-1 bg-zinc-700 hover:bg-zinc-600 rounded-lg px-2.5 py-1.5 text-xs text-zinc-200 transition-colors"
            >
              <Plus className="w-3 h-3" />
            </button>
          )}

          {/* Bake */}
          {activeTrackId && (
            <button
              onClick={handleBake}
              disabled={isBaking || !videoAsset}
              title="Burn subtitles into video"
              className={`flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                bakeSuccess
                  ? 'bg-emerald-600 text-white'
                  : 'bg-orange-600 hover:bg-orange-500 disabled:opacity-50 text-white'
              }`}
            >
              {isBaking ? <Loader2 className="w-3 h-3 animate-spin" /> : bakeSuccess ? <Check className="w-3 h-3" /> : null}
              {isBaking ? 'Baking…' : bakeSuccess ? 'Done!' : 'Bake In'}
            </button>
          )}

          {/* Close */}
          <button
            onClick={() => setEditorOpen(false)}
            className="ml-1 p-1.5 rounded-lg hover:bg-zinc-700 text-zinc-500 hover:text-zinc-200 transition-colors"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Bake error banner */}
      {bakeError && (
        <div className="px-3 py-1.5 bg-red-600/20 border-b border-red-500/30 text-xs text-red-300">
          {bakeError}
        </div>
      )}

      {!activeTrack ? (
        renderEmptyState()
      ) : (
        <>
          {/* ── Style Preset + Timeline ─────────────────────────────────────────── */}
          <div className="px-3 py-2 border-b border-zinc-800 shrink-0 space-y-2">
            <div className="flex gap-2 items-center">
              <span className="text-[10px] text-zinc-500 uppercase tracking-wider shrink-0">Style</span>
              <div className="flex-1">
                <PresetDropdown
                  current={activeTrack.defaultStyle.preset}
                  onSelect={(preset) => applyStylePreset(activeTrackId!, preset)}
                />
              </div>
              <span className="text-[10px] text-zinc-500 shrink-0">{segments.length} segs</span>
            </div>

            {/* Timeline ruler */}
            <SubtitleTimeline
              segments={segments}
              totalDuration={totalDuration}
              playheadSec={playheadSec}
              activeTrackId={activeTrackId!}
              selectedSegmentId={selectedSegmentId}
            />
          </div>

          {/* ── Segment List ─────────────────────────────────────────────────── */}
          <div className="flex-1 overflow-y-auto px-2 py-2 space-y-1 scrollbar-thin">
            {segments.length === 0 ? (
              <div className="text-center text-xs text-zinc-600 py-8">
                No segments. Click <strong>Add</strong> or run <strong>Auto-Sync</strong>.
              </div>
            ) : (
              segments.map((seg) => (
                <SegmentRow
                  key={seg.id}
                  seg={seg}
                  trackId={activeTrackId!}
                  isSelected={seg.id === selectedSegmentId}
                  isActive={seg.id === activeSegmentId}
                />
              ))
            )}
          </div>
        </>
      )}
    </div>
  );
}
