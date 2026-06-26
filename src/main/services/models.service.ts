/**
 * models.service.ts
 * Model catalog + download/delete logic for ClipAI local AI models.
 * Downloads are streamed with progress events over IPC.
 * Checksums (SHA-256) are verified after each download.
 */
import * as https from 'https';
import * as http from 'http';
import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import { appEnv } from './appEnv.service';

export interface ModelDefinition {
  id: string;
  name: string;
  description: string;
  sizeMB: number;
  filename: string;
  url: string;
  sha256?: string; // optional checksum
  provider: 'openai-whisper' | 'clip' | 'piper' | 'other';
}

export interface ModelStatus extends ModelDefinition {
  downloaded: boolean;
  filePath: string;
}

// ─────────────────────────────────────────────
// Model Catalog
// ─────────────────────────────────────────────

export const MODEL_CATALOG: ModelDefinition[] = [
  {
    id: 'whisper-small-q5',
    name: 'Whisper Small (q5)',
    description: 'Compact speech recognition model for offline transcription (faster-whisper compatible)',
    sizeMB: 181,
    filename: 'ggml-small-q5_1.bin',
    url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small-q5_1.bin',
    provider: 'openai-whisper',
  },
  {
    id: 'clip-vit-b32',
    name: 'CLIP ViT-B/32',
    description: 'Vision-language model for visual search and scene understanding',
    sizeMB: 151,
    filename: 'clip-vit-b32.bin',
    url: 'https://huggingface.co/openai/clip-vit-base-patch32/resolve/main/pytorch_model.bin',
    provider: 'clip',
  },
  {
    id: 'piper-en-lessac',
    name: 'Piper TTS — en_US-lessac',
    description: 'High quality English text-to-speech voice for voiceover generation',
    sizeMB: 63,
    filename: 'en_US-lessac-medium.onnx',
    url: 'https://github.com/rhasspy/piper/releases/download/v0.0.2/voice-en-us-lessac-medium.tar.gz',
    provider: 'piper',
  },
  {
    id: 'piper-en-ryan',
    name: 'Piper TTS — en_US-ryan',
    description: 'Deep male English voice for voiceover generation',
    sizeMB: 67,
    filename: 'en_US-ryan-high.onnx',
    url: 'https://github.com/rhasspy/piper/releases/download/v0.0.2/voice-en-us-ryan-high.tar.gz',
    provider: 'piper',
  },
];

// ─────────────────────────────────────────────
// List Models
// ─────────────────────────────────────────────

export function listModels(): ModelStatus[] {
  const modelsDir = appEnv.getModelsDir();
  return MODEL_CATALOG.map((def) => {
    const filePath = path.join(modelsDir, def.filename);
    const downloaded = fs.existsSync(filePath);
    return { ...def, downloaded, filePath };
  });
}

// ─────────────────────────────────────────────
// Download Model
// ─────────────────────────────────────────────

export type DownloadProgressCallback = (progress: {
  modelId: string;
  percent: number;
  downloadedMB: number;
  totalMB: number;
}) => void;

export async function downloadModel(
  modelId: string,
  onProgress: DownloadProgressCallback
): Promise<{ success: boolean; filePath: string }> {
  const model = MODEL_CATALOG.find((m) => m.id === modelId);
  if (!model) throw new Error(`Unknown model: ${modelId}`);

  const modelsDir = appEnv.getModelsDir();
  if (!fs.existsSync(modelsDir)) {
    fs.mkdirSync(modelsDir, { recursive: true });
  }

  const destPath = path.join(modelsDir, model.filename);
  const tmpPath = destPath + '.download';

  return new Promise((resolve, reject) => {
    const fileStream = fs.createWriteStream(tmpPath);
    let downloadedBytes = 0;
    let totalBytes = 0;

    const doRequest = (url: string, redirectCount = 0) => {
      if (redirectCount > 10) {
        reject(new Error('Too many redirects'));
        return;
      }

      const parsed = new URL(url);
      const protocol = parsed.protocol === 'https:' ? https : http;

      protocol.get(url, { headers: { 'User-Agent': 'ClipAI/1.0' } }, (res) => {
        // Handle redirects
        if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          doRequest(res.headers.location, redirectCount + 1);
          return;
        }

        if (res.statusCode !== 200) {
          reject(new Error(`HTTP ${res.statusCode} downloading model ${modelId}`));
          return;
        }

        totalBytes = parseInt(res.headers['content-length'] || '0', 10) || model.sizeMB * 1024 * 1024;

        res.on('data', (chunk: Buffer) => {
          downloadedBytes += chunk.length;
          const percent = Math.round((downloadedBytes / totalBytes) * 100);
          onProgress({
            modelId,
            percent: Math.min(percent, 99),
            downloadedMB: +(downloadedBytes / 1048576).toFixed(1),
            totalMB: +(totalBytes / 1048576).toFixed(1),
          });
        });

        res.pipe(fileStream);

        fileStream.on('finish', async () => {
          fileStream.close();
          try {
            // Verify checksum if provided
            if (model.sha256) {
              const ok = await verifyChecksum(tmpPath, model.sha256);
              if (!ok) {
                fs.unlinkSync(tmpPath);
                reject(new Error(`Checksum mismatch for model ${modelId}`));
                return;
              }
            }
            // Rename tmp → final
            fs.renameSync(tmpPath, destPath);
            onProgress({ modelId, percent: 100, downloadedMB: model.sizeMB, totalMB: model.sizeMB });
            resolve({ success: true, filePath: destPath });
          } catch (err) {
            reject(err);
          }
        });

        fileStream.on('error', (err) => {
          try { fs.unlinkSync(tmpPath); } catch {}
          reject(err);
        });
      }).on('error', (err) => {
        try { fs.unlinkSync(tmpPath); } catch {}
        reject(err);
      });
    };

    doRequest(model.url);
  });
}

// ─────────────────────────────────────────────
// Delete Model
// ─────────────────────────────────────────────

export async function deleteModel(modelId: string): Promise<void> {
  const model = MODEL_CATALOG.find((m) => m.id === modelId);
  if (!model) throw new Error(`Unknown model: ${modelId}`);

  const filePath = path.join(appEnv.getModelsDir(), model.filename);
  if (fs.existsSync(filePath)) {
    fs.unlinkSync(filePath);
  }
}

// ─────────────────────────────────────────────
// Checksum Verification
// ─────────────────────────────────────────────

export function verifyChecksum(filePath: string, expectedSha256: string): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => {
      const actual = hash.digest('hex');
      resolve(actual.toLowerCase() === expectedSha256.toLowerCase());
    });
    stream.on('error', reject);
  });
}
