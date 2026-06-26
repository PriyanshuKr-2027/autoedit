import * as os from 'os';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { app } from 'electron';

export interface LLMOptions {
  maxTokens?: number;
  preferSpeed?: boolean;
  preferReasoning?: boolean;
  jsonMode?: boolean;
  forceProvider?: string;
  signal?: AbortSignal;
  temperature?: number;
}

export class EncryptedStore {
  private _filePath: string | null = null;
  private _encryptionKey: string | null = null;

  private getFilePath(): string {
    if (!this._filePath) {
      this._filePath = path.join(app.getPath('userData'), 'config.json');
    }
    return this._filePath;
  }

  private getEncryptionKey(): string {
    if (!this._encryptionKey) {
      this._encryptionKey = this.getMachineId();
    }
    return this._encryptionKey;
  }

  private getMachineId(): string {
    try {
      const interfaces = os.networkInterfaces();
      for (const name of Object.keys(interfaces)) {
        for (const net of interfaces[name] || []) {
          if (!net.internal && net.mac && net.mac !== '00:00:00:00:00:00') {
            return crypto.createHash('sha256').update(net.mac).digest('hex');
          }
        }
      }
    } catch (e) {
      console.warn('Failed to get network interfaces for machine ID, using hostname:', e);
    }
    return crypto.createHash('sha256').update(os.hostname() || 'fallback-id').digest('hex');
  }

  private encrypt(text: string): string {
    const iv = crypto.randomBytes(16);
    const key = crypto.createHash('sha256').update(this.getEncryptionKey()).digest();
    const cipher = crypto.createCipheriv('aes-256-cbc', key, iv);
    let encrypted = cipher.update(text, 'utf8', 'hex');
    encrypted += cipher.final('hex');
    return iv.toString('hex') + ':' + encrypted;
  }

  private decrypt(text: string): string {
    try {
      const parts = text.split(':');
      if (parts.length !== 2) return '';
      const iv = Buffer.from(parts[0], 'hex');
      const encryptedText = Buffer.from(parts[1], 'hex');
      const key = crypto.createHash('sha256').update(this.getEncryptionKey()).digest();
      const decipher = crypto.createDecipheriv('aes-256-cbc', key, iv);
      let decrypted = decipher.update(encryptedText);
      decrypted = Buffer.concat([decrypted, decipher.final()]);
      return decrypted.toString('utf8');
    } catch (e) {
      console.error('Failed to decrypt settings:', e);
      return '';
    }
  }

  public get(key: string): any {
    const data = this.readAll();
    return data[key];
  }

  public set(key: string, value: any): void {
    const data = this.readAll();
    data[key] = value;
    this.writeAll(data);
  }

  public delete(key: string): void {
    const data = this.readAll();
    delete data[key];
    this.writeAll(data);
  }

  public getAll(): Record<string, any> {
    return this.readAll();
  }

  private readAll(): Record<string, any> {
    const filePath = this.getFilePath();
    if (!fs.existsSync(filePath)) {
      return {};
    }
    try {
      const raw = fs.readFileSync(filePath, 'utf8');
      if (!raw) return {};
      if (raw.trim().startsWith('{')) {
        return JSON.parse(raw);
      }
      const decrypted = this.decrypt(raw);
      return decrypted ? JSON.parse(decrypted) : {};
    } catch (e) {
      console.error('Error reading store file:', e);
      return {};
    }
  }

  private writeAll(data: Record<string, any>): void {
    const filePath = this.getFilePath();
    try {
      const serialized = JSON.stringify(data);
      const encrypted = this.encrypt(serialized);
      fs.writeFileSync(filePath, encrypted, 'utf8');
    } catch (e) {
      console.error('Error writing store file:', e);
    }
  }
}

export const store = new EncryptedStore();

export function getZenmuxKey(): string {
  return process.env.ZENMUX_API_KEY || store.get('zenmuxApiKey') || '';
}

export function getGroqKey(): string {
  return process.env.GROQ_API_KEY || process.env.VITE_GROQ_API_KEY || store.get('groqApiKey') || '';
}

export function getCerebrasKey(): string {
  return process.env.CEREBRAS_API_KEY || store.get('cerebrasApiKey') || '';
}

// Zenmux: Pay-As-You-Go key (sk-ai-v1-...). Requires account credits at zenmux.ai/billing.
async function zenmuxComplete(systemPrompt: string, userPrompt: string, opts: LLMOptions = {}): Promise<string> {
  const key = getZenmuxKey();
  if (!key) throw new Error('ZENMUX_API_KEY is not set');

  const res = await fetch('https://zenmux.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${key}`,
    },
    body: JSON.stringify({
      model: 'qwen/qwen3-max',  // Zenmux model slug — see zenmux.ai/models for options
      max_tokens: opts.maxTokens ?? 4096,
      temperature: opts.temperature,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt }
      ],
      ...(opts.jsonMode ? { response_format: { type: 'json_object' } } : {})
    }),
    signal: opts.signal
  });
  if (!res.ok) throw new Error(`Zenmux ${res.status}: ${await res.text()}`);
  const data = await res.json() as any;
  return data.choices[0].message.content.trim();
}

