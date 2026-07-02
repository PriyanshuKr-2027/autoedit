import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import ffmpeg from 'fluent-ffmpeg';
import { SubtitleSegment, SubtitleStyle, SubtitleTrack, SubtitleWord, EmotionLabel } from '../../shared/types/subtitle';
import { transcribe } from './transcription.service';
import { llmComplete } from './llmRouter.service';
import { SYSTEM_PROMPTS } from './systemPrompts';
import { getCachedEmotionScores } from './director.service';

// Helper to convert hexadecimal RGB/RGBA or color string to ASS format: &HAABBGGRR
function toAssColor(colorStr: string, opacity = 1.0): string {
  if (!colorStr) return '&H00FFFFFF';
  let r = 'FF', g = 'FF', b = 'FF', a = '00';

  if (colorStr.startsWith('#')) {
    const hex = colorStr.replace('#', '');
    if (hex.length === 3) {
      r = hex[0] + hex[0];
      g = hex[1] + hex[1];
      b = hex[2] + hex[2];
    } else if (hex.length === 6) {
      r = hex.slice(0, 2);
      g = hex.slice(2, 4);
      b = hex.slice(4, 6);
    } else if (hex.length === 8) {
      r = hex.slice(0, 2);
      g = hex.slice(2, 4);
      b = hex.slice(4, 6);
      const alphaVal = 255 - parseInt(hex.slice(6, 8), 16);
      a = alphaVal.toString(16).padStart(2, '0').toUpperCase();
    }
  } else if (colorStr.startsWith('rgb')) {
    const match = colorStr.match(/\d+(\.\d+)?/g);
    if (match) {
      r = parseInt(match[0]).toString(16).padStart(2, '0');
      g = parseInt(match[1]).toString(16).padStart(2, '0');
      b = parseInt(match[2]).toString(16).padStart(2, '0');
      if (match[3]) {
        const alphaVal = Math.round((1 - parseFloat(match[3])) * 255);
        a = alphaVal.toString(16).padStart(2, '0');
      }
    }
  }

  if (opacity < 1.0) {
    const transVal = Math.round((1 - opacity) * 255);
    a = transVal.toString(16).padStart(2, '0');
  }

  return `&H${a.toUpperCase()}${b.toUpperCase()}${g.toUpperCase()}${r.toUpperCase()}`;
}

export function parseSrtTime(timeStr: string): number {
  const clean = timeStr.trim().replace(',', '.');
  const parts = clean.split(':');
  if (parts.length === 3) {
    const h = parseInt(parts[0], 10);
    const m = parseInt(parts[1], 10);
    const s = parseFloat(parts[2]);
    return h * 3600 + m * 60 + s;
  }
  return 0;
}

export function parseVttTime(timeStr: string): number {
  const clean = timeStr.trim();
  const parts = clean.split(':');
  if (parts.length === 3) {
    const h = parseInt(parts[0], 10);
    const m = parseInt(parts[1], 10);
    const s = parseFloat(parts[2]);
    return h * 3600 + m * 60 + s;
  } else if (parts.length === 2) {
    const m = parseInt(parts[0], 10);
    const s = parseFloat(parts[1]);
    return m * 60 + s;
  }
  return 0;
}

