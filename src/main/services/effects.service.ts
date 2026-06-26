import * as path from 'path';
import * as fs from 'fs';
import ffmpeg from 'fluent-ffmpeg';
import { probeVideo, getAtempoFilter, extractThumbnails } from './ffmpeg.service';
import { runPython } from './pythonBridge.service';
import { appEnv } from './appEnv.service';

export interface FaceDetection {
  frame: number;
  time: number;
  bbox: [number, number, number, number]; // [x, y, w, h]
}

/**
 * Extracts the audio track from a video to a PCM WAV file.
 */
function extractAudioWav(videoPath: string, outputWav: string): Promise<void> {
  return new Promise((resolve, reject) => {
    ffmpeg(videoPath)
      .noVideo()
      .audioCodec('pcm_s16le')
      .output(outputWav)
      .on('end', () => resolve())
      .on('error', (err) => reject(err))
      .run();
  });
}

/**
 * Remuxes a video stream from originalVideo with an external audio track.
 */
function remuxAudio(originalVideo: string, cleanedAudio: string, output: string): Promise<void> {
  return new Promise((resolve, reject) => {
    ffmpeg()
      .input(originalVideo)
      .input(cleanedAudio)
      .outputOptions([
        '-map', '0:v',
        '-map', '1:a',
        '-c:v', 'copy',
      ])
      .output(output)
      .on('end', () => resolve())
      .on('error', (err) => reject(err))
      .run();
  });
}

/**
 * Applies a zoom effect (in, out, or punch) to a video segment.
 */
export async function addZoom(
  inputPath: string,
  outputPath: string,
  opts: { startTime: number; duration: number; scale: number; zoomType: 'in' | 'out' | 'punch' }
): Promise<void> {
  const info = await probeVideo(inputPath);
  const totalDuration = info.duration;
  const fps = info.fps || 30;
  const width = info.width || 1920;
  const height = info.height || 1080;
  const hasAudio = info.hasAudio;

  const startTime = opts.startTime;
  const duration = opts.duration;
  const scale = opts.scale;
  const zoomType = opts.zoomType;

  // Build zoompan expression based on zoomType
  const totalFrames = Math.round(duration * fps);
  let zoomExpr = '';

  if (zoomType === 'in') {
    const step = (scale - 1.0) / totalFrames;
    zoomExpr = `min(zoom+${step.toFixed(6)},${scale.toFixed(4)})`;
  } else if (zoomType === 'out') {
    const step = (scale - 1.0) / totalFrames;
    zoomExpr = `max(${scale.toFixed(4)}-(on-1)*${step.toFixed(6)},1.0)`;
  } else if (zoomType === 'punch') {
    // Zoom in takes 2/3 of the time, zoom out takes 1/3 of the time (2x speed)
    const N_in = Math.round(totalFrames * 2 / 3);
    const in_speed = (scale - 1.0) / N_in;
    const out_speed = (scale - 1.0) / (totalFrames - N_in);
    zoomExpr = `if(lte(on,${N_in}),1.0+on*${in_speed.toFixed(6)},${scale.toFixed(4)}-(on-${N_in})*${out_speed.toFixed(6)})`;
  }

  const zoompanFilter = `zoompan=z='${zoomExpr}':d=1:x='iw/2':y='ih/2':s=${width}x${height}`;

  // If the zoom is applied to the entire video length, do it in one filter
  if (startTime <= 0.05 && Math.abs(duration - totalDuration) <= 0.05) {
    return new Promise((resolve, reject) => {
      ffmpeg(inputPath)
        .videoFilter(zoompanFilter)
        .videoCodec('libx264')
        .audioCodec('copy')
        .output(outputPath)
        .on('end', () => resolve())
        .on('error', (err) => reject(err))
        .run();
    });
  }

  // Otherwise, split video into pre-zoom, zoom, and post-zoom segments and concat them
  let filterComplex = '';
  const preDuration = startTime;
  const postDuration = totalDuration - (startTime + duration);

  let preVideoIdx = -1;
  let zoomVideoIdx = 0;
  let postVideoIdx = -1;

  let segmentCount = 0;
  
  if (preDuration > 0.05) {
    filterComplex += `[0:v]trim=0:${preDuration.toFixed(4)},setpts=PTS-STARTPTS[v_pre];`;
    if (hasAudio) {
      filterComplex += `[0:a]atrim=0:${preDuration.toFixed(4)},asetpts=PTS-STARTPTS[a_pre];`;
    }
    preVideoIdx = segmentCount++;
  }

  filterComplex += `[0:v]trim=start=${startTime.toFixed(4)}:duration=${duration.toFixed(4)},setpts=PTS-STARTPTS,${zoompanFilter}[v_zoom];`;
  if (hasAudio) {
    filterComplex += `[0:a]atrim=start=${startTime.toFixed(4)}:duration=${duration.toFixed(4)},asetpts=PTS-STARTPTS[a_zoom];`;
  }
  zoomVideoIdx = segmentCount++;

  if (postDuration > 0.05) {
    const postStart = startTime + duration;
    filterComplex += `[0:v]trim=start=${postStart.toFixed(4)},setpts=PTS-STARTPTS[v_post];`;
    if (hasAudio) {
      filterComplex += `[0:a]atrim=start=${postStart.toFixed(4)},asetpts=PTS-STARTPTS[a_post];`;
    }
    postVideoIdx = segmentCount++;
  }

  // Concat segments
  let concatInputs = '';
  if (preVideoIdx !== -1) concatInputs += '[v_pre]' + (hasAudio ? '[a_pre]' : '');
  concatInputs += '[v_zoom]' + (hasAudio ? '[a_zoom]' : '');
  if (postVideoIdx !== -1) concatInputs += '[v_post]' + (hasAudio ? '[a_post]' : '');

  const audioConcatFlag = hasAudio ? ':a=1' : ':a=0';
  const audioOutputLabel = hasAudio ? '[outa]' : '';
  filterComplex += `${concatInputs}concat=n=${segmentCount}:v=1${audioConcatFlag}[outv]${audioOutputLabel}`;

  return new Promise((resolve, reject) => {
    let ff = ffmpeg()
      .input(inputPath)
      .complexFilter(filterComplex)
      .outputOptions('-map [outv]');

    if (hasAudio) {
      ff = ff.outputOptions('-map [outa]');
    }

    ff.videoCodec('libx264')
      .audioCodec('aac')
      .outputOptions('-preset superfast')
      .output(outputPath)
      .on('end', () => resolve())
      .on('error', (err) => reject(err))
      .run();
  });
}

