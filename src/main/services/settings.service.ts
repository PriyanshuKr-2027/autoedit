/**
 * settings.service.ts
 * Centralized settings management for ClipAI.
 * API keys are stored in the existing AES-256 EncryptedStore (machine-keyed).
 * Non-sensitive settings use the same store under a `prefs:` namespace.
 */
import { store, llmComplete } from './llmRouter.service';
import fetch from 'node-fetch';

// ─────────────────────────────────────────────
// API Key management (treated like OS keychain)
// ─────────────────────────────────────────────

const KEY_NAMES = [
  'ANTHROPIC_API_KEY',
  'GROQ_API_KEY',
  'CEREBRAS_API_KEY',
  'ELEVENLABS_API_KEY',
  'PEXELS_API_KEY',
  'PIXABAY_API_KEY',
  'FREESOUND_API_KEY',
  'GOOGLE_FONTS_API_KEY',
  'REPLICATE_API_KEY',
  'FAL_API_KEY',
  'ZENMUX_API_KEY',
] as const;

export type ApiKeyName = typeof KEY_NAMES[number];

export async function getKey(name: string): Promise<string | null> {
  const val = store.get(`key:${name}`);
  // Also check legacy plain names used by other parts of the codebase
  const legacyMap: Record<string, string> = {
    GROQ_API_KEY: 'groqApiKey',
    CEREBRAS_API_KEY: 'cerebrasApiKey',
    FREESOUND_API_KEY: 'freesoundApiKey',
    PEXELS_API_KEY: 'pexelsApiKey',
    ANTHROPIC_API_KEY: 'anthropicApiKey',
    ELEVENLABS_API_KEY: 'elevenLabsApiKey',
    PIXABAY_API_KEY: 'pixabayApiKey',
    GOOGLE_FONTS_API_KEY: 'googleFontsApiKey',
    REPLICATE_API_KEY: 'replicateApiKey',
    FAL_API_KEY: 'falApiKey',
    ZENMUX_API_KEY: 'zenmuxApiKey',
  };
  if (val) return String(val);
  if (legacyMap[name]) {
    const legacy = store.get(legacyMap[name]);
    if (legacy) return String(legacy);
  }
  // Also check environment variables as a fallback
  const envMap: Record<string, string> = {
    GROQ_API_KEY: process.env.GROQ_API_KEY || process.env.VITE_GROQ_API_KEY || '',
    CEREBRAS_API_KEY: process.env.CEREBRAS_API_KEY || '',
    ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY || '',
    ELEVENLABS_API_KEY: process.env.ELEVENLABS_API_KEY || '',
    PEXELS_API_KEY: process.env.PEXELS_API_KEY || '',
    PIXABAY_API_KEY: process.env.PIXABAY_API_KEY || '',
    FREESOUND_API_KEY: process.env.FREESOUND_API_KEY || '',
    GOOGLE_FONTS_API_KEY: process.env.GOOGLE_FONTS_API_KEY || '',
    REPLICATE_API_KEY: process.env.REPLICATE_API_KEY || '',
    FAL_API_KEY: process.env.FAL_API_KEY || process.env.FAL_KEY || '',
    ZENMUX_API_KEY: process.env.ZENMUX_API_KEY || '',
  };
  return envMap[name] || null;
}

export async function setKey(name: string, value: string): Promise<void> {
  store.set(`key:${name}`, value);
  // Also write legacy key for backward compat
  const legacyMap: Record<string, string> = {
    GROQ_API_KEY: 'groqApiKey',
    CEREBRAS_API_KEY: 'cerebrasApiKey',
    FREESOUND_API_KEY: 'freesoundApiKey',
    PEXELS_API_KEY: 'pexelsApiKey',
    ANTHROPIC_API_KEY: 'anthropicApiKey',
    ELEVENLABS_API_KEY: 'elevenLabsApiKey',
    PIXABAY_API_KEY: 'pixabayApiKey',
    GOOGLE_FONTS_API_KEY: 'googleFontsApiKey',
    REPLICATE_API_KEY: 'replicateApiKey',
    FAL_API_KEY: 'falApiKey',
    ZENMUX_API_KEY: 'zenmuxApiKey',
  };
  if (legacyMap[name]) {
    store.set(legacyMap[name], value);
  }
}

