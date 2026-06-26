import { ipcMain } from 'electron';
import * as llmRouter from './services/llmRouter.service';
import { store } from './services/llmRouter.service';

export function registerLlmHandlers() {
  ipcMain.handle('llm:hasKeysConfigured', async () => {
    return !!(llmRouter.getGroqKey() || llmRouter.getCerebrasKey() || llmRouter.getZenmuxKey());
  });

  ipcMain.handle('llm:complete', async (_e, { systemPrompt, userPrompt, opts }) => {
    return llmRouter.llmComplete(systemPrompt, userPrompt, opts);
  });

  ipcMain.handle('llm:detectClips', async (_e, { transcript, instruction }) => {
    // Ported from llm.js, uses llmComplete with preferReasoning: true
    return llmRouter.detectClips(transcript, instruction);
  });

  ipcMain.handle('agent:send', async (_e, { mode, message, context }: { mode: string; message: string; context: any }) => {
    const systemPrompt = `You are an AI video editing assistant inside ClipAI, a professional video editor.
Mode: ${mode}.
Timeline context: ${JSON.stringify(context ?? {}, null, 2)}
Help the user with their editing task. Be concise, practical, and specific.`;
    const { text, provider } = await llmRouter.llmComplete(systemPrompt, message, { preferSpeed: true });
    return {
      response: text,
      provider,
      suggestedEditPlan: null
    };
  });
}
