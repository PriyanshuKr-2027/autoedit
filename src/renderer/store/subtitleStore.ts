import { create } from 'zustand';
import { SubtitleSegment, SubtitleStyle, SubtitleTrack, SubtitleWord } from '../../shared/types/subtitle';

let syncInterval: any = null;

export const STYLE_PRESETS: Record<string, SubtitleStyle> = {
  default: {
    preset: 'default',
    fontFamily: 'Inter',
    fontSize: 36,
    fontWeight: 500,
    color: '#FFFFFF',
    textShadow: '1px 1px 3px rgba(0,0,0,0.8)',
    position: 'bottom',
    textAlign: 'center',
    animation: 'none',
  },
  'tiktok-bold': {
    preset: 'tiktok-bold',
    fontFamily: 'Outfit',
    fontSize: 64,
    fontWeight: 900,
    color: '#FFFFFF',
    strokeColor: '#000000',
    strokeWidth: 6,
    activeWordScale: 1.15,
    animation: 'word-highlight',
    highlightColor: '#FFD700',
    position: 'center',
    customY: 0.5,
    textAlign: 'center',
  },
  'hormozi': {
    preset: 'hormozi',
    fontFamily: 'Outfit',
    fontSize: 72,
    fontWeight: 800,
    color: '#FFFFFF',
    strokeColor: '#000000',
    strokeWidth: 8,
    activeWordScale: 1.2,
    animation: 'word-highlight',
    highlightColor: '#00FF00',
    position: 'center',
    customY: 0.45,
    textAlign: 'center',
  },
  'neon': {
    preset: 'neon',
    fontFamily: 'Outfit',
    fontSize: 48,
    fontWeight: 700,
    color: '#00FFFF',
    textShadow: '0px 0px 8px #00FFFF, 0px 0px 15px rgba(0,255,255,0.6)',
    position: 'bottom',
    textAlign: 'center',
    animation: 'pop',
  },
  'cinematic': {
    preset: 'cinematic',
    fontFamily: 'Georgia',
    fontSize: 28,
    fontWeight: 400,
    color: '#E0E0E0',
    textShadow: '2px 2px 4px rgba(0,0,0,0.9)',
    position: 'bottom',
    textAlign: 'center',
    animation: 'none',
  },
  'minimal': {
    preset: 'minimal',
    fontFamily: 'Inter',
    fontSize: 24,
    fontWeight: 400,
    color: '#FFFFFF',
    backgroundColor: '#000000',
    backgroundOpacity: 0.6,
    padding: 10,
    borderRadius: 4,
    position: 'bottom',
    textAlign: 'center',
    animation: 'none',
  },
  'karaoke': {
    preset: 'karaoke',
    fontFamily: 'Inter',
    fontSize: 42,
    fontWeight: 600,
    color: '#FFFFFF',
    strokeColor: '#000000',
    strokeWidth: 3,
    activeWordScale: 1.05,
    animation: 'word-highlight',
    highlightColor: '#FFD700',
    position: 'bottom',
    textAlign: 'center',
  },
};

interface SubtitleState {
  tracks: Record<string, SubtitleTrack>; // Key is track ID
  activeTrackId: string | null;
  selectedSegmentId: string | null;
  editorOpen: boolean;
  displayMode: 'words' | 'lines';
  isSyncing: boolean;
  transcribeProgress: number;
  transcribeStage: string;
  karaokeMode: boolean;

  setEditorOpen: (open: boolean) => void;
  setDisplayMode: (mode: 'words' | 'lines') => void;
  setActiveTrackId: (id: string | null) => void;
  setSelectedSegmentId: (id: string | null) => void;
  setTranscribeProgress: (pct: number, stage: string) => void;
  setKaraokeMode: (on: boolean) => void;
  shiftAllSegments: (trackId: string, offsetSec: number) => void;
  cancelSync: () => void;

  addTrack: (track: SubtitleTrack) => void;
  updateTrack: (trackId: string, updates: Partial<SubtitleTrack>) => void;
  removeTrack: (trackId: string) => void;

