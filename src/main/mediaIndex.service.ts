import { app, BrowserWindow } from 'electron';
import * as path from 'path';
import * as fs from 'fs';
import * as https from 'https';
import { spawn } from 'child_process';
import ffmpegStatic from 'ffmpeg-static';
const ffmpegPath = (ffmpegStatic as string || 'ffmpeg').replace('app.asar', 'app.asar.unpacked');
import * as ort from 'onnxruntime-node';
let RawImage: any = null;
let AutoTokenizer: any = null;

async function loadTransformers() {
  if (!RawImage || !AutoTokenizer) {
    const transformers = await Function('return import("@xenova/transformers")')();
    RawImage = transformers.RawImage;
    AutoTokenizer = transformers.AutoTokenizer;
  }
}

export interface TranscriptSegment {
  text: string;
  startSec: number;
  endSec: number;
}

export interface TranscriptMatch {
  assetId: string;
  text: string;
  startSec: number;
  endSec: number;
  score: number;
}

export interface VisualMatch {
  assetId: string;
  frame: number;
  timestamp: number;
  score: number;
}

export interface SearchResult {
  assetId: string;
  assetName: string;
  timestamp: number;
  durationSec: number;
  previewThumbnail?: string;
  score: number;
  matchType: 'visual' | 'transcript';
  mediaType?: 'video' | 'audio' | 'image';
}

const MODEL_URL = 'https://huggingface.co/Xenova/clip-vit-base-patch32/resolve/main/onnx/model_quantized.onnx';

const inMemoryTranscripts = new Map<string, TranscriptSegment[]>();
let onnxSession: ort.InferenceSession | null = null;
let tokenizer: any = null;

/**
 * Returns paths for model and indexes
 */
export function getPaths() {
  const userData = app.getPath('userData');
  const modelsDir = path.join(userData, 'models');
  const modelPath = path.join(modelsDir, 'clip-vit-base-patch32.onnx');
  const indexDir = path.join(userData, 'index');
  const tempFramesDir = path.join(userData, 'temp_frames');
  return { modelsDir, modelPath, indexDir, tempFramesDir };
}

/**
 * Reloads all existing transcript JSON files from disk into memory
 */
export function initializeMediaIndex(): void {
  const { indexDir } = getPaths();
  if (!fs.existsSync(indexDir)) {
    fs.mkdirSync(indexDir, { recursive: true });
  }

  try {
    const files = fs.readdirSync(indexDir);
    for (const file of files) {
      if (file.endsWith('.transcript.json')) {
        const assetId = file.replace('.transcript.json', '');
        const filePath = path.join(indexDir, file);
        try {
          const content = fs.readFileSync(filePath, 'utf8');
          inMemoryTranscripts.set(assetId, JSON.parse(content));
        } catch (err) {
          console.error(`Failed to load transcript index for asset ${assetId}:`, err);
        }
      }
    }
    console.log(`Loaded ${inMemoryTranscripts.size} transcripts into memory.`);
  } catch (err) {
    console.error('Failed to initialize media index transcripts:', err);
  }
}

/**
 * Check if the CLIP ONNX model is available locally
 */
export function isModelDownloaded(): boolean {
  const { modelPath } = getPaths();
  return fs.existsSync(modelPath);
}

/**
 * Downloads the CLIP ONNX model from Hugging Face, reporting progress via callback and IPC
 */
