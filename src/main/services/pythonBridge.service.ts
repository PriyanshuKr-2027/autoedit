import { ChildProcess, spawn } from 'node:child_process';
import path from 'node:path';
import { appEnv } from './appEnv.service';

const PYTHON_PORT = 5001;
const PYTHON_BASE = `http://127.0.0.1:${PYTHON_PORT}`;

let pythonServerProcess: ChildProcess | null = null;
let serverReady = false;
let serverStartupPromise: Promise<void> | null = null;

export function startPythonServer(): Promise<void> {
  if (serverStartupPromise) {
    return serverStartupPromise;
  }

  serverStartupPromise = (async () => {
    const pythonBin = appEnv.getPythonBin();
    const scriptPath = path.join(appEnv.getScriptDir(), 'clipai_server.py');
    
    pythonServerProcess = spawn(pythonBin, [scriptPath], {
      env: {
        ...process.env,
        CLIPAI_PYTHON_PORT: String(PYTHON_PORT),
        CLIPAI_MODELS_DIR: appEnv.getModelsDir(),
        CLIPAI_TEMP_DIR: appEnv.getTempDir(),
        PYTHONUNBUFFERED: '1',
        HF_HOME: appEnv.getModelsDir(),
        MODELSCOPE_CACHE: appEnv.getModelsDir(),
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    
    pythonServerProcess.stdout?.on('data', (d) => {
      const line = d.toString();
      process.stdout.write(`[Python] ${line}`);
      if (line.includes('Starting on port')) {
        serverReady = true;
      }
    });
    
    pythonServerProcess.stderr?.on('data', (d) => {
      process.stderr.write(`[Python ERR] ${d}`);
    });

    pythonServerProcess.on('exit', (code, signal) => {
      console.warn(`[pythonBridge] Python server process exited. code=${code}, signal=${signal}`);
      serverReady = false;
      serverStartupPromise = null;
      pythonServerProcess = null;
    });

    pythonServerProcess.on('error', (err) => {
      console.error('[pythonBridge] Python server process error:', err);
    });
    
    // Wait for server to be ready (max 30s)
    await waitForPythonServer(30000);
    console.log('[pythonBridge] Server ready at', PYTHON_BASE);
  })();

  return serverStartupPromise;
}

async function waitForPythonServer(timeoutMs: number): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${PYTHON_BASE}/health`, { signal: AbortSignal.timeout(1000) });
      if (res.ok) {
        serverReady = true;
        return;
      }
    } catch {
      // Ignore connection errors during startup
    }
    await new Promise(r => setTimeout(r, 500));
  }
  throw new Error('Python server failed to start within 30 seconds');
}

let _restartAttempts = 0;
const MAX_RESTART_ATTEMPTS = 3;

async function ensurePythonServer(): Promise<void> {
  if (serverReady) return;
  if (_restartAttempts >= MAX_RESTART_ATTEMPTS) {
    throw new Error('Python server failed to restart after 3 attempts');
  }
  _restartAttempts++;
  console.log(`[pythonBridge] Attempting to restart Python server (Attempt ${_restartAttempts}/${MAX_RESTART_ATTEMPTS})...`);
  serverReady = false;
  serverStartupPromise = null; // Clear startup promise to allow respawn
  await startPythonServer();
}

async function _callPythonInternal<T = unknown>(
  endpoint: string,
  body: Record<string, unknown> = {},
  timeoutMs = 120000,
  signal?: AbortSignal,
): Promise<T> {
  // Wait for the server to be fully ready before proceeding
  if (serverStartupPromise) {
    await serverStartupPromise;
  }
  
  if (!serverReady) {
    throw new Error('Python server not ready. Was startPythonServer() called?');
  }
  
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  
  const onAbort = () => {
    controller.abort();
  };
  
  if (signal) {
    if (signal.aborted) {
      clearTimeout(timeout);
      throw new Error('Aborted');
    }
    signal.addEventListener('abort', onAbort);
  }
  
  try {
    const res = await fetch(`${PYTHON_BASE}${endpoint}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    
    const data = await res.json() as any;
    if (!res.ok || (data && data.error)) {
      throw new Error(data?.error ?? `Python server error: ${res.status}`);
    }
    return data as T;
  } finally {
    clearTimeout(timeout);
    if (signal) {
      signal.removeEventListener('abort', onAbort);
    }
  }
}

export async function callPython<T = unknown>(
  endpoint: string,
  body: Record<string, unknown> = {},
  timeoutMs = 120000,
  signal?: AbortSignal,
): Promise<T> {
  try {
    await ensurePythonServer();
    const result = await _callPythonInternal<T>(endpoint, body, timeoutMs, signal);
    // Reset restart attempts on a successful call
    _restartAttempts = 0;
    return result;
  } catch (err: any) {
    const isConnErr = err.message.includes('ECONNREFUSED') || 
                      err.message.includes('fetch failed') ||
                      err.message.includes('request to http') ||
                      err.message.includes('socket hang up');
                      
    if (isConnErr) {
      console.warn(`[pythonBridge] Connection to Python server failed on ${endpoint}. Attempting auto-restart...`, err.message);
      serverReady = false;
      try {
        await ensurePythonServer();
        const result = await _callPythonInternal<T>(endpoint, body, timeoutMs, signal);
        _restartAttempts = 0;
        return result;
      } catch (retryErr: any) {
        throw new Error(`Python server call failed after auto-restart: ${retryErr.message}`);
      }
    }
    throw err;
  }
}

export function stopPythonServer(): void {
  if (pythonServerProcess) {
    pythonServerProcess.kill();
    pythonServerProcess = null;
  }
  serverReady = false;
  serverStartupPromise = null;
}
