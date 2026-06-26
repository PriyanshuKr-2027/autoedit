import React, { useState, useEffect, useRef } from 'react';
import {
  FileText,
  Sparkles,
  Loader2,
  Check,
  Clock,
  AlertTriangle,
  Download,
  Flame,
  Eye,
  EyeOff,
  ChevronDown,
  Type,
  Plus,
  Trash2,
  Lock,
  Unlock,
  Wand2,
  Settings,
  Palette
} from 'lucide-react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { useMediaStore } from '../store/mediaStore';
import { useTimelineStore } from '../store/timelineStore';
import { useSubtitleStore, STYLE_PRESETS } from '../store/subtitleStore';
import { SubtitleSegment, SubtitleStyle } from '../../shared/types/subtitle';

// ── Time Formatting Helpers ───────────────────────────────────────────────────
function fmtTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  const ms = Math.floor((sec % 1) * 10);
  return `${m}:${String(s).padStart(2, '0')}.${ms}`;
}

function parseFmtTime(str: string): number {
  const parts = str.split(':');
  if (parts.length === 2) {
    const m = parseInt(parts[0], 10);
    const sAndMs = parts[1].split('.');
    const s = parseInt(sAndMs[0], 10);
    const ms = sAndMs[1] ? parseFloat('0.' + sAndMs[1]) : 0;
    return m * 60 + s + ms;
  }
  return parseFloat(str) || 0;
}

// ── Style Preset Options ─────────────────────────────────────────────────────
const PRESET_OPTIONS: { name: SubtitleStyle['preset']; label: string; emoji: string }[] = [
  { name: 'default', label: 'Default Style', emoji: '💬' },
  { name: 'tiktok-bold', label: 'TikTok Bold', emoji: '🔥' },
  { name: 'hormozi', label: 'Hormozi style', emoji: '💪' },
  { name: 'neon', label: 'Neon Glow', emoji: '✨' },
  { name: 'cinematic', label: 'Cinematic Classic', emoji: '🎬' },
  { name: 'minimal', label: 'Minimal Box', emoji: '⬜' },
  { name: 'karaoke', label: 'Karaoke Active', emoji: '🎤' },
];