export function downloadModel(onProgress?: (pct: number) => void): Promise<void> {
  const { modelPath } = getPaths();
  if (isModelDownloaded()) {
    return Promise.resolve();
  }

  return new Promise((resolve, reject) => {
    const destDir = path.dirname(modelPath);
    fs.mkdirSync(destDir, { recursive: true });

    const tempDestPath = modelPath + '.tmp';
    const file = fs.createWriteStream(tempDestPath);

    function get(url: string) {
      https.get(url, (res) => {
        if (res.statusCode === 301 || res.statusCode === 302) {
          const redirectUrl = res.headers.location;
          if (!redirectUrl) {
            reject(new Error(`Redirect status ${res.statusCode} without location header`));
            return;
          }
          get(redirectUrl);
          return;
        }

        if (res.statusCode !== 200) {
          reject(new Error(`Failed to download model: status code ${res.statusCode}`));
          return;
        }

        const totalBytes = parseInt(res.headers['content-length'] || '0', 10);
        let downloadedBytes = 0;

        res.on('data', (chunk) => {
          downloadedBytes += chunk.length;
          file.write(chunk);
          if (totalBytes > 0) {
            const percent = Math.round((downloadedBytes / totalBytes) * 100);
            if (onProgress) onProgress(percent);
            broadcastDownloadProgress(percent);
          }
        });

        res.on('end', () => {
          file.end();
          try {
            if (fs.existsSync(modelPath)) {
              fs.unlinkSync(modelPath);
            }
            fs.renameSync(tempDestPath, modelPath);
            resolve();
          } catch (renameErr) {
            reject(renameErr);
          }
        });

        res.on('error', (err) => {
          file.end();
          fs.unlink(tempDestPath, () => {});
          reject(err);
        });
      }).on('error', (err) => {
        file.end();
        fs.unlink(tempDestPath, () => {});
        reject(err);
      });
    }

    get(MODEL_URL);
  });
}

function broadcastDownloadProgress(pct: number) {
  const windows = BrowserWindow.getAllWindows();
  for (const win of windows) {
    if (win && win.webContents) {
      win.webContents.send('model:downloadProgress', { pct });
    }
  }
}

export function broadcastDownloadRequired() {
  const windows = BrowserWindow.getAllWindows();
  for (const win of windows) {
    if (win && win.webContents) {
      win.webContents.send('model:downloadRequired');
    }
  }
}

/**
 * Lazy loads the ONNX session
 */
async function getOnnxSession(): Promise<ort.InferenceSession> {
  if (!onnxSession) {
    const { modelPath } = getPaths();
    if (!isModelDownloaded()) {
      throw new Error('Model is not downloaded. Please download it first.');
    }
    // Load model using CPU execution provider (default for onnxruntime-node CPU)
    onnxSession = await ort.InferenceSession.create(modelPath, {
      executionProviders: ['cpu'],
    });
  }
  return onnxSession;
}

/**
 * Lazy loads the tokenizer
 */
async function getTokenizer(): Promise<any> {
  await loadTransformers();
  if (!tokenizer) {
    tokenizer = await AutoTokenizer.from_pretrained('Xenova/clip-vit-base-patch32');
  }
  return tokenizer;
}

/**
 * Helper to escape regex special characters
 */
function escapeRegExp(string: string) {
  return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Helper to compute L2 Norm and normalize a vector
 */
export function l2Normalize(vector: Float32Array): Float32Array {
  let sum = 0;
  for (let i = 0; i < vector.length; i++) {
    sum += vector[i] * vector[i];
  }
  const norm = Math.sqrt(sum);
  if (norm === 0) return vector;
  const normalized = new Float32Array(vector.length);
  for (let i = 0; i < vector.length; i++) {
    normalized[i] = vector[i] / norm;
  }
  return normalized;
}

/**
 * Helper to compute dot product of two normalized vectors (cosine similarity)
 */
export function dotProduct(a: Float32Array, b: Float32Array): number {
  let dot = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
  }
  return dot;
}

// ─────────────────────────────────────────────────────────────────────────────
// TRANSCRIPTION INDEXING & SEARCH
// ─────────────────────────────────────────────────────────────────────────────

export function indexTranscript(assetId: string, transcript: TranscriptSegment[]): void {
  inMemoryTranscripts.set(assetId, transcript);

  const { indexDir } = getPaths();
  if (!fs.existsSync(indexDir)) {
    fs.mkdirSync(indexDir, { recursive: true });
  }

  const filePath = path.join(indexDir, `${assetId}.transcript.json`);
  fs.writeFileSync(filePath, JSON.stringify(transcript, null, 2), 'utf8');
}

export function searchTranscripts(query: string): TranscriptMatch[] {
  const queryLower = query.toLowerCase().trim();
  if (!queryLower) return [];

  const matches: TranscriptMatch[] = [];
  for (const [assetId, segments] of inMemoryTranscripts.entries()) {
    for (const seg of segments) {
      const textLower = seg.text.toLowerCase();
      if (textLower.includes(queryLower)) {
        const wordRegex = new RegExp(`\\b${escapeRegExp(queryLower)}\\b`, 'i');
        const score = wordRegex.test(textLower) ? 1.0 : 0.5;
        matches.push({
          assetId,
          text: seg.text,
          startSec: seg.startSec,
          endSec: seg.endSec,
          score,
        });
      }
    }
  }

  return matches.sort((a, b) => b.score - a.score).slice(0, 20);
}

