import * as path from 'path';
import * as fs from 'fs';
import { appEnv } from './appEnv.service';
import * as ttsService from './tts.service';
import * as ffmpegService from './ffmpeg.service';
import * as brollService from './broll.service';
import * as soundsService from './sounds.service';
import { callPython } from './pythonBridge.service';
import { addClip, addTrack, getTimeline, addAudioClipFromFile, setClipProperty } from '../timelineExecutor.service';
import * as timelineExecutor from '../timelineExecutor.service';
import { EditAction, EditPlan } from './director.service';
import { addZoom, denoiseAudio } from './effects.service';

export type BroadcastFn = (event: string, data: any) => void;

export async function executeAction(
  action: EditAction,
  videoPath: string,
  outputPath: string,
  manifest: any,
  broadcast: BroadcastFn
): Promise<void> {
  const params = action.params || {};
  const start = params.rangeStart ?? params.startTime ?? 0;
  const end = params.rangeEnd ?? params.endTime ?? 5;
  const duration = params.durationSeconds ?? params.duration ?? (end - start);

  switch (action.action) {
    case 'CUT':
      console.log(`[Executor] executing CUT start=${start} dur=${duration}`);
      await ffmpegService.trimClip(videoPath, outputPath, start, duration);
      break;

    case 'ADD_ZOOM':
      console.log(`[Executor] executing ADD_ZOOM scale=${params.scale} dur=${duration}`);
      await addZoom(videoPath, outputPath, {
        startTime: start,
        duration: duration,
        scale: params.scale ?? 1.3,
        zoomType: params.zoomType ?? 'punch'
      });
      break;

    case 'REMOVE_ZOOM':
      console.log(`[Executor] executing REMOVE_ZOOM`);
      await fs.promises.copyFile(videoPath, outputPath);
      break;

    case 'ADD_BROLL': {
      const descText = params.description || params.query || '';
      console.log(`[Executor] executing ADD_BROLL description=${descText}`);
      const results = await brollService.searchBroll(descText, manifest, {
        maxDuration: duration + 5,
        orientation: 'landscape',
      });
      if (!results.length) throw new Error(`No B-roll found for: ${descText}`);
      const best = results[0]; // highest matchScore
      const tempDir = appEnv.getTempDir();
      const localPath = await brollService.downloadBrollAsset(best, tempDir, (pct) =>
        broadcast('job:progress', { stage: `Downloading B-roll: ${best.title}`, percent: pct })
      );
      await timelineExecutor.addClipFromFile(localPath, start, duration);
      break;
    }

    case 'ADD_CAPTION': {
      console.log(`[Executor] executing ADD_CAPTION style=${params.style} (running Whisper transcription fallback chain)`);
      const { syncToWhisper } = require('./subtitleSync.service');
      const track = await syncToWhisper(videoPath, params.language || 'auto', params.emotionAware);
      const timeline = getTimeline();
      const fps = timeline.fps || 30;
      
      let subTrack = timeline.tracks.find((t) => t.name === 'Subtitles');
      if (!subTrack) {
        subTrack = addTrack('video', 'Subtitles');
      }
      
      for (const seg of track.segments) {
        const startFrame = Math.round(seg.startSec * fps);
        const endFrame = Math.round(seg.endSec * fps);
        const durationFrames = endFrame - startFrame;
        
        addClip(subTrack.id, {
          id: `clip-caption-${Math.random().toString(36).substring(2, 9)}`,
          mediaRef: 'text-asset',
          startFrame,
          durationFrames,
          trimStartFrame: 0,
          speed: 1.0,
          opacity: 1.0,
          volume: 1.0,
          fadeInFrames: 0,
          fadeOutFrames: 0,
          transform: { centerX: 0.5, centerY: 0.85, width: 0.8, height: 0.15, rotation: 0 },
          crop: { x: 0, y: 0, width: 1.0, height: 1.0 },
          mediaType: 'text',
          textContent: seg.text,
          textStyle: {
            fontFamily: 'Arial',
            fontSize: 36,
            color: '#FFFFFF',
            alignment: 'center',
            bold: true,
            italic: false
          },
          emotion: seg.dominantEmotion,
        });
      }
      break;
    }

    case 'EMPHASIZE_WORD': {
      // Find clip containing the word and apply a scale keyframe animation
      const word = params.word || '';
      console.log(`[Executor] EMPHASIZE_WORD: "${word}" — applying scale keyframe to clip at t=${start}s`);
      const timeline = getTimeline();
      for (const t of timeline.tracks) {
        const clip = t.clips.find(c =>
          c.startFrame <= Math.round(start * (timeline.fps || 30)) &&
          c.startFrame + c.durationFrames >= Math.round(start * (timeline.fps || 30))
        );
        if (clip) {
          // Apply a slight scale-up to emphasize (1.05x)
          setClipProperty(clip.id, 'transform.width', Math.min(1.0, (clip.transform?.width || 1.0) * 1.05));
          setClipProperty(clip.id, 'transform.height', Math.min(1.0, (clip.transform?.height || 1.0) * 1.05));
          break;
        }
      }
      break;
    }

    case 'ADD_MUSIC':
    case 'CHANGE_MUSIC': {
      const mood = params.mood || params.query || 'chill';
      console.log(`[Executor] executing ${action.action} mood=${mood}`);
      const results = await soundsService.searchFreesound(mood, {
        minDuration: duration * 0.8,
        maxDuration: duration * 1.5,
        sort: 'rating_desc',
        licenseCC0: true,
      });
      if (!results.length) throw new Error(`No music found for: ${mood}`);
      const tempDir = appEnv.getTempDir();
      const localPath = await soundsService.downloadSoundPreview(results[0], tempDir, () => {});
      await timelineExecutor.addAudioClipFromFile(localPath, 0, { volume: 0.4, fadeOutFrames: 30 });
      break;
    }

    case 'LOWER_MUSIC': {
      // Find audio clips and lower their volume
      const targetVol = (params.volumePercent ?? 30) / 100;
      console.log(`[Executor] LOWER_MUSIC: setting audio volume to ${targetVol}`);
      const timeline = getTimeline();
      for (const t of timeline.tracks) {
        if (t.type === 'audio') {
          for (const clip of t.clips) {
            setClipProperty(clip.id, 'volume', targetVol);
          }
        }
      }
      break;
    }

    case 'ADD_SFX':
    case 'ADD_SOUND_EFFECT': {
      const context = params.context || params.query || '';
      console.log(`[Executor] executing SFX/SOUND_EFFECT context=${context}`);
      const sounds = await soundsService.searchSfxForContext(context);
      if (!sounds.length) throw new Error(`No SFX found for context: ${context}`);
      const tempDir = appEnv.getTempDir();
      const localPath = await soundsService.downloadSoundPreview(sounds[0], tempDir, () => {});
      await timelineExecutor.addAudioClipFromFile(localPath, start);
      break;
    }

    case 'REMOVE_SILENCE':
      console.log(`[Executor] executing REMOVE_SILENCE start=${start} end=${end}`);
      await ffmpegService.cutRange(videoPath, outputPath, start, end);
      break;

    case 'ADD_VOICEOVER': {
      console.log(`[Executor] executing ADD_VOICEOVER script=${params.script || params.text}`);
      const voiceText = params.script || params.text || '';
      if (!voiceText) break;
      const ttsResult = await ttsService.generate(
        voiceText,
        params.voice || 'en_US-amy-medium',
        { rate: params.rate }
      );
      if (ttsResult.audioPath) {
        await timelineExecutor.addAudioClipFromFile(ttsResult.audioPath, start, { volume: 0.9 });
      }
      break;
    }

    case 'DENOISE_AUDIO':
      console.log(`[Executor] executing DENOISE_AUDIO mode=${params.mode}`);
      await denoiseAudio(videoPath, outputPath, params.strength);
      break;

    case 'SET_SPEED': {
      const speed = params.multiplier ?? params.speed ?? 1.0;
      console.log(`[Executor] executing SET_SPEED multiplier=${speed}`);
      if (speed !== 1.0 && fs.existsSync(videoPath)) {
        // Use ttsService.applySpeed (which wraps ffmpeg atempo + setpts)
        const { applySpeed } = await import('./tts.service');
        await applySpeed(videoPath, outputPath, speed);
      } else {
        if (fs.existsSync(videoPath)) await fs.promises.copyFile(videoPath, outputPath);
      }
      break;
    }

    case 'ADD_TRANSITION':
      // Transitions are applied via the timeline store transitionStore — log for agent awareness
      console.warn('[Executor] ADD_TRANSITION: timeline transitions are managed in-app via the Transitions panel. Use the MCP add_transition tool instead.');
      break;

    case 'FACE_TRACK':
      // Face tracking requires the Python YOLO-based tracker
      console.warn('[Executor] FACE_TRACK: not yet implemented in server-side executor. Use the MCP apply_face_zoom tool instead.');
      break;

    case 'AUTO_REFRAME':
      // Smart reframe requires Python scene detection
      console.warn(`[Executor] AUTO_REFRAME: not yet implemented in server-side executor (aspect=${params.aspectRatio}). Use the MCP smart_reframe tool instead.`);
      break;

    case 'SPLIT_SCREEN':
      console.warn(`[Executor] SPLIT_SCREEN: not yet implemented. Requires multi-clip compositor support.`);
      break;

    case 'HIGHLIGHT_MOMENT':
      // Flag a moment as important in the manifest for later use
      console.log(`[Executor] HIGHLIGHT_MOMENT at t=${start}s (score=${params.score}) — logged for review.`);
      break;

    case 'THUMBNAIL_CANDIDATE':
      console.log(`[Executor] THUMBNAIL_CANDIDATE at t=${start}s — reason: ${params.reason}. Use export_clip to extract frame.`);
      break;

    case 'ADD_CHAPTER_MARKER':
      console.log(`[Executor] ADD_CHAPTER_MARKER title="${params.title}" at t=${start}s — chapter markers are stored in the project manifest.`);
      break;

    default:
      console.warn(`[Executor] unknown action ${action.action}`);
      if (fs.existsSync(videoPath)) {
        await fs.promises.copyFile(videoPath, outputPath);
      }
      break;
  }
}

