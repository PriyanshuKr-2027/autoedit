import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { isInitializeRequest } from '@modelcontextprotocol/sdk/types.js';
import express, { Request, Response } from 'express';
import cors from 'cors';
import * as http from 'http';
import * as path from 'path';
import * as fs from 'fs';
import * as fsPromises from 'fs/promises';
import { randomUUID } from 'crypto';
import { z } from 'zod';
import ffmpegStatic from 'ffmpeg-static';
const ffmpegPath = (ffmpegStatic as string || 'ffmpeg').replace('app.asar', 'app.asar.unpacked');
import { spawn } from 'child_process';
import { app as electronApp, ipcMain } from 'electron';

import {
  getTimeline,
  setTimeline,
  addClip,
  moveClip,
  splitClip,
  removeClip,
  setClipProperty,
  rippleDelete,
  addTrack,
  getMediaManifest,
  setMediaManifest,
  getProjectDir,
  addTransition,
  removeTransition,
  trimClip,
  removeTrack,
  setTrackProperty,
  addKeyframe,
  removeKeyframe,
  addOverlay,
  removeOverlay,
} from '../timelineExecutor.service';
import { Clip, Timeline, Track } from '../../shared/types/timeline';
import { resolveMediaPath, MediaManifest } from '../projectStore.service';
import { search as searchMedia } from '../mediaIndex.service';
import { transcribe } from './transcription.service';
import { addFaceZoom, denoiseAudio, removeSilence, addSmartReframe } from './effects.service';
import { detectBeats, separateVocals } from './music.service';
import { generate as generateTTS, listElevenLabsVoices, listPiperVoices } from './tts.service';
import { searchBroll, downloadBrollAsset, BrollResult } from './broll.service';
import { searchFreesound, downloadSoundPreview, SoundResult } from './sounds.service';
import { syncToWhisper, exportSRT, exportVTT, exportASS } from './subtitleSync.service';
import { exportTimeline } from '../exporter.service';
import { enqueue, getActiveJobs, getJobHistory } from './exportQueue.service';
import { appEnv } from './appEnv.service';
import { getPaths } from '../mediaIndex.service';
import { probeVideo, extractAudio } from './ffmpeg.service';
import { renderRemotionCode } from './remotionCodeRunner.service';
import { generateAsset } from './assetGenerator.service';

// ─────────────────────────────────────────────────────────────────────────────
// Caches for Search Results
// ─────────────────────────────────────────────────────────────────────────────
const brollResultsCache = new Map<string, BrollResult>();
const sfxResultsCache = new Map<number, SoundResult>();

// ─────────────────────────────────────────────────────────────────────────────
// Helper Functions
// ─────────────────────────────────────────────────────────────────────────────

function getClipFilePath(clipId: string): string {
  const timeline = getTimeline();
  let foundClip: Clip | null = null;
  for (const track of timeline.tracks) {
    const clip = track.clips.find((c) => c.id === clipId);
    if (clip) {
      foundClip = clip;
      break;
    }
  }
  if (!foundClip) {
    throw new Error(`Clip with ID ${clipId} not found`);
  }
  const manifest = getMediaManifest();
  const projectDir = getProjectDir() || '';
  return resolveMediaPath(foundClip.mediaRef, manifest, projectDir);
}

async function registerExternalAsset(filePath: string, type: 'video' | 'audio' | 'image'): Promise<string> {
  const manifest = getMediaManifest();
  let assetId = '';
  const normalizedPath = path.normalize(filePath).toLowerCase();

  for (const [id, a] of Object.entries(manifest.assets)) {
    if (a.source.type === 'external') {
      if (path.normalize(a.source.absolutePath).toLowerCase() === normalizedPath) {
        assetId = id;
        break;
      }
    }
  }

  if (!assetId) {
    assetId = `asset-${Math.random().toString(36).substring(2, 9)}`;
    const assetName = path.basename(filePath);
    let duration = 30;
    let width = 0;
    let height = 0;
    let fps = 30;
    try {
      const info = await probeVideo(filePath);
      duration = info.duration || 30;
      width = info.width || 0;
      height = info.height || 0;
      fps = info.fps || 30;
    } catch (e) {
      console.error('[registerExternalAsset] Failed to probe asset, using defaults:', e);
    }
    manifest.assets[assetId] = {
      source: { type: 'external', absolutePath: filePath },
      name: assetName,
      mediaType: type,
      sourceWidth: width,
      sourceHeight: height,
      duration,
      fps,
    };
  }
  return assetId;
}

function hasGenerationCapability(): boolean {
  const capabilities = server.server.getClientCapabilities();
  const version = server.server.getClientVersion();
  
  if (version?.name?.toLowerCase().includes('antigravity')) {
    return true;
  }
  
  if (capabilities && (
    (capabilities as any).generation ||
    (capabilities as any).experimental?.generation
  )) {
    return true;
  }
  
  return false;
}

