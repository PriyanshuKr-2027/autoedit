import { ipcMain } from 'electron';
import { enqueueAsync } from './services/exportQueue.service';
import * as ttsService from './services/tts.service';

export function registerTtsHandlers() {
  // ─── tts:generate ─────────────────────────────────────────────────────────
  // Params: { text: string, voice: string, opts?: { stability?, similarityBoost?, rate? } }
  // Returns: TTSResult { audioPath, duration, provider }
  ipcMain.handle('tts:generate', async (_e, params: {
    text: string;
    voice: string;
    opts?: { stability?: number; similarityBoost?: number; rate?: number };
  }) => {
    const jobId = `tts-${Math.random().toString(36).substring(2, 9)}`;
    // Return jobId IMMEDIATELY — TTS synthesis runs in the background queue
    return enqueueAsync({
      jobId,
      type: 'tts',
      payload: params,
      handler: async (_job, broadcast) => {
        broadcast('job:progress', { jobId, stage: 'Generating voiceover…', percent: 10 });

        const { text, voice, opts = {} } = params;
        const rate = opts.rate ?? 1.0;

        // Run base generation (ElevenLabs or Piper) without speed so we can
        // broadcast a separate progress update for the speed step.
        const baseOpts = { ...opts, rate: 1.0 };
        const result = await ttsService.generate(text, voice, baseOpts);

        // Optional speed processing
        if (Math.abs(rate - 1.0) > 0.01) {
          broadcast('job:progress', { jobId, stage: 'Applying speed…', percent: 80 });
          const speedPath = result.audioPath.replace(/\.mp3$/, '_speed.mp3');
          await ttsService.applySpeed(result.audioPath, speedPath, rate);
          try {
            const { probeVideo } = await import('./services/ffmpeg.service');
            const info = await probeVideo(speedPath).catch(() => ({ duration: result.duration } as any));
            result.audioPath = speedPath;
            result.duration = info.duration || result.duration;
          } catch {
            result.audioPath = speedPath;
          }
        }

        broadcast('job:progress', { jobId, stage: 'Done', percent: 100 });
        return result;
      },
    });
  });

  // ─── tts:listVoices ───────────────────────────────────────────────────────
  // Returns: Array<VoiceInfo> for both ElevenLabs (cloud) and Piper (local)
  ipcMain.handle('tts:listVoices', async () => {
    const [elVoices, piperVoices] = await Promise.allSettled([
      ttsService.listElevenLabsVoices(),
      Promise.resolve(ttsService.listPiperVoices()),
    ]);

    const cloud = elVoices.status === 'fulfilled' ? elVoices.value : [];
    const local = piperVoices.status === 'fulfilled' ? piperVoices.value : [];
    return [...cloud, ...local];
  });
}