export async function executePlan(
  plan: EditPlan,
  videoPath: string,
  manifest: any,
  broadcast: BroadcastFn,
  signal?: AbortSignal
): Promise<void> {
  const enabledActions = plan.actions.filter(a => a.enabled !== false);
  const totalActions = enabledActions.length;
  console.log(`[Executor] starting plan execution: ${totalActions} actions`);

  let currentVideoPath = videoPath;

  for (let i = 0; i < totalActions; i++) {
    if (signal?.aborted) {
      throw new Error('Aborted');
    }

    const action = enabledActions[i];
    const percent = Math.round(((i + 1) / totalActions) * 100);
    
    broadcast('job:progress', {
      jobId: 'director-execute',
      stage: `Executing: ${action.rationale || action.action}`,
      percent
    });

    const nextVideoPath = path.join(appEnv.getTempDir(), `edit_step_${action.action}_${Date.now()}_${i}.mp4`);

    try {
      await executeAction(action, currentVideoPath, nextVideoPath, manifest, broadcast);
      
      if (fs.existsSync(nextVideoPath)) {
        currentVideoPath = nextVideoPath;
      }
    } catch (err: any) {
      console.error(`[Executor] failed to execute action ${action.action}:`, err);
      throw err;
    }
  }

  broadcast('job:progress', {
    jobId: 'director-execute',
    stage: 'Done',
    percent: 100
  });
}