// ── Segment Item Sub-Component ────────────────────────────────────────────────
interface SegmentRowProps {
  seg: SubtitleSegment;
  trackId: string;
  isSelected: boolean;
  isActive: boolean;
  fps: number;
}
function SegmentRow({ seg, trackId, isSelected, isActive, fps }: SegmentRowProps) {
  const updateSegment = useSubtitleStore((s) => s.updateSegment);
  const removeSegment = useSubtitleStore((s) => s.removeSegment);
  const setSelectedSegmentId = useSubtitleStore((s) => s.setSelectedSegmentId);
  const setCurrentFrame = useTimelineStore((s) => s.setCurrentFrame);

  const [startStr, setStartStr] = useState(fmtTime(seg.startSec));
  const [endStr, setEndStr] = useState(fmtTime(seg.endSec));
  const [textVal, setTextVal] = useState(seg.text);

  useEffect(() => {
    setStartStr(fmtTime(seg.startSec));
    setEndStr(fmtTime(seg.endSec));
    setTextVal(seg.text);
  }, [seg.startSec, seg.endSec, seg.text]);

  const handleTimeBlur = (field: 'start' | 'end', val: string) => {
    const sec = parseFmtTime(val);
    if (!isNaN(sec)) {
      if (field === 'start') {
        updateSegment(trackId, seg.id, { startSec: sec });
      } else {
        updateSegment(trackId, seg.id, { endSec: sec });
      }
    }
  };

  const handleRowClick = () => {
    setSelectedSegmentId(seg.id);
    setCurrentFrame(Math.round(seg.startSec * fps));
  };

  return (
    <div
      onClick={handleRowClick}
      className={`p-2 flex flex-col gap-2 rounded-lg border transition-all cursor-pointer ${
        isSelected
          ? 'border-blue-500 bg-blue-600/10'
          : isActive
          ? 'border-zinc-700 bg-zinc-800/40'
          : 'border-zinc-800 bg-zinc-900/30 hover:border-zinc-750 hover:bg-zinc-850/20'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
          <input
            type="text"
            value={startStr}
            onChange={(e) => setStartStr(e.target.value)}
            onBlur={() => handleTimeBlur('start', startStr)}
            className="w-14 text-[9px] font-mono bg-zinc-950 border border-zinc-800 rounded px-1 py-0.5 text-zinc-300 text-center focus:border-zinc-750 focus:outline-none"
          />
          <span className="text-[9px] text-zinc-600">→</span>
          <input
            type="text"
            value={endStr}
            onChange={(e) => setEndStr(e.target.value)}
            onBlur={() => handleTimeBlur('end', endStr)}
            className="w-14 text-[9px] font-mono bg-zinc-950 border border-zinc-800 rounded px-1 py-0.5 text-zinc-300 text-center focus:border-zinc-750 focus:outline-none"
          />
        </div>

        <div className="flex items-center gap-0.5" onClick={(e) => e.stopPropagation()}>
          <button
            onClick={() => updateSegment(trackId, seg.id, { locked: !seg.locked })}
            title={seg.locked ? 'Unlock' : 'Lock'}
            className="p-1 rounded text-zinc-500 hover:text-zinc-300 hover:bg-zinc-800/80 transition-colors"
          >
            {seg.locked ? <Lock className="w-3 h-3 text-amber-500" /> : <Unlock className="w-3 h-3" />}
          </button>
          <button
            onClick={() => removeSegment(trackId, seg.id)}
            title="Delete Segment"
            className="p-1 rounded text-zinc-500 hover:text-red-400 hover:bg-zinc-800/80 transition-colors"
          >
            <Trash2 className="w-3 h-3" />
          </button>
        </div>
      </div>

      <textarea
        value={textVal}
        onChange={(e) => setTextVal(e.target.value)}
        onBlur={() => updateSegment(trackId, seg.id, { text: textVal })}
        onClick={(e) => e.stopPropagation()}
        className="w-full text-xs leading-relaxed bg-zinc-950 border border-zinc-850/80 rounded px-2 py-1 text-zinc-200 resize-none focus:border-blue-500 focus:outline-none"
        rows={2}
      />
    </div>
  );
}

// ── Style Preview Strip ──────────────────────────────────────────────────────
interface StylePreviewProps {
  style: SubtitleStyle;
  onClick: () => void;
}
function StylePreview({ style, onClick }: StylePreviewProps) {
  // Convert standard styling properties to react style object
  const previewStyle: React.CSSProperties = {
    fontFamily: style.fontFamily || 'Inter',
    fontWeight: style.fontWeight || 500,
    color: style.color || '#FFFFFF',
    textShadow: style.textShadow || 'none',
    backgroundColor: style.backgroundColor
      ? `${style.backgroundColor}${Math.round((style.backgroundOpacity ?? 0.75) * 255)
          .toString(16)
          .padStart(2, '0')}`
      : 'transparent',
    padding: style.padding ? `${style.padding / 4}px` : '0px',
    borderRadius: style.borderRadius ? `${style.borderRadius / 2}px` : '0px',
    textAlign: style.textAlign || 'center',
  };

  // Approximate stroke
  if (style.strokeWidth && style.strokeColor) {
    previewStyle.WebkitTextStroke = `${style.strokeWidth / 5}px ${style.strokeColor}`;
  }

  return (
    <div
      onClick={onClick}
      className="relative flex items-center justify-center rounded-lg overflow-hidden h-[46px] border border-zinc-800 bg-zinc-950 cursor-pointer hover:border-zinc-700 transition-all"
    >
      <div
        style={{
          position: 'absolute',
          inset: 0,
          backgroundImage:
            'linear-gradient(rgba(255,255,255,0.02) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.02) 1px, transparent 1px)',
          backgroundSize: '15px 15px',
        }}
      />
      <div className="z-10 text-xs px-2 truncate" style={previewStyle}>
        Preview: This is a styled caption
      </div>
      <div className="absolute right-2 bottom-1 bg-zinc-900/60 p-0.5 rounded text-[8px] text-zinc-500 border border-zinc-800 flex items-center gap-0.5 font-semibold">
        <Palette className="w-2.5 h-2.5 text-zinc-400" /> Customize Style
      </div>
    </div>
  );
}

// ── Style Customizer Panel ───────────────────────────────────────────────────
interface StyleCustomizerProps {
  style: SubtitleStyle;
  trackId: string;
}
function StyleCustomizer({ style, trackId }: StyleCustomizerProps) {
  const updateStyle = useSubtitleStore((s) => s.updateStyle);

  return (
    <div className="p-2.5 bg-zinc-900 border border-zinc-800 rounded-lg flex flex-col gap-2">
      <div className="text-[9px] uppercase tracking-wider font-bold text-zinc-500 mb-1">Customize Subtitle Style</div>
      
      <div className="grid grid-cols-2 gap-2">
        {/* Font Family */}
        <div className="flex flex-col gap-0.5">
          <span className="text-[9px] text-zinc-500">Font</span>
          <select
            value={style.fontFamily}
            onChange={(e) => updateStyle(trackId, { fontFamily: e.target.value })}
            className="bg-zinc-950 border border-zinc-850 rounded px-1.5 py-0.5 text-[10px] text-zinc-300 outline-none"
          >
            <option value="Inter">Inter</option>
            <option value="Outfit">Outfit (Bold Tech)</option>
            <option value="Arial">Arial</option>
            <option value="Georgia">Georgia Serif</option>
          </select>
        </div>

        {/* Font Size */}
        <div className="flex flex-col gap-0.5">
          <span className="text-[9px] text-zinc-500">Size ({style.fontSize}px)</span>
          <input
            type="range"
            min={10}
            max={100}
            value={style.fontSize}
            onChange={(e) => updateStyle(trackId, { fontSize: parseInt(e.target.value, 10) })}
            className="w-full h-1 bg-zinc-950 rounded-lg appearance-none cursor-pointer"
          />
        </div>

        {/* Text Color */}
        <div className="flex flex-col gap-0.5">
          <span className="text-[9px] text-zinc-500">Text Color</span>
          <div className="flex items-center gap-1 bg-zinc-950 border border-zinc-850 rounded px-1.5 py-0.5">
            <input
              type="color"
              value={style.color.startsWith('#') ? style.color.slice(0, 7) : '#FFFFFF'}
              onChange={(e) => updateStyle(trackId, { color: e.target.value })}
              className="w-4 h-4 bg-transparent border-0 outline-none cursor-pointer rounded"
            />
            <span className="text-[9px] font-mono text-zinc-400">{style.color}</span>
          </div>
        </div>

        {/* Highlight Color (for Karaoke) */}
        <div className="flex flex-col gap-0.5">
          <span className="text-[9px] text-zinc-500">Highlight Color</span>
          <div className="flex items-center gap-1 bg-zinc-950 border border-zinc-850 rounded px-1.5 py-0.5">
            <input
              type="color"
              value={style.highlightColor?.startsWith('#') ? style.highlightColor.slice(0, 7) : '#FFD700'}
              onChange={(e) => updateStyle(trackId, { highlightColor: e.target.value })}
              className="w-4 h-4 bg-transparent border-0 outline-none cursor-pointer rounded"
            />
            <span className="text-[9px] font-mono text-zinc-400">{style.highlightColor || '#FFD700'}</span>
          </div>
        </div>

        {/* Stroke Color */}
        <div className="flex flex-col gap-0.5">
          <span className="text-[9px] text-zinc-500">Stroke Color</span>
          <div className="flex items-center gap-1 bg-zinc-950 border border-zinc-850 rounded px-1.5 py-0.5">
            <input
              type="color"
              value={style.strokeColor?.startsWith('#') ? style.strokeColor.slice(0, 7) : '#000000'}
              onChange={(e) => updateStyle(trackId, { strokeColor: e.target.value })}
              className="w-4 h-4 bg-transparent border-0 outline-none cursor-pointer rounded"
            />
            <span className="text-[9px] font-mono text-zinc-400">{style.strokeColor || '#000000'}</span>
          </div>
        </div>

        {/* Stroke Width */}
        <div className="flex flex-col gap-0.5">
          <span className="text-[9px] text-zinc-500">Stroke Width ({style.strokeWidth ?? 0}px)</span>
          <input
            type="range"
            min={0}
            max={15}
            value={style.strokeWidth ?? 0}
            onChange={(e) => updateStyle(trackId, { strokeWidth: parseInt(e.target.value, 10) })}
            className="w-full h-1 bg-zinc-950 rounded-lg appearance-none cursor-pointer"
          />
        </div>
      </div>
    </div>
  );
}

// ── Main Subtitle Tab ────────────────────────────────────────────────────────
export default function CaptionsTab() {
  const [showCustomizer, setShowCustomizer] = useState(false);
  const [bakeConfirming, setBakeConfirming] = useState(false);
  const [isBaking, setIsBaking] = useState(false);
  const [bakeError, setBakeError] = useState<string | null>(null);
  const [bakeSuccess, setBakeSuccess] = useState(false);
  
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Subtitle Store
  const tracks = useSubtitleStore((s) => s.tracks);
  const activeTrackId = useSubtitleStore((s) => s.activeTrackId);
  const selectedSegmentId = useSubtitleStore((s) => s.selectedSegmentId);
  const isSyncing = useSubtitleStore((s) => s.isSyncing);
  const transcribeProgress = useSubtitleStore((s) => s.transcribeProgress);
  const transcribeStage = useSubtitleStore((s) => s.transcribeStage);
  const karaokeMode = useSubtitleStore((s) => s.karaokeMode);

  const applyStylePreset = useSubtitleStore((s) => s.applyStylePreset);
  const syncWhisper = useSubtitleStore((s) => s.syncWhisper);
  const importSubtitles = useSubtitleStore((s) => s.importSubtitles);
  const exportSubtitles = useSubtitleStore((s) => s.exportSubtitles);
  const bakeSubtitles = useSubtitleStore((s) => s.bakeSubtitles);
  const addSegment = useSubtitleStore((s) => s.addSegment);
  const removeTrack = useSubtitleStore((s) => s.removeTrack);
  const cancelSync = useSubtitleStore((s) => s.cancelSync);
  const setKaraokeMode = useSubtitleStore((s) => s.setKaraokeMode);

  // Timeline / Media Store
  const assets = useMediaStore((s) => s.assets);
  const videoAsset = assets.find((a) => a.mediaType === 'video');
  const fps = useTimelineStore((s) => s.fps) || 30;
  const currentFrame = useTimelineStore((s) => s.currentFrame);
  const playheadSec = currentFrame / fps;

  const activeTrack = activeTrackId ? tracks[activeTrackId] : null;
  const segments = activeTrack?.segments ?? [];

  // Active segment is the one containing the playhead
  const activeSegmentId = segments.find(
    (s) => playheadSec >= s.startSec && playheadSec <= s.endSec
  )?.id ?? null;

  // Import SRT/VTT/ASS
  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !videoAsset) return;
    try {
      await importSubtitles(videoAsset.id, (file as any).path || file.name);
    } catch (err) {
      console.error('Import failed', err);
    }
  };

  // Start Sync Whisper
  const handleGenerateCaptions = async () => {
    if (!videoAsset) return;
    try {
      await syncWhisper(videoAsset.id, videoAsset.path);
    } catch (err) {
      console.error('Whisper sync failed', err);
    }
  };

  // Export File
  const handleExport = async (format: 'srt' | 'vtt' | 'ass') => {
    if (!activeTrackId) return;
    const content = await exportSubtitles(activeTrackId, format);
    if (!content) return;
    
    const blob = new Blob([content], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `subtitles.${format}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Hardsub Bake
  const handleBake = async () => {
    if (!activeTrackId || !videoAsset) return;
    setBakeConfirming(false);
    setIsBaking(true);
    setBakeError(null);
    setBakeSuccess(false);

    try {
      const result = await bakeSubtitles(activeTrackId, videoAsset.path);
      if (result.success) {
        setBakeSuccess(true);
        setTimeout(() => setBakeSuccess(false), 4000);
      } else {
        setBakeError(result.error ?? 'Bake failed');
      }
    } catch (err: any) {
      setBakeError(err.message ?? String(err));
    } finally {
      setIsBaking(false);
    }
  };

  // Add Segment
  const handleAddSegment = () => {
    if (!activeTrackId) return;
    const newSeg: SubtitleSegment = {
      id: `seg-${Math.random().toString(36).substring(2, 9)}`,
      startSec: playheadSec,
      endSec: playheadSec + 2.0,
      text: 'New Subtitle',
    };
    addSegment(activeTrackId, newSeg);
  };

  // Clean / Clear Active Track
  const handleClearTrack = () => {
    if (activeTrackId) {
      removeTrack(activeTrackId);
    }
  };

  return (
    <div className="flex flex-col h-full bg-[#18181b] text-zinc-200 font-sans" onClick={(e) => e.stopPropagation()}>
      
      {/* Header */}
      <div className="p-3 border-b border-zinc-800 bg-zinc-900/30 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2">
          <Clock className="w-4 h-4 text-blue-500" />
          <span className="text-xs font-semibold text-zinc-400 uppercase tracking-wider">Subtitles Editor</span>
        </div>
        {activeTrack && (
          <button
            onClick={handleClearTrack}
            className="text-[10px] text-zinc-500 hover:text-red-400 transition-colors bg-zinc-850 px-2 py-0.5 rounded border border-zinc-800/80"
          >
            Clear Track
          </button>
        )}
      </div>

      {/* Main Content Pane */}
      <div className="flex-1 overflow-y-auto p-3 scrollbar-thin bg-zinc-900 flex flex-col gap-3">
        
        {/* 1. NO VIDEO STATE */}
        {!videoAsset ? (
          <div className="flex flex-col items-center justify-center h-48 text-zinc-500 text-center px-4 py-8">
            <FileText className="w-8 h-8 mb-2.5 opacity-40 text-blue-500" />
            <p className="text-xs text-zinc-300 font-medium">No video asset imported</p>
            <p className="text-[10px] text-zinc-500 mt-1 max-w-[200px]">
              Import a video file to the library first to sync or edit subtitles.
            </p>
          </div>

        /* 2. TRANSCRIBING / SYNCING STATE */
        ) : isSyncing ? (
          <div className="flex flex-col items-center justify-center min-h-[220px] bg-zinc-800/10 border border-zinc-800/40 rounded-xl py-6 px-4">
            <div className="relative mb-4">
              <div className="absolute inset-0 bg-blue-500/10 blur-xl rounded-full" />
              <Loader2 className="w-8 h-8 text-blue-400 animate-spin relative" />
            </div>
            <p className="text-xs font-semibold text-zinc-200 mb-1">Whisper Auto-Sync...</p>
            <span className="text-[10px] text-zinc-500 bg-zinc-800 px-2 py-0.5 rounded border border-zinc-700/60 font-medium">
              {transcribeStage || 'Running...'}
            </span>
            <div className="w-full max-w-[200px] bg-zinc-850 rounded-full h-1.5 mt-4 overflow-hidden border border-zinc-800">
              <div
                className="bg-gradient-to-r from-blue-500 to-indigo-500 h-full rounded-full transition-all duration-300 ease-out"
                style={{ width: `${transcribeProgress}%` }}
              />
            </div>
            <span className="text-[10px] text-blue-400 mt-2 font-mono font-bold">{transcribeProgress}%</span>

            <button
              onClick={cancelSync}
              className="mt-4 bg-zinc-800 hover:bg-zinc-750 text-zinc-300 text-[10px] font-bold px-3 py-1.5 rounded border border-zinc-700 transition-colors"
            >
              Cancel Sync
            </button>
          </div>

        /* 3. NO TRACK STATE */
        ) : !activeTrack ? (
          <div className="flex flex-col items-center justify-center min-h-[200px] text-zinc-500 text-center px-4 py-6 bg-zinc-800/15 border border-zinc-800/40 rounded-xl">
            <div className="p-3 bg-blue-500/10 rounded-full border border-blue-500/20 mb-3">
              <Sparkles className="w-6 h-6 text-blue-400 animate-pulse" />
            </div>
            <p className="text-xs text-zinc-200 font-semibold tracking-wide">Transcribe & Sync Subtitles</p>
            <p className="text-[10px] text-zinc-500 mt-1 mb-4 max-w-[220px] leading-relaxed">
              Auto-generate subtitles using local Whisper AI or import an existing caption file.
            </p>
            
            <button
              onClick={handleGenerateCaptions}
              className="w-full max-w-[220px] bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white font-semibold text-xs py-2 px-4 rounded shadow-lg transition-all flex items-center justify-center gap-2 border border-blue-400/20"
            >
              <Sparkles className="w-3.5 h-3.5" />
              ✨ Generate Captions
            </button>

            <button
              onClick={() => fileInputRef.current?.click()}
              className="w-full max-w-[220px] mt-2 bg-zinc-800 hover:bg-zinc-750 text-zinc-200 font-semibold text-xs py-2 px-4 rounded transition-colors border border-zinc-700/60"
            >
              ⬆ Import Subtitle File
            </button>
            <p className="text-[9px] text-zinc-600 mt-2">Supports .srt .vtt .ass</p>
            
            <input ref={fileInputRef} type="file" accept=".srt,.vtt,.ass" className="hidden" onChange={handleImport} />
          </div>

        /* 4. ACTIVE EDITOR STATE */
        ) : (
          <>
            {/* Action Bar (32px) */}
            <div className="flex items-center gap-1.5 shrink-0 bg-zinc-950/30 p-1 rounded-lg border border-zinc-800/50">
              
              {/* STYLE PRESETS */}
              <DropdownMenu.Root>
                <DropdownMenu.Trigger asChild>
                  <button className="flex items-center gap-1 px-2 py-1 bg-zinc-800 hover:bg-zinc-750 text-[10px] font-bold rounded border border-zinc-700/60 text-zinc-300">
                    STYLE ▾
                  </button>
                </DropdownMenu.Trigger>
                <DropdownMenu.Portal>
                  <DropdownMenu.Content
                    sideOffset={4}
                    align="start"
                    className="z-[200] min-w-[160px] rounded-lg border border-zinc-700 bg-zinc-900 shadow-2xl overflow-hidden py-1"
                  >
                    {PRESET_OPTIONS.map((p) => (
                      <DropdownMenu.Item
                        key={p.name}
                        onSelect={() => applyStylePreset(activeTrackId!, p.name)}
                        className="flex items-center gap-2 px-3 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800 hover:text-white cursor-pointer outline-none transition-colors"
                      >
                        <span className="text-sm">{p.emoji}</span>
                        {p.label}
                      </DropdownMenu.Item>
                    ))}
                  </DropdownMenu.Content>
                </DropdownMenu.Portal>
              </DropdownMenu.Root>

              {/* RE-SYNC */}
              <button
                onClick={handleGenerateCaptions}
                disabled={isSyncing}
                title="Re-run transcription on whole video"
                className="flex items-center gap-1 px-2.5 py-1 bg-zinc-800 hover:bg-zinc-750 disabled:opacity-50 text-[10px] font-bold rounded border border-zinc-700/60 text-zinc-300 transition-colors"
              >
                <Wand2 className="w-3 h-3" />
                SYNC
              </button>

              {/* EXPORT */}
              <DropdownMenu.Root>
                <DropdownMenu.Trigger asChild>
                  <button className="flex items-center gap-1 px-2 py-1 bg-zinc-800 hover:bg-zinc-750 text-[10px] font-bold rounded border border-zinc-700/60 text-zinc-300">
                    EXPORT ▾
                  </button>
                </DropdownMenu.Trigger>
                <DropdownMenu.Portal>
                  <DropdownMenu.Content
                    sideOffset={4}
                    align="start"
                    className="z-[200] min-w-[140px] rounded-lg border border-zinc-700 bg-zinc-900 shadow-2xl overflow-hidden py-1"
                  >
                    {(['srt', 'vtt', 'ass'] as const).map((fmt) => (
                      <DropdownMenu.Item
                        key={fmt}
                        onSelect={() => handleExport(fmt)}
                        className="flex items-center gap-2 px-3 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800 hover:text-white cursor-pointer outline-none transition-colors uppercase font-mono"
                      >
                        <Download className="w-3 h-3" />
                        Export as {fmt}
                      </DropdownMenu.Item>
                    ))}
                  </DropdownMenu.Content>
                </DropdownMenu.Portal>
              </DropdownMenu.Root>

              {/* BAKE INTO VIDEO */}
              <button
                onClick={() => setBakeConfirming(true)}
                disabled={isBaking}
                className="bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white font-bold text-[10px] px-2 py-1 rounded shadow transition-all border border-blue-500/30 flex items-center gap-1"
              >
                <Flame className="w-3 h-3" />
                BAKE
              </button>

              {/* Karaoke mode toggle */}
              <button
                onClick={() => setKaraokeMode(!karaokeMode)}
                className={`ml-auto flex items-center gap-1 px-2 py-1 text-[9px] font-bold rounded border transition-colors ${
                  karaokeMode
                    ? 'bg-emerald-600/20 border-emerald-500/60 text-emerald-400'
                    : 'bg-zinc-800 border-zinc-700/60 text-zinc-400'
                }`}
              >
                <span className={`w-1.5 h-1.5 rounded-full ${karaokeMode ? 'bg-emerald-400' : 'bg-zinc-500'}`} />
                Karaoke
              </button>
            </div>

            {/* Hardsub Bake Confirmation/Overlay Banner */}
            {bakeConfirming && (
              <div className="p-2.5 bg-zinc-950 border border-orange-500/40 rounded-lg flex flex-col gap-2">
                <div className="text-[10px] text-zinc-300 leading-relaxed font-semibold">
                  ⚠️ Bake Subtitles into Video? This will encode hard subtitles into your video file.
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={handleBake}
                    className="bg-orange-600 hover:bg-orange-500 text-white text-[10px] font-bold px-3 py-1 rounded shadow"
                  >
                    Confirm Bake
                  </button>
                  <button
                    onClick={() => setBakeConfirming(false)}
                    className="bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-[10px] font-bold px-3 py-1 rounded"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {isBaking && (
              <div className="p-2 bg-zinc-950 border border-zinc-800 rounded-lg flex items-center gap-2 text-[10px] text-zinc-400">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-500" />
                <span>Burning subtitles into video... this may take a moment.</span>
              </div>
            )}

            {bakeSuccess && (
              <div className="p-2 bg-emerald-950/20 border border-emerald-500/20 rounded-lg text-[10px] text-emerald-400 flex items-start gap-1.5">
                <Check className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                <span>Video hardsubbing finished! File exported successfully.</span>
              </div>
            )}

            {bakeError && (
              <div className="p-2 bg-red-950/20 border border-red-500/20 rounded-lg text-[10px] text-red-400 flex items-start gap-1.5 break-all">
                <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                <span>Bake failed: {bakeError}</span>
              </div>
            )}

            {/* Style Preview Strip */}
            <StylePreview
              style={activeTrack.defaultStyle}
              onClick={() => setShowCustomizer(!showCustomizer)}
            />

            {/* Customizer Drawer */}
            {showCustomizer && (
              <StyleCustomizer
                style={activeTrack.defaultStyle}
                trackId={activeTrackId!}
              />
            )}

            {/* Segment list */}
            <div className="flex-1 flex flex-col min-h-0">
              <div className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider mb-2 flex items-center justify-between">
                <span>Segments ({segments.length})</span>
                <span className="text-[9px] font-normal text-zinc-600 font-mono">Double-click blocks in timeline to edit inline</span>
              </div>
              <div className="flex-1 overflow-y-auto flex flex-col gap-2 pr-0.5 scrollbar-thin">
                {segments.length === 0 ? (
                  <div className="text-center text-xs text-zinc-600 py-6">
                    No segments found. Click + to add one.
                  </div>
                ) : (
                  segments.map((seg) => (
                    <SegmentRow
                      key={seg.id}
                      seg={seg}
                      trackId={activeTrackId!}
                      isSelected={seg.id === selectedSegmentId}
                      isActive={seg.id === activeSegmentId}
                      fps={fps}
                    />
                  ))
                )}
              </div>
            </div>

            {/* Add segment at bottom */}
            <button
              onClick={handleAddSegment}
              className="w-full py-1.5 bg-zinc-800 hover:bg-zinc-750 text-zinc-300 text-xs font-semibold rounded border border-zinc-700/60 transition-colors flex items-center justify-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Segment
            </button>
          </>
        )}
      </div>
    </div>
  );
}