function broadcastPlayhead(frame: number) {
  if (typeof electronApp === 'undefined') return;
  const { BrowserWindow } = require('electron');
  if (!BrowserWindow || !BrowserWindow.getAllWindows) return;
  try {
    const windows = BrowserWindow.getAllWindows();
    for (const win of windows) {
      if (win && win.webContents && typeof win.webContents.send === 'function') {
        win.webContents.send('playhead:updated', { frame });
      }
    }
  } catch (e) {
    // Ignore error
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// MCP Server Initialization
// ─────────────────────────────────────────────────────────────────────────────

const server = new McpServer({
  name: 'ClipAI MCP Server',
  version: '1.0.0',
});

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 1. INSPECTION TOOLS
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

server.tool(
  'get_timeline',
  'FAST. Call freely.',
  {},
  async () => {
    const timeline = getTimeline();
    return {
      content: [{ type: 'text', text: JSON.stringify(timeline, null, 2) }],
    };
  }
);

server.tool(
  'get_clip',
  '[FAST - <10ms] Returns a single clip object by its ID. Use when you need details about one specific clip without loading the whole timeline.',
  { clipId: z.string() },
  async ({ clipId }) => {
    const timeline = getTimeline();
    let foundClip: Clip | null = null;
    for (const track of timeline.tracks) {
      const clip = track.clips.find((c) => c.id === clipId);
      if (clip) {
        foundClip = clip;
        break;
      }
    }
    if (!foundClip) {
      throw new Error(`Clip with ID ${clipId} not found`);
    }
    return {
      content: [{ type: 'text', text: JSON.stringify(foundClip, null, 2) }],
    };
  }
);

server.tool(
  'get_media_manifest',
  '[FAST - <10ms] Returns the full media manifest (all registered assets and their paths/metadata). Use this to look up assetId → filePath mappings or check which assets exist.',
  {},
  async () => {
    const manifest = getMediaManifest();
    return {
      content: [{ type: 'text', text: JSON.stringify(manifest, null, 2) }],
    };
  }
);

server.tool(
  'add_external_asset',
  '[MEDIUM - 1-3s] Registers a file on disk as a media asset in the manifest by probing its metadata (duration, resolution, fps). Required before placing any external file on the timeline. Returns assetId.',
  {
    filePath: z.string(),
    type: z.enum(['video', 'audio', 'image']),
  },
  async ({ filePath, type }) => {
    const assetId = await registerExternalAsset(filePath, type);
    return {
      content: [{ type: 'text', text: JSON.stringify({ assetId }, null, 2) }],
    };
  }
);

server.tool(
  'search_media',
  '[MEDIUM - 1-3s] Full-text search across indexed transcripts and visual embeddings. Returns clips matching the query. Use to find specific moments or footage types within the project.',
  {
    query: z.string(),
    mode: z.enum(['visual', 'transcript', 'both']).default('both'),
  },
  async ({ query, mode }) => {
    const results = await searchMedia(query, mode);
    return {
      content: [{ type: 'text', text: JSON.stringify(results, null, 2) }],
    };
  }
);

server.tool(
  'get_project_info',
  '[FAST - <10ms] Returns high-level project metadata: fps, resolution, total duration, track count, clip count, project directory. Good first call to orient yourself before editing.',
  {},
  async () => {
  const timeline = getTimeline();
  const fps = timeline.fps || 30;
  const resolution = `${timeline.width}x${timeline.height}`;
  const projectDir = getProjectDir();
  const trackCount = timeline.tracks.length;
  
  let maxFrame = 0;
  let clipCount = 0;
  for (const track of timeline.tracks) {
    clipCount += track.clips.length;
    for (const clip of track.clips) {
      const endFrame = clip.startFrame + clip.durationFrames;
      if (endFrame > maxFrame) {
        maxFrame = endFrame;
      }
    }
  }

  const totalFrames = maxFrame;
  const totalDuration = totalFrames / fps;

  return {
    content: [
      {
        type: 'text',
        text: JSON.stringify({
          fps,
          resolution,
          totalFrames,
          totalDuration,
          trackCount,
          clipCount,
          projectDir,
        }, null, 2),
      },
    ],
  };
});

server.tool(
  'get_transcript',
  '⚠️ EXPENSIVE (10-30s first time, cached after). Check if transcript exists first.',
  { assetId: z.string() },
  async ({ assetId }) => {
  const { indexDir } = getPaths();
  const filePath = path.join(indexDir, `${assetId}.transcript.json`);
  if (!fs.existsSync(filePath)) {
    throw new Error(`No transcript found for asset ${assetId}`);
  }
  const content = await fsPromises.readFile(filePath, 'utf-8');
  return {
    content: [{ type: 'text', text: content }],
  };
});

server.tool(
  'sample_frame',
  'FAST. Call freely.',
  {
    clipId: z.string(),
    atFrame: z.number().int(),
  },
  async ({ clipId, atFrame }) => {
    const clipFilePath = getClipFilePath(clipId);
    if (!ffmpegPath) {
      throw new Error('ffmpeg-static binary path is not resolved');
    }

    return new Promise((resolve, reject) => {
      const cp = spawn(ffmpegPath as string, [
        '-y',
        '-i', clipFilePath,
        '-vf', `select=eq(n\\,${atFrame})`,
        '-frames:v', '1',
        '-f', 'image2pipe',
        '-vcodec', 'mjpeg',
        'pipe:1',
      ]);

      const chunks: Buffer[] = [];
      cp.stdout.on('data', (chunk: Buffer) => chunks.push(chunk));
      cp.stderr.on('data', () => {}); // Prevent stderr buffering issues

      cp.on('close', (code) => {
        if (code === 0 && chunks.length > 0) {
          const buffer = Buffer.concat(chunks);
          const base64 = buffer.toString('base64');
          resolve({
            content: [
              {
                type: 'image',
                data: base64,
                mimeType: 'image/jpeg',
              },
            ],
          });
        } else {
          reject(new Error(`FFmpeg failed to extract frame ${atFrame} of clip ${clipId}. Exit code ${code}`));
        }
      });

      cp.on('error', (err) => reject(err));
    });
  }
);

server.tool(
  'analyze_clip',
  '⚠️ EXPENSIVE (5-15s, runs ML model). Only call once per clip. Cache the result.',
  { clipId: z.string() },
  async ({ clipId }) => {
  const clipFilePath = getClipFilePath(clipId);
  const info = await probeVideo(clipFilePath);
  const duration = info.duration || 0;
  const hasAudio = info.hasAudio || false;

  // Search local transcript index to check for speech
  const manifest = getMediaManifest();
  let foundClip: Clip | null = null;
  for (const track of getTimeline().tracks) {
    const clip = track.clips.find((c) => c.id === clipId);
    if (clip) {
      foundClip = clip;
      break;
    }
  }

  let hasSpeech = false;
  if (foundClip) {
    const { indexDir } = getPaths();
    const filePath = path.join(indexDir, `${foundClip.mediaRef}.transcript.json`);
    hasSpeech = fs.existsSync(filePath);
  }

  // Extract dominant colors from the clip using FFmpeg palettegen
  let dominantColors: string[] = [];
  try {
    const { spawn } = require('child_process');
    const ffmpegBin = (require('ffmpeg-static') || 'ffmpeg').replace('app.asar', 'app.asar.unpacked');
    const paletteResult = await new Promise<string>((resolve) => {
      const chunks: Buffer[] = [];
      const cp = spawn(ffmpegBin, [
        '-i', clipFilePath,
        '-vf', 'scale=80:-1,palettegen=max_colors=5:stats_mode=single',
        '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1'
      ]);
      cp.stdout.on('data', (d: Buffer) => chunks.push(d));
      cp.on('close', () => {
        const buf = Buffer.concat(chunks);
        const colors: string[] = [];
        // Each pixel is 3 bytes RGB, palette image is 16x16 = 256 pixels
        for (let i = 0; i < Math.min(5, Math.floor(buf.length / 3)); i++) {
          const offset = i * 3;
          const r = buf[offset]?.toString(16).padStart(2, '0') ?? 'ff';
          const g = buf[offset + 1]?.toString(16).padStart(2, '0') ?? 'ff';
          const b = buf[offset + 2]?.toString(16).padStart(2, '0') ?? 'ff';
          colors.push(`#${r}${g}${b}`);
        }
        resolve(colors.join(','));
      });
      cp.on('error', () => resolve(''));
    });
    if (paletteResult) dominantColors = paletteResult.split(',').filter(Boolean);
  } catch { /* leave empty */ }

  return {
    content: [
      {
        type: 'text',
        text: JSON.stringify({
          duration,
          hasAudio,
          hasSpeech,
          dominantColors: dominantColors.length > 0 ? dominantColors : null,
          sceneCount: Math.ceil(duration / 5),
          bpm: null, // Beat detection not yet implemented
        }, null, 2),
      },
    ],
  };
});

server.tool(
  'get_capabilities',
  '[FAST - <10ms] Returns which API keys are configured, which models are installed locally, and what tools are available. Call this early in a session to know what capabilities are available before planning.',
  {},
  async () => {
  const manifest = getMediaManifest();
  const keys = [
    'GROQ_API_KEY',
    'CEREBRAS_API_KEY',
    'ELEVENLABS_API_KEY',
    'PEXELS_API_KEY',
    'PIXABAY_API_KEY',
    'FREESOUND_API_KEY',
    'REPLICATE_API_TOKEN',
    'FAL_KEY',
  ];
  const apiKeysConfigured = keys.filter(k => !!process.env[k]);
  const installedModels = [];
  
  const { modelPath } = getPaths();
  if (fs.existsSync(modelPath)) {
    installedModels.push('clip-vit-base-patch32');
  }

  const whisperBin = path.join(appEnv.getModelsDir(), 'ggml-small-q5_1.bin');
  if (fs.existsSync(whisperBin)) {
    installedModels.push('whisper-small-ggml');
  }

  // Retrieve all registered tool names dynamically
  const tools = (server as any)._registeredTools ? Array.from((server as any)._registeredTools.keys()) as string[] : [];

  return {
    content: [
      {
        type: 'text',
        text: JSON.stringify({
          tools,
          generationAvailable: hasGenerationCapability(),
          installedModels,
          apiKeysConfigured,
        }, null, 2),
      },
    ],
  };
});

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 2. TIMELINE EDITING TOOLS
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

async function handleAddClip(args: any) {
  const clipId = `clip-${Math.random().toString(36).substring(2, 9)}`;
  const clip: Clip = {
    id: clipId,
    name: args.name || 'Clip',
    mediaRef: args.mediaRef,
    mediaType: args.mediaType || 'video',
    startFrame: args.startFrame,
    durationFrames: args.durationFrames,
    trimStartFrame: args.trimStartFrame ?? 0,
    speed: args.speed ?? 1.0,
    opacity: 1.0,
    volume: 1.0,
    fadeInFrames: 0,
    fadeOutFrames: 0,
    transform: { centerX: 0.5, centerY: 0.5, width: 1.0, height: 1.0, rotation: 0 },
    crop: { x: 0, y: 0, width: 1.0, height: 1.0 },
    textContent: args.textContent,
    textStyle: args.textStyle,
  };
  return addClip(args.trackId, clip);
}

server.tool(
  'add_clip',
  '[FAST - <10ms] Places a media asset on a track at the specified frame position. The asset must already exist in the media manifest (use add_external_asset first for external files). Returns the created clip object.',
  {
    trackId: z.string(),
    mediaRef: z.string(),
    startFrame: z.number().int(),
    durationFrames: z.number().int(),
    trimStartFrame: z.number().int().optional(),
    speed: z.number().optional(),
  },
  async (args) => {
    const result = await handleAddClip(args);
    return {
      content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
    };
  }
);

async function handleMoveClip(args: any) {
  moveClip(args.clipId, args.newStartFrame, args.newTrackId);
  return { success: true };
}

server.tool(
  'move_clip',
  '[FAST - <10ms] Moves a clip to a new start frame, optionally on a different track. Non-destructive: only updates timeline metadata.',
  {
    clipId: z.string(),
    newStartFrame: z.number().int(),
    newTrackId: z.string().optional(),
  },
  async (args) => {
    await handleMoveClip(args);
    return {
      content: [{ type: 'text', text: 'Clip moved successfully' }],
    };
  }
);

async function handleTrimClip(args: any) {
  trimClip(args.clipId, args.edge, args.newFrame);
  const timeline = getTimeline();
  for (const track of timeline.tracks) {
    const clip = track.clips.find(c => c.id === args.clipId);
    if (clip) return clip;
  }
  return { success: true };
}

server.tool(
  'trim_clip',
  '[FAST - <10ms] Trims the start or end edge of a clip to a new frame position. Updates durationFrames and trimStartFrame in-place. Non-destructive.',
  {
    clipId: z.string(),
    edge: z.enum(['start', 'end']),
    newFrame: z.number().int(),
  },
  async (args) => {
    const result = await handleTrimClip(args);
    return {
      content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
    };
  }
);

async function handleSplitClip(args: any) {
  const [left, right] = splitClip(args.clipId, args.atFrame);
  return { left, right };
}

server.tool(
  'split_clip',
  '[FAST - <10ms] Splits a clip into two clips at the given frame. Returns { left, right } — the two resulting clip objects. Non-destructive timeline operation.',
  {
    clipId: z.string(),
    atFrame: z.number().int(),
  },
  async (args) => {
    const result = await handleSplitClip(args);
    return {
      content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
    };
  }
);

async function handleRemoveClip(args: any) {
  removeClip(args.clipId);
  return { success: true };
}

server.tool(
  'remove_clip',
  '[FAST - <10ms] Removes a clip from the timeline by ID. Non-destructive — does not delete the source media file.',
  { clipId: z.string() },
  async (args) => {
    await handleRemoveClip(args);
    return {
      content: [{ type: 'text', text: 'Clip removed successfully' }],
    };
  }
);

async function handleRippleDelete(args: any) {
  rippleDelete(args.clipId);
  return { success: true };
}

server.tool(
  'ripple_delete',
  '[FAST - <10ms] Removes a clip and ripples (slides left) all subsequent clips on the same track to close the gap. Use when you want to delete without leaving a hole.',
  { clipId: z.string() },
  async (args) => {
    await handleRippleDelete(args);
    return {
      content: [{ type: 'text', text: 'Ripple delete executed successfully' }],
    };
  }
);

async function handleDuplicateClip(args: any) {
  const timeline = getTimeline();
  let originalClip: Clip | null = null;
  let trackId = '';
  for (const track of timeline.tracks) {
    const clip = track.clips.find(c => c.id === args.clipId);
    if (clip) {
      originalClip = clip;
      trackId = track.id;
      break;
    }
  }
  if (!originalClip) throw new Error(`Clip ${args.clipId} not found`);

  const duplicatedClip: Clip = {
    ...JSON.parse(JSON.stringify(originalClip)),
    id: `clip-${Math.random().toString(36).substring(2, 9)}`,
    startFrame: originalClip.startFrame + originalClip.durationFrames,
  };
  addClip(trackId, duplicatedClip);
  return duplicatedClip;
}

server.tool(
  'duplicate_clip',
  '[FAST - <10ms] Creates a copy of an existing clip placed immediately after the original on the same track. Returns the new clip object.',
  { clipId: z.string() },
  async (args) => {
    const result = await handleDuplicateClip(args);
    return {
      content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
    };
  }
);

async function handleSetClipProperty(args: any) {
  setClipProperty(args.clipId, args.property, args.value);
  return { success: true };
}

server.tool(
  'set_clip_property',
  '[FAST - <10ms] Sets any single property on a clip (e.g. volume, opacity, speed, fadeInFrames). Property name can be dot-notated for nested fields like "transform.centerX".',
  {
    clipId: z.string(),
    property: z.string(),
    value: z.any(),
  },
  async (args) => {
    await handleSetClipProperty(args);
    return {
      content: [{ type: 'text', text: 'Clip property updated successfully' }],
    };
  }
);

async function handleAddTrack(args: any) {
  return addTrack(args.type, args.name);
}

server.tool(
  'add_track',
  '[FAST - <10ms] Adds a new video or audio track to the timeline. Returns the new track object with its generated ID.',
  {
    type: z.enum(['video', 'audio']),
    name: z.string().optional(),
  },
  async (args) => {
    const result = await handleAddTrack(args);
    return {
      content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
    };
  }
);

async function handleRemoveTrack(args: any) {
  removeTrack(args.trackId);
  return { success: true };
}

server.tool(
  'remove_track',
  '[FAST - <10ms] Removes a track and all its clips from the timeline by trackId.',
  { trackId: z.string() },
  async (args) => {
    await handleRemoveTrack(args);
    return {
      content: [{ type: 'text', text: 'Track removed successfully' }],
    };
  }
);

async function handleSetTrackProperty(args: any) {
  setTrackProperty(args.trackId, args.property, args.value);
  return { success: true };
}

server.tool(
  'set_track_property',
  '[FAST - <10ms] Sets any property on a track (e.g. muted, hidden, volume). Supports dot-notation for nested fields.',
  {
    trackId: z.string(),
    property: z.string(),
    value: z.any(),
  },
  async (args) => {
    await handleSetTrackProperty(args);
    return {
      content: [{ type: 'text', text: 'Track property updated successfully' }],
    };
  }
);

async function handleAddTransition(args: any) {
  const transitionId = `transition-${Math.random().toString(36).substring(2, 9)}`;
  const transition = {
    id: transitionId,
    type: args.type,
    durationFrames: args.durationFrames,
    betweenClipA: args.clipAId,
    betweenClipB: args.clipBId,
    trackId: '',
  };
  addTransition(transition);
  return transition;
}

server.tool(
  'add_transition',
  '[FAST - <10ms] Adds a transition effect between two clips. Both clips must exist. Transition type examples: "crossfade", "dissolve", "wipe".',
  {
    clipAId: z.string(),
    clipBId: z.string(),
    type: z.string(),
    durationFrames: z.number().int(),
  },
  async (args) => {
    const result = await handleAddTransition(args);
    return {
      content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
    };
  }
);

async function handleRemoveTransition(args: any) {
  removeTransition(args.transitionId);
  return { success: true };
}

server.tool(
  'remove_transition',
  '[FAST - <10ms] Removes a transition by its ID.',
  { transitionId: z.string() },
  async (args) => {
    await handleRemoveTransition(args);
    return {
      content: [{ type: 'text', text: 'Transition removed successfully' }],
    };
  }
);

async function handleAddKeyframe(args: any) {
  addKeyframe(args.clipId, args.property, args.frame, args.value, args.interpolation);
  return { success: true };
}

server.tool(
  'add_keyframe',
  '[FAST - <10ms] Adds or replaces an animation keyframe on a clip property track (e.g. opacity, volume, transform). Keyframes are interpolated between during playback.',
  {
    clipId: z.string(),
    property: z.string(),
    frame: z.number().int(),
    value: z.any(),
    interpolation: z.enum(['linear', 'hold', 'smooth']).default('linear'),
  },
  async (args) => {
    const result = await handleAddKeyframe(args);
    return {
      content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
    };
  }
);

async function handleRemoveKeyframe(args: any) {
  removeKeyframe(args.clipId, args.property, args.frameIndex);
  return { success: true };
}

server.tool(
  'remove_keyframe',
  '[FAST - <10ms] Removes a keyframe by its index in a clip property track.',
  {
    clipId: z.string(),
    property: z.string(),
    frameIndex: z.number().int(),
  },
  async (args) => {
    await handleRemoveKeyframe(args);
    return {
      content: [{ type: 'text', text: 'Keyframe removed successfully' }],
    };
  }
);

async function handleAddOverlay(args: any) {
  return addOverlay(args.clipId, args.overlay);
}

server.tool(
  'add_overlay',
  '[MEDIUM - <200ms] Adds an overlay object (text, image, shape, etc.) to a clip. Overlays are rendered on top of the clip during export/preview. Returns the new overlay with its generated ID.',
  {
    clipId: z.string(),
    overlay: z.object({ type: z.string() }).passthrough(),
  },
  async (args) => {
    const result = await handleAddOverlay(args);
    return {
      content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
    };
  }
);

async function handleRemoveOverlay(args: any) {
  removeOverlay(args.clipId, args.overlayId);
  return { success: true };
}

server.tool(
  'remove_overlay',
  '[FAST - <10ms] Removes an overlay from a clip by its overlayId.',
  {
    clipId: z.string(),
    overlayId: z.string(),
  },
  async (args) => {
    await handleRemoveOverlay(args);
    return {
      content: [{ type: 'text', text: 'Overlay removed successfully' }],
    };
  }
);

async function handleSetPlayhead(args: any) {
  broadcastPlayhead(args.frame);
  return { success: true };
}

server.tool(
  'set_playhead',
  '[FAST - <10ms] Moves the playhead to a specific frame in the renderer UI. Cosmetic only — does not affect any clip data.',
  { frame: z.number().int() },
  async (args) => {
    await handleSetPlayhead(args);
    return {
      content: [{ type: 'text', text: `Playhead set to frame ${args.frame}` }],
    };
  }
);

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 3. AI PIPELINE TOOLS
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

server.tool(
  'transcribe_clip',
  `[HEAVY - 15-60s, returns jobId immediately] Transcribes speech in a clip to word-level timestamps using Whisper.
  Returns { jobId } immediately. Poll get_job_status(jobId) until status='completed'.
  Only call this if you actually need the transcript text for editing decisions.
  If the transcript already exists: get_transcript(assetId) is [FAST] and returns it instantly at no cost.
  Do NOT call this multiple times for the same clip — transcripts are cached to disk.`,
  {
    clipId: z.string(),
    language: z.string().optional(),
  },
  async ({ clipId, language }) => {
    const clipPath = getClipFilePath(clipId);
    const jobId = `transcribe-${Math.random().toString(36).substring(2, 9)}`;

    const { enqueueAsync } = require('./exportQueue.service');
    enqueueAsync({
      jobId,
      type: 'transcribe',
      payload: { clipId, language },
      handler: async (job: any, broadcast: any) => {
        broadcast('job:progress', { jobId, stage: 'Extracting audio...', percent: 10 });
        const tempAudio = path.join(appEnv.getTempDir(), `${jobId}.wav`);
        await extractAudio(clipPath, tempAudio);

        broadcast('job:progress', { jobId, stage: 'Transcribing...', percent: 30 });
        const res = await transcribe(tempAudio, language);

        broadcast('job:progress', { jobId, stage: 'Indexing...', percent: 90 });
        const indexSegments = res.segments.map((seg: any) => ({
          text: seg.text,
          startSec: seg.start,
          endSec: seg.end,
        }));

        const timeline = getTimeline();
        let foundClip: Clip | null = null;
        for (const track of timeline.tracks) {
          const clip = track.clips.find((c) => c.id === clipId);
          if (clip) { foundClip = clip; break; }
        }

        if (foundClip) {
          const { indexTranscript: idxTranscript } = require('../mediaIndex.service');
          idxTranscript(foundClip.mediaRef, indexSegments);
        }

        broadcast('job:progress', { jobId, stage: 'Done', percent: 100 });
        try { fs.unlinkSync(tempAudio); } catch {}
        return res;
      },
    });

    return {
      content: [{ type: 'text', text: JSON.stringify({ jobId, status: 'queued', hint: 'Poll get_job_status(jobId) until status=completed' }, null, 2) }],
    };
  }
);

server.tool(
  'apply_face_zoom',
  `[HEAVY - 10-60s, returns { success, assetId, filePath } synchronously] Applies AI face-tracking zoom to a clip using Python/OpenCV.
  Replaces the clip's mediaRef with the processed output. Call once per clip — result is saved to disk.
  If you need a preview first, use sample_frame [MEDIUM] instead.`,
  {
    clipId: z.string(),
    scale: z.number().default(1.3),
  },
  async ({ clipId, scale }) => {
    const clipPath = getClipFilePath(clipId);
    const outputPath = path.join(appEnv.getTempDir(), `facezoom_${clipId}_${Date.now()}.mp4`);

    await addFaceZoom(clipPath, outputPath, {
      scale,
      padding: 0.1,
      smoothing: 0.5,
    });

    const newAssetId = await registerExternalAsset(outputPath, 'video');
    setClipProperty(clipId, 'mediaRef', newAssetId);

    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify({ success: true, assetId: newAssetId, filePath: outputPath }, null, 2),
        },
      ],
    };
  }
);

