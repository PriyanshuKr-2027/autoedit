export interface ProbedMediaAsset {
  id: string;
  name: string;
  path: string;
  mediaType: 'video' | 'audio' | 'image';
  duration: number;
  fps: number;
  sourceWidth: number;
  sourceHeight: number;
  thumbnailBase64?: string;
}

export type ManifestAssetSource =
  | { type: 'external'; absolutePath: string }
  | { type: 'project'; relativePath: string };

export interface ManifestAsset {
  source: ManifestAssetSource;
  name: string;
  mediaType: 'video' | 'audio' | 'image';
  sourceWidth: number;
  sourceHeight: number;
  duration: number;
  fps: number;
  thumbnailBase64?: string;
}

export interface ElectronMediaManifest {
  assets: Record<string, ManifestAsset>;
}

export interface ExportSettings {
  format: 'mp4-h264' | 'mp4-h265';
  resolution: '1080p' | '720p' | '4k' | 'source';
  fps: number;
  videoBitrate: string;
  audioBitrate: string;
  startFrame?: number;
  endFrame?: number;
}

export interface ModelStatus {
  id: string;
  name: string;
  description: string;
  sizeMB: number;
  filename: string;
  url: string;
  provider: string;
  downloaded: boolean;
  filePath: string;
}

export interface JobRecord {
  jobId: string;
  type: string;
  status: 'pending' | 'running' | 'completed' | 'failed';
  stage?: string;
  percent?: number;
  startedAt?: number;
  completedAt?: number;
  durationMs?: number;
  error?: string;
}

export interface QueueSnapshot {
  pending: number;
  active: JobRecord[];
  history: JobRecord[];
}

export interface ElectronAPI {
  // Project
  projectSave: (projectDir: string, timeline: any, manifest: ElectronMediaManifest) => Promise<void>;
  projectSaveAs: (timeline: any, manifest: ElectronMediaManifest) => Promise<string | null>;
  projectOpen: () => Promise<{ timeline: any; manifest: ElectronMediaManifest; projectDir: string } | null>;
  projectImportMedia: (paths: string[]) => Promise<ProbedMediaAsset[]>;
  projectResolveMediaPath: (assetId: string, manifest: ElectronMediaManifest, projectDir: string) => Promise<string>;
  syncManifest: (manifest: ElectronMediaManifest) => Promise<void>;
  syncProjectDir: (projectDir: string | null) => Promise<void>;
  
  // Legacy aliases
  importMedia: (filePaths: string[]) => Promise<ProbedMediaAsset[]>;
  resolveMediaPath: (assetId: string, manifest?: any, projectDir?: string) => Promise<string>;

  // Media
  generateWaveform: (filePath: string) => Promise<number[]>;
  generateThumbnails: (filePath: string, frameNumbers: number[]) => Promise<string[]>;

  // Video Export
  exportStart: (params: {
    timeline: any;
    manifest: ElectronMediaManifest;
    projectDir: string;
    outputPath: string;
    settings: ExportSettings;
  }) => Promise<{ success: boolean; outputPath: string }>;
  exportCancel: () => Promise<void>;
  exportShowSaveDialog: () => Promise<string | null>;
  onExportProgress: (callback: (data: any) => void) => (() => void);

