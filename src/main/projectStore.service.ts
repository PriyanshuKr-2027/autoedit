import * as fs from 'fs/promises';
import * as path from 'path';
import { Timeline } from '../shared/types/timeline';

export interface MediaAssetSource {
  type: 'external';
  absolutePath: string;
}

export interface MediaAssetSourceProject {
  type: 'project';
  relativePath: string;
}

export interface MediaManifestAsset {
  source: MediaAssetSource | MediaAssetSourceProject;
  name: string;
  mediaType: 'video' | 'audio' | 'image';
  sourceWidth: number;
  sourceHeight: number;
  duration: number;
  fps: number;
  thumbnailBase64?: string;
}

export interface MediaManifest {
  assets: Record<string, MediaManifestAsset>;
}

export async function saveProject(
  projectDir: string,
  timeline: Timeline,
  manifest: MediaManifest
): Promise<void> {
  // Ensure the project directory and the media subdirectory exist
  await fs.mkdir(projectDir, { recursive: true });
  await fs.mkdir(path.join(projectDir, 'media'), { recursive: true });

  // Write timeline.json
  await fs.writeFile(
    path.join(projectDir, 'timeline.json'),
    JSON.stringify(timeline, null, 2),
    'utf-8'
  );

  // Write media.json
  await fs.writeFile(
    path.join(projectDir, 'media.json'),
    JSON.stringify(manifest, null, 2),
    'utf-8'
  );
}

export async function loadProject(
  projectDir: string
): Promise<{ timeline: Timeline; manifest: MediaManifest; projectDir: string }> {
  const timelinePath = path.join(projectDir, 'timeline.json');
  const manifestPath = path.join(projectDir, 'media.json');

  let timelineRaw: string;
  let manifestRaw: string;

  try {
    timelineRaw = await fs.readFile(timelinePath, 'utf-8');
  } catch {
    throw new Error(`Could not read timeline.json from: ${timelinePath}`);
  }

  try {
    manifestRaw = await fs.readFile(manifestPath, 'utf-8');
  } catch {
    throw new Error(`Could not read media.json from: ${manifestPath}`);
  }

  const timeline: Timeline = JSON.parse(timelineRaw);
  const manifest: MediaManifest = JSON.parse(manifestRaw);

  // Validate: all non-text mediaRef IDs in timeline must exist in the manifest
  const manifestIds = new Set(Object.keys(manifest.assets));
  for (const track of timeline.tracks) {
    for (const clip of track.clips) {
      if (clip.mediaType !== 'text' && clip.mediaType !== 'motionGraphic' && !manifestIds.has(clip.mediaRef)) {
        throw new Error(
          `Validation failed: clip "${clip.id}" references mediaRef "${clip.mediaRef}" which is not in the media manifest.`
        );
      }
    }
  }

  return { timeline, manifest, projectDir };
}

export function resolveMediaPath(
  assetId: string,
  manifest: MediaManifest,
  projectDir: string
): string {
  const asset = manifest.assets[assetId];
  if (!asset) {
    throw new Error(`Asset ID "${assetId}" not found in manifest.`);
  }

  if (asset.source.type === 'external') {
    return asset.source.absolutePath;
  } else {
    return path.join(projectDir, asset.source.relativePath);
  }
}
