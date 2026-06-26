import { spawn, ChildProcess } from 'node:child_process';
import ffmpegStatic from 'ffmpeg-static';
const ffmpegPath = (ffmpegStatic as string || 'ffmpeg').replace('app.asar', 'app.asar.unpacked');
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { Timeline, Clip, Track } from '../../shared/types/timeline';
import { MediaManifest, resolveMediaPath } from '../projectStore.service';
import { appEnv } from './appEnv.service';

export interface ExportClipWithTransitions {
  clipPath: string;
  durationSec: number;
  trimStartSec: number;
  speed: number;
  volume: number;
  fadeInSec: number;
  fadeOutSec: number;
  hasAudio: boolean;
  transition?: {          // transition INTO this clip (from previous clip)
    type: string;
    durationSec: number;
    easing?: string;       // encoded into custom expr if not 'linear'
  };
}

// ─── Easing Expression Builder ───────────────────────────────────────────────

export function buildEasingExpr(transition: string, easing: string, duration: number): string {
  let eP = 'P';
  if (easing === 'ease-in') {
    eP = '(P*P)';
  } else if (easing === 'ease-out') {
    eP = '(P*(2-P))';
  } else if (easing === 'ease-in-out') {
    eP = 'if(lt(P,0.5),2*P*P,-1+(4-2*P)*P)';
  } else if (easing === 'bounce') {
    eP = 'if(lt(P,0.3636),7.5625*P*P,if(lt(P,0.7272),7.5625*(P-0.5454)*(P-0.5454)+0.75,if(lt(P,0.9090),7.5625*(P-0.8181)*(P-0.8181)+0.9375,7.5625*(P-0.9545)*(P-0.9545)+0.984375)))';
  } else if (easing === 'elastic') {
    eP = '(sin(13*PI/2*P)*pow(2,-10*P)+1)';
  }

  // base transition formulas
  switch (transition) {
    case 'wipeleft':
      return `if(gt(X,W*(1-${eP})),B,A)`;
    case 'wiperight':
      return `if(lt(X,W*${eP}),B,A)`;
    case 'slideup':
    case 'wipeup':
      return `if(gt(Y,H*(1-${eP})),B,A)`;
    case 'slidedown':
    case 'wipedown':
      return `if(lt(Y,H*${eP}),B,A)`;
    case 'fade':
    default:
      return `A*(1-${eP})+B*${eP}`;
  }
}

// ─── Filter Complex Builder ──────────────────────────────────────────────────

