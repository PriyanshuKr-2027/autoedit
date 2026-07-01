import * as path from 'path';
import * as fs from 'fs';
import * as crypto from 'crypto';
import { appEnv } from './appEnv.service';

const bundleCache = new Map<string, string>();
let isBundling = false;
let bundleQueue: ((url: string) => void)[] = [];

function getHash(content: string, width: number, height: number, fps: number, duration: number): string {
  return crypto.createHash('sha256')
    .update(`${content}_${width}_${height}_${fps}_${duration}`)
    .digest('hex');
}

export async function getBundleUrl(
  entryPath: string,
  entryCode: string,
  width: number,
  height: number,
  fps: number,
  duration: number
): Promise<string> {
  const hash = getHash(entryCode, width, height, fps, duration);
  if (bundleCache.has(hash)) {
    console.log(`[Remotion Cache] Cache hit for bundle ${hash}`);
    return bundleCache.get(hash)!;
  }

  if (isBundling) {
    return new Promise(resolve => bundleQueue.push(resolve));
  }

  isBundling = true;
  try {
    const { bundle } = require('@remotion/bundler');
    console.log(`[Remotion Cache] Cache miss. Bundling entry: ${entryPath}`);
    const serveUrl = await bundle(entryPath, () => {});
    bundleCache.set(hash, serveUrl);
    
    bundleQueue.forEach(r => r(serveUrl));
    bundleQueue = [];
    return serveUrl;
  } finally {
    isBundling = false;
  }
}

export async function prewarmBundle(): Promise<void> {
  console.log('[Remotion Cache] Pre-warming default bundle...');
  const tempDir = path.join(appEnv.getTempDir(), 'remotion_prewarm');
  if (!fs.existsSync(tempDir)) {
    fs.mkdirSync(tempDir, { recursive: true });
  }

  const compCode = `
import React from 'react';
export default function Comp() {
  return <div>Prewarm</div>;
}
`;
  const compPath = path.join(tempDir, 'Component.tsx');
  fs.writeFileSync(compPath, compCode, 'utf8');

  const entryCode = `
import { registerComposition } from 'remotion';
import Component from './Component';
registerComposition({
  id: 'dynamic-comp',
  component: Component,
  width: 1920,
  height: 1080,
  fps: 30,
  durationInFrames: 30,
});
`;
  const entryPath = path.join(tempDir, 'entry.tsx');
  fs.writeFileSync(entryPath, entryCode, 'utf8');

  try {
    await getBundleUrl(entryPath, entryCode, 1920, 1080, 30, 30);
    console.log('[Remotion Cache] Pre-warming complete');
  } catch (err: any) {
    console.warn('[Remotion Cache] Prewarm failed (non-fatal):', err.message);
  }
}
