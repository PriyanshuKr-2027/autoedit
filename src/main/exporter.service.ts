import { spawn, ChildProcess } from 'child_process';
import ffmpegStatic from 'ffmpeg-static';
const ffmpegPath = (ffmpegStatic as string || 'ffmpeg').replace('app.asar', 'app.asar.unpacked');
import * as fs from 'fs/promises';
import * as fsSync from 'fs';
import * as path from 'path';
import * as os from 'os';
import { Timeline, Clip, Track } from '../shared/types/timeline';
import { MediaManifest, resolveMediaPath } from './projectStore.service';
import { resolveFontPath } from './services/fonts.service';
import { buildOverlayFilters } from './services/overlayExporter.service';
import { bakeMotionGraphic } from './services/motionGraphicBaker.service';
import { renderCaptions } from './services/captionRenderer.service';

// ─────────────────────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────────────────────

export interface ExportSettings {
  format: 'mp4-h264' | 'mp4-h265';
  resolution: '1080p' | '720p' | '4k' | 'source';
  fps: number;
  videoBitrate: string;   // e.g. '8M'
  audioBitrate: string;   // e.g. '192k'
  startFrame?: number;    // range export
  endFrame?: number;
  burnCaptions?: boolean;
  bakeMotionGraphics?: boolean;
  includeMotionBlur?: boolean;
}

export interface ExportParams {
  timeline: Timeline;
  manifest: MediaManifest;
  projectDir: string;
  outputPath: string;
  settings: ExportSettings;
  onProgress: (percent: number, stage: string) => void;
  transitions?: any[];
  subtitleSegments?: any[];
  subtitleStyleName?: string;
}

// ─────────────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────────────

function resolutionDimensions(
  setting: ExportSettings['resolution'],
  timeline: Timeline
): { w: number; h: number } {
  switch (setting) {
    case '4k':     return { w: 3840, h: 2160 };
    case '1080p':  return { w: 1920, h: 1080 };
    case '720p':   return { w: 1280, h: 720  };
    case 'source':
    default:       return { w: timeline.width, h: timeline.height };
  }
}

/** Round up to nearest even number (FFmpeg requirement for most codecs) */
function toEven(n: number): number {
  return n % 2 === 0 ? n : n + 1;
}

/** Escape single-quotes inside FFmpeg drawtext strings */
function escapeDrawtext(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/:/g, '\\:');
}

/** Try to find a usable system font file path for drawtext */
function findSystemFont(): string | null {
  const candidates = [
    'C:/Windows/Fonts/arial.ttf',
    'C:/Windows/Fonts/Arial.ttf',
    'C:/Windows/Fonts/segoeui.ttf',
    '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
    '/usr/share/fonts/dejavu/DejaVuSans.ttf',
    '/Library/Fonts/Arial.ttf',
    '/System/Library/Fonts/Helvetica.ttc',
  ];
  for (const p of candidates) {
    if (fsSync.existsSync(p)) return p;
  }
  return null;
}

function convertRgbaToFFmpeg(rgbaStr: string): string {
  if (!rgbaStr || rgbaStr === 'transparent') return '0x000000@0';
  const matches = rgbaStr.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)/);
  if (matches) {
    const r = parseInt(matches[1]).toString(16).padStart(2, '0');
    const g = parseInt(matches[2]).toString(16).padStart(2, '0');
    const b = parseInt(matches[3]).toString(16).padStart(2, '0');
    const a = matches[4] !== undefined ? parseFloat(matches[4]) : 1.0;
    return `0x${r}${g}${b}@${a}`;
  }
  return rgbaStr.replace('#', '0x');
}

function parseTextShadow(shadowStr: string) {
  if (!shadowStr) return null;
  const firstShadow = shadowStr.split(',')[0].trim();
  const parts = firstShadow.split(/\s+(?![^(]*\))/);
  let color = '#000000';
  const lengths: number[] = [];
  for (const part of parts) {
    if (part.includes('(') || part.startsWith('#') || isNaN(parseFloat(part))) {
      color = part;
    } else {
      lengths.push(parseFloat(part));
    }
  }
  if (lengths.length < 2) return null;
  return {
    offsetX: lengths[0],
    offsetY: lengths[1],
    blur: lengths.length >= 3 ? lengths[2] : 0,
    color
  };
}

interface MediaEntry {
  inputIdx: number;
  filePath: string;
  hasVideo: boolean;
  hasAudio: boolean;
}

export interface MotionGraphicInput {
  clipId: string;
  inputIdx: number;
  startSec: number;
  endSec: number;
}