// ─────────────────────────────────────────────────────────────────────────────
// VISUAL INDEXING & SEARCH
// ─────────────────────────────────────────────────────────────────────────────

interface FFmpegFrameMeta {
  frame: number;
  timestamp: number;
}

/**
 * Spawns FFmpeg to extract frames and parse their timestamps from showinfo output
 */
function runFFmpegFrameExtraction(
  filePath: string,
  tempDir: string,
  mode: 'scene' | 'fallback'
): Promise<FFmpegFrameMeta[]> {
  return new Promise((resolve) => {
    // Clear directory first
    if (fs.existsSync(tempDir)) {
      try {
        fs.rmSync(tempDir, { recursive: true, force: true });
      } catch (e) {}
    }
    fs.mkdirSync(tempDir, { recursive: true });

    const filter = mode === 'scene' ? 'select=gt(scene\\,0.3),showinfo' : 'fps=1/5,showinfo';
    const ffmpegArgs = [
      '-i',
      filePath,
      '-vf',
      filter,
      '-vsync',
      'vfr',
      path.join(tempDir, 'frame_%04d.png'),
    ];

    const ffmpeg = spawn(ffmpegPath, ffmpegArgs);
    const results: FFmpegFrameMeta[] = [];
    let stderrBuffer = '';

    ffmpeg.stderr.on('data', (data) => {
      stderrBuffer += data.toString();
      let lineEndIndex;
      while ((lineEndIndex = stderrBuffer.indexOf('\n')) !== -1) {
        const line = stderrBuffer.substring(0, lineEndIndex);
        stderrBuffer = stderrBuffer.substring(lineEndIndex + 1);

        // Match showinfo logs:
        // [Parsed_showinfo_1 @ 00000...] n:   0 pts:   1536 pts_time:0.12     pos:    54271 ...
        if (line.includes('Parsed_showinfo')) {
          const match = line.match(/n:\s*(\d+)\s+pts:\s*\d+\s+pts_time:\s*([\d.]+)/);
          if (match) {
            results.push({
              frame: parseInt(match[1], 10) + 1, // FFmpeg frame filenames frame_0001 start at 1
              timestamp: parseFloat(match[2]),
            });
          }
        }
      }
    });

    ffmpeg.on('close', (code) => {
      resolve(results);
    });

    ffmpeg.on('error', () => {
      resolve([]);
    });
  });
}

/**
 * Extracts and embeds video frames using scene detection or 5s fallback
 */
