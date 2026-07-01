import * as fs from 'fs/promises';
import * as fsSync from 'fs';
import * as path from 'path';
import * as esbuild from 'esbuild';
import { appEnv } from './appEnv.service';
import { getTimeline, addClip, addTrack, getMediaManifest, getProjectDir } from '../timelineExecutor.service';
import { Clip } from '../../shared/types/timeline';
import { probeVideo } from './ffmpeg.service';
import { getBundleUrl } from './remotionBundleCache.service';

export interface RenderRemotionArgs {
  componentCode: string;
  durationFrames: number;
  fps?: number;
  width?: number;
  height?: number;
  props?: Record<string, any>;
  placeOnTimeline?: boolean;
  trackId?: string;
  startFrame?: number;
}

export interface RenderResult {
  success: boolean;
  assetId?: string;
  filePath?: string;
  error?: string;
}

export async function renderRemotionCode(args: RenderRemotionArgs): Promise<RenderResult> {
  const tempDir = path.join(appEnv.getTempDir(), `remotion_${Date.now()}`);
  await fs.mkdir(tempDir, { recursive: true });

  const componentPath = path.join(tempDir, 'Component.tsx');
  await fs.writeFile(componentPath, args.componentCode, 'utf8');

  // 1. Compile check using esbuild
  let compiledCode = '';
  try {
    const buildResult = await esbuild.build({
      entryPoints: [componentPath],
      bundle: true,
      write: false,
      external: ['react', 'remotion', '@remotion/motion-blur', 'react-dom'],
      format: 'esm',
      target: 'es2020',
      loader: {
        '.tsx': 'tsx',
        '.ts': 'ts',
        '.jsx': 'jsx',
        '.js': 'js',
      }
    });

    if (buildResult.outputFiles && buildResult.outputFiles.length > 0) {
      compiledCode = buildResult.outputFiles[0].text;
    } else {
      throw new Error('No compilation output produced');
    }
  } catch (err: any) {
    return {
      success: false,
      error: `Compilation Error:\n${err.message || err}`
    };
  }

  // 2. Sandbox validation on the compiled code
  try {
    checkSandbox(compiledCode);
  } catch (err: any) {
    return {
      success: false,
      error: `Sandbox Check Failed:\n${err.message || err}`
    };
  }

  // 3. Write entry.tsx and render
  const entryPath = path.join(tempDir, 'entry.tsx');
  const entryCode = `
import { registerComposition } from 'remotion';
import Component from './Component';

registerComposition({
  id: 'dynamic-comp',
  component: Component,
  width: ${args.width || 1920},
  height: ${args.height || 1080},
  fps: ${args.fps || 30},
  durationInFrames: ${args.durationFrames},
});
`;
  await fs.writeFile(entryPath, entryCode, 'utf8');

  let bundle: any;
  let selectComposition: any;
  let renderMedia: any;
  try {
    bundle = require('@remotion/bundler').bundle;
    selectComposition = require('@remotion/renderer').selectComposition;
    renderMedia = require('@remotion/renderer').renderMedia;
  } catch (e: any) {
    return {
      success: false,
      error: `Remotion dependencies are not installed on this system: ${e.message || e}`
    };
  }

  const outputPath = path.join(tempDir, `render_${Date.now()}.webm`);

  try {
    const bundleLocation = await getBundleUrl(
      entryPath,
      entryCode,
      args.width || 1920,
      args.height || 1080,
      args.fps || 30,
      args.durationFrames
    );
    const composition = await selectComposition({
      serveUrl: bundleLocation,
      id: 'dynamic-comp',
      inputProps: args.props || {},
    });

    await renderMedia({
      composition,
      serveUrl: bundleLocation,
      codec: 'vp8',
      outputLocation: outputPath,
      inputProps: args.props || {},
    });
  } catch (err: any) {
    return {
      success: false,
      error: `Rendering Error:\n${err.message || err}`
    };
  }

  // 4. Register external asset
  let assetId = '';
  try {
    assetId = await registerExternalAsset(outputPath, 'video');
  } catch (err: any) {
    return {
      success: false,
      error: `Manifest Registration Error:\n${err.message || err}`
    };
  }

  // 5. Place on timeline if requested
  if (args.placeOnTimeline) {
    try {
      const timeline = getTimeline();
      let targetTrackId = args.trackId;
      if (!targetTrackId) {
        const videoTrack = timeline.tracks.find(t => t.type === 'video');
        if (videoTrack) {
          targetTrackId = videoTrack.id;
        } else {
          const newTrack = addTrack('video', 'Motion Graphics');
          targetTrackId = newTrack.id;
        }
      }

      const clipId = `clip-${Math.random().toString(36).substring(2, 9)}`;
      const clip: Clip = {
        id: clipId,
        name: 'Remotion Graphic',
        mediaRef: assetId,
        mediaType: 'video',
        startFrame: args.startFrame ?? 0,
        durationFrames: args.durationFrames,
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
    } catch (err: any) {
      return {
        success: true,
        assetId,
        filePath: outputPath,
        error: `Placed on Timeline Failed:\n${err.message || err}`
      };
    }
  }

  return {
    success: true,
    assetId,
    filePath: outputPath
  };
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

export function checkSandbox(codeText: string): void {
  // Forbidden imports/requires
  const forbiddenModules = ['child_process', 'fs', 'fs/promises', 'net', 'http', 'https', 'dns', 'tls', 'cluster', 'readline', 'repl', 'path', 'os'];
  for (const mod of forbiddenModules) {
    const importRegex = new RegExp(`from\\s+['"\`]${mod}['"\`]`, 'i');
    if (importRegex.test(codeText)) {
      throw new Error(`Security sandbox violation: Forbidden import of module "${mod}"`);
    }
    const requireRegex = new RegExp(`require\\s*\\(\\s*['"\`]${mod}['"\`]\\s*\\)`, 'i');
    if (requireRegex.test(codeText)) {
      throw new Error(`Security sandbox violation: Forbidden require of module "${mod}"`);
    }
  }

  // Forbidden functions
  const forbiddenPatterns = [
    { pattern: /\beval\s*\(/i, message: 'Security sandbox violation: Forbidden use of eval()' },
    { pattern: /\bnew\s+Function\s*\(/i, message: 'Security sandbox violation: Forbidden use of new Function()' },
    { pattern: /\bfetch\s*\(/i, message: 'Security sandbox violation: Forbidden use of fetch()' },
    { pattern: /\bXMLHttpRequest\b/i, message: 'Security sandbox violation: Forbidden use of XMLHttpRequest' }
  ];

  for (const item of forbiddenPatterns) {
    if (item.pattern.test(codeText)) {
      throw new Error(item.message);
    }
  }

  // process.env outside allowed list
  const allowedEnv = new Set(['NODE_ENV']);
  if (codeText.includes('process.env')) {
    let match;
    const regex = /process\.env\.([a-zA-Z0-9_]+)|process\.env\[['"`]([a-zA-Z0-9_]+)['"`]\]/g;
    let count = 0;
    while ((match = regex.exec(codeText)) !== null) {
      count++;
      const key = match[1] || match[2];
      if (!allowedEnv.has(key)) {
        throw new Error(`Security sandbox violation: Forbidden environment variable access: process.env.${key}`);
      }
    }
    const matches = codeText.match(/process\.env/g) || [];
    if (matches.length > count) {
      throw new Error('Security sandbox violation: Forbidden raw access to process.env');
    }
  }
}