export function buildFilterComplex(params: {
  timeline: Timeline;
  manifest: MediaManifest;
  projectDir: string;
  outW: number;
  outH: number;
  fps: number;
  startSec: number;
  durationSec: number;
  mediaMap: Map<string, MediaEntry>;
  motionGraphicInputs?: MotionGraphicInput[];
}): { filterScript: string; videoOut: string; audioOuts: string[] } {
  const { timeline, outW, outH, fps, startSec, durationSec, mediaMap, motionGraphicInputs = [] } = params;
  const parts: string[] = [];
  const trackClipLabels = new Map<string, { label: string; clip: Clip }[]>();
  let hasAnyVideoClips = false;
  const audioClipLabels: string[] = [];
  const fontFile = findSystemFont();

  const anyVideoSolo = timeline.tracks.some((t) => t.type === 'video' && t.solo);
  const anyAudioSolo = timeline.tracks.some((t) => t.type === 'audio' && t.solo);

  // ── 1. Process each clip in each track ────────────────────────────────────
  for (const track of timeline.tracks) {
    if (track.hidden) continue;
    if (track.isGroup) continue;

    // Check if parent group is hidden
    const parentGroup = timeline.tracks.find(
      (t) => t.isGroup && t.groupedTrackIds?.includes(track.id)
    );
    if (parentGroup && parentGroup.hidden) continue;

    // Respect soloing
    if (track.type === 'video' && anyVideoSolo && !track.solo) continue;
    if (track.type === 'audio' && anyAudioSolo && !track.solo) continue;

    for (const clip of track.clips) {
      // Skip clips outside the export range
      const clipStartSec = clip.startFrame / fps;
      const clipEndSec = (clip.startFrame + clip.durationFrames) / fps;
      if (clipEndSec <= startSec || clipStartSec >= startSec + durationSec) continue;

      const safeId = clip.id.replace(/[^a-zA-Z0-9]/g, '_');

      // ── VIDEO / IMAGE clips ───────────────────────────────────────────────
      if (
        track.type === 'video' &&
        (clip.mediaType === 'video' || clip.mediaType === 'image')
      ) {
        const entry = mediaMap.get(clip.mediaRef);
        if (!entry) continue;

        const trimStartSec = clip.trimStartFrame / fps;
        const clipDurSec   = clip.durationFrames / fps / clip.speed;

        // Scale to clip's transform dimensions on canvas
        const clipW = toEven(Math.round(clip.transform.width  * outW));
        const clipH = toEven(Math.round(clip.transform.height * outH));

        let chain = `[${entry.inputIdx}:v]`;

        // trim
        if (clip.mediaType === 'video') {
          chain += `trim=start=${trimStartSec.toFixed(4)}:duration=${clipDurSec.toFixed(4)},setpts=PTS-STARTPTS`;
          // speed
          if (clip.speed !== 1.0) {
            chain += `,setpts=${(1 / clip.speed).toFixed(4)}*PTS`;
          }
        } else {
          // image — loop for duration
          chain += `loop=loop=-1:size=1,trim=duration=${clipDurSec.toFixed(4)},setpts=PTS-STARTPTS`;
        }

        // scale
        chain += `,scale=${clipW}:${clipH}`;

        // rotation (FFmpeg rotate filter works in radians)
        if (clip.transform.rotation !== 0) {
          const radians = (clip.transform.rotation * Math.PI / 180).toFixed(6);
          chain += `,rotate=${radians}:fillcolor=black@0`;
        }

        // opacity
        if (clip.opacity < 1) {
          chain += `,format=rgba,colorchannelmixer=aa=${clip.opacity.toFixed(3)}`;
        }

        // fade in / out
        const fadeInSec  = clip.fadeInFrames  / fps;
        const fadeOutSec = clip.fadeOutFrames / fps;
        const fadeOutStartSec = clipDurSec - fadeOutSec;
        if (fadeInSec > 0) {
          chain += `,fade=t=in:st=0:d=${fadeInSec.toFixed(4)}:alpha=1`;
        }
        if (fadeOutSec > 0 && fadeOutStartSec > 0) {
          chain += `,fade=t=out:st=${fadeOutStartSec.toFixed(4)}:d=${fadeOutSec.toFixed(4)}:alpha=1`;
        }

        const hasOverlays = clip.overlays && clip.overlays.some((o) => o.enabled);
        if (hasOverlays) {
          const preFxLabel = `v${safeId}_prefx`;
          chain += `[${preFxLabel}]`;
          parts.push(chain);

          const { filters: fxFilters } = buildOverlayFilters(
            clip,
            preFxLabel,
            fps,
            outW,
            outH,
            `v${safeId}`
          );
          parts.push(...fxFilters);
        } else {
          chain += `[v${safeId}]`;
          parts.push(chain);
        }

        if (!trackClipLabels.has(track.id)) {
          trackClipLabels.set(track.id, []);
        }
        trackClipLabels.get(track.id)!.push({ label: `v${safeId}`, clip });
        hasAnyVideoClips = true;
      }

      // ── AUDIO clips ───────────────────────────────────────────────────────
      if (
        !track.muted &&
        clip.mediaType === 'audio' &&
        track.type === 'audio'
      ) {
        const entry = mediaMap.get(clip.mediaRef);
        if (!entry || !entry.hasAudio) continue;

        const trimStartSec = clip.trimStartFrame / fps;
        const clipDurSec   = clip.durationFrames / fps;

        let chain = `[${entry.inputIdx}:a]`;
        chain += `atrim=start=${trimStartSec.toFixed(4)}:duration=${clipDurSec.toFixed(4)},asetpts=PTS-STARTPTS`;

        // speed via atempo (supports 0.5–2.0; chain multiple for wider range)
        if (clip.speed !== 1.0) {
          const s = Math.max(0.5, Math.min(2.0, clip.speed));
          chain += `,atempo=${s.toFixed(4)}`;
        }

        // volume
        chain += `,volume=${clip.volume.toFixed(4)}`;

        // fade in / out
        const fadeInSec  = clip.fadeInFrames  / fps;
        const fadeOutSec = clip.fadeOutFrames / fps;
        const clipDurSecAudio = clip.durationFrames / fps;
        if (fadeInSec > 0) {
          chain += `,afade=t=in:st=0:d=${fadeInSec.toFixed(4)}`;
        }
        if (fadeOutSec > 0) {
          const fadeOutStart = clipDurSecAudio - fadeOutSec;
          if (fadeOutStart > 0) {
            chain += `,afade=t=out:st=${fadeOutStart.toFixed(4)}:d=${fadeOutSec.toFixed(4)}`;
          }
        }

        // delay: offset to clip's timeline position
        const delayMs = Math.round(clip.startFrame / fps * 1000);
        chain += `,adelay=${delayMs}|${delayMs}`;

        chain += `[a${safeId}]`;
        parts.push(chain);
        audioClipLabels.push(`a${safeId}`);
      }

      // ── VIDEO clips that carry an audio stream ────────────────────────────
      if (
        !track.muted &&
        clip.mediaType === 'video' &&
        track.type === 'video'
      ) {
        const entry = mediaMap.get(clip.mediaRef);
        if (!entry || !entry.hasAudio) continue;

        const trimStartSec = clip.trimStartFrame / fps;
        const clipDurSec   = clip.durationFrames / fps;

        let chain = `[${entry.inputIdx}:a]`;
        chain += `atrim=start=${trimStartSec.toFixed(4)}:duration=${clipDurSec.toFixed(4)},asetpts=PTS-STARTPTS`;
        chain += `,volume=${clip.volume.toFixed(4)}`;

        const fadeInSec  = clip.fadeInFrames  / fps;
        const fadeOutSec = clip.fadeOutFrames / fps;
        if (fadeInSec > 0) {
          chain += `,afade=t=in:st=0:d=${fadeInSec.toFixed(4)}`;
        }
        if (fadeOutSec > 0) {
          const fadeOutStart = clipDurSec - fadeOutSec;
          if (fadeOutStart > 0) {
            chain += `,afade=t=out:st=${fadeOutStart.toFixed(4)}:d=${fadeOutSec.toFixed(4)}`;
          }
        }

        const delayMs = Math.round(clip.startFrame / fps * 1000);
        chain += `,adelay=${delayMs}|${delayMs}`;

        const safeAId = `av${safeId}`;
        chain += `[${safeAId}]`;
        parts.push(chain);
        audioClipLabels.push(safeAId);
      }
    }
  }

  // ── 2. Build black base canvas ─────────────────────────────────────────────
  const baseLabel = 'base';
  parts.push(
    `color=c=black:s=${outW}x${outH}:r=${fps}:d=${durationSec.toFixed(4)}[${baseLabel}]`
  );

  // ── 3. Composite video clips bottom-to-top via overlay/blend ───────────────
  let videoOut = baseLabel;
  let tempLabelCounter = 0;
  const getTempLabel = (prefix: string) => `${prefix}_${tempLabelCounter++}`;

  for (let i = 0; i < timeline.tracks.length; i++) {
    const track = timeline.tracks[i];
    if (track.type !== 'video' || track.hidden) continue;
    if (anyVideoSolo && !track.solo) continue;

    // Skip children of groups (they are composited inside the group block)
    const isChild = timeline.tracks.some(
      (t) => t.isGroup && t.groupedTrackIds?.includes(track.id)
    );
    if (isChild) continue;

    if (track.isGroup) {
      // 1. Create a transparent base canvas for the group
      const groupBase = getTempLabel(`group_base_${track.id.replace(/[^a-zA-Z0-9]/g, '_')}`);
      parts.push(`color=c=black@0:s=${outW}x${outH}:r=${fps}:d=${durationSec.toFixed(4)}[${groupBase}]`);

      // 2. Composite child tracks of the group onto this group base
      let currentGroupStream = groupBase;
      const childTrackIds = track.groupedTrackIds || [];
      const childTracks = timeline.tracks.filter(
        (t) => childTrackIds.includes(t.id) && t.type === 'video' && !t.hidden
      );

      for (const childTrack of childTracks) {
        if (anyVideoSolo && !childTrack.solo) continue;
        const clips = trackClipLabels.get(childTrack.id) || [];
        for (const { label: clipLabel, clip } of clips) {
          const nextGroupStream = getTempLabel('gcomp');
          const clipW = toEven(Math.round(clip.transform.width  * outW));
          const clipH = toEven(Math.round(clip.transform.height * outH));
          const px = Math.round(clip.transform.centerX * outW - clipW / 2);
          const py = Math.round(clip.transform.centerY * outH - clipH / 2);

          const clipStartSec = (clip.startFrame / fps - startSec).toFixed(4);
          const clipEndSec   = ((clip.startFrame + clip.durationFrames) / fps - startSec).toFixed(4);

          const childTrackBlendMode = childTrack.blendMode || 'normal';
          const childTrackOpacity = childTrack.trackOpacity !== undefined ? childTrack.trackOpacity : 1.0;

          if (childTrackBlendMode === 'normal') {
            let overlayLabel = clipLabel;
            if (childTrackOpacity < 1.0) {
              overlayLabel = getTempLabel('to_alpha');
              parts.push(`[${clipLabel}]format=rgba,colorchannelmixer=aa=${childTrackOpacity.toFixed(3)}[${overlayLabel}]`);
            }
            parts.push(
              `[${currentGroupStream}][${overlayLabel}]overlay=${px}:${py}:enable='between(t,${clipStartSec},${clipEndSec})'[${nextGroupStream}]`
            );
          } else {
            const ffmpegBlendModes: Record<string, string> = {
              normal: 'normal',
              multiply: 'multiply',
              screen: 'screen',
              overlay: 'overlay',
              'hard-light': 'hardlight',
              'soft-light': 'softlight',
              difference: 'difference',
              exclusion: 'exclusion',
              'color-dodge': 'colordodge',
              'color-burn': 'colorburn',
              lighten: 'lighten',
              darken: 'darken'
            };
            const mode = ffmpegBlendModes[childTrackBlendMode] || 'normal';
            const tempCanvas = getTempLabel('tc');
            const tempOverlay = getTempLabel('to');

            parts.push(`color=c=black@0:s=${outW}x${outH}:d=${durationSec.toFixed(4)}[${tempCanvas}]`);
            parts.push(`[${tempCanvas}][${clipLabel}]overlay=${px}:${py}:enable='between(t,${clipStartSec},${clipEndSec})'[${tempOverlay}]`);
            parts.push(`[${currentGroupStream}][${tempOverlay}]blend=all_mode=${mode}:all_opacity=${childTrackOpacity.toFixed(3)}:enable='between(t,${clipStartSec},${clipEndSec})'[${nextGroupStream}]`);
          }
          currentGroupStream = nextGroupStream;
        }
      }

      // 3. Composite the combined group output onto the main stream using the group's blend mode and opacity
      const nextMainStream = getTempLabel('mcomp');
      const groupBlendMode = track.blendMode || 'normal';
      const groupOpacity = track.trackOpacity !== undefined ? track.trackOpacity : 1.0;

      if (groupBlendMode === 'normal') {
        let overlayLabel = currentGroupStream;
        if (groupOpacity < 1.0) {
          overlayLabel = getTempLabel('to_alpha');
          parts.push(`[${currentGroupStream}]format=rgba,colorchannelmixer=aa=${groupOpacity.toFixed(3)}[${overlayLabel}]`);
        }
        parts.push(
          `[${videoOut}][${overlayLabel}]overlay=0:0[${nextMainStream}]`
        );
      } else {
        const ffmpegBlendModes: Record<string, string> = {
          normal: 'normal',
          multiply: 'multiply',
          screen: 'screen',
          overlay: 'overlay',
          'hard-light': 'hardlight',
          'soft-light': 'softlight',
          difference: 'difference',
          exclusion: 'exclusion',
          'color-dodge': 'colordodge',
          'color-burn': 'colorburn',
          lighten: 'lighten',
          darken: 'darken'
        };
        const mode = ffmpegBlendModes[groupBlendMode] || 'normal';
        parts.push(`[${videoOut}][${currentGroupStream}]blend=all_mode=${mode}:all_opacity=${groupOpacity.toFixed(3)}[${nextMainStream}]`);
      }
      videoOut = nextMainStream;
    } else {
      // Standalone track
      const clips = trackClipLabels.get(track.id) || [];
      for (const { label: clipLabel, clip } of clips) {
        const nextMainStream = getTempLabel('mcomp');
        const clipW = toEven(Math.round(clip.transform.width  * outW));
        const clipH = toEven(Math.round(clip.transform.height * outH));
        const px = Math.round(clip.transform.centerX * outW - clipW / 2);
        const py = Math.round(clip.transform.centerY * outH - clipH / 2);

        const clipStartSec = (clip.startFrame / fps - startSec).toFixed(4);
        const clipEndSec   = ((clip.startFrame + clip.durationFrames) / fps - startSec).toFixed(4);

        const trackBlendMode = track.blendMode || 'normal';
        const trackOpacity = track.trackOpacity !== undefined ? track.trackOpacity : 1.0;

        if (trackBlendMode === 'normal') {
          let overlayLabel = clipLabel;
          if (trackOpacity < 1.0) {
            overlayLabel = getTempLabel('to_alpha');
            parts.push(`[${clipLabel}]format=rgba,colorchannelmixer=aa=${trackOpacity.toFixed(3)}[${overlayLabel}]`);
          }
          parts.push(
            `[${videoOut}][${overlayLabel}]overlay=${px}:${py}:enable='between(t,${clipStartSec},${clipEndSec})'[${nextMainStream}]`
          );
        } else {
          const ffmpegBlendModes: Record<string, string> = {
            normal: 'normal',
            multiply: 'multiply',
            screen: 'screen',
            overlay: 'overlay',
            'hard-light': 'hardlight',
            'soft-light': 'softlight',
            difference: 'difference',
            exclusion: 'exclusion',
            'color-dodge': 'colordodge',
            'color-burn': 'colorburn',
            lighten: 'lighten',
            darken: 'darken'
          };
          const mode = ffmpegBlendModes[trackBlendMode] || 'normal';
          const tempCanvas = getTempLabel('tc');
          const tempOverlay = getTempLabel('to');

          parts.push(`color=c=black@0:s=${outW}x${outH}:d=${durationSec.toFixed(4)}[${tempCanvas}]`);
          parts.push(`[${tempCanvas}][${clipLabel}]overlay=${px}:${py}:enable='between(t,${clipStartSec},${clipEndSec})'[${tempOverlay}]`);
          parts.push(`[${videoOut}][${tempOverlay}]blend=all_mode=${mode}:all_opacity=${trackOpacity.toFixed(3)}:enable='between(t,${clipStartSec},${clipEndSec})'[${nextMainStream}]`);
        }
        videoOut = nextMainStream;
      }
    }
  }

  // If no clips, videoOut is still 'base' — alias it as 'composite'
  if (!hasAnyVideoClips) {
    parts.push(`[${videoOut}]null[composite]`);
    videoOut = 'composite';
  } else {
    parts.push(`[${videoOut}]null[composite]`);
    videoOut = 'composite';
  }

  // ── 4. Text drawtext filters (chained onto composite) ─────────────────────
  let textOut = videoOut;
  for (const track of timeline.tracks) {
    for (const clip of track.clips) {
      if (clip.mediaType !== 'text' || !clip.textContent || !clip.textStyle) continue;
      const clipStartSec = (clip.startFrame / fps - startSec).toFixed(4);
      const clipEndSec   = ((clip.startFrame + clip.durationFrames) / fps - startSec).toFixed(4);

      const style = clip.textStyle;
      const clipFontFamily = style.fontFamily || 'Inter';
      const resolvedFontFile = resolveFontPath(clipFontFamily) || fontFile;
      if (!resolvedFontFile) continue;

      const fontSize = Math.round(style.fontSize * outH / 1080);
      
      // Text transformation
      let textVal = clip.textContent;
      if (style.textTransform === 'uppercase') {
        textVal = textVal.toUpperCase();
      } else if (style.textTransform === 'lowercase') {
        textVal = textVal.toLowerCase();
      }
      const textStr  = escapeDrawtext(textVal);
      const fontPath = escapeDrawtext(resolvedFontFile.replace(/\\/g, '/'));
      const color    = style.color.replace('#', '0x');
      const px       = Math.round(clip.transform.centerX * outW);
      const py       = Math.round(clip.transform.centerY * outH);

      // Alignment expressions for x and y positioning in drawtext
      let xExpr = `${px}`;
      if (style.alignment === 'center') {
        xExpr = `(${px}-tw/2)`;
      } else if (style.alignment === 'right') {
        xExpr = `(${px}-tw)`;
      }
      const yExpr = `(${py}-th/2)`;

      const drawtextParams: string[] = [
        `fontfile='${fontPath}'`,
        `text='${textStr}'`,
        `fontsize=${fontSize}`,
        `fontcolor=${color}`,
        `x='${xExpr}'`,
        `y='${yExpr}'`,
        `enable='between(t,${clipStartSec},${clipEndSec})'`
      ];

      // Stroke mapping
      if (style.strokeWidth && style.strokeColor) {
        drawtextParams.push(`borderw=${style.strokeWidth}`);
        drawtextParams.push(`bordercolor=${style.strokeColor.replace('#', '0x')}`);
      }

      // Shadow mapping
      if (style.textShadow) {
        const shadow = parseTextShadow(style.textShadow);
        if (shadow) {
          const shadowColorFF = shadow.color.startsWith('rgba')
            ? convertRgbaToFFmpeg(shadow.color)
            : shadow.color.replace('#', '0x');
          drawtextParams.push(`shadowx=${shadow.offsetX}`);
          drawtextParams.push(`shadowy=${shadow.offsetY}`);
          drawtextParams.push(`shadowcolor=${shadowColorFF}`);
        }
      }

      // Background Box mapping
      let hasBox = false;
      let boxColor = '0x000000@0';
      let boxPadding = 0;
      
      if (style.backgroundStyle && style.backgroundStyle.type !== 'none') {
        const bs = style.backgroundStyle;
        hasBox = true;
        boxPadding = bs.padding ?? 8;
        
        if (bs.type === 'solid' || bs.type === 'blur-box' || bs.type === 'neon-glow') {
          const c = bs.color || '#000000';
          const opacity = bs.opacity !== undefined ? bs.opacity : 1.0;
          boxColor = c.startsWith('rgba')
            ? convertRgbaToFFmpeg(c)
            : `${c.replace('#', '0x')}@${opacity}`;
        } else if (bs.type === 'gradient') {
          const c = bs.color || '#000000';
          boxColor = c.replace('#', '0x');
        } else if (bs.type === 'outline-only') {
          const c = bs.color || '#ffffff';
          boxColor = `${c.replace('#', '0x')}@0.15`;
        }
      } else if (style.backgroundColor && style.backgroundColor !== 'transparent') {
        hasBox = true;
        boxPadding = 8;
        boxColor = style.backgroundColor.startsWith('rgba')
          ? convertRgbaToFFmpeg(style.backgroundColor)
          : style.backgroundColor.replace('#', '0x');
      }

      if (hasBox) {
        drawtextParams.push('box=1');
        drawtextParams.push(`boxcolor=${boxColor}`);
        drawtextParams.push(`boxborderw=${boxPadding}`);
      }

      const nextTextOut = `text_${clip.id.replace(/[^a-zA-Z0-9]/g, '_')}`;
      parts.push(
        `[${textOut}]drawtext=${drawtextParams.join(':')}[${nextTextOut}]`
      );
      textOut = nextTextOut;
    }
  }

  // ── 5. Audio mix ──────────────────────────────────────────────────────────
  let motionGraphicOut = textOut;
  for (const mg of motionGraphicInputs) {
    const safeId = mg.clipId.replace(/[^a-zA-Z0-9]/g, '_');
    const nextMotionGraphicOut = `mg_${safeId}`;
    parts.push(
      `[${motionGraphicOut}][${mg.inputIdx}:v]overlay=0:0:enable='between(t,${mg.startSec.toFixed(4)},${mg.endSec.toFixed(4)})'[${nextMotionGraphicOut}]`
    );
    motionGraphicOut = nextMotionGraphicOut;
  }

  let audioOut = 'aout';
  if (audioClipLabels.length === 0) {
    // Generate silent audio
    parts.push(`aevalsrc=0:d=${durationSec.toFixed(4)}[aout]`);
  } else if (audioClipLabels.length === 1) {
    parts.push(`[${audioClipLabels[0]}]anull[aout]`);
  } else {
    const inputs = audioClipLabels.map((l) => `[${l}]`).join('');
    parts.push(`${inputs}amix=inputs=${audioClipLabels.length}:duration=longest:normalize=0[aout]`);
  }

  return {
    filterScript: parts.join(';\n'),
    videoOut: motionGraphicOut,
    audioOuts: [audioOut],
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Public API
// ─────────────────────────────────────────────────────────────────────────────

// Map: webContentsId → running ffmpeg process
const runningProcesses = new Map<number, ChildProcess>();

export function cancelExport(webContentsId: number): void {
  const proc = runningProcesses.get(webContentsId);
  if (proc) {
    proc.kill('SIGKILL');
    runningProcesses.delete(webContentsId);
  }
}

export async function exportTimeline(
  params: ExportParams,
  webContentsId?: number
): Promise<void> {
  const { onProgress, settings, subtitleSegments, subtitleStyleName } = params;
  const tempFilesToClean: string[] = [];

  try {
    // Stage 1: Transitions (base video track)
    if (params.transitions && params.transitions.length > 0) {
      onProgress(5, 'Rendering video transitions...');
      const tempBaseVideoPath = path.join(os.tmpdir(), `clipai_temp_base_trans_${Date.now()}.mp4`);
      tempFilesToClean.push(tempBaseVideoPath);

      const { applyTransitionsToTimeline } = require('./services/transitionExporter.service');
      await applyTransitionsToTimeline(
        params.timeline,
        params.manifest,
        tempBaseVideoPath,
        params.settings,
        params.transitions,
        params.projectDir,
        (pct: number, stage: string) => onProgress(Math.round(pct * 0.4), `Transitions: ${stage}`)
      );

      const totalFrames = params.timeline.tracks.flatMap((t) => t.clips).reduce(
        (max, c) => Math.max(max, c.startFrame + c.durationFrames), 0
      );
      const startFrame = params.settings.startFrame ?? 0;
      const endFrame   = params.settings.endFrame   ?? totalFrames;
      const durationSec = (endFrame - startFrame) / params.timeline.fps;

      const baseVideoAssetId = `temp-base-video-${Date.now()}`;
      
      const currentManifest = {
        assets: {
          ...params.manifest.assets,
          [baseVideoAssetId]: {
            source: { type: 'external' as const, absolutePath: tempBaseVideoPath },
            name: 'temp_base_video.mp4',
            mediaType: 'video' as const,
            sourceWidth: params.timeline.width,
            sourceHeight: params.timeline.height,
            duration: durationSec,
            fps: params.timeline.fps
          }
        }
      };

      const primaryVideoTrack = params.timeline.tracks.find(t => t.type === 'video');
      const updatedTracks = params.timeline.tracks.map(t => {
        if (t.id === primaryVideoTrack?.id) {
          const baseClip: Clip = {
            id: `clip-base-${Date.now()}`,
            mediaRef: baseVideoAssetId,
            mediaType: 'video',
            startFrame: startFrame,
            durationFrames: endFrame - startFrame,
            trimStartFrame: 0,
            speed: 1,
            opacity: 1,
            volume: 1,
            fadeInFrames: 0,
            fadeOutFrames: 0,
            transform: { centerX: 0.5, centerY: 0.5, width: 1, height: 1, rotation: 0 },
            crop: { x: 0, y: 0, width: 1, height: 1 },
          };
          return { ...t, clips: [baseClip] };
        }
        return t;
      });

      params.timeline = {
        ...params.timeline,
        tracks: updatedTracks
      };
      params.manifest = currentManifest;
      params.transitions = undefined;
    }

    // Stage 2 & 3: Composite + Motion Graphics
    const hasCaptions = settings.burnCaptions && subtitleSegments && subtitleSegments.length > 0;
    const finalOutputPath = params.outputPath;
    const intermediateOutputPath = hasCaptions
      ? path.join(os.tmpdir(), `clipai_temp_composite_${Date.now()}.mp4`)
      : finalOutputPath;

    if (hasCaptions) {
      tempFilesToClean.push(intermediateOutputPath);
      params.outputPath = intermediateOutputPath;
    }

    onProgress(45, 'Rendering overlays and composites...');
    await exportTimelineInternal(params, webContentsId);

    // Stage 4: Captions (Subtitles)
    if (hasCaptions) {
      onProgress(90, 'Burning captions...');
      const captionSegments = subtitleSegments!.map((s: any) => ({
        text: s.text,
        start: s.startSec,
        end: s.endSec
      }));

      await renderCaptions({
        videoPath: intermediateOutputPath,
        outputPath: finalOutputPath,
        segments: captionSegments,
        style: (subtitleStyleName as any) || 'TikTokBold'
      });
    }

    onProgress(100, 'Done');
  } finally {
    // Clean up temporary files
    for (const tempPath of tempFilesToClean) {
      try {
        if (fsSync.existsSync(tempPath)) {
          fsSync.unlinkSync(tempPath);
          console.log(`[Export Pipeline] Cleaned up temporary file: ${tempPath}`);
        }
      } catch (err: any) {
        console.warn(`[Export Pipeline] Failed to delete temporary file ${tempPath}: ${err.message}`);
      }
    }
  }
}

async function exportTimelineInternal(
  params: ExportParams,
  webContentsId?: number
): Promise<void> {
  const { timeline, manifest, projectDir, outputPath, settings, onProgress, transitions } = params;

  if (transitions && transitions.length > 0) {
    const { applyTransitionsToTimeline } = require('./services/transitionExporter.service');
    return applyTransitionsToTimeline(
      timeline,
      manifest,
      outputPath,
      settings,
      transitions,
      projectDir,
      onProgress
    );
  }

  const fps = settings.fps;

  // ── Determine export range ────────────────────────────────────────────────
  const totalFrames = timeline.tracks.flatMap((t) => t.clips).reduce(
    (max, c) => Math.max(max, c.startFrame + c.durationFrames), 0
  );
  const startFrame = settings.startFrame ?? 0;
  const endFrame   = settings.endFrame   ?? totalFrames;
  const startSec   = startFrame / fps;
  const durationSec = (endFrame - startFrame) / fps;

  if (durationSec <= 0) throw new Error('Export range has zero duration.');

  // ── Resolve output dimensions ─────────────────────────────────────────────
  const raw = resolutionDimensions(settings.resolution, timeline);
  const outW = toEven(raw.w);
  const outH = toEven(raw.h);

  // ── Collect unique media inputs ───────────────────────────────────────────
  const mediaMap = new Map<string, MediaEntry>();
  const inputPaths: string[] = [];
  let inputIdx = 0;

  for (const track of timeline.tracks) {
    for (const clip of track.clips) {
      if (clip.mediaType === 'text' || clip.mediaType === 'motionGraphic') continue;
      if (mediaMap.has(clip.mediaRef)) continue;

      let filePath: string;
      try {
        filePath = resolveMediaPath(clip.mediaRef, manifest, projectDir);
      } catch {
        console.warn(`Export: cannot resolve media for ${clip.mediaRef}, skipping.`);
        continue;
      }

      const hasVideo = clip.mediaType === 'video' || clip.mediaType === 'image';
      const hasAudio = clip.mediaType === 'video' || clip.mediaType === 'audio';

      mediaMap.set(clip.mediaRef, { inputIdx, filePath, hasVideo, hasAudio });
      inputPaths.push(filePath);
      inputIdx++;
    }
  }

  const motionGraphicInputs: MotionGraphicInput[] = [];
  const motionGraphicOutputDir = path.join(os.tmpdir(), `clipai_motion_graphics_${Date.now()}`);

  for (const track of timeline.tracks) {
    if (track.type !== 'video' || track.hidden || track.isGroup) continue;

    const anyVideoSolo = timeline.tracks.some((t) => t.type === 'video' && t.solo);
    if (anyVideoSolo && !track.solo) continue;

    const parentGroup = timeline.tracks.find(
      (t) => t.isGroup && t.groupedTrackIds?.includes(track.id)
    );
    if (parentGroup && parentGroup.hidden) continue;

    for (const clip of track.clips) {
      if (clip.mediaType !== 'motionGraphic' || !clip.motionGraphicData) continue;

      const absoluteStartSec = clip.startFrame / fps;
      const absoluteEndSec = (clip.startFrame + clip.durationFrames) / fps;
      if (absoluteEndSec <= startSec || absoluteStartSec >= startSec + durationSec) continue;

      onProgress(1, `Baking motion graphic ${clip.name || clip.id}...`);
      const bakedPath = await bakeMotionGraphic({
        graphic: clip.motionGraphicData,
        clip,
        fps,
        canvasWidth: outW,
        canvasHeight: outH,
        outputDir: motionGraphicOutputDir,
      });

      inputPaths.push(bakedPath);
      motionGraphicInputs.push({
        clipId: clip.id,
        inputIdx,
        startSec: absoluteStartSec - startSec,
        endSec: absoluteEndSec - startSec,
      });
      inputIdx++;
    }
  }

  // ── Build filter_complex ──────────────────────────────────────────────────
  onProgress(0, 'Building filter graph…');

  const { filterScript, videoOut, audioOuts } = buildFilterComplex({
    timeline,
    manifest,
    projectDir,
    outW,
    outH,
    fps,
    startSec,
    durationSec,
    mediaMap,
    motionGraphicInputs,
  });

  // Write filter script to temp file (avoids Windows CLI length limit)
  const tmpFilterFile = path.join(os.tmpdir(), `clipai_filter_${Date.now()}.txt`);
  await fs.writeFile(tmpFilterFile, filterScript, 'utf-8');

  // ── Build FFmpeg args ─────────────────────────────────────────────────────
  const args: string[] = ['-y']; // overwrite output

  // Input files
  for (const fp of inputPaths) {
    args.push('-i', fp);
  }

  // filter_complex
  args.push('-filter_complex_script', tmpFilterFile);

  // Output mappings
  args.push('-map', `[${videoOut}]`);
  for (const aOut of audioOuts) {
    args.push('-map', `[${aOut}]`);
  }

  // Codec
  const codec = settings.format === 'mp4-h265' ? 'libx265' : 'libx264';
  args.push(
    '-c:v', codec,
    '-b:v', settings.videoBitrate,
    '-c:a', 'aac',
    '-b:a', settings.audioBitrate,
    '-r', String(fps),
    '-movflags', '+faststart',
    '-pix_fmt', 'yuv420p',
    outputPath
  );

  onProgress(2, 'Starting FFmpeg…');

  // ── Spawn FFmpeg ──────────────────────────────────────────────────────────
  return new Promise<void>((resolve, reject) => {
    const proc = spawn(ffmpegPath, args);

    if (webContentsId !== undefined) {
      runningProcesses.set(webContentsId, proc);
    }

    let stderrBuf = '';
    const totalFrameCount = Math.ceil(durationSec * fps);

    proc.stderr.on('data', (chunk: Buffer) => {
      stderrBuf += chunk.toString();
      // Parse "frame=  NNN" lines
      const match = stderrBuf.match(/frame=\s*(\d+)/);
      if (match) {
        const frame = parseInt(match[1], 10);
        const pct = Math.min(98, Math.round((frame / totalFrameCount) * 96) + 2);
        onProgress(pct, 'Encoding…');
        stderrBuf = ''; // reset to avoid re-matching
      }
    });

    proc.on('close', async (code) => {
      if (webContentsId !== undefined) runningProcesses.delete(webContentsId);
      // Clean up temp filter file
      try { await fs.unlink(tmpFilterFile); } catch { /* ignore */ }

      if (code === 0) {
        onProgress(100, 'Done');
        resolve();
      } else {
        reject(new Error(`FFmpeg exited with code ${code}`));
      }
    });

    proc.on('error', async (err) => {
      if (webContentsId !== undefined) runningProcesses.delete(webContentsId);
      try { await fs.unlink(tmpFilterFile); } catch { /* ignore */ }
      reject(err);
    });
  });
}