export async function indexVideoFrames(assetId: string, filePath: string): Promise<void> {
  const { tempFramesDir, indexDir } = getPaths();
  const assetTempDir = path.join(tempFramesDir, assetId);

  // 1. Scene detection frame extraction
  console.log(`Visual Indexing [${assetId}]: Running scene detection frame extraction...`);
  let frameMeta = await runFFmpegFrameExtraction(filePath, assetTempDir, 'scene');

  // 2. Fallback to 5 seconds interval if no frames found
  if (frameMeta.length === 0) {
    console.log(`Visual Indexing [${assetId}]: No scenes detected. Running 5-second interval fallback...`);
    frameMeta = await runFFmpegFrameExtraction(filePath, assetTempDir, 'fallback');
  }

  if (frameMeta.length === 0) {
    console.warn(`Visual Indexing [${assetId}]: FFmpeg extracted 0 frames.`);
    return;
  }

  // 3. Process each frame PNG and run ONNX session
  await loadTransformers();
  const session = await getOnnxSession();
  const embeddingsList: Float32Array[] = [];
  const processedMeta: FFmpegFrameMeta[] = [];

  const mean = [0.48145466, 0.4578275, 0.40821073];
  const std = [0.26862954, 0.26130258, 0.27577711];

  for (const meta of frameMeta) {
    const frameName = `frame_${meta.frame.toString().padStart(4, '0')}.png`;
    const framePath = path.join(assetTempDir, frameName);
    if (!fs.existsSync(framePath)) continue;

    try {
      // Load and resize image to 224x224 using transformers RawImage
      const image = await RawImage.read(framePath);
      const resized = await image.resize(224, 224);

      // Preprocess image
      const pixelValues = new Float32Array(3 * 224 * 224);
      const data = resized.data;
      const channels = resized.channels;

      for (let i = 0; i < 224 * 224; i++) {
        const r = data[i * channels];
        const g = data[i * channels + 1];
        const b = data[i * channels + 2];

        pixelValues[i] = (r / 255.0 - mean[0]) / std[0];
        pixelValues[224 * 224 + i] = (g / 255.0 - mean[1]) / std[1];
        pixelValues[2 * 224 * 224 + i] = (b / 255.0 - mean[2]) / std[2];
      }

      // Prepare inputs
      const feeds: Record<string, ort.Tensor> = {};
      feeds['pixel_values'] = new ort.Tensor('float32', pixelValues, [1, 3, 224, 224]);
      feeds['input_ids'] = new ort.Tensor('int64', new BigInt64Array(77).fill(0n), [1, 77]);
      feeds['attention_mask'] = new ort.Tensor('int64', new BigInt64Array(77).fill(0n), [1, 77]);

      // Run inference
      const results = await session.run(feeds);
      const rawEmbed = results['image_embeds'].data as Float32Array;

      // Normalize and store
      const normEmbed = l2Normalize(rawEmbed);
      embeddingsList.push(normEmbed);
      processedMeta.push(meta);
    } catch (err) {
      console.error(`Failed to process frame ${frameName}:`, err);
    }
  }

  // 4. Save embeddings and timestamps to disk
  if (embeddingsList.length > 0) {
    if (!fs.existsSync(indexDir)) {
      fs.mkdirSync(indexDir, { recursive: true });
    }

    // Binary file representation
    const binSize = embeddingsList.length * 512 * 4;
    const binBuffer = Buffer.alloc(binSize);
    for (let idx = 0; idx < embeddingsList.length; idx++) {
      const offset = idx * 512 * 4;
      const view = new DataView(binBuffer.buffer, binBuffer.byteOffset + offset, 512 * 4);
      const embed = embeddingsList[idx];
      for (let i = 0; i < 512; i++) {
        view.setFloat32(i * 4, embed[i], true); // Little endian
      }
    }

    const binPath = path.join(indexDir, `${assetId}.embeddings.bin`);
    fs.writeFileSync(binPath, binBuffer);

    // Timestamps json
    const timestampsPath = path.join(indexDir, `${assetId}.timestamps.json`);
    fs.writeFileSync(timestampsPath, JSON.stringify(processedMeta, null, 2), 'utf8');

    console.log(`Visual Indexing [${assetId}]: Saved ${embeddingsList.length} embeddings.`);
  }

  // 5. Clean up temporary directory
  try {
    fs.rmSync(assetTempDir, { recursive: true, force: true });
  } catch (e) {}
}

