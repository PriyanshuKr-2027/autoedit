import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Mic, Cloud, HardDrive, Play, Pause, Plus, RefreshCw,
  AlertCircle, CheckCircle, Loader2, Volume2, Waveform,
} from 'lucide-react';
import { useTimelineStore } from '../store/timelineStore';
import { useMediaStore } from '../store/mediaStore';
import { toast } from 'sonner';

// ─── Types ─────────────────────────────────────────────────────────────────

interface VoiceInfo {
  voiceId: string;
  name: string;
  previewUrl?: string;
  provider: 'elevenlabs' | 'piper';
}

interface TTSResult {
  audioPath: string;
  duration: number;
  provider: 'elevenlabs' | 'piper';
}

type GenerateState = 'idle' | 'generating' | 'done' | 'error';

// ─── Waveform Canvas ────────────────────────────────────────────────────────

function WaveformCanvas({ samples }: { samples: number[] }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || samples.length === 0) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const { width, height } = canvas;
    ctx.clearRect(0, 0, width, height);

    const barCount = Math.min(samples.length, 200);
    const step = Math.floor(samples.length / barCount);
    const barW = width / barCount;
    const midY = height / 2;

    // Gradient bars
    const gradient = ctx.createLinearGradient(0, 0, 0, height);
    gradient.addColorStop(0, 'rgba(99,102,241,0.9)');
    gradient.addColorStop(0.5, 'rgba(139,92,246,0.7)');
    gradient.addColorStop(1, 'rgba(99,102,241,0.9)');
    ctx.fillStyle = gradient;

    // Compute max amplitude for normalisation
    let maxAmp = 0;
    for (let i = 0; i < barCount; i++) {
      const amp = Math.abs(samples[i * step] ?? 0);
      if (amp > maxAmp) maxAmp = amp;
    }
    if (maxAmp === 0) maxAmp = 1;

    for (let i = 0; i < barCount; i++) {
      const amp = Math.abs(samples[i * step] ?? 0);
      const barH = Math.max(2, (amp / maxAmp) * (height * 0.9));
      const x = i * barW;
      ctx.beginPath();
      ctx.roundRect(x + 1, midY - barH / 2, Math.max(1, barW - 2), barH, 2);
      ctx.fill();
    }
  }, [samples]);

  return (
    <canvas
      ref={canvasRef}
      width={480}
      height={80}
      className="w-full h-full"
      style={{ imageRendering: 'crisp-edges' }}
    />
  );
}

// ─── Main Panel ─────────────────────────────────────────────────────────────