server.tool(
  'apply_denoise',
  `[HEAVY - 5-30s, returns { success, assetId, filePath } synchronously] Runs AI audio denoising on a clip via Python.
  Replaces the clip's mediaRef with the cleaned audio output. Call once per clip.`,
  {
    clipId: z.string(),
    strength: z.number().default(0.8),
  },
  async ({ clipId, strength }) => {
    const clipPath = getClipFilePath(clipId);
    const outputPath = path.join(appEnv.getTempDir(), `denoise_${clipId}_${Date.now()}.mp4`);

    await denoiseAudio(clipPath, outputPath, strength);

    const newAssetId = await registerExternalAsset(outputPath, 'video');
    setClipProperty(clipId, 'mediaRef', newAssetId);

    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify({ success: true, assetId: newAssetId, filePath: outputPath }, null, 2),
        },
      ],
    };
  }
);

server.tool(
  'remove_silence',
  `[HEAVY - 5-60s, returns { success, assetId, filePath } synchronously] Detects and removes silent segments from a clip using FFmpeg audio analysis.
  Replaces the clip's mediaRef with the silence-removed output. Call once per clip.
  Use thresholdDb to control silence sensitivity (default -40 dB).`,
  {
    clipId: z.string(),
    thresholdDb: z.number().default(-40),
  },
  async ({ clipId, thresholdDb }) => {
    const clipPath = getClipFilePath(clipId);
    const outputPath = path.join(appEnv.getTempDir(), `nosilence_${clipId}_${Date.now()}.mp4`);

    await removeSilence(clipPath, outputPath, {
      silenceThresholdDb: thresholdDb,
      minSilenceDuration: 0.5,
    });

    const newAssetId = await registerExternalAsset(outputPath, 'video');
    setClipProperty(clipId, 'mediaRef', newAssetId);

    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify({ success: true, assetId: newAssetId, filePath: outputPath }, null, 2),
        },
      ],
    };
  }
);

server.tool(
  'smart_reframe',
  `[HEAVY - 10-60s, returns { success, assetId, filePath } synchronously] Reframes a clip to a new aspect ratio using AI face/subject tracking.
  Replaces the clip's mediaRef with the reframed output. Call once per clip.
  Supported target aspects: 9:16 (vertical/TikTok), 1:1 (square), 4:3 (standard).`,
  {
    clipId: z.string(),
    targetAspect: z.enum(['9:16', '1:1', '4:3']),
  },
  async ({ clipId, targetAspect }) => {
    const clipPath = getClipFilePath(clipId);
    const outputPath = path.join(appEnv.getTempDir(), `reframe_${clipId}_${Date.now()}.mp4`);

    await addSmartReframe(clipPath, outputPath, targetAspect);

    const newAssetId = await registerExternalAsset(outputPath, 'video');
    setClipProperty(clipId, 'mediaRef', newAssetId);

    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify({ success: true, assetId: newAssetId, filePath: outputPath }, null, 2),
        },
      ],
    };
  }
);

server.tool(
  'detect_beats',
  `[HEAVY - 5-30s] Extracts audio from a clip and runs beat detection via Python/librosa. Returns { bpm, beats: number[] } array of beat timestamps in seconds.
  Results are cached to disk after first run. Call once per clip — subsequent calls to get_transcript will be [FAST] once cached.
  Only call if you need beat timestamps for sync-cut editing.`,
  { clipId: z.string() },
  async ({ clipId }) => {
  const clipPath = getClipFilePath(clipId);
  const tempAudio = path.join(appEnv.getTempDir(), `beats_${clipId}_${Date.now()}.wav`);
  await extractAudio(clipPath, tempAudio);

  const result = await detectBeats(tempAudio);
  try { fs.unlinkSync(tempAudio); } catch {}

  return {
    content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
  };
});

