import path from 'node:path'
import fs from 'node:fs/promises'
import { appEnv } from './appEnv.service'

interface CacheEntry<T> {
  data: T
  expiresAt: number  // Unix ms
}

const CACHE_TTL = {
  pexels: 60 * 60 * 1000,          // 1 hour (conservative, quota is monthly)
  pixabay: 24 * 60 * 60 * 1000,    // 24 hours (required by Pixabay ToS)
  freesound: 30 * 60 * 1000,       // 30 minutes (daily quota is tighter)
}

export async function getCached<T>(key: string, ttlSource: keyof typeof CACHE_TTL): Promise<T | null> {
  const cacheFile = path.join(appEnv.getCacheDir(), `${key.replace(/[^a-z0-9]/gi, '_')}.json`)
  try {
    const raw = JSON.parse(await fs.readFile(cacheFile, 'utf-8')) as CacheEntry<T>
    if (Date.now() < raw.expiresAt) return raw.data
  } catch {}
  return null
}

export async function setCached<T>(key: string, data: T, ttlSource: keyof typeof CACHE_TTL): Promise<void> {
  const cacheFile = path.join(appEnv.getCacheDir(), `${key.replace(/[^a-z0-9]/gi, '_')}.json`)
  const entry: CacheEntry<T> = { data, expiresAt: Date.now() + CACHE_TTL[ttlSource] }
  await fs.mkdir(path.dirname(cacheFile), { recursive: true })
  await fs.writeFile(cacheFile, JSON.stringify(entry))
}