  // Timeline Synchronization
  setTimeline: (timeline: any) => Promise<any>;
  addTrack: (type: 'video' | 'audio', name?: string) => Promise<any>;
  removeTrack: (trackId: string) => Promise<any>;
  reorderTrack: (trackId: string, newIndex: number) => Promise<any>;
  groupSelectedTracks: (trackIds: string[]) => Promise<any>;
  addClip: (trackId: string, clip: any) => Promise<any>;
  removeClip: (clipId: string) => Promise<any>;
  moveClip: (clipId: string, newStartFrame: number, newTrackId?: string) => Promise<any>;
  trimClip: (clipId: string, edge: 'start' | 'end', newFrame: number) => Promise<any>;
  splitClip: (clipId: string, atFrame: number) => Promise<any>;
  rippleDelete: (clipId: string) => Promise<any>;
  setClipProperty: (clipId: string, property: string, value: any) => Promise<any>;
  setTrackProperty: (trackId: string, property: string, value: any) => Promise<any>;
  addTransition: (transition: any) => Promise<any>;
  removeTransition: (transitionId: string) => Promise<any>;
  addKeyframe: (clipId: string, property: string, frame: number, value: any, interpolation?: string) => Promise<any>;
  removeKeyframe: (clipId: string, property: string, frameIndex: number) => Promise<any>;
  addOverlay: (clipId: string, overlay: any) => Promise<any>;
  removeOverlay: (clipId: string, overlayId: string) => Promise<any>;
  onTimelineUpdated: (callback: (data: { timeline: any; transitions: any[] }) => void) => (() => void);
  timelineSync: () => Promise<{ timeline: any; transitions: any[] }>;
  timelinePushUpdate: (timeline: any, transitions?: any[]) => Promise<any>;

  // Search and Indexing
  indexAsset: (assetId: string, filePath: string) => Promise<{ success: boolean; error?: string }>;
  indexTranscript: (assetId: string, transcript: any[]) => Promise<{ success: boolean; error?: string }>;
  searchQuery: (query: string, mode: 'visual' | 'transcript' | 'both') => Promise<any[]>;
  checkModel: () => Promise<boolean>;
  downloadModel: () => Promise<{ success: boolean; error?: string }>;
  onModelDownloadProgress: (callback: (data: { pct: number }) => void) => (() => void);
  onModelDownloadRequired: (callback: () => void) => (() => void);

  // Python / AI pipeline
  transcribeRun: (params: any) => Promise<any>;
  brollMatch: (params: any) => Promise<any>;
  stockSearch: (params: any) => Promise<any[]>;
  soundsSearch: (query: string) => Promise<any[]>;
  soundsDownload: (params: { soundId: number; outputDir: string }) => Promise<string>;
  musicDetectBeats: (params: { audioPath: string }) => Promise<{ bpm: number; beatTimestamps: number[] }>;
  musicSeparateVocals: (params: { audioPath: string; outputDir: string }) => Promise<{ vocals: string; instrumental: string }>;
  musicDuckAudio: (params: { musicPath: string; speechPath: string; outputPath: string }) => Promise<void>;
  directorGeneratePlan: (params: any) => Promise<any>;
  directorExecutePlan: (params: any) => Promise<any>;
  directorParsePrompt: (params: any) => Promise<any>;
  effectsZoom: (params: any) => Promise<any>;
  effectsFaceZoom: (params: any) => Promise<any>;
  effectsSmartReframe: (params: any) => Promise<any>;
  effectsDenoise: (params: any) => Promise<any>;
  effectsRemoveSilence: (params: any) => Promise<any>;
  effectsSpeedRamp: (params: any) => Promise<any>;
  effectsChangeTone: (params: any) => Promise<any>;
  ttsGenerate: (params: any) => Promise<any>;
  ttsListVoices: () => Promise<any[]>;
  llmComplete: (params: { systemPrompt: string; userPrompt: string; opts?: any }) => Promise<{ text: string; provider: string }>;
  llmDetectClips: (params: { transcript: string; instruction: string }) => Promise<any>;
  llmHasKeysConfigured: () => Promise<boolean>;

  // Captions
  captionsBurn: (params: { videoPath: string; outputPath?: string; segments: any[]; style: string }) => Promise<any>;
  captionsExportAss: (params: { segments: any[]; style: string; outputDir?: string }) => Promise<any>;
  captionsSaveAssDialog: (params: { segments: any[]; style: string }) => Promise<any>;

  // Transitions
  transitionsPreview: (params: {
    clipAPath: string;
    clipBPath: string;
    transitionType: string;
    durationSec: number;
    easing?: string;
  }) => Promise<string>;

  // Cut Operations
  cutExtractSegment: (params: {
    inputPath: string;
    outputPath: string;
    startFrame: number;
    endFrame: number;
    fps: number;
  }) => Promise<{ success: boolean; outputPath: string }>;

