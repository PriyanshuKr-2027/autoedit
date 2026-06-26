/**
 * captionRenderer.service.ts
 *
 * Two-phase caption pipeline:
 *   1. Build an ASS (SubStation Alpha) subtitle file from transcript segments
 *      and a chosen caption style.
 *   2. Burn the ASS file onto the video via FFmpeg (reusing ffmpeg.service.ts).
 *
 * Remotion is intentionally NOT used for compositing — only FFmpeg.
 * Remotion frame-render hooks can be added here later for per-frame overlays.
 */

import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { burnCaptions } from './ffmpeg.service';

// ─── Types ────────────────────────────────────────────────────────────────────

export type CaptionStyleName =
  | 'NeonPop'
  | 'HinglishFire'
  | 'KaraokeGlow'
  | 'SubtitleClean'
  | 'TikTokBold'
  | 'WhisperFade'
  | 'SocialPop'
  | 'MinimalistLine';

export interface CaptionSegment {
  text: string;
  start: number; // seconds
  end: number;   // seconds
}

export interface RenderCaptionsOptions {
  videoPath: string;
  outputPath: string;
  segments: CaptionSegment[];
  style: CaptionStyleName;
  /** Optional working dir; defaults to os.tmpdir()/clipai-captions */
  workDir?: string;
}

// ─── ASS Style Definitions ────────────────────────────────────────────────────

/**
 * Returns the ASS [V4+ Styles] line for the given style.
 * Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour,
 *         OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut,
 *         ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow,
 *         Alignment, MarginL, MarginR, MarginV, Encoding
 *
 * Colours are in &HAABBGGRR hex format (alpha, blue, green, red).
 */
function getAssStyle(style: CaptionStyleName): string {
  const base = 'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\n';

  const styles: Record<CaptionStyleName, string> = {
    // Neon cyan, glow via shadow
    NeonPop:
      'Style: Default,Outfit,72,&H00FFFF00,&H000000FF,&H00FF00FF,&H80000000,-1,0,0,0,100,100,4,0,1,4,3,2,40,40,60,1',

    // Orange→red: approximate with orange primary, red outline
    HinglishFire:
      'Style: Default,Outfit,80,&H000066FF,&H000000FF,&H000000EE,&H80000000,-1,0,0,0,100,100,2,0,1,5,0,2,40,40,60,1',

    // Karaoke: gold active (handled via word timing), white base
    KaraokeGlow:
      'Style: Default,Inter,68,&H00FFFFFF,&H00FFD700,&H00000000,&H80000000,-1,0,0,0,100,100,2,0,1,3,2,2,40,40,60,1',

    // Clean white text, dark bg box
    SubtitleClean:
      'Style: Default,Inter,58,&H00FFFFFF,&H000000FF,&H00000000,&HB4000000,0,0,0,0,100,100,1,0,3,1,0,2,40,40,40,1',

    // TikTok: large white, thick black outline
    TikTokBold:
      'Style: Default,Outfit,88,&H00FFFFFF,&H000000FF,&H00000000,&H80000000,-1,0,0,0,100,100,1,0,1,6,2,2,40,40,60,1',

    // Whisper: small italic serif, translucent
    WhisperFade:
      'Style: Default,Georgia,48,&H80FFFFFF,&H000000FF,&H00000000,&HA0000000,0,-1,0,0,100,100,4,0,1,1,1,2,40,40,60,1',

    // Social: colored boxes — approximate with bold, coloured BG
    SocialPop:
      'Style: Default,Outfit,72,&H00FFFFFF,&H000000FF,&H00FF6B6B,&HA0FF6B6B,-1,0,0,0,100,100,2,0,3,2,1,2,40,40,60,1',

    // Minimalist: thin, underline via shadow trick
    MinimalistLine:
      'Style: Default,Inter,56,&H80FFFFFF,&H000000FF,&H00FFFFFF,&H00000000,0,0,0,0,100,100,6,0,1,0,1,2,40,40,60,1',
  };

  return base + styles[style];
}

// ─── Time Formatting ──────────────────────────────────────────────────────────

/** Convert seconds to ASS timestamp: H:MM:SS.cs */
function toAssTime(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  const cs = Math.floor((seconds % 1) * 100);
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

// ─── ASS File Builder ─────────────────────────────────────────────────────────

function buildAssFile(segments: CaptionSegment[], style: CaptionStyleName): string {
  const header = `[Script Info]
ScriptType: v4.00+
PlayResX: 1920
PlayResY: 1080
ScaledBorderAndShadow: yes
YCbCr Matrix: TV.709

[V4+ Styles]
${getAssStyle(style)}

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`;

  const events = segments
    .map((seg) => {
      const start = toAssTime(seg.start);
      const end = toAssTime(seg.end);
      // Escape braces for ASS — curly braces are override tags
      const text = seg.text.replace(/\{/g, '\\{').replace(/\}/g, '\\}');
      return `Dialogue: 0,${start},${end},Default,,0,0,0,,${text}`;
    })
    .join('\n');

  return header + events + '\n';
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Render captions onto a video:
 *  1. Build an ASS subtitle file from segments + style
 *  2. Call ffmpeg.service burnCaptions() to bake it in
 *
 * @returns outputPath of the captioned video
 */
export async function renderCaptions(opts: RenderCaptionsOptions): Promise<string> {
  const { videoPath, outputPath, segments, style, workDir } = opts;

  if (!segments || segments.length === 0) {
    throw new Error('No caption segments provided');
  }

  // Ensure work directory exists
  const dir = workDir ?? path.join(os.tmpdir(), 'clipai-captions');
  fs.mkdirSync(dir, { recursive: true });

  // Write ASS file
  const assFileName = `captions_${Date.now()}.ass`;
  const assPath = path.join(dir, assFileName);
  const assContent = buildAssFile(segments, style);
  fs.writeFileSync(assPath, assContent, 'utf8');

  // Burn captions via FFmpeg (ffmpeg.service handles Windows path escaping)
  await burnCaptions(videoPath, assPath, outputPath);

  return outputPath;
}

/**
 * Build and write an ASS file without burning — useful for preview/export.
 * @returns path to the written .ass file
 */
export async function exportAssFile(
  segments: CaptionSegment[],
  style: CaptionStyleName,
  outputDir: string
): Promise<string> {
  fs.mkdirSync(outputDir, { recursive: true });
  const assPath = path.join(outputDir, `captions_${style}_${Date.now()}.ass`);
  fs.writeFileSync(assPath, buildAssFile(segments, style), 'utf8');
  return assPath;
}