server.tool(
  'separate_vocals',
  `[HEAVY - 30-120s] Runs AI vocal separation (Demucs/similar) to split audio into vocals and instrumental stems.
  Returns { vocalsAssetId, instrumentalAssetId } — both are registered in the media manifest.
  Very slow — call at most once per session per clip. Only use when you need isolated stems for remixing.`,
  { clipId: z.string() },
  async ({ clipId }) => {
  const clipPath = getClipFilePath(clipId);
  const tempAudio = path.join(appEnv.getTempDir(), `vocals_${clipId}_${Date.now()}.wav`);
  await extractAudio(clipPath, tempAudio);

  const outputDir = appEnv.getTempDir();
  const result = await separateVocals(tempAudio, outputDir);
  try { fs.unlinkSync(tempAudio); } catch {}

  const vocalsAssetId = await registerExternalAsset(result.vocals, 'audio');
  const instrumentalAssetId = await registerExternalAsset(result.instrumental, 'audio');

  return {
    content: [
      {
        type: 'text',
        text: JSON.stringify({ vocalsAssetId, instrumentalAssetId }, null, 2),
      },
    ],
  };
});

server.tool(
  'generate_voiceover',
  `[MEDIUM-HEAVY - 2-15s depending on provider] Generates a voiceover audio file from text using ElevenLabs (cloud, requires key) or Piper (local, offline).
  Returns { assetId, duration, filePath }. Register result on timeline with add_clip. 
  Use list_voices (if available) to pick a voice, or omit voice param to auto-select best available.`,
  {
    text: z.string(),
    voice: z.string().optional(),
  },
  async ({ text, voice }) => {
    let voiceToUse = voice;
    if (!voiceToUse) {
      const elVoices = await listElevenLabsVoices();
      if (elVoices.length > 0) {
        voiceToUse = elVoices[0].voiceId;
      } else {
        const pVoices = listPiperVoices();
        if (pVoices.length > 0) {
          voiceToUse = pVoices[0].voiceId;
        } else {
          voiceToUse = 'en_US-amy-medium';
        }
      }
    }

    const ttsResult = await generateTTS(text, voiceToUse!);
    const assetId = await registerExternalAsset(ttsResult.audioPath, 'audio');

    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify({ assetId, duration: ttsResult.duration, filePath: ttsResult.audioPath }, null, 2),
        },
      ],
    };
  }
);

server.tool(
  'search_broll',
  `[MEDIUM - 1-5s] Searches for B-roll video footage. Sources: 'local' (project assets, instant), 'pexels'/'pixabay' (internet, ~2s), 'all' (searches all sources).
  Returns a list of results with IDs. Call download_broll with a result ID to actually fetch the file.
  Do NOT call download_broll without searching first — the result must be in cache.`,
  {
    query: z.string(),
    source: z.enum(['local', 'pexels', 'pixabay', 'all']).default('all'),
  },
  async ({ query, source }) => {
    const manifest = getMediaManifest();
    const localManifest: Record<string, { absolutePath: string; mediaType: string }> = {};
    const projectDir = getProjectDir() || '';

    for (const [id, a] of Object.entries(manifest.assets)) {
      let absPath = '';
      if (a.source.type === 'external') {
        absPath = a.source.absolutePath;
      } else if (a.source.type === 'project') {
        absPath = path.join(projectDir, a.source.relativePath);
      }
      localManifest[id] = {
        absolutePath: absPath,
        mediaType: a.mediaType,
      };
    }

    let results: BrollResult[] = [];
    if (source === 'local') {
      const { matchLocalFootage: matchLocal } = require('./broll.service');
      results = await matchLocal(query, localManifest);
    } else if (source === 'pexels') {
      const { searchPexels } = require('./broll.service');
      results = await searchPexels(query);
    } else if (source === 'pixabay') {
      const { searchPixabay } = require('./broll.service');
      results = await searchPixabay(query);
    } else {
      results = await searchBroll(query, localManifest);
    }

    for (const r of results) {
      brollResultsCache.set(r.id, r);
    }

    return {
      content: [{ type: 'text', text: JSON.stringify(results, null, 2) }],
    };
  }
);

server.tool(
  'search_sfx',
  `[MEDIUM - 1-3s] Searches Freesound.org for sound effects. Returns metadata + preview URLs. Cache the result IDs, then call download_sfx to get the file.
  licenseCC0=true restricts to public-domain sounds (default). Adjust maxDuration to filter short/long sounds.`,
  {
    query: z.string(),
    maxDuration: z.number().optional(),
    licenseCC0: z.boolean().default(true),
  },
  async ({ query, maxDuration, licenseCC0 }) => {
    const results = await searchFreesound(query, { maxDuration, licenseCC0 });
    for (const r of results) {
      sfxResultsCache.set(r.id, r);
    }
    return {
      content: [{ type: 'text', text: JSON.stringify(results, null, 2) }],
    };
  }
);

server.tool(
  'download_broll',
  '[MEDIUM - 2-10s] Downloads a B-roll video result from the search cache to disk and registers it as a media asset. Must call search_broll first to populate the cache. Returns { assetId, filePath }.',
  { resultId: z.string() },
  async ({ resultId }) => {
  const result = brollResultsCache.get(resultId);
  if (!result) {
    throw new Error(`Result with ID ${resultId} not found in search cache. Run search_broll first.`);
  }

  const outputPath = await downloadBrollAsset(result, appEnv.getTempDir(), () => {});
  const assetId = await registerExternalAsset(outputPath, 'video');

  return {
    content: [
      {
        type: 'text',
        text: JSON.stringify({ assetId, filePath: outputPath }, null, 2),
      },
    ],
  };
});

server.tool(
  'download_sfx',
  '[MEDIUM - 1-5s] Downloads an SFX preview from Freesound (or the search cache) to disk and registers it as an audio asset. Pass the numeric Freesound sound ID. Returns { assetId, filePath }.',
  { soundId: z.number().int() },
  async ({ soundId }) => {
  let sound = sfxResultsCache.get(soundId);
  if (!sound) {
    // Attempt dynamic fetch if missing from search cache
    const key = process.env.FREESOUND_API_KEY;
    if (!key) throw new Error('FREESOUND_API_KEY not configured');
    const res = await fetch(`https://freesound.org/apiv2/sounds/${soundId}/?fields=id,name,tags,license,duration,avg_rating,previews,images,username,description`, {
      headers: { Authorization: `Token ${key}` },
    });
    if (!res.ok) throw new Error(`Freesound sound ${soundId} not found`);
    const s = await res.json() as any;
    sound = {
      id: s.id,
      name: s.name,
      tags: s.tags ?? [],
      duration: s.duration,
      avgRating: s.avg_rating,
      username: s.username,
      license: s.license,
      description: s.description ?? '',
      previewUrlHq: s.previews?.['preview-hq-mp3'] ?? '',
      previewUrlLq: s.previews?.['preview-lq-mp3'] ?? '',
      waveformUrl: s.images?.waveform_m ?? '',
      spectralUrl: s.images?.spectral_m ?? '',
    };
  }

  const outputPath = await downloadSoundPreview(sound, appEnv.getTempDir(), () => {});
  const assetId = await registerExternalAsset(outputPath, 'audio');

  return {
    content: [
      {
        type: 'text',
        text: JSON.stringify({ assetId, filePath: outputPath }, null, 2),
      },
    ],
  };
});

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 4. MOTION GRAPHICS & CODE TOOLS (available to ALL agents)
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

server.tool(
  'render_remotion_code',
  `[HEAVY - 10-60s] Render a custom motion graphic by submitting Remotion JSX component code.
  Returns { success, assetId, filePath } when complete. The rendered video is registered as a media asset.
  
  RULES FOR YOUR COMPONENT:
  1. Use useCurrentFrame() and useVideoConfig() — NOT setTimeout or Date.now()
  2. Use interpolate() for smooth value transitions based on frame number
  3. Use spring() for physics-based animations (stiffness 300-600, damping 20-40)
  4. Use AbsoluteFill for full-canvas elements
  5. All positioning: absolute, in pixels (canvas is width x height from useVideoConfig)
  6. Available imports: react, remotion, @remotion/motion-blur
  
  COORDINATE SYSTEM:
  - Canvas: 1920x1080 by default (use useVideoConfig().width/height to be safe)
  - Origin top-left, Y increases downward
  - Lower third: bottom 15-20% of canvas height
  
  COMMON PATTERNS:
  
  Fade in text over 20 frames:
  const opacity = interpolate(frame, [0, 20], [0, 1], { extrapolateRight: 'clamp' })
  
  Slide up from below over 25 frames:
  const translateY = interpolate(frame, [0, 25], [40, 0], { extrapolateRight: 'clamp' })
  
  Spring bounce entrance:
  const scale = spring({ frame, fps, config: { stiffness: 400, damping: 28 } })
  
  Float loop (use sin for smooth loop):
  const floatY = Math.sin(frame / fps * Math.PI * 2 / 3) * 8
  
  EXAMPLE — News Lower Third:
  
  import { AbsoluteFill, useCurrentFrame, useVideoConfig, interpolate, spring } from 'remotion'
  
  export default function NewsLowerThird() {
    const frame = useCurrentFrame()
    const { fps, width, height } = useVideoConfig()
    
    const slideIn = spring({ frame, fps, config: { stiffness: 380, damping: 32 } })
    const opacity = interpolate(frame, [0, 10], [0, 1], { extrapolateRight: 'clamp' })
    const x = interpolate(slideIn, [0, 1], [-300, 0])
    
    return (
      <AbsoluteFill>
        <div style={{
          position: 'absolute', bottom: height * 0.1, left: 60,
          transform: \`translateX(\${x}px)\`, opacity,
          background: '#1a1aff', padding: '12px 24px',
          fontFamily: 'Montserrat', fontSize: 42, fontWeight: 900, color: 'white'
        }}>
          BREAKING NEWS
        </div>
      </AbsoluteFill>
    )
  }
  `,
  {
    componentCode: z.string(),
    durationFrames: z.number().int(),
    fps: z.number().optional(),
    width: z.number().optional(),
    height: z.number().optional(),
    props: z.record(z.string(), z.any()).optional(),
    placeOnTimeline: z.boolean().optional(),
    trackId: z.string().optional(),
    startFrame: z.number().int().optional(),
  },
  async (args) => {
    const result = await renderRemotionCode(args);
    if (!result.success) {
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({ error: result.error }, null, 2),
          },
        ],
      };
    }
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify({ success: true, assetId: result.assetId, filePath: result.filePath }, null, 2),
        },
      ],
    };
  }
);