  addSegment: (trackId: string, segment: SubtitleSegment) => void;
  updateSegment: (trackId: string, segmentId: string, updates: Partial<SubtitleSegment>) => void;
  removeSegment: (trackId: string, segmentId: string) => void;

  applyStylePreset: (trackId: string, presetName: SubtitleStyle['preset']) => void;
  updateStyle: (trackId: string, updates: Partial<SubtitleStyle>) => void;

  // Electron IPC Handlers
  importSubtitles: (clipId: string, filePath: string) => Promise<void>;
  exportSubtitles: (trackId: string, format: 'srt' | 'vtt' | 'ass') => Promise<string | null>;
  syncWhisper: (clipId: string, clipPath: string, language?: string) => Promise<void>;
  resyncSegment: (trackId: string, segmentId: string, videoPath: string) => Promise<void>;
  bakeSubtitles: (trackId: string, videoPath: string, outputPath?: string) => Promise<{ success: boolean; outputPath?: string; error?: string }>;
}

export const useSubtitleStore = create<SubtitleState>((set, get) => ({
  tracks: {},
  activeTrackId: null,
  selectedSegmentId: null,
  editorOpen: false,
  displayMode: 'lines',
  isSyncing: false,
  transcribeProgress: 0,
  transcribeStage: '',
  karaokeMode: false,

  setEditorOpen: (open) => set({ editorOpen: open }),
  setDisplayMode: (mode) => set({ displayMode: mode }),
  setActiveTrackId: (id) => set({ activeTrackId: id }),
  setSelectedSegmentId: (id) => set({ selectedSegmentId: id }),
  setTranscribeProgress: (pct, stage) => set({ transcribeProgress: pct, transcribeStage: stage }),
  setKaraokeMode: (on) => set({ karaokeMode: on }),
  cancelSync: () => {
    if (syncInterval) {
      clearInterval(syncInterval);
      syncInterval = null;
    }
    set({ isSyncing: false, transcribeProgress: 0, transcribeStage: '' });
  },
  shiftAllSegments: (trackId, offsetSec) =>
    set((state) => {
      const track = state.tracks[trackId];
      if (!track) return {};
      const segments = track.segments.map((seg) => ({
        ...seg,
        startSec: Math.max(0, seg.startSec + offsetSec),
        endSec: Math.max(0.1, seg.endSec + offsetSec),
        words: seg.words?.map((w) => ({
          ...w,
          startSec: Math.max(0, w.startSec + offsetSec),
          endSec: Math.max(0.1, w.endSec + offsetSec),
        })),
      })).sort((a, b) => a.startSec - b.startSec);
      
      return {
        tracks: {
          ...state.tracks,
          [trackId]: { ...track, segments },
        },
      };
    }),

  addTrack: (track) =>
    set((state) => ({
      tracks: { ...state.tracks, [track.id]: track },
      activeTrackId: track.id,
    })),

  updateTrack: (trackId, updates) =>
    set((state) => {
      const track = state.tracks[trackId];
      if (!track) return {};
      return {
        tracks: {
          ...state.tracks,
          [trackId]: { ...track, ...updates },
        },
      };
    }),

  removeTrack: (trackId) =>
    set((state) => {
      const nextTracks = { ...state.tracks };
      delete nextTracks[trackId];
      return {
        tracks: nextTracks,
        activeTrackId: state.activeTrackId === trackId ? null : state.activeTrackId,
        selectedSegmentId: null,
      };
    }),

  addSegment: (trackId, segment) =>
    set((state) => {
      const track = state.tracks[trackId];
      if (!track) return {};
      const segments = [...track.segments, segment].sort((a, b) => a.startSec - b.startSec);
      return {
        tracks: {
          ...state.tracks,
          [trackId]: { ...track, segments },
        },
      };
    }),

  updateSegment: (trackId, segmentId, updates) =>
    set((state) => {
      const track = state.tracks[trackId];
      if (!track) return {};
      const segments = track.segments.map((seg) => {
        if (seg.id !== segmentId) return seg;
        
        // If text was updated but words were not, we might want to clear or update words list
        const updated = { ...seg, ...updates };
        if (updates.text !== undefined && updates.text !== seg.text && !updates.words) {
          // simple text edit, delete word timings since they don't align anymore
          delete updated.words;
        }
        return updated;
      });
      // resort segments in case startSec changed
      if (updates.startSec !== undefined) {
        segments.sort((a, b) => a.startSec - b.startSec);
      }
      return {
        tracks: {
          ...state.tracks,
          [trackId]: { ...track, segments },
        },
      };
    }),

  removeSegment: (trackId, segmentId) =>
    set((state) => {
      const track = state.tracks[trackId];
      if (!track) return {};
      const segments = track.segments.filter((seg) => seg.id !== segmentId);
      return {
        tracks: {
          ...state.tracks,
          [trackId]: { ...track, segments },
        },
        selectedSegmentId: state.selectedSegmentId === segmentId ? null : state.selectedSegmentId,
      };
    }),

  applyStylePreset: (trackId, presetName) =>
    set((state) => {
      const track = state.tracks[trackId];
      if (!track) return {};
      const presetStyle = STYLE_PRESETS[presetName] || STYLE_PRESETS['default'];
      return {
        tracks: {
          ...state.tracks,
          [trackId]: {
            ...track,
            defaultStyle: { ...presetStyle },
          },
        },
      };
    }),

  updateStyle: (trackId, updates) =>
    set((state) => {
      const track = state.tracks[trackId];
      if (!track) return {};
      return {
        tracks: {
          ...state.tracks,
          [trackId]: {
            ...track,
            defaultStyle: { ...track.defaultStyle, ...updates, preset: 'custom' },
          },
        },
      };
    }),

  // IPC Operations
  importSubtitles: async (clipId, filePath) => {
    if (!window.api || typeof (window.api as any).subtitlesImport !== 'function') {
      console.warn('Electron IPC subtitlesImport not available');
      return;
    }

    try {
      const segments = await (window.api as any).subtitlesImport({ filePath });
      const filename = filePath.split(/[\\\/]/).pop() || 'Imported Subtitles';

      const defaultStyle = { ...STYLE_PRESETS['default'] };

      const newTrack: SubtitleTrack = {
        id: `sub-track-${Math.random().toString(36).substring(2, 9)}`,
        name: filename,
        language: 'en',
        segments,
        defaultStyle,
        linkedClipId: clipId,
        sourceType: 'imported',
      };

      set((state) => ({
        tracks: { ...state.tracks, [newTrack.id]: newTrack },
        activeTrackId: newTrack.id,
      }));
    } catch (err) {
      console.error('Failed to import subtitles:', err);
      throw err;
    }
  },

  exportSubtitles: async (trackId, format) => {
    if (!window.api || typeof (window.api as any).subtitlesExport !== 'function') {
      console.warn('Electron IPC subtitlesExport not available');
      return null;
    }

    const track = get().tracks[trackId];
    if (!track) {
      console.error('Track not found for export:', trackId);
      return null;
    }

    try {
      const result = await (window.api as any).subtitlesExport({
        segments: track.segments,
        format,
        style: track.defaultStyle,
      });
      return result;
    } catch (err) {
      console.error('Failed to export subtitles:', err);
      return null;
    }
  },

  syncWhisper: async (clipId, clipPath, language) => {
    // Clear any previous interval first
    if (syncInterval) {
      clearInterval(syncInterval);
    }
    set({ isSyncing: true, transcribeProgress: 0, transcribeStage: 'Initializing...' });

    if (!window.api || typeof (window.api as any).subtitlesSync !== 'function') {
      // No Electron IPC — call Groq Whisper directly from renderer
      try {
        set({ transcribeStage: 'Sending to Groq Whisper...', transcribeProgress: 20 });

        // Resolve the audio/video file — prefer File object (from browser import), else fetch blob
        let audioFile: File | null = null;

        // Try to get the File reference from the media store
        const { useMediaStore } = await import('./mediaStore');
        const mediaAssets = useMediaStore.getState().assets;
        const asset = mediaAssets.find((a) => a.id === clipId);

        if (asset?.fileRef) {
          audioFile = asset.fileRef;
        } else if (clipPath && clipPath.startsWith('blob:')) {
          // Fetch the blob and convert to File
          const blobResp = await fetch(clipPath);
          const blobData = await blobResp.blob();
          const fileName = asset?.name || 'video.mp4';
          audioFile = new File([blobData], fileName, { type: blobData.type });
        }

        if (!audioFile) {
          throw new Error('Cannot read video file for transcription. Try using the Electron app.');
        }

        // Get Groq API key from env (injected via Vite as VITE_ prefix)
        const groqKey = (import.meta as any).env?.VITE_GROQ_API_KEY
          || (window as any).__GROQ_API_KEY__
          || '';

        if (!groqKey) {
          throw new Error(
            'GROQ_API_KEY not available in renderer. Add VITE_GROQ_API_KEY to your .env file.'
          );
        }

        set({ transcribeStage: 'Transcribing with Groq Whisper...', transcribeProgress: 40 });

        const formData = new FormData();
        formData.append('file', audioFile, audioFile.name);
        formData.append('model', 'whisper-large-v3-turbo');
        formData.append('response_format', 'verbose_json');
        formData.append('timestamp_granularities[]', 'word');
        if (language && language !== 'auto') {
          formData.append('language', language);
        }

        const groqResp = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
          method: 'POST',
          headers: { Authorization: `Bearer ${groqKey}` },
          body: formData,
        });

        if (!groqResp.ok) {
          const errText = await groqResp.text();
          throw new Error(`Groq API error ${groqResp.status}: ${errText}`);
        }

        if (!get().isSyncing) {
          clearInterval(syncInterval);
          syncInterval = null;
          return;
        }

        set({ transcribeStage: 'Building captions...', transcribeProgress: 80 });

        const data = await groqResp.json() as any;

        // Build word-level segments (max 8 words / 35 chars per segment)
        const rawWords: SubtitleWord[] = (data.words || []).map((w: any) => ({
          word: w.word,
          startSec: w.start,
          endSec: w.end,
          confidence: w.probability ?? w.confidence,
        }));

        const segments: SubtitleSegment[] = [];
        let currentWords: SubtitleWord[] = [];
        let currentChars = 0;
        const MAX_CHARS = 35;
        const MAX_WORDS = 8;

        for (const word of rawWords) {
          const prev = currentWords[currentWords.length - 1];
          const hasGap = prev && word.startSec - prev.endSec > 1.5;
          const lengthExceeded = currentChars + word.word.length + 1 > MAX_CHARS;
          const wordCountLimit = currentWords.length >= MAX_WORDS;

          if (hasGap || lengthExceeded || wordCountLimit) {
            if (currentWords.length > 0) {
              segments.push({
                id: `sub-seg-${Math.random().toString(36).substring(2, 9)}`,
                startSec: currentWords[0].startSec,
                endSec: currentWords[currentWords.length - 1].endSec,
                text: currentWords.map((w) => w.word).join(' '),
                words: currentWords,
              });
            }
            currentWords = [word];
            currentChars = word.word.length;
          } else {
            currentWords.push(word);
            currentChars += word.word.length + 1;
          }
        }
        if (currentWords.length > 0) {
          segments.push({
            id: `sub-seg-${Math.random().toString(36).substring(2, 9)}`,
            startSec: currentWords[0].startSec,
            endSec: currentWords[currentWords.length - 1].endSec,
            text: currentWords.map((w) => w.word).join(' '),
            words: currentWords,
          });
        }

        // If no word-level data, fall back to Whisper segments
        if (segments.length === 0 && data.segments?.length > 0) {
          for (const seg of data.segments) {
            segments.push({
              id: `sub-seg-${Math.random().toString(36).substring(2, 9)}`,
              startSec: seg.start,
              endSec: seg.end,
              text: seg.text.trim(),
            });
          }
        }

        const newTrack: SubtitleTrack = {
          id: `sub-track-${Math.random().toString(36).substring(2, 9)}`,
          name: 'Auto Transcription (Groq)',
          language: data.language || language || 'en',
          segments,
          defaultStyle: { ...STYLE_PRESETS['tiktok-bold'] },
          linkedClipId: clipId,
          sourceType: 'whisper',
        };

        clearInterval(syncInterval);
        syncInterval = null;
        set((state) => ({
          tracks: { ...state.tracks, [newTrack.id]: newTrack },
          activeTrackId: newTrack.id,
          isSyncing: false,
          transcribeProgress: 100,
          transcribeStage: 'Done',
        }));
      } catch (err: any) {
        clearInterval(syncInterval);
        syncInterval = null;
        set({ isSyncing: false, transcribeProgress: 0, transcribeStage: 'Error' });
        console.error('[subtitleStore] Browser Groq transcription failed:', err);
        throw err;
      }
      return;
    }

    try {
      const res = await (window.api as any).subtitlesSync({ clipPath, language });
      const jobId = res?.jobId;
      if (!jobId) {
        throw new Error('Failed to start Whisper transcription job');
      }
      
      const cleanProgress = (window.api as any).onJobProgress?.((data: any) => {
        if (data.jobId === jobId) {
          set({
            transcribeProgress: data.percent ?? data.pct ?? 0,
            transcribeStage: data.stage ?? 'Processing...',
          });
        }
      });

      try {
        const track = await (window.api as any).awaitJob(jobId);
        if (cleanProgress) cleanProgress();

        // Check if sync was cancelled
        if (!get().isSyncing) {
          clearInterval(syncInterval);
          syncInterval = null;
          return;
        }

        track.linkedClipId = clipId; // Link it
        
        // Override default style to be tiktok-bold or similar popular preset initially
        track.defaultStyle = { ...STYLE_PRESETS['tiktok-bold'] };

        clearInterval(syncInterval);
        syncInterval = null;

        set((state) => ({
          tracks: { ...state.tracks, [track.id]: track },
          activeTrackId: track.id,
          isSyncing: false,
          transcribeProgress: 100,
          transcribeStage: 'Done',
        }));
      } catch (innerErr) {
        if (cleanProgress) cleanProgress();
        throw innerErr;
      }
    } catch (err) {
      clearInterval(syncInterval);
      syncInterval = null;
      set({ isSyncing: false, transcribeProgress: 0, transcribeStage: 'Error' });
      console.error('Failed to run subtitles:sync:', err);
      throw err;
    }
  },

  resyncSegment: async (trackId, segmentId, videoPath) => {
    if (!window.api || typeof (window.api as any).subtitlesResync !== 'function') {
      console.warn('Electron IPC subtitlesResync not available');
      return;
    }

    const track = get().tracks[trackId];
    if (!track) return;
    const segment = track.segments.find((seg) => seg.id === segmentId);
    if (!segment) return;

    try {
      const updated = await (window.api as any).subtitlesResync({ segment, videoPath });
      get().updateSegment(trackId, segmentId, updated);
    } catch (err) {
      console.error('Failed to resync segment:', err);
      throw err;
    }
  },

  bakeSubtitles: async (trackId, videoPath, outputPath) => {
    if (!window.api || typeof (window.api as any).subtitlesBake !== 'function') {
      console.warn('Electron IPC subtitlesBake not available');
      return { success: false, error: 'Subtitles bake API not available' };
    }

    const track = get().tracks[trackId];
    if (!track) {
      return { success: false, error: 'Track not found' };
    }

    try {
      const res = await (window.api as any).subtitlesBake({
        videoPath,
        outputPath,
        segments: track.segments,
        style: track.defaultStyle,
      });
      const result = await (window.api as any).awaitJob(res.jobId);
      return result;
    } catch (err: any) {
      console.error('Failed to bake subtitles:', err);
      return { success: false, error: err.message ?? String(err) };
    }
  },
}));
