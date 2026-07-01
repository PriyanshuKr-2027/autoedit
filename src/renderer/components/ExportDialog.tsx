import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useLayoutStore } from '../store/layoutStore';
import { useTimelineStore } from '../store/timelineStore';
import { useProjectStore } from '../store/projectStore';
import { useTransitionStore } from '../store/transitionStore';
import { useSubtitleStore } from '../store/subtitleStore';
import { toast } from 'sonner';
import { ExportSettings } from '../types/electron';
import {
  X, FolderOpen, Rocket, Square, CheckCircle, AlertCircle,
  ChevronDown, Sliders, Clock,
} from 'lucide-react';

// ─── Quality presets ──────────────────────────────────────────────────────────
const QUALITY_PRESETS = [
  { label: 'Draft',  videoBitrate: '4M',  audioBitrate: '128k', hint: 'Fast preview quality' },
  { label: 'Medium', videoBitrate: '8M',  audioBitrate: '192k', hint: 'Good for web sharing'  },
  { label: 'High',   videoBitrate: '16M', audioBitrate: '320k', hint: 'Broadcast quality'     },
  { label: 'Master', videoBitrate: '40M', audioBitrate: '320k', hint: 'Maximum fidelity'      },
] as const;

type PresetLabel = typeof QUALITY_PRESETS[number]['label'];
type ExportRange = 'full' | 'inout' | 'custom';
type ExportStatus = 'idle' | 'exporting' | 'done' | 'error' | 'cancelled';

// ─── Reusable small components ────────────────────────────────────────────────
function StyledSelect({
  label, value, options, onChange, disabled,
}: {
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (v: string) => void;
  disabled?: boolean;
}) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <label style={{ fontSize: 10, color: '#71717a', textTransform: 'uppercase', letterSpacing: '0.08em', fontWeight: 600 }}>
        {label}
      </label>
      <div style={{ position: 'relative' }}>
        <select
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
          style={{
            width: '100%',
            background: '#18181b',
            border: '1px solid #3f3f46',
            borderRadius: 6,
            color: disabled ? '#52525b' : '#e2e8f0',
            fontSize: 12,
            padding: '6px 28px 6px 10px',
            appearance: 'none',
            cursor: disabled ? 'default' : 'pointer',
            outline: 'none',
          }}
        >
          {options.map((o) => (
            <option key={o.value} value={o.value}>{o.label}</option>
          ))}
        </select>
        <ChevronDown
          size={12}
          style={{ position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)', color: '#71717a', pointerEvents: 'none' }}
        />
      </div>
    </div>
  );
}

function PillButton({
  active, onClick, children, title,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
  title?: string;
}) {
  return (
    <button
      onClick={onClick}
      title={title}
      style={{
        padding: '4px 14px',
        borderRadius: 6,
        fontSize: 11,
        fontWeight: 600,
        border: `1px solid ${active ? '#3b82f6' : '#3f3f46'}`,
        background: active ? 'rgba(59,130,246,0.15)' : '#18181b',
        color: active ? '#60a5fa' : '#71717a',
        cursor: 'pointer',
        transition: 'all 0.15s',
      }}
    >
      {children}
    </button>
  );
}