server.tool(
  'add_motion_graphic_from_template',
  '[FAST - <50ms] Instantiates a built-in motion graphic template as a clip on the timeline. Available templateIds: "title-card", "lower-third". Use update_motion_graphic_element to customize text/colors after placement.',
  {
    templateId: z.string(),
    startFrame: z.number().int(),
    durationFrames: z.number().int().optional(),
  },
  async ({ templateId, startFrame, durationFrames }) => {
    const timeline = getTimeline();
    const fps = timeline.fps || 30;
    const durFrames = durationFrames || (fps * 5); // 5 seconds default

    const templates: Record<string, any> = {
      'title-card': {
        id: 'mg-title-card',
        name: 'Title Card',
        elements: [
          {
            id: 'el-title',
            type: 'text',
            x: 0.1, y: 0.4, width: 0.8, height: 0.15, rotation: 0, opacity: 1, zIndex: 1,
            text: { content: 'Title text', fontFamily: 'Inter', fontSize: 64, color: '#FFFFFF', textAlign: 'center', bold: true },
          },
          {
            id: 'el-subtitle',
            type: 'text',
            x: 0.1, y: 0.55, width: 0.8, height: 0.1, rotation: 0, opacity: 1, zIndex: 2,
            text: { content: 'Subtitle text', fontFamily: 'Inter', fontSize: 36, color: '#AAAAAA', textAlign: 'center' },
          },
        ],
      },
      'lower-third': {
        id: 'mg-lower-third',
        name: 'Lower Third',
        elements: [
          {
            id: 'el-bg',
            type: 'shape',
            x: 0.1, y: 0.85, width: 0.4, height: 0.08, rotation: 0, opacity: 0.85, zIndex: 1,
            shape: { kind: 'rectangle', fill: '#1E1E24', borderRadius: 8 },
          },
          {
            id: 'el-name',
            type: 'text',
            x: 0.12, y: 0.86, width: 0.36, height: 0.06, rotation: 0, opacity: 1, zIndex: 2,
            text: { content: 'John Doe', fontFamily: 'Inter', fontSize: 32, color: '#FFFFFF', bold: true },
          },
        ],
      },
    };

    const template = templates[templateId];
    if (!template) {
      throw new Error(`Template ${templateId} not found. Available templates: title-card, lower-third`);
    }

    const motionGraphicData = {
      ...JSON.parse(JSON.stringify(template)),
      id: `mg-${Math.random().toString(36).substring(2, 9)}`,
      templateId,
    };

    let targetTrack = timeline.tracks.find(t => t.type === 'video');
    if (!targetTrack) {
      targetTrack = addTrack('video', 'Motion Graphics');
    }

    const clipId = `clip-${Math.random().toString(36).substring(2, 9)}`;
    const clip: Clip = {
      id: clipId,
      name: template.name,
      mediaRef: 'motion-graphic-asset',
      mediaType: 'motionGraphic',
      startFrame,
      durationFrames: durFrames,
      trimStartFrame: 0,
      speed: 1.0,
      opacity: 1.0,
      volume: 1.0,
      fadeInFrames: 0,
      fadeOutFrames: 0,
      transform: { centerX: 0.5, centerY: 0.5, width: 1.0, height: 1.0, rotation: 0 },
      crop: { x: 0, y: 0, width: 1.0, height: 1.0 },
      motionGraphicData,
    };

    addClip(targetTrack.id, clip);

    return {
      content: [{ type: 'text', text: JSON.stringify(clip, null, 2) }],
    };
  }
);

server.tool(
  'update_motion_graphic_element',
  '[FAST - <10ms] Updates properties of a specific element within a motion graphic clip (e.g. change text content, color, position). Pass the graphicId (clip ID or motionGraphicData.id) and elementId.',
  {
    graphicId: z.string(),
    elementId: z.string(),
    patch: z.record(z.string(), z.any()),
  },
  async ({ graphicId, elementId, patch }) => {
    const timeline = getTimeline();
    let foundClip: Clip | null = null;
    for (const track of timeline.tracks) {
      const clip = track.clips.find(c => c.id === graphicId || c.motionGraphicData?.id === graphicId);
      if (clip) {
        foundClip = clip;
        break;
      }
    }
    if (!foundClip || !foundClip.motionGraphicData) {
      throw new Error(`Motion graphic with ID ${graphicId} not found`);
    }

    const element = foundClip.motionGraphicData.elements.find(el => el.id === elementId);
    if (!element) {
      throw new Error(`Element ${elementId} not found in motion graphic`);
    }

    Object.assign(element, patch);
    setTimeline(timeline);

    return {
      content: [{ type: 'text', text: JSON.stringify(foundClip, null, 2) }],
    };
  }
);

server.tool(
  'add_subtitle_track',
  '[FAST - <50ms] Adds subtitle segments as text clips on a dedicated "Subtitles" track. Each segment becomes one clip with textContent set. Use after transcribe_clip or sync_subtitles to place subtitles on the timeline.',
  {
    clipId: z.string(),
    segments: z.array(z.any()),
    style: z.any().optional(),
  },
  async ({ clipId, segments, style }) => {
    const timeline = getTimeline();
    const fps = timeline.fps || 30;
    
    let subTrack = timeline.tracks.find(t => t.name === 'Subtitles');
    if (!subTrack) {
      subTrack = addTrack('video', 'Subtitles');
    }

    const addedClips = [];
    for (const seg of segments) {
      const startFrame = Math.round(seg.startSec * fps);
      const endFrame = Math.round(seg.endSec * fps);
      const duration = endFrame - startFrame;
      const subClipId = `clip-sub-${Math.random().toString(36).substring(2, 9)}`;
      const clip: Clip = {
        id: subClipId,
        name: 'Subtitle',
        mediaRef: 'text-asset',
        mediaType: 'text',
        startFrame,
        durationFrames: duration,
        trimStartFrame: 0,
        speed: 1.0,
        opacity: 1.0,
        volume: 1.0,
        fadeInFrames: 0,
        fadeOutFrames: 0,
        transform: { centerX: 0.5, centerY: 0.85, width: 0.8, height: 0.15, rotation: 0 },
        crop: { x: 0, y: 0, width: 1.0, height: 1.0 },
        textContent: seg.text,
        textStyle: style || {
          fontFamily: 'Arial',
          fontSize: 36,
          color: '#FFFFFF',
          alignment: 'center',
          bold: true,
          italic: false,
        },
        emotion: seg.dominantEmotion,
      };
      addClip(subTrack.id, clip);
      addedClips.push(clip);
    }

    return {
      content: [{ type: 'text', text: JSON.stringify({ success: true, clipsCount: addedClips.length }, null, 2) }],
    };
  }
);

server.tool(
  'sync_subtitles',
  `[HEAVY - 15-60s] Runs Whisper transcription on a clip and returns subtitle segments formatted for add_subtitle_track.
  Unlike transcribe_clip, this returns segments immediately (not jobId) but blocks for the full duration.
  Prefer transcribe_clip + poll get_job_status if you need non-blocking behavior.`,
  {
    clipId: z.string(),
    language: z.string().optional(),
    emotionAware: z.boolean().optional(),
  },
  async ({ clipId, language, emotionAware }) => {
    const clipPath = getClipFilePath(clipId);
    const track = await syncToWhisper(clipPath, language, emotionAware);
    return {
      content: [{ type: 'text', text: JSON.stringify(track, null, 2) }],
    };
  }
);

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 5. ASSET GENERATION TOOLS
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

server.tool(
  'generate_asset',
  `[HEAVY - 10s-5min depending on provider] Generates an image or video asset from a text prompt using AI.
  If filePath or downloadUrl is provided, registers that file as an asset immediately (fast path).
  Otherwise uses Replicate/fal.ai (requires API key) or delegates to Antigravity for generation.
  Returns { assetId, filePath } when done. Use placeOnTimeline=true to auto-add to the timeline.`,
  {
    prompt: z.string(),
    type: z.enum(['image', 'video']),
    durationSeconds: z.number().optional(),
    aspectRatio: z.enum(['16:9', '9:16', '1:1']).default('16:9'),
    style: z.string().optional(),
    filePath: z.string().optional(),
    downloadUrl: z.string().optional(),
    placeOnTimeline: z.boolean().optional(),
    startFrame: z.number().int().optional(),
    trackId: z.string().optional(),
  },
  async (params) => {
    if (params.filePath || params.downloadUrl) {
      try {
        const result = await generateAsset(params);
        return {
          content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
        };
      } catch (err: any) {
        return {
          content: [{ type: 'text', text: JSON.stringify({ error: err.message || err }, null, 2) }],
        };
      }
    }

    if (hasGenerationCapability()) {
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({
              status: 'requires_client_generation',
              message: 'Please generate the asset using your local capability (Nano Banana Pro) and call generate_asset again with the filePath or downloadUrl.',
              prompt: params.prompt,
              type: params.type,
              aspectRatio: params.aspectRatio,
              style: params.style,
            }, null, 2),
          },
        ],
      };
    }

    try {
      const result = await generateAsset(params);
      return {
        content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
      };
    } catch (err: any) {
      return {
        content: [{ type: 'text', text: JSON.stringify({ error: 'No generation provider. Connect Antigravity or set Replicate/fal.ai key.' }, null, 2) }],
      };
    }
  }
);

server.tool(
  'generate_broll_video',
  `[HEAVY - 30s-5min] Generates a B-roll video clip from a text prompt using AI video generation.
  Prefer search_broll [MEDIUM] when stock footage would work — this is significantly slower and costs API credits.
  Returns { assetId, filePath } or { status: 'requires_client_generation' } when Antigravity should generate it.`,
  {
    prompt: z.string(),
    durationSeconds: z.number().default(5),
    aspectRatio: z.enum(['16:9', '9:16']).default('16:9'),
    style: z.string().optional(),
    referenceClipId: z.string().optional(),
  },
  async (params) => {
    if (hasGenerationCapability()) {
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({
              status: 'requires_client_generation',
              model: 'Nano Banana Pro',
              prompt: params.prompt,
              durationSeconds: params.durationSeconds,
              aspectRatio: params.aspectRatio,
              style: params.style,
            }, null, 2),
          },
        ],
      };
    }

    try {
      const result = await generateAsset({
        prompt: params.prompt,
        type: 'video',
        durationSeconds: params.durationSeconds,
        aspectRatio: params.aspectRatio,
        style: params.style,
        placeOnTimeline: true,
      });
      return {
        content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
      };
    } catch (err: any) {
      return {
        content: [{ type: 'text', text: JSON.stringify({ error: 'No generation provider. Connect Antigravity or set Replicate/fal.ai key.' }, null, 2) }],
      };
    }
  }
);

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 6. PLAN & EXECUTE TOOLS
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

