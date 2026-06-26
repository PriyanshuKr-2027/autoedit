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
  getProjectDir,
  proposeEditPlan,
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

server.tool('get_timeline', {}, async () => {
  const timeline = getTimeline();
  return {
    content: [{ type: 'text', text: JSON.stringify(timeline, null, 2) }],
  };
});

server.tool('get_clip', { clipId: z.string() }, async ({ clipId }) => {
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
});

server.tool('get_media_manifest', {}, async () => {
  const manifest = getMediaManifest();
  return {
    content: [{ type: 'text', text: JSON.stringify(manifest, null, 2) }],
  };
});

server.tool(
  'search_media',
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

server.tool('get_project_info', {}, async () => {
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

server.tool('get_transcript', { assetId: z.string() }, async ({ assetId }) => {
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

server.tool('analyze_clip', { clipId: z.string() }, async ({ clipId }) => {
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

server.tool('get_capabilities', {}, async () => {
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
  const timeline = getTimeline();
  let foundClip: Clip | null = null;
  for (const track of timeline.tracks) {
    const clip = track.clips.find(c => c.id === args.clipId);
    if (clip) {
      foundClip = clip;
      break;
    }
  }
  if (!foundClip) throw new Error(`Clip ${args.clipId} not found`);

  const originalStart = foundClip.startFrame;
  const originalDuration = foundClip.durationFrames;

  if (args.edge === 'start') {
    const delta = args.newFrame - originalStart;
    foundClip.startFrame = args.newFrame;
    foundClip.durationFrames = Math.max(1, originalDuration - delta);
    foundClip.trimStartFrame = Math.max(0, foundClip.trimStartFrame + delta * foundClip.speed);
  } else {
    foundClip.durationFrames = Math.max(1, args.newFrame - foundClip.startFrame);
  }

  setTimeline(timeline);
  return foundClip;
}

server.tool(
  'trim_clip',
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

server.tool('remove_clip', { clipId: z.string() }, async (args) => {
  await handleRemoveClip(args);
  return {
    content: [{ type: 'text', text: 'Clip removed successfully' }],
  };
});

async function handleRippleDelete(args: any) {
  rippleDelete(args.clipId);
  return { success: true };
}

server.tool('ripple_delete', { clipId: z.string() }, async (args) => {
  await handleRippleDelete(args);
  return {
    content: [{ type: 'text', text: 'Ripple delete executed successfully' }],
  };
});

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

server.tool('duplicate_clip', { clipId: z.string() }, async (args) => {
  const result = await handleDuplicateClip(args);
  return {
    content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
  };
});

async function handleSetClipProperty(args: any) {
  setClipProperty(args.clipId, args.property, args.value);
  return { success: true };
}

server.tool(
  'set_clip_property',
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
  const timeline = getTimeline();
  timeline.tracks = timeline.tracks.filter(t => t.id !== args.trackId);
  setTimeline(timeline);
  return { success: true };
}

server.tool('remove_track', { trackId: z.string() }, async (args) => {
  await handleRemoveTrack(args);
  return {
    content: [{ type: 'text', text: 'Track removed successfully' }],
  };
});

async function handleSetTrackProperty(args: any) {
  const timeline = getTimeline();
  const track = timeline.tracks.find(t => t.id === args.trackId);
  if (!track) throw new Error(`Track ${args.trackId} not found`);
  
  if (args.property.includes('.')) {
    const parts = args.property.split('.');
    let current = track as any;
    for (let i = 0; i < parts.length - 1; i++) {
      current[parts[i]] = current[parts[i]] || {};
      current = current[parts[i]];
    }
    current[parts[parts.length - 1]] = args.value;
  } else {
    (track as any)[args.property] = args.value;
  }
  
  setTimeline(timeline);
  return { success: true };
}

server.tool(
  'set_track_property',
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
  const timeline = getTimeline() as any;
  timeline.transitions = timeline.transitions || [];
  
  const transitionId = `transition-${Math.random().toString(36).substring(2, 9)}`;
  const transition = {
    id: transitionId,
    type: args.type,
    durationFrames: args.durationFrames,
    betweenClipA: args.clipAId,
    betweenClipB: args.clipBId,
  };
  timeline.transitions.push(transition);
  setTimeline(timeline);
  return transition;
}

server.tool(
  'add_transition',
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
  const timeline = getTimeline() as any;
  if (timeline.transitions) {
    timeline.transitions = timeline.transitions.filter((t: any) => t.id !== args.transitionId);
    setTimeline(timeline);
  }
  return { success: true };
}

server.tool('remove_transition', { transitionId: z.string() }, async (args) => {
  await handleRemoveTransition(args);
  return {
    content: [{ type: 'text', text: 'Transition removed successfully' }],
  };
});

async function handleAddKeyframe(args: any) {
  const timeline = getTimeline();
  let foundClip: Clip | null = null;
  for (const track of timeline.tracks) {
    const clip = track.clips.find(c => c.id === args.clipId);
    if (clip) {
      foundClip = clip;
      break;
    }
  }
  if (!foundClip) throw new Error(`Clip ${args.clipId} not found`);

  const trackName = `${args.property}Track`;
  let track = (foundClip as any)[trackName];
  if (!track) {
    track = { keyframes: [] };
    (foundClip as any)[trackName] = track;
  }

  const existingIndex = track.keyframes.findIndex((k: any) => k.frame === args.frame);
  const newKeyframe = {
    frame: args.frame,
    value: args.value,
    interpolation: args.interpolation,
  };

  if (existingIndex >= 0) {
    track.keyframes[existingIndex] = newKeyframe;
  } else {
    track.keyframes.push(newKeyframe);
    track.keyframes.sort((a: any, b: any) => a.frame - b.frame);
  }

  setTimeline(timeline);
  return newKeyframe;
}

server.tool(
  'add_keyframe',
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
  const timeline = getTimeline();
  let foundClip: Clip | null = null;
  for (const track of timeline.tracks) {
    const clip = track.clips.find(c => c.id === args.clipId);
    if (clip) {
      foundClip = clip;
      break;
    }
  }
  if (!foundClip) throw new Error(`Clip ${args.clipId} not found`);

  const trackName = `${args.property}Track`;
  const track = (foundClip as any)[trackName];
  if (track && track.keyframes[args.frameIndex]) {
    track.keyframes.splice(args.frameIndex, 1);
    setTimeline(timeline);
  }
  return { success: true };
}

server.tool(
  'remove_keyframe',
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
  const timeline = getTimeline();
  let foundClip: Clip | null = null;
  for (const track of timeline.tracks) {
    const clip = track.clips.find(c => c.id === args.clipId);
    if (clip) {
      foundClip = clip;
      break;
    }
  }
  if (!foundClip) throw new Error(`Clip ${args.clipId} not found`);

  foundClip.overlays = foundClip.overlays || [];
  const overlayId = `overlay-${Math.random().toString(36).substring(2, 9)}`;
  const newOverlay = {
    id: overlayId,
    enabled: true,
    opacity: 1.0,
    ...args.overlay,
  };
  foundClip.overlays.push(newOverlay);
  setTimeline(timeline);
  return newOverlay;
}

server.tool(
  'add_overlay',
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
  const timeline = getTimeline();
  let foundClip: Clip | null = null;
  for (const track of timeline.tracks) {
    const clip = track.clips.find(c => c.id === args.clipId);
    if (clip) {
      foundClip = clip;
      break;
    }
  }
  if (!foundClip) throw new Error(`Clip ${args.clipId} not found`);

  if (foundClip.overlays) {
    foundClip.overlays = foundClip.overlays.filter(o => o.id !== args.overlayId);
    setTimeline(timeline);
  }
  return { success: true };
}

server.tool(
  'remove_overlay',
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

server.tool('set_playhead', { frame: z.number().int() }, async (args) => {
  await handleSetPlayhead(args);
  return {
    content: [{ type: 'text', text: `Playhead set to frame ${args.frame}` }],
  };
});

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 3. AI PIPELINE TOOLS
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

server.tool(
  'transcribe_clip',
  {
    clipId: z.string(),
    language: z.string().optional(),
  },
  async ({ clipId, language }) => {
    const clipPath = getClipFilePath(clipId);
    const jobId = `transcribe-${Math.random().toString(36).substring(2, 9)}`;

    const result = await enqueue({
      jobId,
      type: 'transcribe',
      payload: { clipId, language },
      handler: async (job, broadcast) => {
        broadcast('job:progress', { jobId, stage: 'Extracting audio...', percent: 10 });
        const tempAudio = path.join(appEnv.getTempDir(), `${jobId}.wav`);
        await extractAudio(clipPath, tempAudio);

        broadcast('job:progress', { jobId, stage: 'Transcribing...', percent: 30 });
        const res = await transcribe(tempAudio, language);

        broadcast('job:progress', { jobId, stage: 'Indexing...', percent: 90 });
        const indexSegments = res.segments.map(seg => ({
          text: seg.text,
          startSec: seg.start,
          endSec: seg.end,
        }));
        
        const timeline = getTimeline();
        let foundClip: Clip | null = null;
        for (const track of timeline.tracks) {
          const clip = track.clips.find((c) => c.id === clipId);
          if (clip) {
            foundClip = clip;
            break;
          }
        }
        
        if (foundClip) {
          const { indexTranscript: idxTranscript } = require('../mediaIndex.service');
          idxTranscript(foundClip.mediaRef, indexSegments);
        }

        broadcast('job:progress', { jobId, stage: 'Done', percent: 100 });
        try { fs.unlinkSync(tempAudio); } catch {}
        return res;
      },
    }) as any;

    return {
      content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
    };
  }
);

server.tool(
  'apply_face_zoom',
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

server.tool('detect_beats', { clipId: z.string() }, async ({ clipId }) => {
  const clipPath = getClipFilePath(clipId);
  const tempAudio = path.join(appEnv.getTempDir(), `beats_${clipId}_${Date.now()}.wav`);
  await extractAudio(clipPath, tempAudio);

  const result = await detectBeats(tempAudio);
  try { fs.unlinkSync(tempAudio); } catch {}

  return {
    content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
  };
});

server.tool('separate_vocals', { clipId: z.string() }, async ({ clipId }) => {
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

server.tool('download_broll', { resultId: z.string() }, async ({ resultId }) => {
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

server.tool('download_sfx', { soundId: z.number().int() }, async ({ soundId }) => {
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
  `Render a custom motion graphic by submitting Remotion JSX component code.
  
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
  {
    clipId: z.string(),
    language: z.string().optional(),
  },
  async ({ clipId, language }) => {
    const clipPath = getClipFilePath(clipId);
    const track = await syncToWhisper(clipPath, language);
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
  'This tool returns context for YOU to reason over and create an edit plan. Analyze the transcript, scenes, beats, and instruction. Then call execute_plan with your decided steps. Use extended thinking if available — this is a complex reasoning task.',
  {
    instruction: z.string(),
    clipId: z.string().optional(),
    includeContext: z.boolean().default(true),
  },
  async ({ instruction, clipId, includeContext }) => {
    const result = await proposeEditPlan(instruction, clipId, includeContext);
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(result, null, 2),
        },
      ],
    };
  }
);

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
    const results = await executePlanSteps(steps);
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

server.tool('get_job_status', { jobId: z.string() }, async ({ jobId }) => {
  const active = getActiveJobs();
  const history = getJobHistory();

  const record = active.find(j => j.jobId === jobId) || history.find(j => j.jobId === jobId);
  if (!record) {
    return {
      content: [{ type: 'text', text: JSON.stringify({ status: 'unknown' }) }],
    };
  }

  return {
    content: [{ type: 'text', text: JSON.stringify(record, null, 2) }],
  };
});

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
