import { ipcMain, BrowserWindow } from 'electron';
import * as crypto from 'crypto';
import {
  searchFreesound,
  getSimilarSounds,
  downloadSoundPreview,
  searchSfxForContext,
  SoundResult
} from './services/sounds.service';
import { getCached, setCached } from './services/apiCache.service';
import { appEnv } from './services/appEnv.service';
import * as musicService from './services/music.service';
import * as exportQueue from './services/exportQueue.service';

async function fetchSoundResult(soundId: number): Promise<SoundResult> {
  const key = process.env.FREESOUND_API_KEY;
  if (!key) throw new Error('FREESOUND_API_KEY not set');

  const FIELDS = 'id,name,tags,license,duration,avg_rating,previews,images,username,description';
  const res = await fetch(`https://freesound.org/apiv2/sounds/${soundId}/?fields=${FIELDS}`, {
    headers: { Authorization: `Token ${key}` },
  });
  if (!res.ok) throw new Error(`Freesound details API error: ${res.status}`);

  const s = await res.json();
  return {
    id: s.id,
    name: s.name,
    tags: s.tags ?? [],
    duration: s.duration,
    avgRating: s.avg_rating,
    username: s.username,
    license: s.license,
    description: s.description ?? '',
    previewUrlHq: s.previews?.['preview-hq-mp3'] ?? '',
    previewUrlLq: s.previews?.['preview-lq-mp3'] ?? '',
    waveformUrl: s.images?.waveform_m ?? '',
    spectralUrl: s.images?.spectral_m ?? '',
  };
}

export function registerSoundsHandlers() {
  ipcMain.handle('sounds:search', async (_e, arg: string | { query: string; opts?: any }) => {
    let query = '';
    let opts = {};
    if (typeof arg === 'string') {
      query = arg;
    } else if (arg && typeof arg === 'object') {
      query = arg.query || '';
      opts = arg.opts || {};
    }

    const cacheKey = `freesound:${query}:${JSON.stringify(opts ?? {})}`;
    const cached = await getCached<SoundResult[]>(cacheKey, 'freesound');
    if (cached) return cached;

    const results = await searchFreesound(query, opts);
    await setCached(cacheKey, results, 'freesound');
    return results;
  });

  ipcMain.handle('sounds:searchContext', async (_e, { context }) => {
    return searchSfxForContext(context);
  });

  ipcMain.handle('sounds:similar', async (_e, { soundId }) => {
    return getSimilarSounds(Number(soundId));
  });

  ipcMain.handle('sounds:download', async (event, arg: { sound?: any; soundId?: any; outputDir?: string }) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    let sound = arg.sound;
    if (!sound && arg.soundId) {
      sound = await fetchSoundResult(Number(arg.soundId));
    }
    if (!sound) {
      throw new Error('No sound or soundId provided for download');
    }

    const targetDir = arg.outputDir ?? appEnv.getTempDir();
    return downloadSoundPreview(
      sound,
      targetDir,
      (pct) => {
        if (win && !win.isDestroyed()) {
          win.webContents.send('job:progress', {
            jobId: sound.id,
            stage: 'Downloading SFX...',
            percent: pct,
          });
        }
      }
    );
  });

  ipcMain.handle('music:detectBeats', async (_e, { audioPath }) => {
    return musicService.detectBeats(audioPath);
  });

  ipcMain.handle('music:separateVocals', async (_e, { audioPath, outputDir }) => {
    return exportQueue.enqueueAsync({
      jobId: crypto.randomUUID(),
      type: 'export',
      payload: { audioPath },
      handler: async (_, broadcast) => {
        broadcast('job:progress', { stage: 'Separating vocals (this takes a minute)...', percent: 10 });
        return musicService.separateVocals(audioPath, outputDir, (pct) => {
          broadcast('job:progress', { stage: 'Separating vocals...', percent: pct });
        });
      }
    });
  });

  ipcMain.handle('music:duckAudio', async (_e, { musicPath, speechPath, outputPath }) => {
    return musicService.duckAudio(musicPath, speechPath, outputPath);
  });
}