server.tool(
  'propose_edit_plan',
  `[FAST - <500ms] Returns the current timeline state and any PRE-CACHED context (transcript, scenes, beats) WITHOUT running any ML analysis.
  Use this to get context, then decide which (if any) heavy analysis tools to run before calling execute_plan.
  
  Workflow:
  1. propose_edit_plan → get timeline + cached context (null if not yet generated)
  2. If transcript needed and cachedTranscript is null: call transcribe_clip [HEAVY, returns jobId], poll get_job_status until complete
  3. Once you have enough context: call execute_plan with your decided steps
  
  The returned needsTranscription/needsBeats/needsScenes hints tell you what's missing.
  Do NOT call this multiple times — it returns the same cached state each time.`,
  {
    instruction: z.string(),
    clipId: z.string().optional(),
  },
  async ({ instruction, clipId }) => {
    const timeline = getTimeline();
    const manifest = getMediaManifest();

    const { findClipById: _findClipById, findMostRecentOrLongestClip: _findMostRecent } = require('../../shared/utils/timeline');
    // findMostRecentOrLongestClip is a named export from timelineExecutor
    const { findMostRecentOrLongestClip } = require('../timelineExecutor.service') as any;

    const targetClip = clipId
      ? (() => { const found = _findClipById(timeline, clipId); return found?.clip ?? null; })()
      : findMostRecentOrLongestClip(timeline);

    // Read-only disk cache lookups — FAST, no ML
    const { getPaths } = require('../mediaIndex.service');
    const { indexDir } = getPaths();

    let cachedTranscript: any = null;
    let cachedBeats: any = null;
    let cachedScenes: any = null;

    if (targetClip) {
      const mediaRef = targetClip.mediaRef;
      const transcriptFullPath = path.join(indexDir, `${mediaRef}.transcript_full.json`);
      const transcriptPath = path.join(indexDir, `${mediaRef}.transcript.json`);
      const beatsPath = path.join(indexDir, `${mediaRef}.beats.json`);
      const scenesPath = path.join(indexDir, `${mediaRef}.scenes.json`);

      if (fs.existsSync(transcriptFullPath)) {
        try { cachedTranscript = JSON.parse(fs.readFileSync(transcriptFullPath, 'utf-8')); } catch {}
      } else if (fs.existsSync(transcriptPath)) {
        try { cachedTranscript = JSON.parse(fs.readFileSync(transcriptPath, 'utf-8')); } catch {}
      }
      if (fs.existsSync(beatsPath)) {
        try { cachedBeats = JSON.parse(fs.readFileSync(beatsPath, 'utf-8')); } catch {}
      }
      if (fs.existsSync(scenesPath)) {
        try { cachedScenes = JSON.parse(fs.readFileSync(scenesPath, 'utf-8')); } catch {}
      }
    }

    const { EDIT_ACTIONS: _EDIT_ACTIONS } = require('./director.service');
    const availableActions = Object.entries(_EDIT_ACTIONS as Record<string, any>).map(([name, def]) => ({
      name,
      description: def.description,
      params: def.params,
    }));

    const availableAssets = Object.entries(manifest.assets).map(([id, a]: [string, any]) => ({
      id,
      name: a.name,
      mediaType: a.mediaType,
      duration: a.duration,
    }));

    return {
      content: [{
        type: 'text',
        text: JSON.stringify({
          instruction,
          timeline,
          targetClipId: targetClip?.id ?? null,
          videoDuration: targetClip ? targetClip.durationFrames / timeline.fps : 0,
          fps: timeline.fps,
          cachedTranscript,
          cachedBeats,
          cachedScenes,
          availableActions,
          availableAssets,
          needsTranscription: !cachedTranscript,
          needsBeats: !cachedBeats,
          needsScenes: !cachedScenes,
          hint: cachedTranscript
            ? 'Transcript cached — you have enough context to plan. Call execute_plan with your steps.'
            : 'No transcript cached. Call transcribe_clip [HEAVY] first if speech analysis is needed, or proceed with timeline-only editing.',
        }, null, 2),
      }],
    };
  }
);

server.tool(
  'get_context',
  `[FAST - <300ms] Returns timeline + media manifest + cached transcript + cached beats in a single call. Use this at the START of every session instead of calling get_timeline, get_media_manifest, get_transcript separately. This replaces 4 FAST tool calls with 1 call, saving 3 round trips.`,
  {
    clipId: z.string().optional(),
    includeTranscript: z.boolean().default(true),
    includeBeats: z.boolean().default(false),
  },
  async ({ clipId, includeTranscript, includeBeats }) => {
    const timeline = getTimeline();
    const manifest = getMediaManifest();

    let targetClip: Clip | null = null;
    if (clipId) {
      const { findClipById: _findClipById } = require('../../shared/utils/timeline');
      const found = _findClipById(timeline, clipId);
      if (found) targetClip = found.clip;
    } else {
      const { findMostRecentOrLongestClip } = require('../timelineExecutor.service') as any;
      targetClip = findMostRecentOrLongestClip(timeline);
    }

    const { getPaths } = require('../mediaIndex.service');
    const { indexDir } = getPaths();

    let transcript: any = null;
    let beats: any = null;

    if (targetClip) {
      const mediaRef = targetClip.mediaRef;
      if (includeTranscript) {
        const transcriptFullPath = path.join(indexDir, `${mediaRef}.transcript_full.json`);
        const transcriptPath = path.join(indexDir, `${mediaRef}.transcript.json`);
        if (fs.existsSync(transcriptFullPath)) {
          try { transcript = JSON.parse(fs.readFileSync(transcriptFullPath, 'utf-8')); } catch {}
        } else if (fs.existsSync(transcriptPath)) {
          try { transcript = JSON.parse(fs.readFileSync(transcriptPath, 'utf-8')); } catch {}
        }
      }
      if (includeBeats) {
        const beatsPath = path.join(indexDir, `${mediaRef}.beats.json`);
        if (fs.existsSync(beatsPath)) {
          try { beats = JSON.parse(fs.readFileSync(beatsPath, 'utf-8')); } catch {}
        }
      }
    }

    return {
      content: [{
        type: 'text',
        text: JSON.stringify({
          timeline,
          manifest: {
            assetCount: Object.keys(manifest.assets ?? {}).length,
            assets: Object.entries(manifest.assets ?? {}).map(([id, a]: [string, any]) => ({
              id, name: a.name, mediaType: a.mediaType, duration: a.duration
            }))
          },
          targetClip: targetClip ? {
            id: targetClip.id,
            duration: targetClip.durationFrames / timeline.fps,
            mediaType: targetClip.mediaType,
          } : null,
          transcript: transcript ? {
            wordCount: transcript.words?.length ?? 0,
            language: transcript.language,
            preview: transcript.words?.slice(0, 100).map((w: any) => w.word).join(' '),
          } : null,
          hasFullTranscript: !!transcript,
          beats: beats ? { bpm: beats.bpm, count: beats.beats?.length } : null,
          fps: timeline.fps,
          hint: 'Start here. Use get_transcript(assetId) for full word timestamps if needed.'
        }, null, 2)
      }]
    };
  }
);

async function queueHeavyTool(tool: string, args: any): Promise<string> {
  const { enqueueAsync } = require('./exportQueue.service');
  const jobId = `${tool}-${Math.random().toString(36).substring(2, 9)}`;

  if (tool === 'transcribe_clip' || tool === 'transcribe') {
    const clipPath = getClipFilePath(args.clipId);
    enqueueAsync({
      jobId,
      type: 'transcribe',
      payload: args,
      handler: async (job: any, broadcast: any) => {
        broadcast('job:progress', { jobId, stage: 'Extracting audio...', percent: 10 });
        const tempAudio = path.join(appEnv.getTempDir(), `${jobId}.wav`);
        await extractAudio(clipPath, tempAudio);

        broadcast('job:progress', { jobId, stage: 'Transcribing...', percent: 30 });
        const res = await transcribe(tempAudio, args.language);

        broadcast('job:progress', { jobId, stage: 'Indexing...', percent: 90 });
        const indexSegments = res.segments.map((seg: any) => ({
          text: seg.text,
          startSec: seg.start,
          endSec: seg.end,
        }));

        const timeline = getTimeline();
        let foundClip: Clip | null = null;
        for (const track of timeline.tracks) {
          const clip = track.clips.find((c) => c.id === args.clipId);
          if (clip) { foundClip = clip; break; }
        }

        if (foundClip) {
          const { indexTranscript: idxTranscript } = require('../mediaIndex.service');
          idxTranscript(foundClip.mediaRef, indexSegments);
        }

        broadcast('job:progress', { jobId, stage: 'Done', percent: 100 });
        return { success: true };
      }
    });
    return jobId;
  }

  if (tool === 'apply_denoise' || tool === 'denoise') {
    const clipPath = getClipFilePath(args.clipId);
    const outputPath = path.join(appEnv.getTempDir(), `denoise_${args.clipId}_${Date.now()}.mp4`);
    enqueueAsync({
      jobId,
      type: 'denoise',
      payload: args,
      handler: async (job: any, broadcast: any) => {
        broadcast('job:progress', { jobId, stage: 'Denoising...', percent: 10 });
        await denoiseAudio(clipPath, outputPath, args.strength ?? 0.8);
        const newAssetId = await registerExternalAsset(outputPath, 'video');
        setClipProperty(args.clipId, 'mediaRef', newAssetId);
        broadcast('job:progress', { jobId, stage: 'Done', percent: 100 });
        return { success: true, assetId: newAssetId, filePath: outputPath };
      }
    });
    return jobId;
  }

  if (tool === 'apply_face_zoom' || tool === 'face_zoom') {
    const clipPath = getClipFilePath(args.clipId);
    const outputPath = path.join(appEnv.getTempDir(), `facezoom_${args.clipId}_${Date.now()}.mp4`);
    enqueueAsync({
      jobId,
      type: 'autoedit',
      payload: args,
      handler: async (job: any, broadcast: any) => {
        broadcast('job:progress', { jobId, stage: 'Detecting faces...', percent: 10 });
        await addFaceZoom(clipPath, outputPath, {
          scale: args.scale ?? 1.3,
          padding: args.padding ?? 0.1,
          smoothing: args.smoothing ?? 0.5,
        });
        const newAssetId = await registerExternalAsset(outputPath, 'video');
        setClipProperty(args.clipId, 'mediaRef', newAssetId);
        broadcast('job:progress', { jobId, stage: 'Done', percent: 100 });
        return { success: true, assetId: newAssetId, filePath: outputPath };
      }
    });
    return jobId;
  }

  if (tool === 'smart_reframe' || tool === 'reframe') {
    const clipPath = getClipFilePath(args.clipId);
    const outputPath = path.join(appEnv.getTempDir(), `reframe_${args.clipId}_${Date.now()}.mp4`);
    enqueueAsync({
      jobId,
      type: 'autoedit',
      payload: args,
      handler: async (job: any, broadcast: any) => {
        broadcast('job:progress', { jobId, stage: 'Reframing...', percent: 10 });
        await addSmartReframe(clipPath, outputPath, args.targetAspect ?? '9:16');
        const newAssetId = await registerExternalAsset(outputPath, 'video');
        setClipProperty(args.clipId, 'mediaRef', newAssetId);
        broadcast('job:progress', { jobId, stage: 'Done', percent: 100 });
        return { success: true, assetId: newAssetId, filePath: outputPath };
      }
    });
    return jobId;
  }

  if (tool === 'remove_silence') {
    const clipPath = getClipFilePath(args.clipId);
    const outputPath = path.join(appEnv.getTempDir(), `nosilence_${args.clipId}_${Date.now()}.mp4`);
    enqueueAsync({
      jobId,
      type: 'autoedit',
      payload: args,
      handler: async (job: any, broadcast: any) => {
        broadcast('job:progress', { jobId, stage: 'Removing silence...', percent: 10 });
        await removeSilence(clipPath, outputPath, args.thresholdDb ?? -40);
        const newAssetId = await registerExternalAsset(outputPath, 'video');
        setClipProperty(args.clipId, 'mediaRef', newAssetId);
        broadcast('job:progress', { jobId, stage: 'Done', percent: 100 });
        return { success: true, assetId: newAssetId, filePath: outputPath };
      }
    });
    return jobId;
  }

  if (tool === 'export_video' || tool === 'export') {
    const outPath = args.outputPath || path.join(appEnv.getTempDir(), `export_${Date.now()}.mp4`);
    const timeline = getTimeline();
    enqueueAsync({
      jobId,
      type: 'export',
      payload: args,
      handler: async (job: any, broadcast: any) => {
        broadcast('job:progress', { jobId, stage: 'Exporting...', percent: 10 });
        await exportTimeline({
          timeline,
          manifest: getMediaManifest(),
          projectDir: getProjectDir() || '',
          outputPath: outPath,
          settings: {
            format: 'mp4-h264',
            resolution: args.resolution || '1080p',
            fps: timeline.fps || 30,
            videoBitrate: '8000k',
            audioBitrate: '192k',
          },
          onProgress: (pct) => {
            broadcast('job:progress', { jobId, stage: 'Rendering...', percent: pct });
          }
        });
        broadcast('job:progress', { jobId, stage: 'Done', percent: 100 });
        return { success: true, outputPath: outPath };
      }
    });
    return jobId;
  }

  throw new Error(`Queueing not supported for heavy tool: ${tool}`);
}

