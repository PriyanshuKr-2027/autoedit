import { ipcMain } from 'electron';
import * as settingsService from './services/settings.service';

export function registerSettingsHandlers() {
  // ── API Key handlers ──────────────────────────────────────────────────────
  ipcMain.handle('settings:getKey', async (_e, name: string) => {
    return settingsService.getKey(name);
  });

  ipcMain.handle('settings:setKey', async (_e, { name, value }: { name: string; value: string }) => {
    await settingsService.setKey(name, value);
    return { success: true };
  });

  ipcMain.handle('settings:deleteKey', async (_e, name: string) => {
    await settingsService.deleteKey(name);
    return { success: true };
  });

  // ── Non-sensitive settings ────────────────────────────────────────────────
  ipcMain.handle('settings:get', async (_e, key: string) => {
    return settingsService.getSetting(key);
  });

  ipcMain.handle('settings:set', async (_e, { key, value }: { key: string; value: any }) => {
    settingsService.setSetting(key, value);
    return { success: true };
  });

  ipcMain.handle('settings:getAll', async () => {
    return settingsService.getAllSettings();
  });

  // ── Provider connectivity test ────────────────────────────────────────────
  ipcMain.handle('settings:testProvider', async (_e, provider: string) => {
    return settingsService.testProvider(provider as any);
  });

  // ── Queue snapshot ────────────────────────────────────────────────────────
  ipcMain.handle('queue:snapshot', async () => {
    const { getQueueSnapshot } = await import('./services/exportQueue.service');
    return getQueueSnapshot();
  });
}
