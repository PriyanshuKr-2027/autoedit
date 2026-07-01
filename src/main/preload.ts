import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('api', {
  // Project
  projectSave: (dir: string, timeline: any, manifest: any) => ipcRenderer.invoke('project:save', { dir, timeline, manifest }),
  projectSaveAs: (timeline: any, manifest: any) => ipcRenderer.invoke('project:saveAs', { timeline, manifest }),
  projectOpen: () => ipcRenderer.invoke('project:open'),
  projectImportMedia: (paths: string[]) => ipcRenderer.invoke('project:importMedia', paths),
  projectResolveMediaPath: (assetId: string, manifest: any, projectDir: string) => ipcRenderer.invoke('project:resolveMediaPath', { assetId, manifest, projectDir }),
  syncManifest: (manifest: any) => ipcRenderer.invoke('project:syncManifest', manifest),
  syncProjectDir: (projectDir: string | null) => ipcRenderer.invoke('project:syncProjectDir', projectDir),
  // Legacy / convenience aliases
  importMedia: (filePaths: string[]) => ipcRenderer.invoke('project:importMedia', filePaths),
  resolveMediaPath: (assetId: string, manifest?: any, projectDir?: string) => ipcRenderer.invoke('project:resolveMediaPath', { assetId, manifest, projectDir }),

  // Media
  generateWaveform: (filePath: string) => ipcRenderer.invoke('media:generateWaveform', filePath),
  generateThumbnails: (filePath: string, frameNumbers: number[]) => ipcRenderer.invoke('media:generateThumbnails', { filePath, frameNumbers }),

  // Export
  exportStart: (params: any) => ipcRenderer.invoke('export:start', params),
  exportCancel: () => ipcRenderer.invoke('export:cancel'),
  exportShowSaveDialog: () => ipcRenderer.invoke('export:showSaveDialog'),
  onExportProgress: (cb: (data: any) => void) => {
    const handler = (_e: any, d: any) => cb(d);
    ipcRenderer.on('job:progress', handler);
    // Support both job:progress and export:progress just in case
    ipcRenderer.on('export:progress', handler);
    return () => {
      ipcRenderer.removeListener('job:progress', handler);
      ipcRenderer.removeListener('export:progress', handler);
    };
  },

  // Python / AI pipeline
  transcribeRun: (params: any) => ipcRenderer.invoke('transcribe:run', params),
  brollMatch: (params: any) => ipcRenderer.invoke('broll:match', params),
  stockSearch: (params: any) => ipcRenderer.invoke('stock:search', params),
  brollDownload: (params: any) => ipcRenderer.invoke('broll:download', params),
  soundsSearch: (query: string) => ipcRenderer.invoke('sounds:search', query),
  soundsDownload: (params: { soundId: number; outputDir: string }) => ipcRenderer.invoke('sounds:download', params),
  musicDetectBeats: (params: { audioPath: string }) => ipcRenderer.invoke('music:detectBeats', params),
  musicSeparateVocals: (params: { audioPath: string; outputDir: string }) => ipcRenderer.invoke('music:separateVocals', params),
  musicDuckAudio: (params: { musicPath: string; speechPath: string; outputPath: string }) => ipcRenderer.invoke('music:duckAudio', params),
  directorGeneratePlan: (params: any) => ipcRenderer.invoke('director:generatePlan', params),
  directorExecutePlan: (params: any) => ipcRenderer.invoke('director:executePlan', params),
  directorParsePrompt: (params: any) => ipcRenderer.invoke('director:parsePrompt', params),
  effectsZoom: (params: any) => ipcRenderer.invoke('effects:zoom', params),
  effectsFaceZoom: (params: any) => ipcRenderer.invoke('effects:faceZoom', params),
  effectsSmartReframe: (params: any) => ipcRenderer.invoke('effects:smartReframe', params),
  effectsDenoise: (params: any) => ipcRenderer.invoke('effects:denoise', params),
  effectsRemoveSilence: (params: any) => ipcRenderer.invoke('effects:removeSilence', params),
  effectsSpeedRamp: (params: any) => ipcRenderer.invoke('effects:speedRamp', params),
  effectsChangeTone: (params: any) => ipcRenderer.invoke('effects:changeTone', params),
  ttsGenerate: (params: any) => ipcRenderer.invoke('tts:generate', params),
  ttsListVoices: () => ipcRenderer.invoke('tts:listVoices'),
  llmComplete: (params: { systemPrompt: string; userPrompt: string; opts?: any }) => ipcRenderer.invoke('llm:complete', params),
  llmDetectClips: (params: { transcript: string; instruction: string }) => ipcRenderer.invoke('llm:detectClips', params),
  llmHasKeysConfigured: () => ipcRenderer.invoke('llm:hasKeysConfigured'),
  getSetting: (key: string) => ipcRenderer.invoke('settings:get', key),
  setSetting: (key: string, value: any) => ipcRenderer.invoke('settings:set', { key, value }),
  getSettings: () => ipcRenderer.invoke('settings:getAll'),
  // Settings — key management
  settingsGetKey: (name: string) => ipcRenderer.invoke('settings:getKey', name),
  settingsSetKey: (name: string, value: string) => ipcRenderer.invoke('settings:setKey', { name, value }),
  settingsDeleteKey: (name: string) => ipcRenderer.invoke('settings:deleteKey', name),
  settingsGet: (key: string) => ipcRenderer.invoke('settings:get', key),
  settingsSet: (key: string, value: any) => ipcRenderer.invoke('settings:set', { key, value }),
  settingsGetAll: () => ipcRenderer.invoke('settings:getAll'),
  settingsTestProvider: (provider: string) => ipcRenderer.invoke('settings:testProvider', provider),
  // Models
  modelsList: () => ipcRenderer.invoke('models:list'),
  modelsDownload: (modelId: string) => ipcRenderer.invoke('models:download', modelId),
  modelsDelete: (modelId: string) => ipcRenderer.invoke('models:delete', modelId),
  onModelManagerProgress: (cb: (data: { modelId: string; percent: number; downloadedMB: number; totalMB: number; jobId: string }) => void) => {
    const handler = (_e: any, d: any) => cb(d);
    ipcRenderer.on('model:downloadProgress', handler);
    return () => ipcRenderer.removeListener('model:downloadProgress', handler);
  },
  // Queue
  queueSnapshot: () => ipcRenderer.invoke('queue:snapshot'),
  pythonRun: (opts: any) => ipcRenderer.invoke('python:run', opts),
  pythonCheck: () => ipcRenderer.invoke('python:check'),

  // FFmpeg Pipeline
  ffmpegProbe: (filePath: string) => ipcRenderer.invoke('ffmpeg:probe', filePath),
  ffmpegTrim: (input: string, output: string, startSec: number, durationSec: number) => ipcRenderer.invoke('ffmpeg:trim', { input, output, startSec, durationSec }),
  ffmpegExtractAudio: (videoPath: string, outputPath: string) => ipcRenderer.invoke('ffmpeg:extractAudio', { videoPath, outputPath }),
  ffmpegBurnCaptions: (videoPath: string, assPath: string, outputPath: string) => ipcRenderer.invoke('ffmpeg:burnCaptions', { videoPath, assPath, outputPath }),
  ffmpegExtractKeyframes: (videoPath: string, outputDir: string) => ipcRenderer.invoke('ffmpeg:extractKeyframes', { videoPath, outputDir }),
  ffmpegWaveform: (filePath: string) => ipcRenderer.invoke('ffmpeg:waveform', filePath),
  ffmpegThumbnails: (filePath: string, frameNumbers: number[], outputDir: string) => ipcRenderer.invoke('ffmpeg:thumbnails', { filePath, frameNumbers, outputDir }),
  ffmpegMerge: (inputPaths: string[], outputPath: string) => ipcRenderer.invoke('ffmpeg:merge', { inputPaths, outputPath }),
  ffmpegSpeed: (input: string, output: string, speed: number) => ipcRenderer.invoke('ffmpeg:speed', { input, output, speed }),



  // Search
  searchQuery: (query: string, mode: 'visual' | 'transcript' | 'both') => ipcRenderer.invoke('search:query', { query, mode }),
  searchIndexAsset: (assetId: string, filePath: string) => ipcRenderer.invoke('search:indexAsset', { assetId, filePath }),
  indexAsset: (assetId: string, filePath: string) => ipcRenderer.invoke('search:indexAsset', { assetId, filePath }),
  indexTranscript: (assetId: string, transcript: any[]) => ipcRenderer.invoke('search:indexTranscript', { assetId, transcript }),
  checkModel: () => ipcRenderer.invoke('search:checkModel'),
  downloadModel: () => ipcRenderer.invoke('search:downloadModel'),
  onModelDownloadProgress: (cb: (data: { pct: number }) => void) => {
    const handler = (_e: any, d: { pct: number }) => cb(d);
    ipcRenderer.on('model:downloadProgress', handler);
    return () => {
      ipcRenderer.removeListener('model:downloadProgress', handler);
    };
  },
  onModelDownloadRequired: (cb: () => void) => {
    const handler = () => cb();
    ipcRenderer.on('model:downloadRequired', handler);
    return () => {
      ipcRenderer.removeListener('model:downloadRequired', handler);
    };
  },

  // MCP / Agent chat
  agentSend: (mode: string, message: string, context: any) => ipcRenderer.invoke('agent:send', { mode, message, context }),
  agentExecutePlan: (plan: any) => ipcRenderer.invoke('agent:executePlan', plan),
  executePlan: (steps: any[]) => ipcRenderer.invoke('agent:executePlan', steps),
  agentCancelCommand: () => ipcRenderer.invoke('agent:cancelCommand'),

  // Job queue events
  onJobQueued: (cb: (data: any) => void) => {
    const handler = (_e: any, d: any) => cb(d);
    ipcRenderer.on('job:queued', handler);
    return () => {
      ipcRenderer.removeListener('job:queued', handler);
    };
  },
  onJobStarted: (cb: (data: any) => void) => {
    const handler = (_e: any, d: any) => cb(d);
    ipcRenderer.on('job:started', handler);
    return () => {
      ipcRenderer.removeListener('job:started', handler);
    };
  },
  onJobCompleted: (cb: (data: any) => void) => {
    const handler = (_e: any, d: any) => cb(d);
    ipcRenderer.on('job:completed', handler);
    return () => {
      ipcRenderer.removeListener('job:completed', handler);
    };
  },
  onJobFailed: (cb: (data: any) => void) => {
    const handler = (_e: any, d: any) => cb(d);
    ipcRenderer.on('job:failed', handler);
    return () => {
      ipcRenderer.removeListener('job:failed', handler);
    };
  },
  onJobProgress: (cb: (data: { jobId: string; percent: number; stage: string }) => void) => {
    const handler = (_e: any, d: any) => cb(d);
    ipcRenderer.on('job:progress', handler);
    return () => {
      ipcRenderer.removeListener('job:progress', handler);
    };
  },
  awaitJob: (jobId: string) => {
    return new Promise((resolve, reject) => {
      const onCompleted = (_event: any, data: any) => {
        if (data.jobId === jobId) {
          cleanup();
          resolve(data.result);
        }
      };

      const onFailed = (_event: any, data: any) => {
        if (data.jobId === jobId) {
          cleanup();
          reject(new Error(data.error || 'Job failed'));
        }
      };

      const cleanup = () => {
        ipcRenderer.removeListener('job:completed', onCompleted);
        ipcRenderer.removeListener('job:failed', onFailed);
      };

      ipcRenderer.on('job:completed', onCompleted);
      ipcRenderer.on('job:failed', onFailed);
    });
  },

  
  // Timeline Synchronization
  setTimeline: (timeline: any) => ipcRenderer.invoke('timeline:set', { timeline }),
  addTrack: (type: 'video' | 'audio', name?: string) => ipcRenderer.invoke('timeline:addTrack', { type, name }),
  removeTrack: (trackId: string) => ipcRenderer.invoke('timeline:removeTrack', { trackId }),
  reorderTrack: (trackId: string, newIndex: number) => ipcRenderer.invoke('timeline:reorderTrack', { trackId, newIndex }),
  groupSelectedTracks: (trackIds: string[]) => ipcRenderer.invoke('timeline:groupSelectedTracks', { trackIds }),
  addClip: (trackId: string, clip: any) => ipcRenderer.invoke('timeline:addClip', { trackId, clip }),
  removeClip: (clipId: string) => ipcRenderer.invoke('timeline:removeClip', { clipId }),
  moveClip: (clipId: string, newStartFrame: number, newTrackId?: string) => ipcRenderer.invoke('timeline:moveClip', { clipId, newStartFrame, newTrackId }),
  trimClip: (clipId: string, edge: 'start' | 'end', newFrame: number) => ipcRenderer.invoke('timeline:trimClip', { clipId, edge, newFrame }),
  splitClip: (clipId: string, atFrame: number) => ipcRenderer.invoke('timeline:splitClip', { clipId, atFrame }),
  rippleDelete: (clipId: string) => ipcRenderer.invoke('timeline:rippleDelete', { clipId }),
  setClipProperty: (clipId: string, property: string, value: any) => ipcRenderer.invoke('timeline:setClipProperty', { clipId, property, value }),
  setTrackProperty: (trackId: string, property: string, value: any) => ipcRenderer.invoke('timeline:setTrackProperty', { trackId, property, value }),
  addTransition: (transition: any) => ipcRenderer.invoke('timeline:addTransition', { transition }),
  removeTransition: (transitionId: string) => ipcRenderer.invoke('timeline:removeTransition', { transitionId }),
  addKeyframe: (clipId: string, property: string, frame: number, value: any, interpolation?: string) => ipcRenderer.invoke('timeline:addKeyframe', { clipId, property, frame, value, interpolation }),
  removeKeyframe: (clipId: string, property: string, frameIndex: number) => ipcRenderer.invoke('timeline:removeKeyframe', { clipId, property, frameIndex }),
  addOverlay: (clipId: string, overlay: any) => ipcRenderer.invoke('timeline:addOverlay', { clipId, overlay }),
  removeOverlay: (clipId: string, overlayId: string) => ipcRenderer.invoke('timeline:removeOverlay', { clipId, overlayId }),
  onTimelineUpdated: (cb: (data: { timeline: any; transitions: any[] }) => void) => {
    const handler = (_e: any, d: any) => cb(d);
    ipcRenderer.on('timeline:updated', handler);
    return () => {
      ipcRenderer.removeListener('timeline:updated', handler);
    };
  },
  timelineSync: () => ipcRenderer.invoke('timeline:sync'),
  timelinePushUpdate: (timeline: any, transitions?: any[]) =>
    ipcRenderer.invoke('timeline:pushUpdate', { timeline, transitions }),
  timelineUndo: () => ipcRenderer.invoke('timeline:undo'),
  timelineRedo: () => ipcRenderer.invoke('timeline:redo'),
  timelinePushUndoSnapshot: () => ipcRenderer.invoke('timeline:pushUndoSnapshot'),

  // Captions
  captionsBurn: (params: { videoPath: string; outputPath?: string; segments: any[]; style: string }) =>
    ipcRenderer.invoke('captions:burn', params),
  captionsExportAss: (params: { segments: any[]; style: string; outputDir?: string }) =>
    ipcRenderer.invoke('captions:exportAss', params),
  captionsSaveAssDialog: (params: { segments: any[]; style: string }) =>
    ipcRenderer.invoke('captions:saveAssDialog', params),

  // Subtitles
  subtitlesImport: (params: { filePath: string }) =>
    ipcRenderer.invoke('subtitles:import', params),
  subtitlesSync: (params: { clipPath: string; language?: string }) =>
    ipcRenderer.invoke('subtitles:sync', params),
  subtitlesExport: (params: { segments: any[]; format: 'srt' | 'vtt' | 'ass'; style?: any }) =>
    ipcRenderer.invoke('subtitles:export', params),
  subtitlesResync: (params: { segment: any; videoPath: string }) =>
    ipcRenderer.invoke('subtitles:resync', params),
  subtitlesBake: (params: { videoPath: string; outputPath?: string; segments: any[]; style: any }) =>
    ipcRenderer.invoke('subtitles:bake', params),

  // Transitions
  transitionsPreview: (params: { clipAPath: string; clipBPath: string; transitionType: string; durationSec: number; easing?: string }) =>
    ipcRenderer.invoke('transitions:preview', params),

  // Cut Operations
  cutExtractSegment: (params: { inputPath: string; outputPath: string; startFrame: number; endFrame: number; fps: number }) =>
    ipcRenderer.invoke('cut:extractSegment', params),

  // Font Operations
  fontsSearch: (query: string) => ipcRenderer.invoke('fonts:search', query),
  fontsDownload: (params: { family: string; variant: string }) => ipcRenderer.invoke('fonts:download', params),
  fontsImportCustom: () => ipcRenderer.invoke('fonts:importCustom'),
  fontsListDownloaded: () => ipcRenderer.invoke('fonts:listDownloaded'),

  // System
  getQueueSize: () => ipcRenderer.invoke('queue:size'),
  showSaveDialog: (opts: any) => ipcRenderer.invoke('dialog:save', opts),
  showOpenDialog: (opts: any) => ipcRenderer.invoke('dialog:open', opts),

  // MCP Connection Status
  mcpGetConnectionStatus: () => ipcRenderer.invoke('mcp:getConnectionStatus'),
  mcpDisconnectAgent: () => ipcRenderer.invoke('mcp:disconnectAgent'),
  onMcpConnectionChange: (cb: (agent: any) => void) => {
    const handler = (_e: any, agent: any) => cb(agent);
    ipcRenderer.on('mcp:connection-change', handler);
    return () => ipcRenderer.removeListener('mcp:connection-change', handler);
  },
});