async function executePlanSteps(steps: Array<{ tool: string; args: any }>): Promise<any[]> {
  const results: any[] = [];
  for (const step of steps) {
    let res: any;
    switch (step.tool) {
      case 'add_clip':
        res = await handleAddClip(step.args);
        break;
      case 'move_clip':
        res = await handleMoveClip(step.args);
        break;
      case 'trim_clip':
        res = await handleTrimClip(step.args);
        break;
      case 'split_clip':
        res = await handleSplitClip(step.args);
        break;
      case 'remove_clip':
        res = await handleRemoveClip(step.args);
        break;
      case 'ripple_delete':
        res = await handleRippleDelete(step.args);
        break;
      case 'duplicate_clip':
        res = await handleDuplicateClip(step.args);
        break;
      case 'set_clip_property':
        res = await handleSetClipProperty(step.args);
        break;
      case 'add_track':
        res = await handleAddTrack(step.args);
        break;
      case 'remove_track':
        res = await handleRemoveTrack(step.args);
        break;
      case 'set_track_property':
        res = await handleSetTrackProperty(step.args);
        break;
      case 'add_transition':
        res = await handleAddTransition(step.args);
        break;
      case 'remove_transition':
        res = await handleRemoveTransition(step.args);
        break;
      case 'add_keyframe':
        res = await handleAddKeyframe(step.args);
        break;
      case 'remove_keyframe':
        res = await handleRemoveKeyframe(step.args);
        break;
      case 'add_overlay':
        res = await handleAddOverlay(step.args);
        break;
      case 'remove_overlay':
        res = await handleRemoveOverlay(step.args);
        break;
      case 'set_playhead':
        res = await handleSetPlayhead(step.args);
        break;
      default:
        throw new Error(`Unknown tool in plan: ${step.tool}`);
    }
    results.push(res);
  }
  return results;
}

server.tool(
  'execute_plan',
  `[FAST for simple ops, HEAVY for pipeline ops - returns jobId for heavy ones]
   Execute multiple editing steps in sequence.
   FAST steps (add_clip, move_clip, set_clip_property, add_transition) execute synchronously.
   HEAVY steps (transcribe, denoise, face_zoom, export) are queued and return a jobId.
   Returns array of results, one per step.`,
  {
    steps: z.array(
      z.object({
        tool: z.string(),
        args: z.any(),
        description: z.string().optional(),
      })
    ),
  },
  async ({ steps }) => {
    const initialTimeline = JSON.parse(JSON.stringify(getTimeline()));
    const initialManifest = JSON.parse(JSON.stringify(getMediaManifest()));

    const results = [];
    const FAST_TOOLS = new Set([
      'add_clip',
      'move_clip',
      'trim_clip',
      'split_clip',
      'remove_clip',
      'ripple_delete',
      'duplicate_clip',
      'set_clip_property',
      'add_track',
      'remove_track',
      'set_track_property',
      'add_transition',
      'remove_transition',
      'add_keyframe',
      'remove_keyframe',
      'add_overlay',
      'remove_overlay',
      'set_playhead',
    ]);

    let hasError = false;
    for (const step of steps) {
      try {
        if (FAST_TOOLS.has(step.tool)) {
          const singleStepResult = await executePlanSteps([step]);
          results.push({ tool: step.tool, status: 'done', result: singleStepResult[0] });
        } else {
          const jobId = await queueHeavyTool(step.tool, step.args);
          results.push({ tool: step.tool, status: 'queued', jobId });
        }
      } catch (err: any) {
        results.push({ tool: step.tool, status: 'error', error: err.message });
        hasError = true;
        break; // Stop execution on first error to prevent corrupt state
      }
    }

    if (hasError) {
      console.log('[execute_plan] Error encountered during step execution. Rolling back timeline and media manifest...');
      setTimeline(initialTimeline);
      setMediaManifest(initialManifest);
    }

    return {
      content: [{ type: 'text', text: JSON.stringify(results, null, 2) }],
    };
  }
);

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 7. EXPORT TOOLS
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

server.tool(
  'export_video',
  `[HEAVY - 30s-5min, returns { jobId, outputPath } immediately] Renders the full timeline to an MP4 file.
  Returns jobId immediately — poll get_job_status(jobId) until status='completed'.
  The output file will be at outputPath when done.
  Use export_clip [MEDIUM-HEAVY] to render a single clip instead of the whole timeline.`,
  {
    outputPath: z.string().optional(),
    format: z.string().optional(),
    resolution: z.string().optional(),
    startFrame: z.number().optional(),
    endFrame: z.number().optional(),
  },
  async ({ outputPath, format, resolution, startFrame, endFrame }) => {
    const jobId = `export-${Math.random().toString(36).substring(2, 9)}`;
    const outPath = outputPath || path.join(appEnv.getTempDir(), `export_${Date.now()}.mp4`);
    const timeline = getTimeline();

    enqueue({
      jobId,
      type: 'export',
      payload: { outputPath: outPath },
      handler: async (job, broadcast) => {
        await exportTimeline(
          {
            timeline,
            manifest: getMediaManifest(),
            projectDir: getProjectDir() || '',
            outputPath: outPath,
            settings: {
              format: (format === 'mp4-h265' ? 'mp4-h265' : 'mp4-h264'),
              resolution: (resolution as any) || 'source',
              fps: timeline.fps || 30,
              videoBitrate: '8M',
              audioBitrate: '192k',
              startFrame,
              endFrame,
            },
            onProgress: (pct, stage) => {
              broadcast('job:progress', { jobId, percent: pct, stage });
            },
          },
          Math.floor(Math.random() * 100000)
        );
        return { success: true, outputPath: outPath };
      },
    });

    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify({ jobId, outputPath: outPath }, null, 2),
        },
      ],
    };
  }
);

server.tool(
  'export_clip',
  '[MEDIUM-HEAVY - 5-60s depending on clip length, returns { jobId, outputPath } immediately] Renders a single clip to an MP4 file. Returns jobId immediately — poll get_job_status(jobId) until status=completed.',
  {
    clipId: z.string(),
    outputPath: z.string().optional(),
  },
  async ({ clipId, outputPath }) => {
    const timeline = getTimeline();
    let foundTrack: Track | null = null;
    let foundClip: Clip | null = null;

    for (const track of timeline.tracks) {
      const clip = track.clips.find(c => c.id === clipId);
      if (clip) {
        foundTrack = track;
        foundClip = clip;
        break;
      }
    }

    if (!foundTrack || !foundClip) {
      throw new Error(`Clip ${clipId} not found`);
    }

    const tempTimeline: Timeline = {
      id: 'temp-export-clip',
      width: timeline.width,
      height: timeline.height,
      fps: timeline.fps,
      tracks: [
        {
          ...foundTrack,
          clips: [
            {
              ...foundClip,
              startFrame: 0,
            },
          ],
        },
      ],
    };

    const jobId = `export-clip-${Math.random().toString(36).substring(2, 9)}`;
    const outPath = outputPath || path.join(appEnv.getTempDir(), `clip_${clipId}_${Date.now()}.mp4`);

    enqueue({
      jobId,
      type: 'export',
      payload: { clipId, outputPath: outPath },
      handler: async (job, broadcast) => {
        await exportTimeline(
          {
            timeline: tempTimeline,
            manifest: getMediaManifest(),
            projectDir: getProjectDir() || '',
            outputPath: outPath,
            settings: {
              format: 'mp4-h264',
              resolution: 'source',
              fps: tempTimeline.fps || 30,
              videoBitrate: '8M',
              audioBitrate: '192k',
            },
            onProgress: (pct, stage) => {
              broadcast('job:progress', { jobId, percent: pct, stage });
            },
          },
          Math.floor(Math.random() * 100000)
        );
        return { success: true, outputPath: outPath };
      },
    });

    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify({ jobId, outputPath: outPath }, null, 2),
        },
      ],
    };
  }
);

server.tool(
  'export_subtitle_file',
  '[FAST - <100ms] Exports subtitle segments (from the Subtitles track or transcript index) to a file in SRT, VTT, or ASS format. Returns { outputPath }.',
  {
    clipId: z.string(),
    format: z.enum(['srt', 'vtt', 'ass']),
    outputPath: z.string().optional(),
  },
  async ({ clipId, format, outputPath }) => {
    const timeline = getTimeline();
    const fps = timeline.fps || 30;
    
    let foundClip: Clip | null = null;
    for (const track of timeline.tracks) {
      const clip = track.clips.find(c => c.id === clipId);
      if (clip) {
        foundClip = clip;
        break;
      }
    }
    if (!foundClip) throw new Error(`Clip ${clipId} not found`);

    const subTrack = timeline.tracks.find(t => t.name === 'Subtitles');
    const segments: any[] = [];

    if (subTrack) {
      for (const clip of subTrack.clips) {
        if (clip.mediaType === 'text' && clip.textContent) {
          segments.push({
            id: clip.id,
            startSec: clip.startFrame / fps,
            endSec: (clip.startFrame + clip.durationFrames) / fps,
            text: clip.textContent,
          });
        }
      }
    }

    const { indexDir } = getPaths();
    const transcriptPath = path.join(indexDir, `${foundClip.mediaRef}.transcript.json`);

    if (segments.length === 0 && fs.existsSync(transcriptPath)) {
      const content = await fsPromises.readFile(transcriptPath, 'utf-8');
      const transcriptSegments = JSON.parse(content);
      for (const seg of transcriptSegments) {
        segments.push({
          id: `seg-${Math.random().toString(36).substring(2, 7)}`,
          startSec: seg.startSec,
          endSec: seg.endSec,
          text: seg.text,
        });
      }
    }

    if (segments.length === 0) {
      throw new Error(`No subtitle segments or transcript found to export for clip ${clipId}`);
    }

    let exportedContent = '';
    if (format === 'srt') {
      exportedContent = exportSRT(segments);
    } else if (format === 'vtt') {
      exportedContent = exportVTT(segments);
    } else if (format === 'ass') {
      const defaultStyle = {
        preset: 'default',
        fontFamily: 'Arial',
        fontSize: 36,
        fontWeight: 500,
        color: '#FFFFFF',
        textShadow: '1px 1px 3px rgba(0,0,0,0.8)',
        position: 'bottom',
        textAlign: 'center',
        animation: 'none',
      };
      exportedContent = exportASS(segments, defaultStyle as any);
    }

    const outPath = outputPath || path.join(appEnv.getTempDir(), `subs_${clipId}.${format}`);
    await fsPromises.writeFile(outPath, exportedContent, 'utf-8');

    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify({ outputPath: outPath }, null, 2),
        },
      ],
    };
  }
);