export function parseSubtitleFile(filePath: string): SubtitleSegment[] {
  const content = fs.readFileSync(filePath, 'utf8');
  const ext = path.extname(filePath).toLowerCase();

  const segments: SubtitleSegment[] = [];

  if (ext === '.srt') {
    const blocks = content.split(/\r?\n\r?\n/);
    blocks.forEach((block) => {
      const lines = block.split(/\r?\n/).filter((l) => l.trim() !== '');
      if (lines.length >= 3) {
        const timeLine = lines[1];
        if (timeLine.includes('-->')) {
          const [startStr, endStr] = timeLine.split('-->');
          const startSec = parseSrtTime(startStr);
          const endSec = parseSrtTime(endStr);
          const text = lines.slice(2).join('\n').replace(/<[^>]*>/g, '');
          segments.push({
            id: `imported-${Math.random().toString(36).substring(2, 9)}`,
            startSec,
            endSec,
            text,
          });
        }
      }
    });
  } else if (ext === '.vtt') {
    const cleanContent = content.replace(/^WEBVTT[^\r\n]*/, '');
    const blocks = cleanContent.split(/\r?\n\r?\n/);
    blocks.forEach((block) => {
      const lines = block.split(/\r?\n/).filter((l) => l.trim() !== '');
      if (lines.length >= 2) {
        // Line 0 or 1 might be the timestamps
        let timeLine = lines[0];
        let textIndex = 1;
        if (!timeLine.includes('-->') && lines[1] && lines[1].includes('-->')) {
          timeLine = lines[1];
          textIndex = 2;
        }

        if (timeLine.includes('-->')) {
          // WebVTT settings can follow the end timestamp, split by whitespace
          const parts = timeLine.split('-->');
          const startStr = parts[0].trim();
          const endPart = parts[1].trim();
          const endStr = endPart.split(/\s+/)[0];

          const startSec = parseVttTime(startStr);
          const endSec = parseVttTime(endStr);
          const text = lines.slice(textIndex).join('\n').replace(/<[^>]*>/g, '');
          segments.push({
            id: `imported-${Math.random().toString(36).substring(2, 9)}`,
            startSec,
            endSec,
            text,
          });
        }
      }
    });
  } else if (ext === '.ass' || ext === '.ssa') {
    const lines = content.split(/\r?\n/);
    let inEvents = false;
    lines.forEach((line) => {
      if (line.trim().toLowerCase() === '[events]') {
        inEvents = true;
        return;
      }
      if (inEvents && line.startsWith('Dialogue:')) {
        // Dialogue: Layer,Start,End,Style,Name,MarginL,MarginR,MarginV,Effect,Text
        const match = line.match(/^Dialogue:\s*[^,]+,([^,]+),([^,]+),[^,]+,[^,]+,[^,]+,[^,]+,[^,]+,[^,]+,(.*)$/);
        if (match) {
          const startSec = parseSrtTime(match[1].replace('.', ',')); // H:MM:SS.cs to HH:MM:SS,cs
          const endSec = parseSrtTime(match[2].replace('.', ','));
          const text = match[3].replace(/\{[^}]+\}/g, '').trim(); // Remove ASS tags
          segments.push({
            id: `imported-${Math.random().toString(36).substring(2, 9)}`,
            startSec,
            endSec,
            text,
          });
        }
      }
    });
  }

  return segments;
}