export async function deleteKey(name: string): Promise<void> {
  store.delete(`key:${name}`);
  const legacyMap: Record<string, string> = {
    GROQ_API_KEY: 'groqApiKey',
    CEREBRAS_API_KEY: 'cerebrasApiKey',
    FREESOUND_API_KEY: 'freesoundApiKey',
    PEXELS_API_KEY: 'pexelsApiKey',
    ANTHROPIC_API_KEY: 'anthropicApiKey',
    ELEVENLABS_API_KEY: 'elevenLabsApiKey',
    PIXABAY_API_KEY: 'pixabayApiKey',
    GOOGLE_FONTS_API_KEY: 'googleFontsApiKey',
    REPLICATE_API_KEY: 'replicateApiKey',
    FAL_API_KEY: 'falApiKey',
    ZENMUX_API_KEY: 'zenmuxApiKey',
  };
  if (legacyMap[name]) {
    store.delete(legacyMap[name]);
  }
}

// ─────────────────────────────────────────────
// Non-sensitive preferences
// ─────────────────────────────────────────────

export interface AppSettings {
  primaryLLM: 'auto' | 'claude' | 'groq' | 'cerebras' | 'zenmux';
  defaultExportFormat: 'mp4-h264' | 'mp4-h265';
  defaultResolution: '1080p' | '720p' | '4k' | 'source';
  theme: 'dark';
  autoIndexOnImport: boolean;
  defaultProjectDir?: string;
  primaryProvider?: 'auto' | 'replicate' | 'fal';
}

const DEFAULTS: AppSettings = {
  primaryLLM: 'auto',
  defaultExportFormat: 'mp4-h264',
  defaultResolution: '1080p',
  theme: 'dark',
  autoIndexOnImport: true,
  primaryProvider: 'auto',
};

export function getSetting(key: string): any {
  const val = store.get(key);
  if (val !== undefined && val !== null) return val;
  return (DEFAULTS as any)[key] ?? null;
}

export function setSetting(key: string, value: any): void {
  store.set(key, value);
}

export function getAllSettings(): Record<string, any> {
  const all = store.getAll();
  // Merge with defaults so missing keys have sensible values
  return { ...DEFAULTS, ...all };
}

// ─────────────────────────────────────────────
// Provider test
// ─────────────────────────────────────────────

export type ProviderName = 'groq' | 'cerebras' | 'anthropic' | 'replicate' | 'fal';

export async function testProvider(provider: ProviderName): Promise<{ ok: boolean; latencyMs: number; error?: string }> {
  const t0 = Date.now();
  try {
    if (provider === 'replicate') {
      const key = await getKey('REPLICATE_API_KEY');
      if (!key) throw new Error('REPLICATE_API_KEY not configured');
      const res = await fetch('https://api.replicate.com/v1/predictions', {
        headers: { Authorization: `Token ${key}` },
      });
      if (res.status === 401 || res.status === 403) {
        throw new Error('Invalid Replicate API Key');
      }
      return { ok: true, latencyMs: Date.now() - t0 };
    }

    if (provider === 'fal') {
      const key = await getKey('FAL_API_KEY');
      if (!key) throw new Error('FAL_API_KEY not configured');
      const res = await fetch('https://queue.fal.run/', {
        headers: { Authorization: `Key ${key}` },
      });
      if (res.status === 401 || res.status === 403) {
        throw new Error('Invalid fal.ai API Key');
      }
      return { ok: true, latencyMs: Date.now() - t0 };
    }

    const { text } = await llmComplete(
      'You are a connectivity test agent.',
      'Respond with exactly the word "ONLINE" and nothing else.',
      { forceProvider: provider as any, maxTokens: 10 }
    );
    const latencyMs = Date.now() - t0;
    const ok = typeof text === 'string' && text.trim().length > 0;
    return { ok, latencyMs };
  } catch (err: any) {
    return { ok: false, latencyMs: Date.now() - t0, error: err.message };
  }
}
