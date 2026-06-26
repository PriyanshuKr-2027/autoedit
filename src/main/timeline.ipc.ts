import { ipcMain } from 'electron';
import {
  setTimeline,
  setMediaManifest,
  setProjectDir,
  executePlan,
  addTrack,
} from './timelineExecutor.service';
import { Timeline } from '../shared/types/timeline';
import { MediaManifest } from './projectStore.service';

export function registerTimelineIpcHandlers(): void {
  // Sync the timeline from renderer to main process
  ipcMain.on('timeline:sync', (_event, timeline: Timeline) => {
    setTimeline(timeline, true); // skip broadcast because the renderer is already updated
  });

  // Sync the manifest from renderer to main process
  ipcMain.on('manifest:sync', (_event, manifest: MediaManifest) => {
    setMediaManifest(manifest);
  });

  // Sync the projectDir from renderer to main process
  ipcMain.on('projectDir:sync', (_event, projectDir: string | null) => {
    setProjectDir(projectDir);
  });

  // Add a track to the timeline from the renderer process
  ipcMain.handle('timeline:addTrack', (_event, { type, name }) => {
    return addTrack(type, name);
  });

  // Execute in-app agent's mock/real plan steps
  ipcMain.handle('agent:executePlan', async (_event, steps: Array<{ type: string; description: string }>) => {
    try {
      const results = await executePlan(steps);
      return results;
    } catch (err: any) {
      console.error('Failed to execute plan:', err);
      throw err;
    }
  });
}

export const registerTimelineHandlers = registerTimelineIpcHandlers;

