import * as fs from 'fs';
import * as path from 'path';
import fetch from 'node-fetch';
import { appEnv } from './appEnv.service';
import { getKey } from './settings.service';
import { getTimeline, getMediaManifest, getProjectDir, addTrack, addClip } from '../timelineExecutor.service';
import { Clip } from '../../shared/types/timeline';
import { probeVideo } from './ffmpeg.service';

export interface GenerateAssetParams {
  prompt: string;
  type?: 'image' | 'video';
  durationSeconds?: number;
  aspectRatio?: '16:9' | '9:16' | '1:1';
  style?: string;
  filePath?: string;
  downloadUrl?: string;
  placeOnTimeline?: boolean;
  startFrame?: number;
  trackId?: string;
}

export interface GenerateAssetResult {
  success: boolean;
  assetId: string;
  filePath: string;
  provider: string;
  clip?: Clip;
}

async function downloadToTemp(url: string): Promise<string> {
  const tempDir = appEnv.getTempDir();
  const extension = url.toLowerCase().includes('.mp4') ? 'mp4' : url.toLowerCase().includes('.png') ? 'png' : url.toLowerCase().includes('.jpg') ? 'jpg' : 'mp4';
  const filename = `gen_${Date.now()}_${Math.random().toString(36).substring(2, 7)}.${extension}`;
  const localPath = path.join(tempDir, filename);

  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to download from URL: ${res.status} ${res.statusText}`);
  const buffer = await res.arrayBuffer();
  await fs.promises.writeFile(localPath, Buffer.from(buffer));
  return localPath;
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

async function placeOnTimeline(
  assetId: string,
  type: 'video' | 'audio' | 'image',
  durationSeconds: number,
  startFrame?: number,
  trackId?: string
): Promise<Clip> {
  const timeline = getTimeline();
  const manifest = getMediaManifest();
  let targetTrackId = trackId;
  const fps = timeline.fps || 30;

  if (!targetTrackId) {
    const trackType = type === 'audio' ? 'audio' : 'video';
    let track = timeline.tracks.find((t) => t.type === trackType);
    if (!track) {
      track = addTrack(trackType, type === 'audio' ? 'Audio 1' : 'Video 1');
    }
    targetTrackId = track.id;
  }

  const durationFrames = Math.round(durationSeconds * fps);
  const clipId = `clip-${Math.random().toString(36).substring(2, 9)}`;
  const clip: Clip = {
    id: clipId,
    name: manifest.assets[assetId]?.name || 'Generated Asset',
    mediaRef: assetId,
    mediaType: type === 'audio' ? 'audio' : type === 'image' ? 'image' : 'video',
    startFrame: startFrame ?? 0,
    durationFrames: durationFrames,
    trimStartFrame: 0,
    speed: 1.0,
    opacity: 1.0,
    volume: 1.0,
    fadeInFrames: 0,
    fadeOutFrames: 0,
    transform: { centerX: 0.5, centerY: 0.5, width: 1.0, height: 1.0, rotation: 0 },
    crop: { x: 0, y: 0, width: 1.0, height: 1.0 },
  };

  addClip(targetTrackId, clip);
  return clip;
}

async function importAndReturn(
  filePath: string,
  prompt: string,
  providerName: string,
  params: GenerateAssetParams
): Promise<GenerateAssetResult> {
  const type = params.type || 'video';
  const assetId = await registerExternalAsset(filePath, type);

  let clip: Clip | undefined;
  if (params.placeOnTimeline) {
    const duration = params.durationSeconds || 5;
    clip = await placeOnTimeline(assetId, type, duration, params.startFrame, params.trackId);
  }

  return {
    success: true,
    assetId,
    filePath,
    provider: providerName,
    clip,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Replicate & fal.ai Provider Implementations
// ─────────────────────────────────────────────────────────────────────────────

async function generateWithReplicate(params: GenerateAssetParams, apiKey: string): Promise<string> {
  const isVideo = params.type === 'video';
  
  // Choose model name based on type
  const model = isVideo 
    ? 'fofr/ltx-video' 
    : 'black-forest-labs/flux-schnell';

  const aspect = params.aspectRatio || '16:9';
  const width = aspect === '16:9' ? 1024 : aspect === '9:16' ? 576 : 768;
  const height = aspect === '16:9' ? 576 : aspect === '9:16' ? 1024 : 768;

  const input: any = {
    prompt: params.prompt,
  };

  if (isVideo) {
    input.aspect_ratio = aspect;
    input.duration_seconds = params.durationSeconds || 5;
  } else {
    input.width = width;
    input.height = height;
  }

  // Create Prediction
  const createRes = await fetch(`https://api.replicate.com/v1/models/${model}/predictions`, {
    method: 'POST',
    headers: {
      'Authorization': `Token ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ input }),
  });

  if (!createRes.ok) {
    const errText = await createRes.text();
    throw new Error(`Replicate API Error: ${createRes.status} ${errText}`);
  }

  let prediction = await createRes.json() as any;
  const id = prediction.id;

  // Poll Prediction Status
  const maxRetries = 60;
  for (let i = 0; i < maxRetries; i++) {
    await new Promise((resolve) => setTimeout(resolve, 2000));
    
    const pollRes = await fetch(`https://api.replicate.com/v1/predictions/${id}`, {
      headers: {
        'Authorization': `Token ${apiKey}`,
      },
    });

    if (!pollRes.ok) {
      throw new Error(`Replicate API Poll Error: ${pollRes.status}`);
    }

    prediction = await pollRes.json();
    if (prediction.status === 'succeeded') {
      const output = prediction.output;
      const url = Array.isArray(output) ? output[0] : output;
      if (!url) throw new Error('Replicate did not return any output URL');
      return downloadToTemp(url);
    } else if (prediction.status === 'failed') {
      throw new Error(`Replicate generation failed: ${prediction.error || 'Unknown error'}`);
    }
  }

  throw new Error('Replicate generation timed out');
}

