import { ipcMain } from 'electron';
import { callPython } from './services/pythonBridge.service';

export function registerPythonBridgeHandlers() {
  ipcMain.handle('python:run', async (_e, opts: any) => {
    // If it's a legacy health_check or similar call, map it to the health endpoint
    if (opts && (opts.script === 'health_check.py' || opts.script === 'health_check')) {
      return callPython('/health', {}, opts.timeoutMs ?? 5000);
    }
    // Generic fallback
    throw new Error(`python:run is deprecated. Script '${opts?.script}' should be invoked via callPython on the persistent HTTP server.`);
  });

  ipcMain.handle('python:check', async () => {
    try {
      await callPython('/health', {}, 5000);
      return { ok: true };
    } catch (e: any) {
      return { ok: false, error: e.message };
    }
  });
}