export function formatSrtTime(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  const ms = Math.floor((sec % 1) * 1000);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

export function formatVttTime(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  const ms = Math.floor((sec % 1) * 1000);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
}

export function formatAssTime(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  const cs = Math.floor((sec % 1) * 100);
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

export function exportSRT(segments: SubtitleSegment[]): string {
  return segments
    .map((seg, idx) => {
      return `${idx + 1}\n${formatSrtTime(seg.startSec)} --> ${formatSrtTime(seg.endSec)}\n${seg.text}\n\n`;
    })
    .join('');
}

export function exportVTT(segments: SubtitleSegment[]): string {
  const cues = segments
    .map((seg, idx) => {
      return `${idx + 1}\n${formatVttTime(seg.startSec)} --> ${formatVttTime(seg.endSec)}\n${seg.text}\n\n`;
    })
    .join('');
  return `WEBVTT\n\n${cues}`;
}

export function exportASS(segments: SubtitleSegment[], style: SubtitleStyle): string {
  const primCol = toAssColor(style.color);
  const secCol = toAssColor(style.highlightColor || '#FFD700');
  const outlineCol = toAssColor(style.strokeColor || '#000000');
  const backCol = toAssColor(style.backgroundColor || '#000000', style.backgroundOpacity ?? 0.75);

  const bold = style.fontWeight >= 700 ? -1 : 0;
  const borderStyle = style.backgroundColor ? 3 : 1;
  const outline = style.strokeWidth ?? 2;
  const shadow = style.textShadow ? 2 : 0;

  let align = 2; // Bottom Center
  if (style.position === 'top') align = 8;
  else if (style.position === 'center') align = 5;

  const styleLine = `Style: Default,${style.fontFamily || 'Inter'},${style.fontSize || 48},${primCol},${secCol},${outlineCol},${backCol},${bold},0,0,0,100,100,0,0,${borderStyle},${outline},${shadow},${align},10,10,10,1`;

  const header = `[Script Info]
ScriptType: v4.00+
PlayResX: 1920
PlayResY: 1080
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
${styleLine}

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`;

  const events = segments
    .map((seg) => {
      const start = formatAssTime(seg.startSec);
      const end = formatAssTime(seg.endSec);

      // Construct Karaoke timing tags if word timings are present
      let textWithKaraoke = '';
      if (seg.words && seg.words.length > 0) {
        let prevEnd = seg.startSec;
        seg.words.forEach((w) => {
          const gap = Math.round((w.startSec - prevEnd) * 100);
          if (gap > 0) {
            textWithKaraoke += `{\\k${gap}}`;
          }
          const dur = Math.round((w.endSec - w.startSec) * 100);
          textWithKaraoke += `{\\k${dur}}${w.word} `;
          prevEnd = w.endSec;
        });
        textWithKaraoke = textWithKaraoke.trim();
      } else {
        textWithKaraoke = seg.text;
      }

      const cleanText = textWithKaraoke.replace(/\{/g, '\\{').replace(/\}/g, '\\}');
      return `Dialogue: 0,${start},${end},Default,,0,0,0,,${cleanText}`;
    })
    .join('\n');

  return header + events + '\n';
}

export async function syncToWhisper(clipPath: string, language?: string, emotionAware?: boolean): Promise<SubtitleTrack> {
  console.log(`[subtitleSync] Starting auto-sync transcription on file: ${clipPath}`);
  const result = await transcribe(clipPath, language);

  let segments: SubtitleSegment[] = [];
  const words: SubtitleWord[] = (result.words || []).map((w) => ({
    word: w.word,
    startSec: w.start,
    endSec: w.end,
    confidence: w.confidence,
  }));

  if (words.length > 0) {
    let currentWords: SubtitleWord[] = [];
    const maxChars = 35; // Default characters wrapping limit
    let currentCharsCount = 0;

    for (let i = 0; i < words.length; i++) {
      const word = words[i];
      const prevWord = currentWords[currentWords.length - 1];

      // Conditions to split segment:
      // 1. Time gap > 1.5s
      const hasGap = prevWord && word.startSec - prevWord.endSec > 1.5;
      // 2. Char length limit exceeded
      const lengthExceeded = currentCharsCount + word.word.length + 1 > maxChars;
      // 3. Word count > 8
      const wordCountLimit = currentWords.length >= 8;

      if (hasGap || lengthExceeded || wordCountLimit) {
        if (currentWords.length > 0) {
          const startSec = currentWords[0].startSec;
          const endSec = currentWords[currentWords.length - 1].endSec;
          const text = currentWords.map((w) => w.word).join(' ');
          segments.push({
            id: `sub-seg-${Math.random().toString(36).substring(2, 9)}`,
            startSec,
            endSec,
            text,
            words: currentWords,
          });
        }
        currentWords = [word];
        currentCharsCount = word.word.length;
      } else {
        currentWords.push(word);
        currentCharsCount += word.word.length + 1;
      }
    }

    // Add trailing segment
    if (currentWords.length > 0) {
      const startSec = currentWords[0].startSec;
      const endSec = currentWords[currentWords.length - 1].endSec;
      const text = currentWords.map((w) => w.word).join(' ');
      segments.push({
        id: `sub-seg-${Math.random().toString(36).substring(2, 9)}`,
        startSec,
        endSec,
        text,
        words: currentWords,
      });
    }
  }

  const defaultStyle: SubtitleStyle = {
    preset: 'default',
    fontFamily: 'Inter',
    fontSize: 36,
    fontWeight: 500,
    color: '#FFFFFF',
    textShadow: '1px 1px 3px rgba(0,0,0,0.8)',
    position: 'bottom',
    textAlign: 'center',
    animation: 'none',
    emotionAware: emotionAware ?? false,
  };

  if (emotionAware) {
    console.log(`[subtitleSync] Classifying segment emotions for: ${clipPath}`);
    segments = await classifySegmentEmotions(segments, clipPath);
  }


  const track: SubtitleTrack = {
    id: `sub-track-${Math.random().toString(36).substring(2, 9)}`,
    name: 'Auto Transcription',
    language: result.language || 'en',
    segments,
    defaultStyle,
    linkedClipId: '', // To be filled by store on clip tie
    sourceType: 'whisper',
  };

  return track;
}

export async function resyncSegment(segment: SubtitleSegment, videoPath: string): Promise<SubtitleSegment> {
  const duration = segment.endSec - segment.startSec;
  if (duration <= 0.1) return segment;

  const tempDir = os.tmpdir();
  const slicedAudioPath = path.join(tempDir, `slice_${Date.now()}_${Math.random().toString(36).substring(2, 6)}.wav`);

  // Extract raw audio chunk from video
  await new Promise<void>((resolve, reject) => {
    ffmpeg(videoPath)
      .setStartTime(segment.startSec)
      .setDuration(duration)
      .noVideo()
      .audioCodec('pcm_s16le')
      .output(slicedAudioPath)
      .on('end', () => resolve())
      .on('error', (err) => reject(err))
      .run();
  });

  try {
    // Run Whisper on just this segment chunk
    const result = await transcribe(slicedAudioPath);
    if (!result.words || result.words.length === 0) {
      return segment; // return unchanged if Whisper failed to detect speech
    }

    // Shift times relative back to global time scale
    const reSyncedWords: SubtitleWord[] = result.words.map((w) => ({
      word: w.word,
      startSec: segment.startSec + w.start,
      endSec: segment.startSec + w.end,
      confidence: w.confidence,
    }));

    const text = reSyncedWords.map((w) => w.word).join(' ');
    const firstWord = reSyncedWords[0];
    const lastWord = reSyncedWords[reSyncedWords.length - 1];

    const updated: SubtitleSegment = {
      ...segment,
      startSec: firstWord.startSec,
      endSec: lastWord.endSec,
      text,
      words: reSyncedWords,
    };

    fs.unlink(slicedAudioPath, () => {});
    return updated;
  } catch (err) {
    console.error('[resyncSegment] Failed to resync chunk:', err);
    fs.unlink(slicedAudioPath, () => {});
    return segment; // fallback
  }
}

function chunkArray<T>(arr: T[], size: number): T[][] {
  const result: T[][] = [];
  for (let i = 0; i < arr.length; i += size) {
    result.push(arr.slice(i, i + size));
  }
  return result;
}

function mapPythonEmotion(label: string): EmotionLabel {
  const lower = label.toLowerCase();
  switch (lower) {
    case 'happy': return 'happy';
    case 'angry': return 'angry';
    case 'sad': return 'sad';
    case 'fearful': return 'fearful';
    case 'surprised': return 'surprised';
    case 'excited': return 'excited';
    case 'disgusted': return 'angry'; // Map disgusted to angry
    default: return 'neutral';
  }
}

function mergeEmotionScores(segments: SubtitleSegment[], cachedScores: any[]): SubtitleSegment[] {
  // cachedScores: array of { time: number, emotion: string, score: number }
  return segments.map(seg => {
    // Find the closest emotion score temporally to the center of this segment
    const midPoint = (seg.startSec + seg.endSec) / 2;
    let bestScore: any = null;
    let minDiff = Infinity;
    for (const score of cachedScores) {
      if (score.time >= seg.startSec && score.time <= seg.endSec) {
        const diff = Math.abs(score.time - midPoint);
        if (diff < minDiff) {
          minDiff = diff;
          bestScore = score;
        }
      }
    }
    if (bestScore) {
      return {
        ...seg,
        dominantEmotion: mapPythonEmotion(bestScore.emotion)
      };
    }
    return { ...seg, dominantEmotion: 'neutral' };
  });
}

function applyEmotionResults(batch: SubtitleSegment[], llmResults: Record<string, { emotion: string; score: number }>) {
  for (const seg of batch) {
    const res = llmResults[seg.id];
    if (res && res.emotion) {
      seg.dominantEmotion = mapPythonEmotion(res.emotion);
    } else {
      seg.dominantEmotion = 'neutral';
    }
  }
}

export async function classifySegmentEmotions(
  segments: SubtitleSegment[],
  audioPath?: string
): Promise<SubtitleSegment[]> {
  if (!segments || segments.length === 0) return segments;

  if (audioPath) {
    try {
      const cached = await getCachedEmotionScores(audioPath);
      if (cached && cached.length > 0) {
        return mergeEmotionScores(segments, cached);
      }
    } catch (err) {
      console.warn('[classifySegmentEmotions] Failed to read cached emotion scores:', err);
    }
  }

  // Fallback: text-only classification via LLM, batched
  const batches = chunkArray(segments, 20);
  for (const batch of batches) {
    try {
      const payload = JSON.stringify(batch.map(s => ({ id: s.id, text: s.text })));
      const result = await llmComplete(
        SYSTEM_PROMPTS.CAPTION_EMOTION,
        payload,
        { jsonMode: true, maxTokens: 1000 }
      );
      
      const clean = result.text.replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/```\s*$/i, '').trim();
      const parsed = JSON.parse(clean);
      applyEmotionResults(batch, parsed);
    } catch (err) {
      console.warn('[classifySegmentEmotions] LLM batch failed:', err);
    }
  }
  
  return segments;
}