/**
 * Automatically detects faces, smooths tracking coordinates, and applies a crop + scale zoom.
 */
export async function addFaceZoom(
  inputPath: string,
  outputPath: string,
  opts: { scale: number; padding: number; smoothing: number }
): Promise<void> {
  const info = await probeVideo(inputPath);
  const width = info.width || 1920;
  const height = info.height || 1080;
  const fps = info.fps || 30;

  // 1. Run YOLO/Haar face detection Python script
  const detections = (await runPython({
    script: 'yolo_detect.py',
    args: [inputPath],
    timeoutMs: 120000,
  })) as FaceDetection[];

  if (!detections || detections.length === 0) {
    // No face detected, fallback to standard zoom at center
    return addZoom(inputPath, outputPath, {
      startTime: 0,
      duration: info.duration,
      scale: opts.scale,
      zoomType: 'in',
    });
  }

  // 2. Smooth bounding boxes across frames
  // Convert float smoothing (0.0 to 1.0) to frame window size
  const windowSize = Math.max(3, Math.round(opts.smoothing * fps * 2) | 1); // Ensure odd number
  
  const smoothedDetections: FaceDetection[] = [];
  for (let i = 0; i < detections.length; i++) {
    let sumX = 0, sumY = 0, sumW = 0, sumH = 0;
    let count = 0;
    const start = Math.max(0, i - Math.floor(windowSize / 2));
    const end = Math.min(detections.length - 1, i + Math.floor(windowSize / 2));
    for (let j = start; j <= end; j++) {
      const bbox = detections[j].bbox;
      sumX += bbox[0];
      sumY += bbox[1];
      sumW += bbox[2];
      sumH += bbox[3];
      count++;
    }
    smoothedDetections.push({
      frame: detections[i].frame,
      time: detections[i].time,
      bbox: [sumX / count, sumY / count, sumW / count, sumH / count],
    });
  }

  // 3. Build crop filter variables
  // Zoom crop width & height
  let crop_w = Math.round(width / opts.scale);
  let crop_h = Math.round(height / opts.scale);
  if (crop_w % 2 !== 0) crop_w++;
  if (crop_h % 2 !== 0) crop_h++;

  // Generate crop x & y expressions centered on smoothed face coordinates
  let xExpr = '';
  let yExpr = '';

  for (const det of [...smoothedDetections].reverse()) {
    const fx = det.bbox[0];
    const fy = det.bbox[1];
    const fw = det.bbox[2];
    const fh = det.bbox[3];

    // Face center coordinates
    const cx = fx + fw / 2;
    const cy = fy + fh / 2;

    // Crop box top-left coordinates, clamped to video dimensions
    const rx = Math.max(0, Math.min(cx - crop_w / 2, width - crop_w));
    const ry = Math.max(0, Math.min(cy - crop_h / 2, height - crop_h));

    const t = det.time;
    if (!xExpr) {
      xExpr = rx.toFixed(2);
      yExpr = ry.toFixed(2);
    } else {
      xExpr = `if(lt(t,${t.toFixed(3)}),${rx.toFixed(2)},${xExpr})`;
      yExpr = `if(lt(t,${t.toFixed(3)}),${ry.toFixed(2)},${yExpr})`;
    }
  }

  // 4. Run FFmpeg crop + scale filter to restore resolution
  const cropFilter = `crop=${crop_w}:${crop_h}:${xExpr}:${yExpr},scale=${width}:${height}`;

  return new Promise((resolve, reject) => {
    ffmpeg(inputPath)
      .videoFilter(cropFilter)
      .videoCodec('libx264')
      .audioCodec('copy')
      .output(outputPath)
      .on('end', () => resolve())
      .on('error', (err) => reject(err))
      .run();
  });
}

