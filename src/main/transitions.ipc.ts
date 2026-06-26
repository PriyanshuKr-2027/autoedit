import { ipcMain } from 'electron';
import * as path from 'path';
import { exec } from 'child_process';
import { promisify } from 'util';
import { appEnv } from './services/appEnv.service';
import { buildEasingExpr } from './services/transitionExporter.service';

const execAsync = promisify(exec);

export function registerTransitionsHandlers() {
  /**
   * transitions:preview
   * Generates a quick preview MP4 of just the transition between two clips (first/last 2s each)
   * Output to temp dir, return path
   */
  ipcMain.handle(
    'transitions:preview',
    async (
      _e,
      payload: {
        clipAPath: string;
        clipBPath: string;
        transitionType: string;
        durationSec: number;
        easing?: string;
      }
    ) => {
      const { clipAPath, clipBPath, transitionType, durationSec, easing } = payload;
      const outPath = path.join(appEnv.getTempDir(), `preview_${transitionType}_${Date.now()}.mp4`);

      const transType = easing && easing !== 'linear' ? 'custom' : transitionType;
      const exprParam = transType === 'custom' ? `:expr='${buildEasingExpr(transitionType, easing!, durationSec)}'` : '';

      // Clean/escape quotes in expr for the command string
      // Under Windows shell, single quotes inside double quotes or vice-versa are tricky,
      // but running via a direct command execution is standard.
      const filterComplex = `[0:v]settb=AVTB,fps=30/1[v0];[1:v]settb=AVTB,fps=30/1[v1];[v0][v1]xfade=transition=${transType}:duration=${durationSec}:offset=2${exprParam},format=yuv420p[out]`;

      // We escape the double-quotes or let Node's exec shell handling manage it.
      // Under Windows cmd/powershell, double quotes are safer. Let's use simple spawn/exec arguments.
      // Actually, building a clean command with double quotes is safest:
      const cmd = `ffmpeg -y -i "${clipAPath}" -i "${clipBPath}" -filter_complex "${filterComplex}" -map [out] -t ${(2 + durationSec + 2).toFixed(3)} "${outPath}"`;

      try {
        await execAsync(cmd);
        return outPath;
      } catch (err: any) {
        console.error('[transitions:preview] error:', err);
        throw new Error(err.stderr || err.message || String(err));
      }
    }
  );
}