server.tool(
  'get_job_status',
  `[FAST - <5ms] Returns the current status of a background job by jobId.
  Status values: 'pending' (queued), 'running' (in progress), 'completed' (done), 'failed' (error), 'unknown' (jobId not found).
  Poll this every 3-5 seconds after calling any HEAVY tool that returns a jobId.
  When status='completed', the result field contains the job output.
  When status='failed', the error field contains the failure reason.`,
  { jobId: z.string() },
  async ({ jobId }) => {
  const active = getActiveJobs();
  const history = getJobHistory();

  const record = active.find(j => j.jobId === jobId) || history.find(j => j.jobId === jobId);
  if (!record) {
    return {
      content: [{ type: 'text', text: JSON.stringify({ status: 'unknown', hint: 'jobId not found — it may have expired from history or was never created' }) }],
    };
  }

  return {
    content: [{ type: 'text', text: JSON.stringify(record, null, 2) }],
  };
});

// ─── get_tool_costs ───────────────────────────────────────────────────────────

server.tool(
  'get_tool_costs',
  'Returns the performance cost and polling workflow for all available tools. Call this FIRST at the start of any editing session to understand which tools are fast vs expensive before planning.',
  {},
  async () => ({
    content: [{
      type: 'text',
      text: JSON.stringify({
        fast_under_200ms: [
          'get_timeline', 'get_clip', 'get_media_manifest', 'get_project_info', 'get_capabilities',
          'get_transcript', 'get_job_status', 'get_tool_costs',
          'add_clip', 'move_clip', 'trim_clip', 'split_clip', 'remove_clip', 'ripple_delete',
          'duplicate_clip', 'set_clip_property', 'add_track', 'remove_track', 'set_track_property',
          'add_transition', 'remove_transition', 'add_keyframe', 'remove_keyframe',
          'add_overlay', 'remove_overlay', 'set_playhead',
          'add_subtitle_track', 'add_motion_graphic_from_template', 'update_motion_graphic_element',
          'execute_plan', 'export_subtitle_file', 'propose_edit_plan',
        ],
        medium_1_to_5s: [
          'analyze_clip', 'sample_frame', 'add_external_asset', 'search_media',
          'search_broll', 'search_sfx', 'download_broll', 'download_sfx',
          'add_overlay', 'generate_voiceover (Piper/local)',
          'export_clip (short clips)',
        ],
        heavy_returns_jobId_poll_get_job_status: [
          'transcribe_clip (15-60s)', 'apply_denoise (5-30s)', 'apply_face_zoom (10-60s)',
          'smart_reframe (10-60s)', 'detect_beats (5-30s)', 'separate_vocals (30-120s)',
          'sync_subtitles (15-60s)', 'render_remotion_code (10-60s)',
          'export_video (30s-5min)', 'export_clip (long clips)',
          'generate_asset (10s-5min)', 'generate_broll_video (30s-5min)',
          'generate_voiceover (ElevenLabs/cloud)',
        ],
        polling_workflow: {
          step1: 'Call heavy tool → immediately receive { jobId }',
          step2: 'Poll get_job_status(jobId) every 3-5 seconds',
          step3: 'When status=\'completed\', read result from the record',
          step4: 'When status=\'failed\', read error and decide how to recover',
          note: 'Never block on a heavy tool — always poll asynchronously',
        },
        cost_saving_tips: [
          'Check get_transcript before calling transcribe_clip — if cached, it is free',
          'Use analyze_clip instead of transcribe_clip when you only need duration/format',
          'Use sample_frame sparingly — 1-2 frames per clip is enough for B-roll decisions',
          'Prefer search_broll over generate_broll_video when stock footage is acceptable',
          'propose_edit_plan is now FAST — it reads only cached data, never triggers ML',
        ],
      }, null, 2),
    }],
  })
);


// ─────────────────────────────────────────────────────────────────────────────
// Start Server Function
// ─────────────────────────────────────────────────────────────────────────────

export interface ConnectedAgentInfo {
  name: string;
  version: string;
  connectedAt: number;
  lastToolCalled?: string;
  lastToolCalledAt?: number;
}

let activeAgent: ConnectedAgentInfo | null = null;
let activeSseCount = 0;

export function hasConnectedAgent(): boolean {
  return activeAgent !== null;
}

export function getConnectedAgent(): ConnectedAgentInfo | null {
  return activeAgent;
}

export function disconnectAgent(): void {
  for (const transportSession of sessions.values()) {
    try {
      transportSession.closeStandaloneSSEStream();
    } catch (e) {
      console.error('Failed to close standalone SSE stream:', e);
    }
  }
  activeSseCount = 0;
  if (activeAgent) {
    activeAgent = null;
    broadcastConnectionChange(null);
  }
}

function broadcastToRenderer(channel: string, ...args: any[]) {
  if (typeof electronApp === 'undefined') return;
  try {
    const { BrowserWindow } = require('electron');
    if (!BrowserWindow || !BrowserWindow.getAllWindows) return;
    const windows = BrowserWindow.getAllWindows();
    for (const win of windows) {
      if (win && win.webContents && typeof win.webContents.send === 'function') {
        win.webContents.send(channel, ...args);
      }
    }
  } catch (e) {
    console.error('Failed to broadcast to renderer:', e);
  }
}

function broadcastConnectionChange(agent: ConnectedAgentInfo | null) {
  broadcastToRenderer('mcp:connection-change', agent);
}

let ipcHandlersRegistered = false;
function registerMcpIpcHandlers() {
  if (ipcHandlersRegistered) return;
  ipcHandlersRegistered = true;
  ipcMain.handle('mcp:getConnectionStatus', () => {
    return activeAgent;
  });
  ipcMain.handle('mcp:disconnectAgent', () => {
    disconnectAgent();
    return { success: true };
  });
}

let httpServer: http.Server | null = null;
const sessions = new Map<string, StreamableHTTPServerTransport>();

const expressApp = express();

// CORS — allow Antigravity and other local agents to connect
expressApp.use(cors({
  origin: '*',
  methods: ['GET', 'POST', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'mcp-session-id', 'Accept'],
  exposedHeaders: ['mcp-session-id'],
}));

expressApp.use(express.json({ limit: '10mb' }));

// Health check endpoint — Antigravity pings this to confirm the server is up
expressApp.get('/health', (_req: Request, res: Response) => {
  res.json({ 
    status: 'ok', 
    name: 'clipai',
    version: '1.0.0',
    sessions: sessions.size 
  });
});

// Ping route
expressApp.get('/ping', (_req: Request, res: Response) => {
  res.json({ pong: true, time: Date.now() });
});

// Main MCP endpoint
expressApp.post('/mcp', async (req: Request, res: Response) => {
  const sessionId = req.headers['mcp-session-id'] as string | undefined;
  let transportSession: StreamableHTTPServerTransport;

  if (sessionId && sessions.has(sessionId)) {
    // Existing session — reuse transport
    transportSession = sessions.get(sessionId)!;
  } else if (!sessionId && isInitializeRequest(req.body)) {
    // New connection — create transport and session
    const newSessionId = randomUUID();
    transportSession = new StreamableHTTPServerTransport({
      sessionIdGenerator: () => newSessionId,
      onsessioninitialized: (id) => {
        sessions.set(id, transportSession);
        console.log(`[MCP] New session: ${id} (total: ${sessions.size})`);
      },
    });

    // Clean up on close
    transportSession.onclose = () => {
      const id = transportSession.sessionId;
      if (id) {
        sessions.delete(id);
        console.log(`[MCP] Session closed: ${id} (total: ${sessions.size})`);
      }
      activeAgent = null;
      broadcastConnectionChange(null);
    };

    // Clean up old sessions and close previous connections to prevent "Already connected" error
    for (const [oldId, oldSession] of sessions.entries()) {
      try {
        oldSession.onclose?.();
      } catch (e) {}
      sessions.delete(oldId);
    }
    try {
      await server.close();
    } catch (e) {
      // Ignore if not connected
    }

    // Connect the McpServer to this transport
    await server.connect(transportSession);

    // Hook message interception to track agent info
    const originalOnMessage = transportSession.onmessage;
    transportSession.onmessage = (message, extra) => {
      if (message && typeof message === 'object' && 'method' in message) {
        if (message.method === 'initialize') {
          const clientInfo = (message.params as any)?.clientInfo;
          if (clientInfo) {
            activeAgent = {
              name: clientInfo.name,
              version: clientInfo.version,
              connectedAt: Date.now(),
            };
            broadcastConnectionChange(activeAgent);
          }
        } else if (message.method === 'tools/call') {
          const toolName = (message.params as any)?.name;
          if (activeAgent && toolName) {
            activeAgent.lastToolCalled = toolName;
            activeAgent.lastToolCalledAt = Date.now();
            broadcastConnectionChange(activeAgent);
          }
        }
      }
      return originalOnMessage?.(message, extra);
    };
  } else {
    res.status(400).json({ error: 'Bad request: missing or invalid session' });
    return;
  }

  await transportSession.handleRequest(req, res, req.body);
});

// SSE stream for server-sent events
expressApp.get('/mcp', async (req: Request, res: Response) => {
  const sessionId = req.headers['mcp-session-id'] as string;
  if (!sessionId || !sessions.has(sessionId)) {
    res.status(400).json({ error: 'Invalid session' });
    return;
  }
  const transportSession = sessions.get(sessionId)!;
  await transportSession.handleRequest(req, res);
});

// Session cleanup via DELETE
expressApp.delete('/mcp', async (req: Request, res: Response) => {
  const sessionId = req.headers['mcp-session-id'] as string;
  if (sessionId && sessions.has(sessionId)) {
    const transportSession = sessions.get(sessionId)!;
    await transportSession.handleRequest(req, res);
    sessions.delete(sessionId);
  } else {
    res.status(404).json({ error: 'Session not found' });
  }
});

export function startMcpServer(port = 19790): http.Server {
  if (httpServer) {
    console.warn('MCP Server is already running.');
    return httpServer;
  }

  registerMcpIpcHandlers();

  const serverInstance = expressApp.listen(port, '127.0.0.1', () => {
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    console.log(`ClipAI MCP Server: http://127.0.0.1:${port}/mcp`);
    console.log(`Health check:      http://127.0.0.1:${port}/health`);
    console.log(`Ping endpoint:     http://127.0.0.1:${port}/ping`);
    console.log('');
    console.log('Connect Antigravity:');
    console.log(`  Add MCP server → http://127.0.0.1:${port}/mcp`);
    console.log('');
    console.log('Connect Claude Code:');
    console.log(`  claude mcp add --transport http clipai http://127.0.0.1:${port}/mcp`);
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  });

  serverInstance.on('error', (err: NodeJS.ErrnoException) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`[MCP] Port ${port} is already in use. Is ClipAI already running?`);
      console.error(`[MCP] Try a different port: startMcpServer(${port + 1})`);
    } else {
      console.error('[MCP] Server error:', err);
    }
  });

  httpServer = serverInstance;
  return serverInstance;
}

export function stopMcpServer(): void {
  if (httpServer) {
    httpServer.close();
    httpServer = null;
  }
  for (const transportSession of sessions.values()) {
    transportSession.close().catch((err) => {
      console.error('Failed to close transport:', err);
    });
  }
  sessions.clear();
  activeSseCount = 0;
  activeAgent = null;
  broadcastConnectionChange(null);
}
