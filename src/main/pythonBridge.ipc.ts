import { ipcMain } from 'electron';
import { runPython } from './services/pythonBridge.service';

export function registerPythonBridgeHandlers() {
  ipcMain.handle('python:run', async (_e, opts: any) => {
    return runPython(opts);
  });

  ipcMain.handle('python:check', async () => {
    try {
      await runPython({ script: 'health_check.py', timeoutMs: 5000 });
      return { ok: true };
    } catch (e: any) {
      return { ok: false, error: e.message };
    }
  });
}