/**
 * Reframes a video to a target aspect ratio using smart face tracking.
 */
export async function addSmartReframe(
  inputPath: string,
  outputPath: string,
  targetAspect: '9:16' | '1:1' | '4:3'
): Promise<void> {
  await runPython({
    script: 'smart_reframe.py',
    args: [inputPath, outputPath, targetAspect],
    timeoutMs: 180000,
  });
}

/**
 * Removes noise from the audio using DeepFilterNet3 (or falls back to fast RNNoise).
 */
export async function denoiseAudio(
  inputPath: string,
  outputPath: string,
  strength: number = 0.8
): Promise<void> {
  const info = await probeVideo(inputPath);
  if (!info.hasAudio) {
    // If no audio track, simply copy the file
    return new Promise((resolve, reject) => {
      ffmpeg(inputPath)
        .videoCodec('copy')
        .output(outputPath)
        .on('end', () => resolve())
        .on('error', (err) => reject(err))
        .run();
    });
  }

  const tempWav = path.join(appEnv.getTempDir(), `denoise_in_${Date.now()}.wav`);
  const cleanWav = path.join(appEnv.getTempDir(), `denoise_out_${Date.now()}.wav`);

  try {
    await extractAudioWav(inputPath, tempWav);
    
    // Attempt DeepFilterNet noise removal
    try {
      await runPython({
        script: 'deepfilter_denoise.py',
        args: [tempWav, cleanWav, String(strength)],
        timeoutMs: 180000,
      });
    } catch (err) {
      console.warn('DeepFilterNet failed, falling back to RNNoise:', err);
      // Fast fallback using RNNoise model path
      const modelsDir = appEnv.getModelsDir();
      const modelPath = path.join(modelsDir, 'rnnoise-default.rnnn');
      const escapedModelPath = modelPath.replace(/\\/g, '/').replace(/:/g, '\\:');
      
      await new Promise<void>((resolveFast, rejectFast) => {
        ffmpeg(tempWav)
          .audioFilter(`arnndn=m='${escapedModelPath}'`)
          .output(cleanWav)
          .on('end', () => resolveFast())
          .on('error', (e) => rejectFast(e))
          .run();
      });
    }

    // Remux clean audio WAV back to original video container
    await remuxAudio(inputPath, cleanWav, outputPath);
  } finally {
    // Cleanup intermediate files
    try { if (fs.existsSync(tempWav)) fs.unlinkSync(tempWav); } catch (_) {}
    try { if (fs.existsSync(cleanWav)) fs.unlinkSync(cleanWav); } catch (_) {}
  }
}