export async function searchVisual(query: string): Promise<VisualMatch[]> {
  const queryText = query.trim();
  if (!queryText) return [];

  // 1. Get query text embedding
  const session = await getOnnxSession();
  const tokenHelper = await getTokenizer();

  const tokens = await tokenHelper(queryText, { padding: true, truncation: true });
  const inputIds = BigInt64Array.from(tokens.input_ids.data);
  const attentionMask = BigInt64Array.from(tokens.attention_mask.data);

  // Pad or truncate to length 77
  const paddedInputIds = new BigInt64Array(77).fill(0n);
  const paddedAttentionMask = new BigInt64Array(77).fill(0n);
  for (let i = 0; i < Math.min(77, inputIds.length); i++) {
    paddedInputIds[i] = inputIds[i];
    paddedAttentionMask[i] = attentionMask[i];
  }

  const feeds: Record<string, ort.Tensor> = {};
  feeds['input_ids'] = new ort.Tensor('int64', paddedInputIds, [1, 77]);
  feeds['attention_mask'] = new ort.Tensor('int64', paddedAttentionMask, [1, 77]);
  feeds['pixel_values'] = new ort.Tensor('float32', new Float32Array(1 * 3 * 224 * 224).fill(0), [1, 3, 224, 224]);

  const results = await session.run(feeds);
  const rawQueryEmbed = results['text_embeds'].data as Float32Array;
  const normQueryEmbed = l2Normalize(rawQueryEmbed);

  // 2. Scan all stored embeddings
  const { indexDir } = getPaths();
  const matches: VisualMatch[] = [];

  if (!fs.existsSync(indexDir)) {
    return [];
  }

  const files = fs.readdirSync(indexDir);
  for (const file of files) {
    if (file.endsWith('.embeddings.bin')) {
      const assetId = file.replace('.embeddings.bin', '');
      const binPath = path.join(indexDir, file);
      const tsPath = path.join(indexDir, `${assetId}.timestamps.json`);

      if (!fs.existsSync(tsPath)) continue;

      try {
        const binBuffer = fs.readFileSync(binPath);
        const floatCount = binBuffer.length / 4;
        const embeddings = new Float32Array(binBuffer.buffer, binBuffer.byteOffset, floatCount);

        const frameMeta: FFmpegFrameMeta[] = JSON.parse(fs.readFileSync(tsPath, 'utf8'));
        const frameCount = Math.min(frameMeta.length, embeddings.length / 512);

        for (let idx = 0; idx < frameCount; idx++) {
          const offset = idx * 512;
          const frameEmbed = embeddings.subarray(offset, offset + 512);
          const score = dotProduct(normQueryEmbed, frameEmbed);

          matches.push({
            assetId,
            frame: frameMeta[idx].frame,
            timestamp: frameMeta[idx].timestamp,
            score,
          });
        }
      } catch (err) {
        console.error(`Failed to search visual embeddings for asset ${assetId}:`, err);
      }
    }
  }

  // Sort and slice top 20
  return matches.sort((a, b) => b.score - a.score).slice(0, 20);
}

// ─────────────────────────────────────────────────────────────────────────────
// UNIFIED SEARCH
// ─────────────────────────────────────────────────────────────────────────────

export async function search(
  query: string,
  mode: 'visual' | 'transcript' | 'both'
): Promise<SearchResult[]> {
  const queryText = query.trim();
  if (!queryText) return [];

  const resultsMap = new Map<string, SearchResult>();

  // Helper to fetch details from the loaded project assets
  // We can hook into timelineExecutor or projectStore. We import timelineExecutor's methods.
  let manifest: any = { assets: {} };
  try {
    const { getMediaManifest } = require('./timelineExecutor.service');
    manifest = getMediaManifest() || { assets: {} };
  } catch (err) {
    console.error('Failed to require getMediaManifest in search:', err);
  }

  // 1. Run transcript search
  if (mode === 'transcript' || mode === 'both') {
    const matches = searchTranscripts(queryText);
    for (const m of matches) {
      const asset = manifest.assets[m.assetId] || {};
      const assetName = asset.name || `Asset ${m.assetId}`;
      const durationSec = asset.duration || 0;
      const previewThumbnail = asset.thumbnailBase64;
      const mediaType = asset.mediaType || 'video';

      const key = `${m.assetId}-${m.startSec.toFixed(1)}`;
      resultsMap.set(key, {
        assetId: m.assetId,
        assetName,
        timestamp: m.startSec,
        durationSec,
        previewThumbnail,
        score: m.score,
        matchType: 'transcript',
        mediaType,
      });
    }
  }

  // 2. Run visual search
  if (mode === 'visual' || mode === 'both') {
    if (isModelDownloaded()) {
      try {
        const matches = await searchVisual(queryText);
        for (const m of matches) {
          const asset = manifest.assets[m.assetId] || {};
          const assetName = asset.name || `Asset ${m.assetId}`;
          const durationSec = asset.duration || 0;
          const previewThumbnail = asset.thumbnailBase64;
          const mediaType = asset.mediaType || 'video';

          const key = `${m.assetId}-${m.timestamp.toFixed(1)}`;
          const existing = resultsMap.get(key);

          // If visual match matches a transcript match, keep the higher score
          if (!existing || m.score > existing.score) {
            resultsMap.set(key, {
              assetId: m.assetId,
              assetName,
              timestamp: m.timestamp,
              durationSec,
              previewThumbnail,
              score: m.score,
              matchType: 'visual',
              mediaType,
            });
          }
        }
      } catch (err) {
        console.error('Visual search failed:', err);
      }
    }
  }

  const mergedList = Array.from(resultsMap.values());
  return mergedList.sort((a, b) => b.score - a.score);
}
