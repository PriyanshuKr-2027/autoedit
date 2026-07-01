const MAX_CACHE_SIZE = 100;

const frameCache = new Map<string, ImageBitmap>();
const accessOrder: string[] = [];

export function getCachedFrame(mediaRef: string, frame: number): ImageBitmap | null {
  const key = `${mediaRef}_${frame}`;
  if (frameCache.has(key)) {
    const idx = accessOrder.indexOf(key);
    if (idx > -1) accessOrder.splice(idx, 1);
    accessOrder.push(key);
    return frameCache.get(key)!;
  }
  return null;
}

export function cacheFrame(mediaRef: string, frame: number, source: HTMLVideoElement | HTMLCanvasElement): void {
  const key = `${mediaRef}_${frame}`;
  if (frameCache.has(key)) return;

  try {
    createImageBitmap(source).then(bitmap => {
      if (frameCache.size >= MAX_CACHE_SIZE) {
        const oldestKey = accessOrder.shift();
        if (oldestKey) {
          const oldBitmap = frameCache.get(oldestKey);
          oldBitmap?.close();
          frameCache.delete(oldestKey);
        }
      }
      frameCache.set(key, bitmap);
      accessOrder.push(key);
    }).catch(() => {
      // Fail silently if bitmap creation fails
    });
  } catch {
    // createImageBitmap might fail if video frame is not ready
  }
}

export function clearFrameCache(): void {
  for (const bitmap of frameCache.values()) {
    bitmap.close();
  }
  frameCache.clear();
  accessOrder.length = 0;
}
