import { ipcMain, dialog } from 'electron';
import * as path from 'path';
import * as fs from 'fs';
import { appEnv } from './services/appEnv.service';
import {
  searchGoogleFonts,
  downloadGoogleFont,
  listDownloadedFonts,
  parseFontFamily
} from './services/fonts.service';

export function registerFontsHandlers() {
  // fonts:search
  ipcMain.handle('fonts:search', async (_e, query: string) => {
    return searchGoogleFonts(query);
  });

  // fonts:download
  ipcMain.handle('fonts:download', async (_e, { family, variant }) => {
    return downloadGoogleFont(family, variant, appEnv.getFontsDir());
  });

  // fonts:listDownloaded
  ipcMain.handle('fonts:listDownloaded', async () => {
    return listDownloadedFonts();
  });

  // fonts:importCustom
  ipcMain.handle('fonts:importCustom', async () => {
    const result = await dialog.showOpenDialog({
      title: 'Import Font',
      filters: [{ name: 'Fonts', extensions: ['ttf', 'otf', 'woff', 'woff2'] }],
      properties: ['openFile', 'multiSelections']
    });

    if (result.canceled || result.filePaths.length === 0) {
      return [];
    }

    const importedFonts: { family: string; filePath: string; isCustom: boolean }[] = [];
    const customDir = path.join(appEnv.getFontsDir(), 'custom');
    if (!fs.existsSync(customDir)) {
      fs.mkdirSync(customDir, { recursive: true });
    }

    for (const filePath of result.filePaths) {
      try {
        const ext = path.extname(filePath);
        // Parse the font family using our TTF name table parser
        const familyName = parseFontFamily(filePath);
        // Clean font family name for filename
        const cleanName = familyName.replace(/[^a-zA-Z0-9\s-_]/g, '');
        const destPath = path.join(customDir, `${cleanName}${ext}`);
        
        fs.copyFileSync(filePath, destPath);
        
        importedFonts.push({
          family: familyName,
          filePath: destPath,
          isCustom: true
        });
      } catch (err) {
        console.error(`Failed to import custom font from ${filePath}:`, err);
      }
    }

    return importedFonts;
  });
}