export default function VoiceoverPanel() {
  // ── State
  const [text, setText] = useState('');
  const [providerTab, setProviderTab] = useState<'cloud' | 'local'>('local');
  const [voices, setVoices] = useState<VoiceInfo[]>([]);
  const [loadingVoices, setLoadingVoices] = useState(false);
  const [selectedVoice, setSelectedVoice] = useState('');
  const [rate, setRate] = useState(1.0);

  const [genState, setGenState] = useState<GenerateState>('idle');
  const [genProgress, setGenProgress] = useState(0);
  const [genStage, setGenStage] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [result, setResult] = useState<TTSResult | null>(null);

  const [waveformSamples, setWaveformSamples] = useState<number[]>([]);
  const [isPlaying, setIsPlaying] = useState(false);

  // Preview audio element
  const audioRef = useRef<HTMLAudioElement>(null);
  // For EL preview
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);

  // ── Store hooks
  const timeline = useTimelineStore((s) => s.timeline) || { id: 'timeline-main', width: 1920, height: 1080, fps: 30, tracks: [] };
  const playheadFrame = useTimelineStore((s) => s.playheadFrame);
  const fps = useTimelineStore((s) => s.fps);
  const addClip = useTimelineStore((s) => s.addClip);
  const addTrack = useTimelineStore((s) => s.addTrack);
  const addAsset = useMediaStore((s) => s.addAsset);

  // ── Derived lists
  const cloudVoices = voices.filter((v) => v.provider === 'elevenlabs');
  const localVoices = voices.filter((v) => v.provider === 'piper');
  const visibleVoices = providerTab === 'cloud' ? cloudVoices : localVoices;

  // ── Load voices
  const loadVoices = useCallback(async () => {
    setLoadingVoices(true);
    try {
      const all: VoiceInfo[] =
        typeof window.api?.ttsListVoices === 'function'
          ? await window.api.ttsListVoices()
          : [];
      setVoices(all);
      // Auto-select first voice for the current tab
      const first = all.find((v) =>
        providerTab === 'cloud' ? v.provider === 'elevenlabs' : v.provider === 'piper'
      );
      if (first) setSelectedVoice(first.voiceId);
    } catch (e: any) {
      console.error('Failed to load voices:', e);
      toast.error(`Failed to load voices: ${e.message || e}`);
    } finally {
      setLoadingVoices(false);
    }
  }, [providerTab]);

  useEffect(() => { loadVoices(); }, []);

  // When tab changes, auto-select the first voice in that group
  useEffect(() => {
    const first = visibleVoices[0];
    if (first && !visibleVoices.find((v) => v.voiceId === selectedVoice)) {
      setSelectedVoice(first.voiceId);
    }
  }, [providerTab, voices]);

  // ── Job progress listener
  useEffect(() => {
    if (!window.api?.onJobProgress) return;
    const unsub = window.api.onJobProgress((data: any) => {
      if (genState !== 'generating') return;
      setGenProgress(data.percent ?? 0);
      setGenStage(data.stage ?? '');
    });
    return unsub;
  }, [genState]);

  // ── Generate
  const handleGenerate = async () => {
    if (!text.trim() || !selectedVoice) return;
    setGenState('generating');
    setGenProgress(5);
    setGenStage('Queuing…');
    setErrorMsg('');
    setResult(null);
    setWaveformSamples([]);

    try {
      const res: TTSResult = await window.api.ttsGenerate({
        text: text.trim(),
        voice: selectedVoice,
        opts: { rate },
      });
      setResult(res);
      setGenState('done');

      // Load waveform
      if (window.api?.ffmpegWaveform) {
        try {
          const samples: number[] = await window.api.ffmpegWaveform(res.audioPath);
          setWaveformSamples(samples);
        } catch { /* non-fatal */ }
      }

      // Set audio src — file:// protocol so Electron can serve local files
      if (audioRef.current) {
        audioRef.current.src = `file://${res.audioPath.replace(/\\/g, '/')}`;
        audioRef.current.load();
      }
    } catch (e: any) {
      setGenState('error');
      setErrorMsg(e?.message ?? 'Generation failed');
      toast.error(`TTS Generation failed: ${e.message || e}`);
    }
  };

  // ── Playback
  const togglePlay = () => {
    if (!audioRef.current) return;
    if (isPlaying) {
      audioRef.current.pause();
    } else {
      audioRef.current.play();
    }
  };

  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    const onPlay = () => setIsPlaying(true);
    const onPause = () => setIsPlaying(false);
    const onEnded = () => setIsPlaying(false);
    el.addEventListener('play', onPlay);
    el.addEventListener('pause', onPause);
    el.addEventListener('ended', onEnded);
    return () => {
      el.removeEventListener('play', onPlay);
      el.removeEventListener('pause', onPause);
      el.removeEventListener('ended', onEnded);
    };
  }, []);

  // ── ElevenLabs preview
  const playPreview = (url: string) => {
    if (previewAudioRef.current) {
      previewAudioRef.current.pause();
    }
    const a = new Audio(url);
    previewAudioRef.current = a;
    a.play().catch(() => {});
  };

  // ── Add to Timeline
  const handleAddToTimeline = async () => {
    if (!result) return;

    // 1. Import as MediaAsset
    let assetId = `tts-${Math.random().toString(36).substring(2, 9)}`;
    let assetDuration = result.duration;
    try {
      if (typeof window.api?.importMedia === 'function') {
        const imported = await window.api.importMedia([result.audioPath]);
        if (imported?.[0]) {
          assetId = imported[0].id;
          assetDuration = imported[0].duration || result.duration;
          addAsset({
            id: assetId,
            name: imported[0].name,
            path: result.audioPath,
            mediaType: 'audio',
            duration: assetDuration,
            fps: 30,
            sourceWidth: 0,
            sourceHeight: 0,
            sourceType: 'external',
          });
        }
      } else {
        // Fallback: register asset directly
        const fileName = result.audioPath.split(/[/\\]/).pop() || 'voiceover.mp3';
        addAsset({
          id: assetId,
          name: fileName,
          path: result.audioPath,
          mediaType: 'audio',
          duration: assetDuration,
          fps: 30,
          sourceWidth: 0,
          sourceHeight: 0,
          sourceType: 'external',
        });
      }
    } catch (e: any) {
      console.warn('importMedia failed, falling back to direct asset registration', e);
      toast.error(`Media import failed: ${e.message || e}`);
    }

    // 2. Find first audio track (or create one)
    const tracks = timeline.tracks;
    let audioTrack = tracks.find((t) => t.type === 'audio');
    if (!audioTrack) {
      addTrack('audio', 'Audio 1');
      // Re-read from store after mutation
      const updatedTracks = useTimelineStore.getState().timeline.tracks;
      audioTrack = updatedTracks.find((t) => t.type === 'audio');
    }
    if (!audioTrack) return;

    // 3. Add clip at playhead
    const durationFrames = Math.round(assetDuration * fps);
    const clipId = `clip-tts-${Math.random().toString(36).substring(2, 9)}`;

    try {
      addClip(audioTrack.id, {
        id: clipId,
        name: 'Voiceover',
        mediaRef: assetId,
        mediaType: 'audio',
        startFrame: playheadFrame,
        durationFrames,
        trimStartFrame: 0,
        speed: 1.0,
        opacity: 1.0,
        volume: 1.0,
        fadeInFrames: 0,
        fadeOutFrames: 0,
        transform: { centerX: 0.5, centerY: 0.5, width: 1, height: 1, rotation: 0 },
        crop: { x: 0, y: 0, width: 1, height: 1 },
      });
    } catch (e: any) {
      console.error('Failed to add voiceover clip to timeline:', e.message);
    }
  };

  // ── Helpers
  const formatDuration = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${s.toString().padStart(2, '0')}`;
  };

  // ─── Render ────────────────────────────────────────────────────────────────
  return (
    <div className="flex flex-col h-full bg-[#18181b] text-zinc-200 overflow-y-auto select-none">
      {/* Hidden audio element */}
      <audio ref={audioRef} preload="auto" />

      {/* ── Header */}
      <div className="flex items-center gap-2 px-4 py-3 border-b border-zinc-700/60">
        <Mic className="w-4 h-4 text-indigo-400 shrink-0" />
        <span className="text-xs font-semibold uppercase tracking-wider text-zinc-300">Voiceover</span>
      </div>

      <div className="flex flex-col gap-4 p-4">

        {/* ── Script input */}
        <div className="flex flex-col gap-1.5">
          <label className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
            Script
          </label>
          <textarea
            id="voiceover-script-input"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Type or paste the voiceover script…"
            rows={6}
            className="
              w-full resize-y bg-zinc-900 border border-zinc-700 rounded-md
              text-xs text-zinc-200 placeholder-zinc-600
              px-3 py-2.5 leading-relaxed
              focus:outline-none focus:border-indigo-500
              transition-colors duration-150
            "
          />
          <span className="text-[9px] text-zinc-600 self-end">{text.length} chars</span>
        </div>

        {/* ── Voice selector */}
        <div className="flex flex-col gap-2">
          <label className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
            Voice
          </label>

          {/* Cloud / Local toggle */}
          <div className="flex items-center bg-zinc-900 border border-zinc-700/60 rounded-md p-0.5 self-start">
            {(['local', 'cloud'] as const).map((tab) => (
              <button
                key={tab}
                id={`voiceover-tab-${tab}`}
                onClick={() => setProviderTab(tab)}
                className={`flex items-center gap-1 text-[10px] font-semibold px-3 py-1 rounded transition-all duration-150 ${
                  providerTab === tab
                    ? 'bg-indigo-600 text-white shadow'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {tab === 'cloud' ? <Cloud className="w-3 h-3" /> : <HardDrive className="w-3 h-3" />}
                {tab === 'cloud' ? 'Cloud' : 'Local'}
              </button>
            ))}
          </div>

          {/* Voice dropdown + refresh */}
          <div className="flex gap-1.5">
            <select
              id="voiceover-voice-select"
              value={selectedVoice}
              onChange={(e) => setSelectedVoice(e.target.value)}
              className="
                flex-1 min-w-0 bg-zinc-900 border border-zinc-700 rounded-md
                text-xs text-zinc-200 px-2.5 py-1.5
                focus:outline-none focus:border-indigo-500
                transition-colors duration-150
              "
            >
              {loadingVoices && (
                <option value="" disabled>Loading voices…</option>
              )}
              {!loadingVoices && visibleVoices.length === 0 && (
                <option value="" disabled>
                  {providerTab === 'cloud'
                    ? 'No ElevenLabs key configured'
                    : 'No Piper models found in models/piper/'}
                </option>
              )}
              {visibleVoices.map((v) => (
                <option key={v.voiceId} value={v.voiceId}>
                  {v.name}
                </option>
              ))}
            </select>

            {/* Refresh voices */}
            <button
              id="voiceover-refresh-voices"
              onClick={loadVoices}
              disabled={loadingVoices}
              title="Refresh voice list"
              className="
                p-1.5 bg-zinc-800 border border-zinc-700 rounded-md
                text-zinc-400 hover:text-zinc-200 hover:bg-zinc-700
                transition-colors duration-150 disabled:opacity-40
              "
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingVoices ? 'animate-spin' : ''}`} />
            </button>

            {/* EL preview button */}
            {providerTab === 'cloud' && (() => {
              const v = cloudVoices.find((x) => x.voiceId === selectedVoice);
              return v?.previewUrl ? (
                <button
                  id="voiceover-preview-voice"
                  onClick={() => playPreview(v.previewUrl!)}
                  title="Preview voice sample"
                  className="
                    p-1.5 bg-zinc-800 border border-zinc-700 rounded-md
                    text-zinc-400 hover:text-emerald-400 hover:bg-zinc-700
                    transition-colors duration-150
                  "
                >
                  <Volume2 className="w-3.5 h-3.5" />
                </button>
              ) : null;
            })()}
          </div>
        </div>

        {/* ── Rate slider */}
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between">
            <label className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
              Rate
            </label>
            <span className="text-[10px] font-mono text-indigo-400 bg-zinc-900 border border-zinc-700/50 rounded px-1.5 py-0.5">
              {rate.toFixed(2)}×
            </span>
          </div>
          <input
            id="voiceover-rate-slider"
            type="range"
            min={0.5}
            max={2.0}
            step={0.05}
            value={rate}
            onChange={(e) => setRate(parseFloat(e.target.value))}
            className="w-full accent-indigo-500 h-1 bg-zinc-700 rounded-lg appearance-none cursor-pointer outline-none"
          />
          <div className="flex justify-between text-[9px] text-zinc-600">
            <span>0.5×</span>
            <span>1×</span>
            <span>2×</span>
          </div>
        </div>

        {/* ── Generate button */}
        <button
          id="voiceover-generate-btn"
          onClick={handleGenerate}
          disabled={!text.trim() || !selectedVoice || genState === 'generating'}
          className="
            flex items-center justify-center gap-2
            w-full py-2 rounded-md font-semibold text-xs
            transition-all duration-150
            disabled:opacity-40 disabled:cursor-not-allowed
          "
          style={{
            background: 'linear-gradient(135deg, rgba(99,102,241,0.85), rgba(139,92,246,0.85))',
            border: '1px solid rgba(139,92,246,0.5)',
            color: '#e0e7ff',
            boxShadow: '0 0 12px rgba(99,102,241,0.2)',
          }}
          onMouseEnter={(e) => {
            if (!e.currentTarget.disabled) {
              e.currentTarget.style.background =
                'linear-gradient(135deg, rgba(99,102,241,1), rgba(139,92,246,1))';
            }
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.background =
              'linear-gradient(135deg, rgba(99,102,241,0.85), rgba(139,92,246,0.85))';
          }}
        >
          {genState === 'generating' ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Mic className="w-3.5 h-3.5" />
          )}
          {genState === 'generating' ? `${genStage || 'Generating…'} (${genProgress}%)` : 'Generate'}
        </button>

        {/* ── Progress bar */}
        {genState === 'generating' && (
          <div className="w-full h-1 bg-zinc-800 rounded-full overflow-hidden">
            <div
              className="h-full bg-indigo-500 rounded-full transition-all duration-300"
              style={{ width: `${genProgress}%` }}
            />
          </div>
        )}

        {/* ── Error */}
        {genState === 'error' && (
          <div className="flex items-start gap-2 bg-red-950/40 border border-red-800/50 rounded-md px-3 py-2">
            <AlertCircle className="w-3.5 h-3.5 text-red-400 shrink-0 mt-0.5" />
            <span className="text-[10px] text-red-300 leading-snug">{errorMsg}</span>
          </div>
        )}

        {/* ── Result card: waveform + playback + add to timeline */}
        {genState === 'done' && result && (
          <div className="flex flex-col gap-3 bg-zinc-900/60 border border-indigo-500/20 rounded-xl p-3"
               style={{ boxShadow: '0 0 20px rgba(99,102,241,0.08)' }}>

            {/* Success badge */}
            <div className="flex items-center gap-1.5">
              <CheckCircle className="w-3.5 h-3.5 text-emerald-400" />
              <span className="text-[10px] font-semibold text-emerald-400">
                Generated via {result.provider === 'elevenlabs' ? 'ElevenLabs' : 'Piper'}
              </span>
              <span className="ml-auto text-[10px] font-mono text-zinc-500">
                {formatDuration(result.duration)}
              </span>
            </div>

            {/* Waveform canvas */}
            <div
              className="w-full rounded-lg overflow-hidden bg-zinc-950 border border-zinc-800"
              style={{ height: 80 }}
            >
              {waveformSamples.length > 0 ? (
                <WaveformCanvas samples={waveformSamples} />
              ) : (
                <div className="w-full h-full flex items-center justify-center">
                  <Loader2 className="w-4 h-4 animate-spin text-zinc-600" />
                </div>
              )}
            </div>

            {/* Play / Pause */}
            <div className="flex items-center gap-2">
              <button
                id="voiceover-play-btn"
                onClick={togglePlay}
                className="
                  flex items-center gap-1.5
                  bg-zinc-800 border border-zinc-700 hover:bg-zinc-700
                  text-zinc-200 text-[10px] font-semibold
                  px-3 py-1.5 rounded-md transition-colors duration-150
                "
              >
                {isPlaying
                  ? <Pause className="w-3 h-3" />
                  : <Play className="w-3 h-3" />}
                {isPlaying ? 'Pause' : 'Play'}
              </button>
              <span className="text-[9px] text-zinc-600 truncate">{result.audioPath.split(/[/\\]/).pop()}</span>
            </div>

            {/* Add to Timeline */}
            <button
              id="voiceover-add-to-timeline-btn"
              onClick={handleAddToTimeline}
              className="
                flex items-center justify-center gap-1.5
                w-full py-2 rounded-md font-semibold text-xs
                bg-emerald-700/20 border border-emerald-600/40
                text-emerald-300 hover:bg-emerald-700/40
                transition-colors duration-150
              "
            >
              <Plus className="w-3.5 h-3.5" />
              Add to Timeline
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
