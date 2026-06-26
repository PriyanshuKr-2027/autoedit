import { app, BrowserWindow, protocol, net } from 'electron';
import * as path from 'path';
import { pathToFileURL } from 'url';
import * as dotenv from 'dotenv';

// Load environment variables from .env and .env.local (if exists)
dotenv.config({ path: path.join(process.cwd(), '.env') });
dotenv.config({ path: path.join(process.cwd(), '.env.local') });

import { registerIpcHandlers } from './ipc';
import { startMcpServer } from './services/mcpServer.service';
import { setMainWindow } from './services/exportQueue.service';
import { ensureDirectories } from './services/appEnv.service';
import { initializeMediaIndex, isModelDownloaded, broadcastDownloadRequired } from './mediaIndex.service';

protocol.registerSchemesAsPrivileged([
  { scheme: 'clipai-fonts', privileges: { bypassCSP: true, secure: true, corsEnabled: true, supportFetchAPI: true } }
]);

const isDev = process.env.NODE_ENV === 'development' || !app.isPackaged;
let mainWindow: BrowserWindow | null = null;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1600,
    height: 1000,
    backgroundColor: '#111113',
    frame: true,
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.setMenuBarVisibility(false);

  if (isDev) {
    mainWindow.loadURL('http://127.0.0.1:5173').catch((err) => {
      console.warn('Vite dev server not detected on http://127.0.0.1:5173. Falling back to local built file...', err.message);
      mainWindow?.loadFile(path.join(__dirname, '../renderer/index.html'));
    });
    mainWindow.webContents.openDevTools();
  } else {
    mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'));
  }
}

app.whenReady().then(async () => {
  await ensureDirectories();

  // Register protocol handler for local fonts
  protocol.handle('clipai-fonts', (request) => {
    const url = new URL(request.url);
    const filePath = decodeURIComponent(url.pathname);
    let cleanPath = filePath;
    if (process.platform === 'win32') {
      if (cleanPath.startsWith('/')) {
        cleanPath = cleanPath.slice(1);
      }
    }
    const safePath = path.normalize(cleanPath);
    return net.fetch(pathToFileURL(safePath).toString());
  });

  initializeMediaIndex();
  registerIpcHandlers();
  
  const server = startMcpServer();
  server.on('listening', () => {
    // Verify by hitting the health endpoint
    net.fetch('http://127.0.0.1:19790/health')
      .then(r => r.json())
      .then(d => console.log('[MCP] Health check passed:', d))
      .catch(e => console.error('[MCP] Health check failed:', e.message));

    // Also broadcast to the renderer so the UI can show the correct status:
    mainWindow?.webContents.send('mcp:serverStarted', { port: 19790 });
  });

  server.on('error', (err) => {
    mainWindow?.webContents.send('mcp:serverError', { error: err.message });
  });

  createWindow();
  setMainWindow(mainWindow!);

  // On first launch check if model is downloaded, if not broadcast downloadRequired after a brief delay
  setTimeout(() => {
    if (!isModelDownloaded()) {
      broadcastDownloadRequired();
    }
  }, 3000);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
      setMainWindow(mainWindow!);
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