/**
 * Trims silence out of a video file.
 */
export async function removeSilence(
  inputPath: string,
  outputPath: string,
  opts: { silenceThresholdDb: number; minSilenceDuration: number }
): Promise<void> {
  await runPython({
    script: 'remove_silence.py',
    args: [inputPath, outputPath, String(opts.silenceThresholdDb), String(opts.minSilenceDuration)],
    timeoutMs: 180000,
  });
}

/**
 * Creates a speed ramp video containing multiple speed segments.
 */
export async function speedRamp(
  inputPath: string,
  outputPath: string,
  segments: Array<{ start: number; end: number; speed: number }>
): Promise<void> {
  const info = await probeVideo(inputPath);
  const totalDur = info.duration;
  const hasAudio = info.hasAudio;

  // Sort and build segments with gaps filled at speed 1.0
  const sortedRamps = [...segments].sort((a, b) => a.start - b.start);
  const finalSegments: Array<{ start: number; end: number; speed: number }> = [];
  let lastEnd = 0;

  for (const r of sortedRamps) {
    if (r.start > lastEnd + 0.01) {
      finalSegments.push({ start: lastEnd, end: r.start, speed: 1.0 });
    }
    finalSegments.push(r);
    lastEnd = r.end;
  }
  if (totalDur > lastEnd + 0.01) {
    finalSegments.push({ start: lastEnd, end: totalDur, speed: 1.0 });
  }

  // Build FFmpeg complex filter
  let filterComplex = '';
  for (let i = 0; i < finalSegments.length; i++) {
    const s = finalSegments[i];
    filterComplex += `[0:v]trim=start=${s.start.toFixed(4)}:end=${s.end.toFixed(4)},setpts=(PTS-STARTPTS)/${s.speed.toFixed(4)}[v_${i}];`;
    if (hasAudio) {
      let audioFilter = `atrim=start=${s.start.toFixed(4)}:end=${s.end.toFixed(4)},asetpts=PTS-STARTPTS`;
      const atempo = getAtempoFilter(s.speed);
      if (atempo) {
        audioFilter += `,${atempo}`;
      }
      filterComplex += `[0:a]${audioFilter}[a_${i}];`;
    }
  }

  let concatInputs = '';
  for (let i = 0; i < finalSegments.length; i++) {
    concatInputs += `[v_${i}]`;
    if (hasAudio) {
      concatInputs += `[a_${i}]`;
    }
  }

  const audioConcatFlag = hasAudio ? ':a=1' : ':a=0';
  const audioOutputLabel = hasAudio ? '[outa]' : '';
  filterComplex += `${concatInputs}concat=n=${finalSegments.length}:v=1${audioConcatFlag}[outv]${audioOutputLabel}`;

  return new Promise((resolve, reject) => {
    let ff = ffmpeg()
      .input(inputPath)
      .complexFilter(filterComplex)
      .outputOptions('-map [outv]');

    if (hasAudio) {
      ff = ff.outputOptions('-map [outa]');
    }

    ff.videoCodec('libx264')
      .audioCodec('aac')
      .outputOptions('-preset superfast')
      .output(outputPath)
      .on('end', () => resolve())
      .on('error', (err) => reject(err))
      .run();
  });
}

/**
 * Shifts audio pitch/tone using sample rate resampling.
 */
export async function changeTone(inputPath: string, outputPath: string, toneName: string): Promise<void> {
  await runPython({
    script: 'change_tone.py',
    args: [inputPath, outputPath, toneName],
    timeoutMs: 120000,
  });
}