  // Font Operations
  fontsSearch: (query: string) => Promise<any[]>;
  fontsDownload: (params: { family: string; variant: string }) => Promise<string>;
  fontsImportCustom: () => Promise<any[]>;
  fontsListDownloaded: () => Promise<any[]>;

  // Settings — non-sensitive
  getSetting: (key: string) => Promise<any>;
  setSetting: (key: string, value: any) => Promise<{ success: boolean }>;
  getSettings: () => Promise<Record<string, any>>;
  // Settings — API keys (secure store)
  settingsGetKey: (name: string) => Promise<string | null>;
  settingsSetKey: (name: string, value: string) => Promise<{ success: boolean }>;
  settingsDeleteKey: (name: string) => Promise<{ success: boolean }>;
  settingsGet: (key: string) => Promise<any>;
  settingsSet: (key: string, value: any) => Promise<{ success: boolean }>;
  settingsGetAll: () => Promise<Record<string, any>>;
  settingsTestProvider: (provider: string) => Promise<{ ok: boolean; latencyMs: number; error?: string }>;
  searchIndexAsset: (assetId: string, filePath: string) => Promise<{ success: boolean; error?: string }>;
  pythonRun: (opts: any) => Promise<any>;
  pythonCheck: () => Promise<{ ok: boolean; error?: string }>;

  // Models
  modelsList: () => Promise<ModelStatus[]>;
  modelsDownload: (modelId: string) => Promise<{ success: boolean; jobId: string; error?: string }>;
  modelsDelete: (modelId: string) => Promise<{ success: boolean }>;
  onModelManagerProgress: (callback: (data: { modelId: string; percent: number; downloadedMB: number; totalMB: number; jobId: string }) => void) => (() => void);

  // FFmpeg Pipeline
  ffmpegProbe: (filePath: string) => Promise<{ duration: number; fps: number; width: number; height: number; hasAudio: boolean; codec: string }>;
  ffmpegTrim: (input: string, output: string, startSec: number, durationSec: number) => Promise<{ success: boolean }>;
  ffmpegExtractAudio: (videoPath: string, outputPath: string) => Promise<{ success: boolean }>;
  ffmpegBurnCaptions: (videoPath: string, assPath: string, outputPath: string) => Promise<{ success: boolean }>;
  ffmpegExtractKeyframes: (videoPath: string, outputDir: string) => Promise<any>;
  ffmpegWaveform: (filePath: string) => Promise<number[]>;
  ffmpegThumbnails: (filePath: string, frameNumbers: number[], outputDir: string) => Promise<any>;
  ffmpegMerge: (inputPaths: string[], outputPath: string) => Promise<{ success: boolean }>;
  ffmpegSpeed: (input: string, output: string, speed: number) => Promise<any>;

  // MCP / Agent chat
  agentSend: (mode: string, message: string, context: any) => Promise<any>;
  agentExecutePlan: (plan: any) => Promise<any>;
  executePlan: (steps: any[]) => Promise<any[]>;
  agentCancelCommand: () => Promise<any>;

  // Job queue events
  onJobQueued: (callback: (data: any) => void) => (() => void);
  onJobStarted: (callback: (data: any) => void) => (() => void);
  onJobCompleted: (callback: (data: any) => void) => (() => void);
  onJobFailed: (callback: (data: any) => void) => (() => void);
  onJobProgress: (callback: (data: { jobId: string; percent: number; stage: string }) => void) => (() => void);
  awaitJob: (jobId: string) => Promise<any>;


  // Queue
  getQueueSize: () => Promise<number>;
  queueSnapshot: () => Promise<QueueSnapshot>;

  // System
  showSaveDialog: (opts: any) => Promise<any>;
  showOpenDialog: (opts: any) => Promise<any>;

  // MCP Connection Status
  mcpGetConnectionStatus: () => Promise<any>;
  mcpDisconnectAgent: () => Promise<{ success: boolean }>;
  onMcpConnectionChange: (callback: (agent: any) => void) => (() => void);
}

declare global {
  interface Window {
    api: ElectronAPI;
  }
}
