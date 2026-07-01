import { app } from 'electron';
import * as path from 'path';
import * as fs from 'fs';

const isDev = process.env.NODE_ENV === 'development' || !app.isPackaged;

function getProjectRoot(): string {
  let currentDir = __dirname;
  while (true) {
    if (fs.existsSync(path.join(currentDir, 'package.json'))) {
      return currentDir;
    }
    const parentDir = path.dirname(currentDir);
    if (parentDir === currentDir) {
      return path.join(__dirname, '../../..'); // fallback
    }
    currentDir = parentDir;
  }
}

export function getPythonBin(): string {
  if (!isDev && process.resourcesPath) {
    return process.platform === 'win32'
      ? path.join(process.resourcesPath, 'python', 'python.exe')
      : path.join(process.resourcesPath, 'python', 'python');
  } else {
    const root = getProjectRoot();
    const winPath = path.join(root, 'python/venv/Scripts/python.exe');
    const unixPath = path.join(root, 'python/venv/bin/python');
    const targetPath = process.platform === 'win32' ? winPath : unixPath;
    if (fs.existsSync(targetPath)) {
      return targetPath;
    }
    return 'python';
  }
}

export function getScriptDir(): string {
  if (!isDev && process.resourcesPath) {
    return path.join(process.resourcesPath, 'python', 'scripts');
  }
  return path.join(getProjectRoot(), 'python');
}

export function getTempDir(): string {
  return path.join(app.getPath('temp'), 'clipai');
}

export function getModelsDir(): string {
  return path.join(app.getPath('userData'), 'models');
}

export function getIndexDir(): string {
  return path.join(app.getPath('userData'), 'index');
}

export function getProjectsDir(): string {
  return path.join(app.getPath('documents'), 'ClipAI Projects');
}

export function getCacheDir(): string {
  return path.join(app.getPath('userData'), 'cache');
}

export function getFontsDir(): string {
  return path.join(app.getPath('userData'), 'fonts');
}

export function cleanTempCache(): void {
  const tempDir = getTempDir();
  if (!fs.existsSync(tempDir)) return;
  console.log('[Cache Clean] Running automatic cache eviction...');
  try {
    const files = fs.readdirSync(tempDir);
    const now = Date.now();
    const MaxAgeMs = 24 * 60 * 60 * 1000; // 24 hours
    
    let deletedCount = 0;
    for (const file of files) {
      const filePath = path.join(tempDir, file);
      const stat = fs.statSync(filePath);
      if (now - stat.mtimeMs > MaxAgeMs) {
        if (stat.isDirectory()) {
          fs.rmSync(filePath, { recursive: true, force: true });
        } else {
          fs.unlinkSync(filePath);
        }
        deletedCount++;
      }
    }
    console.log(`[Cache Clean] Evicted ${deletedCount} old files from temp directory.`);
  } catch (err: any) {
    console.warn('[Cache Clean] Eviction warning:', err.message);
  }
}

export function ensureDirectories(): void {
  const dirs = [
    getTempDir(),
    getModelsDir(),
    getIndexDir(),
    getProjectsDir(),
    getCacheDir(),
    getFontsDir(),
  ];
  for (const dir of dirs) {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }
  
  // Clean temp files older than 24 hours in the background
  setTimeout(() => {
    cleanTempCache();
  }, 1000);
}

export const appEnv = {
  getPythonBin,
  getScriptDir,
  getTempDir,
  getModelsDir,
  getIndexDir,
  getProjectsDir,
  getCacheDir,
  getFontsDir,
  ensureDirectories,
  cleanTempCache,
};