export function buildXfadeFilterComplex(
  clips: ExportClipWithTransitions[],
  outW: number,
  outH: number,
  fps: number,
  inputIndices: number[]
): { filterScript: string; outputLabel: string; audioOutputLabel: string } {
  let filterChain = '';

  // 1. Normalize each input video stream to the target fps, dimensions, and timebase
  for (let i = 0; i < clips.length; i++) {
    const inputIdx = inputIndices[i];
    filterChain += `[${inputIdx}:v]settb=AVTB,fps=${fps}/1,scale=${outW}:${outH}:force_original_aspect_ratio=decrease,pad=${outW}:${outH}:(ow-iw)/2:(oh-ih)/2,setsar=1[v${i}];\n`;
  }

  // 2. Chain xfade/concat between adjacent video clips
  let currentOutput = 'v0';
  let cumulativeOffset = 0;

  for (let i = 1; i < clips.length; i++) {
    const clip = clips[i];
    const prevClip = clips[i - 1];
    const t = clip.transition;

    if (t) {
      cumulativeOffset += prevClip.durationSec - t.durationSec;
      const transType = t.easing && t.easing !== 'linear' ? 'custom' : t.type;
      const exprParam = transType === 'custom' ? `:expr='${buildEasingExpr(t.type, t.easing!, t.durationSec)}'` : '';
      filterChain += `[${currentOutput}][v${i}]xfade=transition=${transType}:duration=${t.durationSec}:offset=${cumulativeOffset.toFixed(3)}${exprParam}[f${i}];\n`;
      currentOutput = `f${i}`;
    } else {
      filterChain += `[${currentOutput}][v${i}]concat=n=2:v=1:a=0[f${i}];\n`;
      currentOutput = `f${i}`;
      cumulativeOffset += prevClip.durationSec;
    }
  }

  // 3. Normalize each input audio stream (trim, speed, volume, delay/silence if needed)
  for (let i = 0; i < clips.length; i++) {
    const inputIdx = inputIndices[i];
    const clip = clips[i];

    if (clip.hasAudio) {
      let audioPart = `[${inputIdx}:a]atrim=start=${clip.trimStartSec.toFixed(4)}:duration=${clip.durationSec.toFixed(4)},asetpts=PTS-STARTPTS`;
      if (clip.speed !== 1.0) {
        audioPart += `,atempo=${clip.speed.toFixed(4)}`;
      }
      if (clip.volume !== 1.0) {
        audioPart += `,volume=${clip.volume.toFixed(4)}`;
      }
      if (clip.fadeInSec > 0) {
        audioPart += `,afade=t=in:st=0:d=${clip.fadeInSec.toFixed(4)}`;
      }
      if (clip.fadeOutSec > 0) {
        const fadeOutStart = clip.durationSec - clip.fadeOutSec;
        if (fadeOutStart > 0) {
          audioPart += `,afade=t=out:st=${fadeOutStart.toFixed(4)}:d=${clip.fadeOutSec.toFixed(4)}`;
        }
      }
      filterChain += `${audioPart}[a${i}];\n`;
    } else {
      // Generate silent audio of the same duration to keep audio stream aligned
      filterChain += `aevalsrc=0:d=${clip.durationSec.toFixed(4)}[a${i}];\n`;
    }
  }

  // 4. Chain acrossfade/concat between adjacent audio clips
  let currentAudioOutput = 'a0';
  for (let i = 1; i < clips.length; i++) {
    const clip = clips[i];
    const t = clip.transition;

    if (t) {
      // Use acrossfade for transitions
      filterChain += `[${currentAudioOutput}][a${i}]acrossfade=d=${t.durationSec.toFixed(3)}:c1=linear:c2=linear[af${i}];\n`;
      currentAudioOutput = `af${i}`;
    } else {
      // Concat audios
      filterChain += `[${currentAudioOutput}][a${i}]concat=n=2:v=0:a=1[af${i}];\n`;
      currentAudioOutput = `af${i}`;
    }
  }

  return {
    filterScript: filterChain,
    outputLabel: currentOutput,
    audioOutputLabel: currentAudioOutput,
  };
}

// ─── Export Settings & Resolution Dimensions ───────────────────────────────

function resolutionDimensions(
  resolution: string,
  timeline: Timeline
): { w: number; h: number } {
  switch (resolution) {
    case '4k':     return { w: 3840, h: 2160 };
    case '1080p':  return { w: 1920, h: 1080 };
    case '720p':   return { w: 1280, h: 720  };
    case 'source':
    default:       return { w: timeline.width, h: timeline.height };
  }
}

function toEven(n: number): number {
  return n % 2 === 0 ? n : n + 1;
}

// ─── Apply Transitions To Timeline ──────────────────────────────────────────

