import * as fs from 'fs/promises';
import * as path from 'path';
import { pathToFileURL } from 'url';
import { Clip } from '../../shared/types/timeline';
import { MotionGraphic } from '../../shared/types/motionGraphic';

export interface BakeMotionGraphicParams {
  graphic: MotionGraphic;
  clip: Clip;
  fps: number;
  canvasWidth: number;
  canvasHeight: number;
  outputDir: string;
}

type RenderMedia = (options: Record<string, unknown>) => Promise<void>;

function loadRenderMedia(): RenderMedia {
  try {
    // Optional dependency: production installs can provide @remotion/renderer.
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const renderer = require('@remotion/renderer');
    if (typeof renderer.renderMedia === 'function') {
      return renderer.renderMedia as RenderMedia;
    }
  } catch {
    // Fall through to the explicit error below.
  }

  throw new Error(
    'Motion graphic export requires @remotion/renderer. Install Remotion renderer or provide a compatible renderMedia implementation.'
  );
}

function resolveRemotionBundlePath(): string {
  const envPath = process.env.CLIPAI_REMOTION_BUNDLE;
  if (envPath) return envPath;

  const candidates = [
    path.join(process.cwd(), 'dist', 'renderer', 'index.html'),
    path.join(process.cwd(), 'dist', 'index.html'),
    path.join(process.cwd(), 'index.html'),
  ];

  return pathToFileURL(candidates[0]).toString();
}

export async function bakeMotionGraphic(params: BakeMotionGraphicParams): Promise<string> {
  await fs.mkdir(params.outputDir, { recursive: true });

  const outputPath = path.join(params.outputDir, `mg_${params.clip.id}.webm`);
  const renderMedia = loadRenderMedia();
  const durationFrames = params.clip.durationFrames;

  await renderMedia({
    composition: {
      id: 'MotionGraphicComposition',
      component: 'MotionGraphicComposition',
      durationInFrames: durationFrames,
      fps: params.fps,
      width: params.canvasWidth,
      height: params.canvasHeight,
      defaultProps: { graphic: params.graphic, fps: params.fps },
    },
    serveUrl: resolveRemotionBundlePath(),
    codec: 'vp8',
    outputLocation: outputPath,
    chromiumOptions: { gl: 'angle' },
    onProgress: ({ progress }: { progress: number }) => {
      console.log(`MG bake: ${Math.round(progress * 100)}%`);
    },
  });

  return outputPath;
}
