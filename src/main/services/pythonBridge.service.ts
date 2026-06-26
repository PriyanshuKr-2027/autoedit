import { spawn } from 'node:child_process';
import * as path from 'node:path';
import { appEnv } from './appEnv.service';

export interface PythonRunOptions {
  script: string;          // filename or path to python file
  args?: string[];         // CLI args
  stdinData?: string;      // optional JSON string to pipe to stdin
  timeoutMs?: number;      // default 120000 (2 mins)
  onProgress?: (data: string) => void;  // called with each stderr line (for progress parsing)
  signal?: AbortSignal;    // optional abort signal to cancel execution
}

export async function runPython(opts: PythonRunOptions): Promise<unknown> {
  const pythonBin = appEnv.getPythonBin();
  const scriptPath = path.join(appEnv.getScriptDir(), opts.script);
  const args = [scriptPath, ...(opts.args ?? [])];
  
  return new Promise((resolve, reject) => {
    if (opts.signal?.aborted) {
      return reject(new Error('Aborted'));
    }

    const proc = spawn(pythonBin, args, {
      env: {
        ...process.env,
        PYTHONUNBUFFERED: '1',
        CLIPAI_MODELS_DIR: appEnv.getModelsDir(),
        CLIPAI_TEMP_DIR: appEnv.getTempDir(),
        HF_HOME: appEnv.getModelsDir(),
        MODELSCOPE_CACHE: appEnv.getModelsDir(),
      }
    });

    // Write stdin if provided
    if (opts.stdinData) {
      if (proc.stdin) {
        proc.stdin.write(opts.stdinData);
        proc.stdin.end();
      }
    }

    let stdout = '';
    let stderr = '';

    if (proc.stdout) {
      proc.stdout.on('data', (chunk) => { stdout += chunk.toString(); });
    }
    if (proc.stderr) {
      proc.stderr.on('data', (chunk) => {
        const line = chunk.toString();
        stderr += line;
        // Parse progress lines: if line matches "PROGRESS:NN" emit to onProgress
        const progressMatch = line.match(/PROGRESS:(\d+)/);
        if (progressMatch && opts.onProgress) {
          opts.onProgress(progressMatch[1]);
        }
      });
    }

    const abortHandler = () => {
      proc.kill('SIGKILL');
      clearTimeout(timeout);
      reject(new Error('Aborted'));
    };

    if (opts.signal) {
      opts.signal.addEventListener('abort', abortHandler);
    }

    const cleanup = () => {
      clearTimeout(timeout);
      if (opts.signal) {
        opts.signal.removeEventListener('abort', abortHandler);
      }
    };

    const timeout = setTimeout(() => {
      proc.kill('SIGKILL');
      cleanup();
      reject(new Error(`Python script ${opts.script} timed out after ${opts.timeoutMs ?? 120000}ms`));
    }, opts.timeoutMs ?? 120000);

    proc.on('close', (code) => {
      cleanup();
      if (code !== 0) {
        reject(new Error(`${opts.script} exited with code ${code}. stderr: ${stderr.slice(-500)}`));
        return;
      }
      try {
        // Find the last valid JSON object in stdout (scripts may print progress lines before the result)
        const jsonMatch = stdout.match(/(\{[\s\S]*\}|\[[\s\S]*\])(?=[^{}\[\]]*$)/);
        if (!jsonMatch) throw new Error('No JSON found in output');
        resolve(JSON.parse(jsonMatch[0]));
      } catch (e) {
        reject(new Error(`Failed to parse Python output as JSON: ${stdout.slice(-200)}`));
      }
    });

    proc.on('error', (err) => {
      cleanup();
      reject(new Error(`Failed to spawn Python: ${err.message}. Is Python installed?`));
    });
  });
}
