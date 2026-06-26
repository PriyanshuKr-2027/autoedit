import { app } from 'electron';
import * as path from 'path';
import * as fs from 'fs';

const isDev = process.env.NODE_ENV === 'development' || !app.isPackaged;

export function getPythonBin(): string {
  if (!isDev && process.resourcesPath) {
    return process.platform === 'win32'
      ? path.join(process.resourcesPath, 'python', 'python.exe')
      : path.join(process.resourcesPath, 'python', 'python');
  } else {
    const winPath = path.join(__dirname, '../../python/venv/Scripts/python.exe');
    const unixPath = path.join(__dirname, '../../python/venv/bin/python');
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
  return path.join(__dirname, '../../python');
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
};