// ─── Main component ───────────────────────────────────────────────────────────
export default function ExportDialog() {
  const isOpen        = useLayoutStore((s) => s.exportDialogOpen);
  const setOpen       = useLayoutStore((s) => s.setExportDialogOpen);
  const timeline      = useTimelineStore((s) => s.timeline) || { id: 'timeline-main', width: 1920, height: 1080, fps: 30, tracks: [] };
  const transitions   = useTransitionStore((s) => s.transitions);
  const fps           = useTimelineStore((s) => s.fps);
  const inPoint       = useTimelineStore((s) => s.inPoint);
  const outPoint      = useTimelineStore((s) => s.outPoint);
  const buildManifest = useProjectStore((s) => s.buildManifest);
  const projectDir    = useProjectStore((s) => s.projectDir);

  // Settings
  const [format, setFormat]           = useState<ExportSettings['format']>('mp4-h264');
  const [resolution, setResolution]   = useState<ExportSettings['resolution']>('1080p');
  const [exportFps, setExportFps]     = useState<number>(fps);
  const [preset, setPreset]           = useState<PresetLabel>('High');
  const [range, setRange]             = useState<ExportRange>('full');
  const [outputPath, setOutputPath]   = useState<string>('');
  const [customStart, setCustomStart] = useState<number>(0);
  const [customEnd, setCustomEnd]     = useState<number>(300);

  const subtitleTracks = useSubtitleStore((s) => s.tracks);
  const activeTrackId = useSubtitleStore((s) => s.activeTrackId);
  const captionsExist = Object.values(subtitleTracks).some((t) => t.segments && t.segments.length > 0);

  const [bakeMotionGraphics, setBakeMotionGraphics] = useState(true);
  const [burnCaptions, setBurnCaptions] = useState(false);
  const [includeMotionBlur, setIncludeMotionBlur] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setBurnCaptions(captionsExist);
    }
  }, [isOpen, captionsExist]);

  // Export state
  const [status, setStatus]     = useState<ExportStatus>('idle');
  const [progress, setProgress] = useState<number>(0);
  const [stage, setStage]       = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string>('');
  const modalRef = useRef<HTMLDivElement>(null);

  useEffect(() => { setExportFps(fps); }, [fps]);

  // Listen for progress events
  useEffect(() => {
    if (status !== 'exporting' || !window.api) return;
    const cleanup = window.api.onExportProgress(({ pct, stage: s }) => {
      setProgress(pct);
      setStage(s);
      if (pct >= 100) setStatus('done');
    });
    return cleanup;
  }, [status]);

  // Escape to close
  useEffect(() => {
    if (!isOpen) return;
    const fn = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && status === 'idle') setOpen(false);
    };
    window.addEventListener('keydown', fn);
    return () => window.removeEventListener('keydown', fn);
  }, [isOpen, status, setOpen]);

  const handleOverlayClick = (e: React.MouseEvent) => {
    if (status === 'exporting') return;
    if (modalRef.current && !modalRef.current.contains(e.target as Node)) setOpen(false);
  };

  const handleBrowse = useCallback(async () => {
    try {
      const path = await window.api.exportShowSaveDialog();
      if (path) setOutputPath(path);
    } catch (err: any) {
      console.error('Failed to show save dialog:', err);
      toast.error('Failed to show save dialog: ' + (err.message || String(err)));
    }
  }, []);

  const getExportRange = (): { startFrame?: number; endFrame?: number } => {
    if (range === 'inout') return { startFrame: inPoint ?? undefined, endFrame: outPoint ?? undefined };
    if (range === 'custom') return { startFrame: customStart, endFrame: customEnd };
    return {};
  };

  const handleExport = useCallback(async () => {
    if (!outputPath) { setErrorMsg('Please choose an output file path first.'); return; }
    if (!projectDir) { setErrorMsg('Please save your project before exporting.'); return; }

    const activePreset = QUALITY_PRESETS.find((p) => p.label === preset)!;
    const { startFrame, endFrame } = getExportRange();

    const settings: ExportSettings = {
      format, resolution, fps: exportFps,
      videoBitrate: activePreset.videoBitrate,
      audioBitrate: activePreset.audioBitrate,
      startFrame, endFrame,
      // @ts-ignore - extensions for generation options
      bakeMotionGraphics,
      burnCaptions,
      includeMotionBlur,
    };

    setStatus('exporting'); setProgress(0); setStage('Initialising…'); setErrorMsg('');

    try {
      const activeTrack = activeTrackId ? subtitleTracks[activeTrackId] : Object.values(subtitleTracks)[0];
      const subtitleSegments = activeTrack?.segments || [];
      const subtitleStyleName = activeTrack?.style?.presetName || 'TikTokBold';

      await window.api.exportStart({ 
        timeline, 
        manifest: buildManifest(), 
        projectDir, 
        outputPath, 
        settings, 
        transitions,
        subtitleSegments,
        subtitleStyleName
      });
      setStatus('done'); setProgress(100); setStage('Export complete!');
    } catch (err: any) {
      const msg: string = err?.message ?? '';
      if (msg.includes('SIGKILL') || msg.includes('cancelled')) {
        setStatus('cancelled'); setStage('Export cancelled.');
      } else {
        setStatus('error'); setErrorMsg(msg || 'Unknown error'); setStage('Export failed.');
        toast.error('Export failed: ' + msg);
      }
    }
  }, [outputPath, projectDir, format, resolution, exportFps, preset, range, timeline, buildManifest, customStart, customEnd, inPoint, outPoint, bakeMotionGraphics, burnCaptions, includeMotionBlur, activeTrackId, subtitleTracks]);

  const handleCancel = useCallback(async () => {
    try {
      await window.api.exportCancel();
      setStatus('cancelled'); setStage('Cancelling…');
    } catch (err: any) {
      console.error('Failed to cancel export:', err);
      toast.error('Failed to cancel export: ' + (err.message || String(err)));
    }
  }, []);

  const handleReset = () => { setStatus('idle'); setProgress(0); setStage(''); setErrorMsg(''); };

  if (!isOpen) return null;

  const activePreset = QUALITY_PRESETS.find((p) => p.label === preset)!;
  const isExporting  = status === 'exporting';

  // Progress bar colour
  const barColor = status === 'done' ? '#22c55e'
    : status === 'error'     ? '#ef4444'
    : status === 'cancelled' ? '#f59e0b'
    : 'linear-gradient(90deg,#3b82f6,#8b5cf6)';

  return (
    <div
      onClick={handleOverlayClick}
      style={{
        position: 'fixed', inset: 0, zIndex: 9999,
        display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16,
        background: 'rgba(0,0,0,0.78)', backdropFilter: 'blur(10px)',
      }}
    >
      <div
        ref={modalRef}
        style={{
          width: 520, maxHeight: '92vh',
          display: 'flex', flexDirection: 'column',
          background: 'linear-gradient(160deg,#141416 0%,#0f0f11 100%)',
          border: '1px solid rgba(255,255,255,0.08)',
          borderRadius: 14,
          boxShadow: '0 32px 80px rgba(0,0,0,0.85),0 0 0 1px rgba(59,130,246,0.1)',
          overflow: 'hidden',
        }}
      >
        {/* ── Header ───────────────────────────────────────────────────────── */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '14px 20px', borderBottom: '1px solid rgba(255,255,255,0.06)', flexShrink: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div style={{ width: 34, height: 34, borderRadius: 10, background: 'linear-gradient(135deg,#3b82f6,#8b5cf6)', display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 4px 14px rgba(59,130,246,0.4)' }}>
              <Rocket size={15} color="white" />
            </div>
            <div>
              <div style={{ fontSize: 14, fontWeight: 700, color: '#f1f5f9', letterSpacing: '-0.01em' }}>Export Video</div>
              <div style={{ fontSize: 10, color: '#52525b', marginTop: 1 }}>Render your timeline to MP4</div>
            </div>
          </div>
          {!isExporting && (
            <button
              onClick={() => setOpen(false)}
              style={{ padding: 6, borderRadius: 7, background: 'transparent', border: 'none', color: '#52525b', cursor: 'pointer' }}
              onMouseEnter={(e) => { (e.currentTarget as HTMLButtonElement).style.color = '#e2e8f0'; (e.currentTarget as HTMLButtonElement).style.background = 'rgba(255,255,255,0.06)'; }}
              onMouseLeave={(e) => { (e.currentTarget as HTMLButtonElement).style.color = '#52525b'; (e.currentTarget as HTMLButtonElement).style.background = 'transparent'; }}
            >
              <X size={16} />
            </button>
          )}
        </div>

        {/* ── Body ─────────────────────────────────────────────────────────── */}
        <div style={{ flex: 1, overflowY: 'auto', padding: '18px 20px', display: 'flex', flexDirection: 'column', gap: 18 }}>

          {/* ── Progress / Done / Error view ─── */}
          {status !== 'idle' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              {/* Icon + message */}
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12, paddingTop: 12 }}>
                {status === 'done'      && <CheckCircle  size={44} color="#22c55e" />}
                {status === 'error'     && <AlertCircle  size={44} color="#ef4444" />}
                {status === 'cancelled' && <Square       size={44} color="#f59e0b" />}
                {status === 'exporting' && (
                  <div style={{ width: 44, height: 44, borderRadius: '50%', border: '3px solid #3b82f6', borderTopColor: 'transparent', animation: 'spin 0.8s linear infinite' }} />
                )}
                <div style={{ fontSize: 13, fontWeight: 700, color: status === 'done' ? '#22c55e' : status === 'error' ? '#ef4444' : status === 'cancelled' ? '#f59e0b' : '#e2e8f0', textAlign: 'center' }}>
                  {stage}
                </div>
                {errorMsg && (
                  <div style={{ fontSize: 11, color: '#f87171', textAlign: 'center', maxWidth: 360, lineHeight: 1.5 }}>{errorMsg}</div>
                )}
              </div>

              {/* Progress bar */}
              <div style={{ height: 8, borderRadius: 99, background: '#1e1e23', border: '1px solid rgba(255,255,255,0.04)', overflow: 'hidden' }}>
                <div style={{
                  height: '100%', width: `${progress}%`, borderRadius: 99,
                  background: barColor,
                  transition: 'width 0.35s ease, background 0.3s',
                  boxShadow: status === 'exporting' ? '0 0 10px rgba(59,130,246,0.6)' : 'none',
                }} />
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 11, color: '#52525b', fontFamily: 'monospace' }}>{Math.round(progress)}%</span>
                <span style={{ fontSize: 10, color: '#3f3f46', maxWidth: 280, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {outputPath ? `→ ${outputPath}` : ''}
                </span>
              </div>
            </div>
          )}

          {/* ── Settings view ─── */}
          {status === 'idle' && (
            <>
              {/* Output file */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                <label style={{ fontSize: 10, color: '#71717a', textTransform: 'uppercase', letterSpacing: '0.08em', fontWeight: 600 }}>
                  Output File
                </label>
                <div style={{ display: 'flex', gap: 8 }}>
                  <input
                    type="text"
                    value={outputPath}
                    onChange={(e) => setOutputPath(e.target.value)}
                    placeholder="Choose output path…"
                    style={{ flex: 1, background: '#18181b', border: '1px solid #3f3f46', borderRadius: 6, color: '#e2e8f0', fontSize: 12, padding: '6px 10px', outline: 'none', fontFamily: 'monospace' }}
                  />
                  <button
                    onClick={handleBrowse}
                    style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '6px 12px', background: '#27272a', border: '1px solid #3f3f46', borderRadius: 6, color: '#a1a1aa', fontSize: 11, fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap' }}
                    onMouseEnter={(e) => { (e.currentTarget as HTMLButtonElement).style.color = '#e2e8f0'; (e.currentTarget as HTMLButtonElement).style.background = '#3f3f46'; }}
                    onMouseLeave={(e) => { (e.currentTarget as HTMLButtonElement).style.color = '#a1a1aa'; (e.currentTarget as HTMLButtonElement).style.background = '#27272a'; }}
                  >
                    <FolderOpen size={11} /> Browse…
                  </button>
                </div>
              </div>

              <div style={{ borderTop: '1px solid rgba(255,255,255,0.05)' }} />

              {/* Format + Resolution */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <StyledSelect
                  label="Format"
                  value={format}
                  onChange={(v) => setFormat(v as ExportSettings['format'])}
                  options={[
                    { value: 'mp4-h264', label: 'MP4 — H.264' },
                    { value: 'mp4-h265', label: 'MP4 — H.265 (HEVC)' },
                  ]}
                />
                <StyledSelect
                  label="Resolution"
                  value={resolution}
                  onChange={(v) => setResolution(v as ExportSettings['resolution'])}
                  options={[
                    { value: '4k',     label: '4K  (3840×2160)' },
                    { value: '1080p',  label: '1080p (1920×1080)' },
                    { value: '720p',   label: '720p  (1280×720)' },
                    { value: 'source', label: 'Source' },
                  ]}
                />
              </div>

              {/* FPS */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <span style={{ fontSize: 12, color: '#a1a1aa', minWidth: 80 }}>Frame Rate</span>
                <div style={{ display: 'flex', gap: 6 }}>
                  {[24, 30, 60].map((f) => (
                    <PillButton key={f} active={exportFps === f} onClick={() => setExportFps(f)}>
                      {f} fps
                    </PillButton>
                  ))}
                </div>
              </div>

              {/* Quality preset */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <label style={{ fontSize: 10, color: '#71717a', textTransform: 'uppercase', letterSpacing: '0.08em', fontWeight: 600 }}>Quality Preset</label>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: 8 }}>
                  {QUALITY_PRESETS.map((p) => (
                    <button
                      key={p.label}
                      onClick={() => setPreset(p.label)}
                      title={`${p.hint} — Video: ${p.videoBitrate} / Audio: ${p.audioBitrate}`}
                      style={{
                        padding: '10px 4px', borderRadius: 8, textAlign: 'center',
                        border: `1px solid ${preset === p.label ? '#8b5cf6' : '#3f3f46'}`,
                        background: preset === p.label ? 'rgba(139,92,246,0.14)' : '#18181b',
                        color: preset === p.label ? '#c4b5fd' : '#71717a',
                        fontSize: 11, fontWeight: 700, cursor: 'pointer', transition: 'all 0.15s',
                      }}
                    >
                      {p.label}
                      <div style={{ fontSize: 9, fontWeight: 400, marginTop: 3, opacity: 0.65 }}>{p.videoBitrate}</div>
                    </button>
                  ))}
                </div>
                <div style={{ fontSize: 10, color: '#52525b' }}>
                  {activePreset.hint} — Video: {activePreset.videoBitrate}, Audio: {activePreset.audioBitrate}
                </div>
              </div>

              <div style={{ borderTop: '1px solid rgba(255,255,255,0.05)' }} />

              {/* Generation settings */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <label style={{ fontSize: 10, color: '#71717a', textTransform: 'uppercase', letterSpacing: '0.08em', fontWeight: 600 }}>
                  Generation
                </label>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 11, color: '#e2e8f0' }}>
                    <input
                      type="checkbox"
                      checked={bakeMotionGraphics}
                      onChange={(e) => setBakeMotionGraphics(e.target.checked)}
                      style={{ cursor: 'pointer', accentColor: '#3b82f6' }}
                    />
                    <span>Bake motion graphics</span>
                  </label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: captionsExist ? 'pointer' : 'not-allowed', fontSize: 11, color: captionsExist ? '#e2e8f0' : '#52525b' }}>
                    <input
                      type="checkbox"
                      disabled={!captionsExist}
                      checked={burnCaptions}
                      onChange={(e) => setBurnCaptions(e.target.checked)}
                      style={{ cursor: captionsExist ? 'pointer' : 'not-allowed', accentColor: '#3b82f6' }}
                    />
                    <span>Burn captions {!captionsExist && <span style={{ color: '#52525b', fontSize: 10, marginLeft: 4 }}>(no captions exist)</span>}</span>
                  </label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 11, color: '#e2e8f0' }}>
                    <input
                      type="checkbox"
                      checked={includeMotionBlur}
                      onChange={(e) => setIncludeMotionBlur(e.target.checked)}
                      style={{ cursor: 'pointer', accentColor: '#3b82f6' }}
                    />
                    <span>Include motion blur</span>
                  </label>
                </div>
              </div>

              <div style={{ borderTop: '1px solid rgba(255,255,255,0.05)' }} />

              {/* Export range */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <label style={{ fontSize: 10, color: '#71717a', textTransform: 'uppercase', letterSpacing: '0.08em', fontWeight: 600 }}>Export Range</label>
                <div style={{ display: 'flex', gap: 8 }}>
                  {(['full', 'inout', 'custom'] as ExportRange[]).map((r) => (
                    <PillButton key={r} active={range === r} onClick={() => setRange(r)}>
                      {r === 'full' ? 'Full Timeline' : r === 'inout' ? 'In/Out Points' : 'Custom'}
                    </PillButton>
                  ))}
                </div>

                {range === 'inout' && (
                  <div style={{ fontSize: 11, color: inPoint !== null && outPoint !== null ? '#60a5fa' : '#f59e0b' }}>
                    {inPoint !== null && outPoint !== null
                      ? `Frames ${inPoint} → ${outPoint}  (${((outPoint - inPoint) / fps).toFixed(2)}s)`
                      : 'No In/Out points set on the timeline.'}
                  </div>
                )}

                {range === 'custom' && (
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                    {[
                      { label: 'Start Frame', value: customStart, set: setCustomStart },
                      { label: 'End Frame',   value: customEnd,   set: setCustomEnd   },
                    ].map(({ label, value, set }) => (
                      <div key={label} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                        <label style={{ fontSize: 10, color: '#71717a' }}>{label}</label>
                        <input
                          type="number"
                          min={0}
                          value={value}
                          onChange={(e) => set(parseInt(e.target.value, 10) || 0)}
                          style={{ background: '#18181b', border: '1px solid #3f3f46', borderRadius: 6, color: '#e2e8f0', fontSize: 12, padding: '5px 8px', outline: 'none' }}
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Error banner */}
              {errorMsg && (
                <div style={{ fontSize: 11, color: '#f87171', background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.2)', borderRadius: 7, padding: '8px 12px' }}>
                  {errorMsg}
                </div>
              )}
            </>
          )}
        </div>

        {/* ── Footer ───────────────────────────────────────────────────────── */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 20px', borderTop: '1px solid rgba(255,255,255,0.05)', background: 'rgba(0,0,0,0.18)', flexShrink: 0, gap: 12 }}>
          {/* Left status info */}
          <div style={{ fontSize: 10, color: '#3f3f46', display: 'flex', alignItems: 'center', gap: 5 }}>
            {status === 'idle' && (
              <><Sliders size={10} /> {format === 'mp4-h264' ? 'H.264' : 'H.265'} · {resolution} · {exportFps}fps · {activePreset.videoBitrate}</>
            )}
            {status === 'exporting' && (
              <><Clock size={10} style={{ animation: 'spin 2s linear infinite' }} /> Encoding…</>
            )}
          </div>

          {/* Right actions */}
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            {status === 'idle' && (
              <>
                <button
                  onClick={() => setOpen(false)}
                  style={{ padding: '7px 16px', borderRadius: 7, fontSize: 12, fontWeight: 600, border: '1px solid #3f3f46', background: '#1e1e21', color: '#71717a', cursor: 'pointer' }}
                  onMouseEnter={(e) => { (e.currentTarget as HTMLButtonElement).style.color = '#e2e8f0'; }}
                  onMouseLeave={(e) => { (e.currentTarget as HTMLButtonElement).style.color = '#71717a'; }}
                >
                  Cancel
                </button>
                <button
                  onClick={handleExport}
                  disabled={!outputPath}
                  style={{
                    padding: '7px 20px', borderRadius: 7, fontSize: 12, fontWeight: 700,
                    border: 'none',
                    background: outputPath ? 'linear-gradient(135deg,#3b82f6,#8b5cf6)' : '#27272a',
                    color: outputPath ? '#fff' : '#52525b',
                    cursor: outputPath ? 'pointer' : 'not-allowed',
                    boxShadow: outputPath ? '0 4px 14px rgba(59,130,246,0.4)' : 'none',
                    display: 'flex', alignItems: 'center', gap: 6,
                    transition: 'all 0.15s',
                  }}
                >
                  <Rocket size={13} /> Export
                </button>
              </>
            )}

            {status === 'exporting' && (
              <button
                onClick={handleCancel}
                style={{ padding: '7px 20px', borderRadius: 7, fontSize: 12, fontWeight: 700, border: '1px solid #dc2626', background: 'rgba(220,38,38,0.1)', color: '#f87171', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 6 }}
              >
                <Square size={11} /> Cancel Export
              </button>
            )}

            {(status === 'error' || status === 'cancelled') && (
              <button
                onClick={handleReset}
                style={{ padding: '7px 16px', borderRadius: 7, fontSize: 12, fontWeight: 600, border: '1px solid #3f3f46', background: '#1e1e21', color: '#a1a1aa', cursor: 'pointer' }}
              >
                Back to Settings
              </button>
            )}

            {status === 'done' && (
              <>
                <button
                  onClick={handleReset}
                  style={{ padding: '7px 16px', borderRadius: 7, fontSize: 12, fontWeight: 600, border: '1px solid #3f3f46', background: '#1e1e21', color: '#a1a1aa', cursor: 'pointer' }}
                >
                  Export Again
                </button>
                <button
                  onClick={() => setOpen(false)}
                  style={{ padding: '7px 20px', borderRadius: 7, fontSize: 12, fontWeight: 700, border: 'none', background: 'linear-gradient(135deg,#22c55e,#16a34a)', color: '#fff', cursor: 'pointer', boxShadow: '0 4px 14px rgba(34,197,94,0.35)', display: 'flex', alignItems: 'center', gap: 6 }}
                >
                  <CheckCircle size={13} /> Done
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      <style>{`@keyframes spin{from{transform:rotate(0deg)}to{transform:rotate(360deg)}}`}</style>
    </div>
  );
}