async function groqComplete(systemPrompt: string, userPrompt: string, opts: LLMOptions = {}): Promise<string> {
  const key = getGroqKey();
  if (!key) throw new Error('GROQ_API_KEY is not set');

  const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${key}`,
    },
    body: JSON.stringify({
      model: 'llama-3.3-70b-versatile',
      max_tokens: opts.maxTokens ?? 2000,
      temperature: opts.temperature ?? 0.3,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt }
      ],
      ...(opts.jsonMode ? { response_format: { type: 'json_object' } } : {})
    }),
    signal: opts.signal
  });
  if (!res.ok) throw new Error(`Groq ${res.status}: ${await res.text()}`);
  const data = await res.json() as any;
  return data.choices[0].message.content.trim();
}

// Cerebras: Available models are gpt-oss-120b and zai-glm-4.7 (as of June 2026)
async function cerebrasComplete(systemPrompt: string, userPrompt: string, opts: LLMOptions = {}): Promise<string> {
  const key = getCerebrasKey();
  if (!key) throw new Error('CEREBRAS_API_KEY is not set');

  const res = await fetch('https://api.cerebras.ai/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${key}`,
    },
    body: JSON.stringify({
      model: 'gpt-oss-120b',  // Updated: llama-3.3-70b no longer available on Cerebras
      max_tokens: opts.maxTokens ?? 2000,
      temperature: opts.temperature ?? 0.3,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt }
      ],
      ...(opts.jsonMode ? { response_format: { type: 'json_object' } } : {})
    }),
    signal: opts.signal
  });
  if (!res.ok) throw new Error(`Cerebras ${res.status}: ${await res.text()}`);
  const data = await res.json() as any;
  // gpt-oss-120b is a reasoning model — content may be in reasoning field
  const msg = data.choices[0].message;
  return (msg.content || msg.reasoning || '').trim();
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return Promise.race([
    promise,
    new Promise<never>((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))
  ]);
}

/**
 * Main completion function utilizing fallback chain.
 */
export async function llmComplete(
  systemPrompt: string,
  userPrompt: string,
  opts: LLMOptions = {}
): Promise<{ text: string; provider: string }> {
  let sysPrompt = systemPrompt;
  if (opts.jsonMode) {
    sysPrompt += "\nRespond with valid JSON only. No markdown, no explanation, no backticks.";
  }

  const errors: string[] = [];

  let providers: string[] = [];
  if (opts.forceProvider) {
    providers = [opts.forceProvider];
  } else {
    const primaryLlmSetting = store.get('primaryLlm') || 'auto';
    if (primaryLlmSetting !== 'auto') {
      providers.push(primaryLlmSetting);
      if (primaryLlmSetting !== 'zenmux') providers.push('zenmux');
      if (primaryLlmSetting !== 'groq') providers.push('groq');
      if (primaryLlmSetting !== 'cerebras') providers.push('cerebras');
    } else {
      // Groq is primary (free tier, fast). Cerebras is secondary (fast inference).
      // Zenmux is tertiary (requires paid credits — top up at zenmux.ai/billing).
      const preferSpeed = opts.preferSpeed ?? false;
      if (preferSpeed) {
        providers = ['groq', 'cerebras', 'zenmux'];
      } else {
        providers = ['groq', 'cerebras', 'zenmux'];
      }
    }
  }

  for (const provider of providers) {
    try {
      let resultPromise: Promise<string>;
      if (provider === 'zenmux') {
        resultPromise = zenmuxComplete(sysPrompt, userPrompt, opts);
      } else if (provider === 'groq') {
        resultPromise = groqComplete(sysPrompt, userPrompt, opts);
      } else if (provider === 'cerebras') {
        resultPromise = cerebrasComplete(sysPrompt, userPrompt, opts);
      } else {
        continue;
      }

      const text = await withTimeout(resultPromise, 15000);
      return { text, provider };
    } catch (err: any) {
      errors.push(`${provider}: ${err.message}`);
    }
  }

  throw new Error(`All LLM providers failed:\n${errors.join('\n')}`);
}

export function cleanJsonText(content: string): string {
  if (!content) return '[]';
  let cleaned = content.trim();
  if (cleaned.startsWith('```json')) {
    cleaned = cleaned.replace(/^```json/, '').replace(/```$/, '').trim();
  } else if (cleaned.startsWith('```')) {
    cleaned = cleaned.replace(/^```/, '').replace(/```$/, '').trim();
  }
  return cleaned;
}

/**
 * Viral short-form clip detection from transcript.
 */
export async function detectClips(transcript: string, instruction?: string): Promise<any> {
  const systemPrompt = `You are a viral short-form content expert for Indian social media.
Find 5-8 engaging 30-60 second segments. Return ONLY valid JSON array.
Format: [{"start": number, "end": number, "title": "string", "hook": "string", "score": number, "reason": "string"}]
start/end in seconds, score 1-10.`;

  let userPrompt = `Transcript:\n${transcript}`;
  if (instruction) {
    userPrompt += `\n\nUser editing instruction: ${instruction}`;
  }

  const { text } = await llmComplete(systemPrompt, userPrompt, {
    preferReasoning: true,
    maxTokens: 2000,
    jsonMode: true
  });

  const cleaned = cleanJsonText(text);
  return JSON.parse(cleaned);
}