export async function applyTransitionsToTimeline(
  timeline: Timeline,
  manifest: MediaManifest,
  outputPath: string,
  settings: {
    format: 'mp4-h264' | 'mp4-h265';
    resolution: '1080p' | '720p' | '4k' | 'source';
    fps: number;
    videoBitrate: string;
    audioBitrate: string;
    startFrame?: number;
    endFrame?: number;
  },
  transitions: any[] = [],
  projectDir = '',
  onProgress?: (pct: number, stage: string) => void
): Promise<void> {
  const fps = settings.fps || 30;

  // Resolve output dimensions
  const dims = resolutionDimensions(settings.resolution, timeline);
  const outW = toEven(dims.w);
  const outH = toEven(dims.h);

  // Group track video clips
  const videoTracks = timeline.tracks.filter((t) => t.type === 'video' && !t.hidden);
  if (videoTracks.length === 0) {
    throw new Error('No video tracks available for export.');
  }

  // For this simplified pipeline, we'll build transitions for the primary video track.
  // Generally, xfade is applied to sequential clips in a single track.
  const track = videoTracks[0];
  const sortedClips = [...track.clips].sort((a, b) => a.startFrame - b.startFrame);
  if (sortedClips.length === 0) {
    throw new Error('No video clips found in primary track.');
  }

  if (onProgress) onProgress(5, 'Parsing clips and transitions...');

  // Build input files mapping & global input index list
  const inputPaths: string[] = [];
  const inputIndices: number[] = [];

  const getOrAddInput = (filePath: string) => {
    let idx = inputPaths.indexOf(filePath);
    if (idx === -1) {
      idx = inputPaths.length;
      inputPaths.push(filePath);
    }
    return idx;
  };

  const exportClips: ExportClipWithTransitions[] = [];

  for (let i = 0; i < sortedClips.length; i++) {
    const clip = sortedClips[i];
    let filePath = '';
    try {
      filePath = resolveMediaPath(clip.mediaRef, manifest, projectDir);
    } catch {
      throw new Error(`Could not resolve media path for clip: ${clip.name || clip.id}`);
    }

    const inputIdx = getOrAddInput(filePath);
    inputIndices.push(inputIdx);

    const durationSec = (clip.durationFrames / fps) / (clip.speed || 1.0);
    const trimStartSec = (clip.trimStartFrame / fps);
    const hasAudio = clip.mediaType === 'video';

    // Find if there is a transition into this clip from the previous clip
    let transition: any = undefined;
    if (i > 0) {
      const prevClip = sortedClips[i - 1];
      const match = transitions.find(
        (t: any) => t.betweenClipA === prevClip.id && t.betweenClipB === clip.id
      );
      if (match) {
        transition = {
          type: match.type,
          durationSec: match.durationFrames / fps,
          easing: match.easing,
        };
      }
    }

    exportClips.push({
      clipPath: filePath,
      durationSec,
      trimStartSec,
      speed: clip.speed || 1.0,
      volume: clip.volume ?? 1.0,
      fadeInSec: (clip.fadeInFrames || 0) / fps,
      fadeOutSec: (clip.fadeOutFrames || 0) / fps,
      hasAudio,
      transition,
    });
  }

  if (onProgress) onProgress(15, 'Building transition filter graph...');

  // Build filter_complex using buildXfadeFilterComplex
  const { filterScript, outputLabel, audioOutputLabel } = buildXfadeFilterComplex(
    exportClips,
    outW,
    outH,
    fps,
    inputIndices
  );

  const tmpFilterFile = path.join(os.tmpdir(), `clipai_xfade_filter_${Date.now()}.txt`);
  await fs.writeFile(tmpFilterFile, filterScript, 'utf-8');

  // Build FFmpeg command args
  const args: string[] = ['-y'];

  // Add all input files
  for (const fp of inputPaths) {
    args.push('-i', fp);
  }

  // filter script
  args.push('-filter_complex_script', tmpFilterFile);

  // Mappings
  args.push('-map', `[${outputLabel}]`);
  args.push('-map', `[${audioOutputLabel}]`);

  // Codec / Output parameters
  const codec = settings.format === 'mp4-h265' ? 'libx265' : 'libx264';
  args.push(
    '-c:v', codec,
    '-b:v', settings.videoBitrate || '8M',
    '-c:a', 'aac',
    '-b:a', settings.audioBitrate || '192k',
    '-r', String(fps),
    '-movflags', '+faststart',
    '-pix_fmt', 'yuv420p',
    outputPath
  );

  if (onProgress) onProgress(20, 'Encoding with FFmpeg...');

  // Spawn FFmpeg
  return new Promise<void>((resolve, reject) => {
    const proc = spawn(ffmpegPath, args);

    let stderrBuf = '';
    const totalDuration = exportClips.reduce((sum, c) => sum + c.durationSec, 0);
    const totalFrameCount = Math.ceil(totalDuration * fps);

    proc.stderr.on('data', (chunk: Buffer) => {
      stderrBuf += chunk.toString();
      const match = stderrBuf.match(/frame=\s*(\d+)/);
      if (match) {
        const frame = parseInt(match[1], 10);
        const pct = Math.min(99, Math.round((frame / totalFrameCount) * 78) + 20);
        if (onProgress) onProgress(pct, 'Encoding transitions...');
        stderrBuf = '';
      }
    });

    proc.on('close', async (code) => {
      try {
        await fs.unlink(tmpFilterFile);
      } catch {}

      if (code === 0) {
        if (onProgress) onProgress(100, 'Done');
        resolve();
      } else {
        reject(new Error(`FFmpeg transition export failed with exit code ${code}`));
      }
    });

    proc.on('error', async (err) => {
      try {
        await fs.unlink(tmpFilterFile);
      } catch {}
      reject(err);
    });
  });
}
