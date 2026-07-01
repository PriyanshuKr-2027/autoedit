import { ipcMain } from 'electron';
import * as executor from './timelineExecutor.service';

export function registerTimelineIpcHandlers(): void {
  // timeline:get
  ipcMain.handle('timeline:get', () => ({
    timeline: executor.getTimeline(),
    transitions: executor.getTransitions(),
  }));

  // Add track
  ipcMain.handle('timeline:addTrack', (_e, { type, name }) => {
    return executor.addTrack(type, name);
  });

  // Remove track
  ipcMain.handle('timeline:removeTrack', (_e, { trackId }) => {
    executor.removeTrack(trackId);
    return { success: true };
  });

  // Reorder track
  ipcMain.handle('timeline:reorderTrack', (_e, { trackId, newIndex }) => {
    executor.reorderTrack(trackId, newIndex);
    return { success: true };
  });

  // Group selected tracks
  ipcMain.handle('timeline:groupSelectedTracks', (_e, { trackIds }) => {
    executor.groupSelectedTracks(trackIds);
    return { success: true };
  });

  // Add clip
  ipcMain.handle('timeline:addClip', (_e, { trackId, clip }) => {
    return executor.addClip(trackId, clip);
  });

  // Remove clip
  ipcMain.handle('timeline:removeClip', (_e, { clipId }) => {
    executor.removeClip(clipId);
    return { success: true };
  });

  // Move clip
  ipcMain.handle('timeline:moveClip', (_e, { clipId, newStartFrame, newTrackId }) => {
    executor.moveClip(clipId, newStartFrame, newTrackId);
    return { success: true };
  });

  // Trim clip
  ipcMain.handle('timeline:trimClip', (_e, { clipId, edge, newFrame }) => {
    executor.trimClip(clipId, edge, newFrame);
    return { success: true };
  });

  // Split clip
  ipcMain.handle('timeline:splitClip', (_e, { clipId, atFrame }) => {
    return executor.splitClip(clipId, atFrame);
  });

  // Ripple delete
  ipcMain.handle('timeline:rippleDelete', (_e, { clipId }) => {
    executor.rippleDelete(clipId);
    return { success: true };
  });

  // Set clip property
  ipcMain.handle('timeline:setClipProperty', (_e, { clipId, property, value }) => {
    executor.setClipProperty(clipId, property, value);
    return { success: true };
  });

  // Set track property
  ipcMain.handle('timeline:setTrackProperty', (_e, { trackId, property, value }) => {
    executor.setTrackProperty(trackId, property, value);
    return { success: true };
  });

  // Add transition
  ipcMain.handle('timeline:addTransition', (_e, transition) => {
    executor.addTransition(transition);
    return { success: true };
  });

  // Remove transition
  ipcMain.handle('timeline:removeTransition', (_e, { transitionId }) => {
    executor.removeTransition(transitionId);
    return { success: true };
  });

  // Add keyframe
  ipcMain.handle('timeline:addKeyframe', (_e, { clipId, property, frame, value, interpolation }) => {
    executor.addKeyframe(clipId, property, frame, value, interpolation);
    return { success: true };
  });

  // Remove keyframe
  ipcMain.handle('timeline:removeKeyframe', (_e, { clipId, property, frameIndex }) => {
    executor.removeKeyframe(clipId, property, frameIndex);
    return { success: true };
  });

  // Add overlay
  ipcMain.handle('timeline:addOverlay', (_e, { clipId, overlay }) => {
    return executor.addOverlay(clipId, overlay);
  });

  // Remove overlay
  ipcMain.handle('timeline:removeOverlay', (_e, { clipId, overlayId }) => {
    executor.removeOverlay(clipId, overlayId);
    return { success: true };
  });

  // Sync - called on renderer startup
  ipcMain.handle('timeline:sync', () => ({
    timeline: executor.getTimeline(),
    transitions: executor.getTransitions(),
  }));

  // Push update
  ipcMain.handle('timeline:pushUpdate', (_e, { timeline, transitions }) => {
    const t = { ...timeline };
    if (transitions) {
      t.transitions = transitions;
    }
    executor.setTimeline(t, { silent: true });
    return { success: true };
  });

  // Undo
  ipcMain.handle('timeline:undo', () => {
    executor.undo();
    return { success: true };
  });

  // Redo
  ipcMain.handle('timeline:redo', () => {
    executor.redo();
    return { success: true };
  });

  // Push undo snapshot
  ipcMain.handle('timeline:pushUndoSnapshot', () => {
    executor.pushUndo();
    return { success: true };
  });

  // Execute mock plan steps
  ipcMain.handle('agent:executePlan', async (_event, steps: Array<{ type: string; description: string }>) => {
    try {
      const results = await executor.executePlan(steps);
      return results;
    } catch (err: any) {
      console.error('Failed to execute plan:', err);
      throw err;
    }
  });
}

export const registerTimelineHandlers = registerTimelineIpcHandlers;
