import { ipcMain, BrowserWindow } from 'electron';
import * as crypto from 'crypto';
import { enqueueAsync } from './services/exportQueue.service';
import * as directorService from './services/director.service';
import * as editPlanExecutor from './services/editPlanExecutor.service';
import { hasConnectedAgent } from './services/mcpServer.service';
import { proposeEditPlan } from './timelineExecutor.service';
import { tryDirectExecution } from './services/directExecutor.service';
import { getTimeline, findMostRecentOrLongestClip } from './timelineExecutor.service';

let activeAbortController: AbortController | null = null;

export function cancelActiveCommand() {
  if (activeAbortController) {
    console.log('[Director IPC] Cancelling active command');
    activeAbortController.abort();
    activeAbortController = null;
  }
}

export function registerDirectorHandlers() {
  // ── agent:cancelCommand ──────────────────────────────────────────────────
  ipcMain.handle('agent:cancelCommand', () => {
    cancelActiveCommand();
    return { success: true };
  });

  // ── director:generatePlan ────────────────────────────────────────────────
  ipcMain.handle('director:generatePlan', async (event, { videoPath, instruction, mode, clipId }) => {
    cancelActiveCommand();
    
    const controller = new AbortController();
    activeAbortController = controller;
    const signal = controller.signal;

    const win = BrowserWindow.fromWebContents(event.sender)!;
    const jobId = crypto.randomUUID();

    // Return jobId IMMEDIATELY — plan generation runs in background queue
    const result = enqueueAsync({
      jobId,
      type: 'autoedit',
      payload: { videoPath, instruction },
      handler: async (_, broadcast) => {
        broadcast('job:progress', { jobId, stage: 'Collecting signals...', percent: 5 });
        
        if (signal.aborted) throw new Error('Aborted');

        if (hasConnectedAgent()) {
          const plan = await proposeEditPlan(instruction, clipId, true);
          broadcast('job:progress', { jobId, stage: 'Plan ready', percent: 100 });
          return plan;
        }

        const context = await directorService.collectContext(videoPath, { signal });
        if (signal.aborted) throw new Error('Aborted');

        // Attach timeline for context compression before built-in LLM call
        context.timeline = getTimeline();

        broadcast('job:progress', { jobId, stage: 'Generating plan...', percent: 60 });
        const plan = await directorService.generatePlan(context, instruction, mode ?? 'full', { signal });
        broadcast('job:progress', { jobId, stage: 'Plan ready', percent: 100 });
        return plan;
      }
    });

    if (activeAbortController === controller) {
      activeAbortController = null;
    }
    return result;
  });

  // ── director:executePlan ─────────────────────────────────────────────────
  ipcMain.handle('director:executePlan', async (event, { plan, videoPath, manifest }) => {
    cancelActiveCommand();

    const controller = new AbortController();
    activeAbortController = controller;
    const signal = controller.signal;

    const win = BrowserWindow.fromWebContents(event.sender)!;
    const jobId = crypto.randomUUID();

    // Return jobId IMMEDIATELY — plan execution runs in background queue
    const result = enqueueAsync({
      jobId,
      type: 'autoedit',
      payload: { plan },
      handler: async (_, broadcast) => {
        if (signal.aborted) throw new Error('Aborted');
        await editPlanExecutor.executePlan(
          plan, 
          videoPath, 
          manifest, 
          (evt, data) => {
            if (!win.isDestroyed()) {
              win.webContents.send(evt, data);
            }
          },
          signal
        );
        return { success: true };
      }
    });

    if (activeAbortController === controller) {
      activeAbortController = null;
    }
    return result;
  });

  // ── director:parsePrompt ─────────────────────────────────────────────────
  ipcMain.handle('director:parsePrompt', async (_e, { promptText, videoPath, clipId }) => {
    cancelActiveCommand();

    // Try direct execution FIRST (0ms, no LLM needed)
    let targetClipId = clipId;
    if (!targetClipId) {
      const timeline = getTimeline();
      const bestClip = findMostRecentOrLongestClip(timeline);
      if (bestClip) {
        targetClipId = bestClip.id;
      }
    }

    const direct = tryDirectExecution(promptText, targetClipId);
    if (direct) {
      console.log(`[Director] Direct match: ${direct.tool} (skipped LLM)`);
      return [{
        tool: direct.tool,
        args: direct.args,
        description: `Direct: ${promptText}`,
        source: 'direct'
      }];
    }

    const controller = new AbortController();
    activeAbortController = controller;
    const signal = controller.signal;

    try {
      const context = await directorService.collectContext(videoPath, { fast: true, signal });
      if (signal.aborted) throw new Error('Aborted');
      return await directorService.parsePrompt(promptText, context, { signal });
    } finally {
      if (activeAbortController === controller) {
        activeAbortController = null;
      }
    }
  });
}
