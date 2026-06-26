import { app } from 'electron';
import * as path from 'path';
import * as fs from 'fs';
import fetch from 'node-fetch';
import { getKey } from './settings.service';

export interface GoogleFont {
  family: string;
  variants: string[];
  category: string;
  files: Record<string, string>;
}

interface CacheData {
  timestamp: number;
  fonts: GoogleFont[];
}

const CACHE_FILE = path.join(app.getPath('userData'), 'fonts-cache.json');

// Helper to download a file
async function downloadFile(url: string, dest: string): Promise<void> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to fetch ${url} (status: ${res.status})`);
  const destDir = path.dirname(dest);
  if (!fs.existsSync(destDir)) {
    fs.mkdirSync(destDir, { recursive: true });
  }
  const fileStream = fs.createWriteStream(dest);
  await new Promise<void>((resolve, reject) => {
    res.body.pipe(fileStream);
    res.body.on('error', reject);
    fileStream.on('finish', resolve);
  });
}

// Fetch all Google Fonts and cache them locally
async function getAllGoogleFonts(apiKey: string): Promise<GoogleFont[]> {
  try {
    if (fs.existsSync(CACHE_FILE)) {
      const stats = fs.statSync(CACHE_FILE);
      const cacheAgeMs = Date.now() - stats.mtimeMs;
      if (cacheAgeMs < 24 * 60 * 60 * 1000) { // 24 hours
        const cachedContent = fs.readFileSync(CACHE_FILE, 'utf8');
        const data: CacheData = JSON.parse(cachedContent);
        if (Array.isArray(data.fonts)) {
          return data.fonts;
        }
      }
    }
  } catch (err) {
    console.warn('Failed to read Google Fonts disk cache:', err);
  }

  // Cache miss or expired — fetch from API
  const url = `https://www.googleapis.com/webfonts/v1/webfonts?key=${apiKey}&sort=popularity&capability=VF`;
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Google Fonts API responded with status ${res.status}`);
  }
  const body: any = await res.json();
  if (!body.items) {
    throw new Error('Invalid Google Fonts API response format');
  }

  const fonts: GoogleFont[] = body.items.map((item: any) => ({
    family: item.family,
    variants: item.variants,
    category: item.category,
    files: item.files,
  }));

  try {
    const cacheData: CacheData = {
      timestamp: Date.now(),
      fonts,
    };
    fs.writeFileSync(CACHE_FILE, JSON.stringify(cacheData), 'utf8');
  } catch (err) {
    console.warn('Failed to write Google Fonts disk cache:', err);
  }

  return fonts;
}

// 1. Search Google Fonts
export async function searchGoogleFonts(query: string): Promise<GoogleFont[]> {
  const apiKey = await getKey('GOOGLE_FONTS_API_KEY');
  if (!apiKey) {
    console.warn('Google Fonts API key is missing. Google Fonts search is disabled.');
    return [];
  }

  try {
    const allFonts = await getAllGoogleFonts(apiKey);
    if (!query.trim()) {
      return allFonts.slice(0, 20);
    }
    const cleanQuery = query.toLowerCase().trim();
    return allFonts
      .filter((f) => f.family.toLowerCase().includes(cleanQuery))
      .slice(0, 20);
  } catch (err) {
    console.error('Error searching Google Fonts:', err);
    return [];
  }
}

// 2. Download Google Font
export async function downloadGoogleFont(family: string, variant: string, outputDir: string): Promise<string> {
  const fontDir = path.join(outputDir, family);
  const ext = '.woff2';
  const filePath = path.join(fontDir, `${variant}${ext}`);

  if (fs.existsSync(filePath)) {
    return filePath;
  }

  const apiKey = await getKey('GOOGLE_FONTS_API_KEY');
  if (!apiKey) {
    throw new Error('Google Fonts API key not set');
  }

  const allFonts = await getAllGoogleFonts(apiKey);
  const font = allFonts.find((f) => f.family.toLowerCase() === family.toLowerCase());
  if (!font) {
    throw new Error(`Font family "${family}" not found in Google Fonts catalogue`);
  }

  const url = font.files[variant] || font.files['regular'] || Object.values(font.files)[0];
  if (!url) {
    throw new Error(`No file found for font family "${family}" variant "${variant}"`);
  }

  await downloadFile(url, filePath);
  return filePath;
}

// 3. Resolve Font Path for FFmpeg Exporter
export function resolveFontPath(fontFamily: string): string | null {
  const cleanFamily = fontFamily.replace(/\s+/g, '').toLowerCase();

  // 1. Check bundled fonts first (dev or prod locations)
  const devDir = path.join(__dirname, '../../src/renderer/assets/fonts');
  const prodDir = path.join(__dirname, '../renderer/assets');

  const dirsToCheck = [devDir, prodDir];
  for (const dir of dirsToCheck) {
    if (fs.existsSync(dir)) {
      const files = fs.readdirSync(dir);
      const found = files.find((f) => {
        const name = f.toLowerCase();
        return name.startsWith(cleanFamily) && (name.endsWith('.woff2') || name.endsWith('.ttf') || name.endsWith('.otf') || name.endsWith('.woff'));
      });
      if (found) {
        return path.join(dir, found);
      }
    }
  }

  // 2. Check userData/fonts
  const userDataFontsDir = path.join(app.getPath('userData'), 'fonts');
  if (fs.existsSync(userDataFontsDir)) {
    const walk = (dir: string): string | null => {
      const files = fs.readdirSync(dir);
      for (const file of files) {
        const fullPath = path.join(dir, file);
        const stat = fs.statSync(fullPath);
        if (stat.isDirectory()) {
          const res = walk(fullPath);
          if (res) return res;
        } else {
          const name = file.toLowerCase();
          if (name.includes(cleanFamily) && (name.endsWith('.woff2') || name.endsWith('.ttf') || name.endsWith('.otf') || name.endsWith('.woff'))) {
            return fullPath;
          }
        }
      }
      return null;
    };
    const found = walk(userDataFontsDir);
    if (found) return found;
  }

  // 3. System Font Fallbacks
  if (process.platform === 'win32') {
    const winFontPath = path.join(process.env.windir || 'C:\\Windows', 'Fonts');
    const possibleNames = [
      `${fontFamily}.ttf`,
      `${fontFamily}.otf`,
      `${fontFamily}bd.ttf`,
      `${fontFamily}reg.ttf`
    ];
    for (const name of possibleNames) {
      const full = path.join(winFontPath, name);
      if (fs.existsSync(full)) return full;
    }
    if (fs.existsSync(winFontPath)) {
      const winFonts = fs.readdirSync(winFontPath);
      const foundWin = winFonts.find((f) => f.toLowerCase().startsWith(cleanFamily));
      if (foundWin) return path.join(winFontPath, foundWin);
    }
  } else if (process.platform === 'darwin') {
    const macPaths = [
      path.join('/Library/Fonts'),
      path.join('/System/Library/Fonts'),
      path.join(app.getPath('home'), 'Library/Fonts')
    ];
    for (const dir of macPaths) {
      if (fs.existsSync(dir)) {
        const files = fs.readdirSync(dir);
        const foundMac = files.find((f) => f.toLowerCase().startsWith(cleanFamily));
        if (foundMac) return path.join(dir, foundMac);
      }
    }
  }

  return null;
}

// 4. List Custom/Downloaded Fonts (for dynamic injection on startup)
export function listDownloadedFonts(): { family: string; filePath: string; isCustom: boolean }[] {
  const result: { family: string; filePath: string; isCustom: boolean }[] = [];
  const fontsDir = path.join(app.getPath('userData'), 'fonts');

  if (!fs.existsSync(fontsDir)) {
    return result;
  }

  // Walk userData/fonts
  const walk = (dir: string) => {
    const files = fs.readdirSync(dir);
    for (const file of files) {
      const fullPath = path.join(dir, file);
      const stat = fs.statSync(fullPath);
      if (stat.isDirectory()) {
        walk(fullPath);
      } else {
        const name = file.toLowerCase();
        const ext = path.extname(name);
        if (['.woff2', '.ttf', '.otf', '.woff'].includes(ext)) {
          const isCustom = fullPath.includes(path.sep + 'custom' + path.sep);
          let family = '';
          
          if (isCustom) {
            try {
              family = parseFontFamily(fullPath);
            } catch (err) {
              console.warn(`Failed to parse custom font family for ${file}, using filename:`, err);
              family = path.basename(file, ext);
            }
          } else {
            // Under userData/fonts/{family}/{variant}.woff2
            const parts = fullPath.split(path.sep);
            const familyIdx = parts.indexOf('fonts') + 1;
            if (familyIdx > 0 && familyIdx < parts.length - 1) {
              family = parts[familyIdx];
            } else {
              family = path.basename(file, ext);
            }
          }

          if (family) {
            result.push({ family, filePath: fullPath, isCustom });
          }
        }
      }
    }
  };

  walk(fontsDir);
  return result;
}

// 5. Binary name-table parser for TTF/OTF fonts
export function parseFontFamily(filePath: string): string {
  const buffer = fs.readFileSync(filePath);

  // Check sfnt version tag (0x00010000 or OTTO)
  const sfntVersion = buffer.readUInt32BE(0);
  if (sfntVersion !== 0x00010000 && sfntVersion !== 0x4f54544f) { // 0x4f54544f is "OTTO"
    throw new Error('Not a valid TTF/OTF font file');
  }

  const numTables = buffer.readUInt16BE(4);
  let nameTableOffset = -1;

  for (let i = 0; i < numTables; i++) {
    const offset = 12 + i * 16;
    const tag = buffer.toString('ascii', offset, offset + 4);
    if (tag === 'name') {
      nameTableOffset = buffer.readUInt32BE(offset + 8);
      break;
    }
  }

  if (nameTableOffset === -1) {
    throw new Error('Name table not found in font file');
  }

  const count = buffer.readUInt16BE(nameTableOffset + 2);
  const stringOffset = buffer.readUInt16BE(nameTableOffset + 4) + nameTableOffset;

  let fontFamily = '';
  let fallbackName = '';

  for (let i = 0; i < count; i++) {
    const recordOffset = nameTableOffset + 6 + i * 12;
    const platformID = buffer.readUInt16BE(recordOffset);
    const encodingID = buffer.readUInt16BE(recordOffset + 2);
    const nameID = buffer.readUInt16BE(recordOffset + 6);
    const length = buffer.readUInt16BE(recordOffset + 8);
    const offset = buffer.readUInt16BE(recordOffset + 10) + stringOffset;

    // Name ID 1 is Font Family, Name ID 4 is Full Font Name
    if (nameID === 1 || nameID === 4) {
      let nameStr = '';
      if (platformID === 3 && encodingID === 1) { // Windows Unicode (UTF-16BE)
        const bytes = Buffer.alloc(length);
        buffer.copy(bytes, 0, offset, offset + length);
        // Swap bytes to UTF-16LE
        for (let j = 0; j < bytes.length - 1; j += 2) {
          const temp = bytes[j];
          bytes[j] = bytes[j + 1];
          bytes[j + 1] = temp;
        }
        nameStr = bytes.toString('utf16le');
      } else { // Macintosh Roman or other 8-bit
        nameStr = buffer.toString('ascii', offset, offset + length);
      }

      nameStr = nameStr.replace(/\0/g, '').trim();

      if (nameStr) {
        if (nameID === 1) {
          fontFamily = nameStr;
          break; // Primary match found
        } else if (nameID === 4) {
          fallbackName = nameStr;
        }
      }
    }
  }

  return fontFamily || fallbackName || path.basename(filePath, path.extname(filePath));
}