async function generateWithFal(params: GenerateAssetParams, apiKey: string): Promise<string> {
  const isVideo = params.type === 'video';
  const endpoint = isVideo 
    ? 'fal-ai/fast-animatediff' 
    : 'fal-ai/flux/schnell';

  const aspect = params.aspectRatio || '16:9';
  const width = aspect === '16:9' ? 1024 : aspect === '9:16' ? 576 : 768;
  const height = aspect === '16:9' ? 576 : aspect === '9:16' ? 1024 : 768;

  const body: any = {
    prompt: params.prompt,
  };

  if (isVideo) {
    // fast-animatediff parameters
    body.image_size = aspect === '16:9' ? '16_9' : aspect === '9:16' ? '9_16' : '1_1';
  } else {
    // flux/schnell parameters
    body.image_size = { width, height };
  }

  // Queue Prediction
  const queueRes = await fetch(`https://queue.fal.run/${endpoint}`, {
    method: 'POST',
    headers: {
      'Authorization': `Key ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });

  if (!queueRes.ok) {
    const errText = await queueRes.text();
    throw new Error(`fal.ai API Error: ${queueRes.status} ${errText}`);
  }

  const queueInfo = await queueRes.json() as any;
  const statusUrl = queueInfo.status_url;

  // Poll fal.ai Status
  const maxRetries = 60;
  for (let i = 0; i < maxRetries; i++) {
    await new Promise((resolve) => setTimeout(resolve, 2000));

    const pollRes = await fetch(statusUrl, {
      headers: {
        'Authorization': `Key ${apiKey}`,
      },
    });

    if (!pollRes.ok) {
      throw new Error(`fal.ai API Poll Error: ${pollRes.status}`);
    }

    const statusInfo = await pollRes.json() as any;
    if (statusInfo.status === 'COMPLETED') {
      // Get result url
      const resVal = statusInfo.logs || statusInfo;
      // Fetch result if COMPLETED
      const responseRes = await fetch(queueInfo.response_url, {
        headers: {
          'Authorization': `Key ${apiKey}`,
        },
      });
      if (!responseRes.ok) {
        throw new Error(`fal.ai response retrieval failed: ${responseRes.status}`);
      }
      const result = await responseRes.json() as any;
      
      let url = '';
      if (isVideo) {
        url = result.video?.url || (result.outputs && result.outputs[0]?.file?.url) || '';
      } else {
        url = result.images && result.images[0]?.url || '';
      }

      if (!url) throw new Error('fal.ai did not return any output URL');
      return downloadToTemp(url);
    } else if (statusInfo.status === 'FAILED') {
      throw new Error(`fal.ai generation failed: ${statusInfo.error || 'Unknown error'}`);
    }
  }

  throw new Error('fal.ai generation timed out');
}

// ─────────────────────────────────────────────────────────────────────────────
// Primary Exported Flow
// ─────────────────────────────────────────────────────────────────────────────

export async function generateAsset(
  params: GenerateAssetParams,
  callerAgentId?: string
): Promise<GenerateAssetResult> {
  // Case 1: filePath provided and exists
  if (params.filePath && fs.existsSync(params.filePath)) {
    return importAndReturn(params.filePath, params.prompt, 'agent-provided', params);
  }

  // Case 2: downloadUrl provided
  if (params.downloadUrl) {
    const localPath = await downloadToTemp(params.downloadUrl);
    return importAndReturn(localPath, params.prompt, 'agent-provided-url', params);
  }

  // Case 3: Need to generate — check provider availability based on keys
  const replicateKey = await getKey('REPLICATE_API_KEY');
  const falKey = await getKey('FAL_API_KEY');

  const primaryProvider = getTimeline().fps ? (await import('./settings.service')).getSetting('primaryProvider') : 'auto';

  // Order providers based on configuration preference
  const order: Array<{ name: string; key: string | null; run: (p: any, k: string) => Promise<string> }> = [];
  
  const replicateItem = { name: 'replicate', key: replicateKey, run: generateWithReplicate };
  const falItem = { name: 'fal', key: falKey, run: generateWithFal };

  if (primaryProvider === 'replicate') {
    order.push(replicateItem, falItem);
  } else if (primaryProvider === 'fal') {
    order.push(falItem, replicateItem);
  } else {
    order.push(replicateItem, falItem);
  }

  // Run the first available provider
  for (const provider of order) {
    if (provider.key) {
      try {
        const localPath = await provider.run(params, provider.key);
        return importAndReturn(localPath, params.prompt, provider.name, params);
      } catch (err: any) {
        console.warn(`[AssetGenerator] ${provider.name} failed, trying next... Error:`, err.message || err);
      }
    }
  }

  // Neither provider worked/was configured
  throw new Error(
    'No generation provider available. ' +
    'Antigravity: generate the asset on your side and call this tool with filePath or downloadUrl. ' +
    'Or configure REPLICATE_API_KEY or FAL_API_KEY in ClipAI settings.'
  );
}
