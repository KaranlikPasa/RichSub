import { app, BrowserWindow, dialog, ipcMain, Menu } from 'electron';
import { execFile } from 'node:child_process';
import { appendFileSync, createReadStream, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { DiscordRpcManager, DiscordRpcSettings } from './discordRpc';
import { LibassBridge } from './libassBridge';
import {
  extractAudioPcm,
  extractEmbeddedFonts,
  extractKeyframes,
  extractSubtitleTrack,
  prepareVideoForPlayback,
  probeMedia,
  readAudioPcmSlice,
} from './mediaEngine';

let mainWindow: BrowserWindow | null = null;
let libass: LibassBridge | null = null;
let discordRpc: DiscordRpcManager | null = null;
let mediaServer: http.Server | null = null;
let mediaServerPort = 0;
let isDocumentDirty = false;
let currentDocumentName = 'Yeni Altyazı.ass';
let allowCloseWithoutPrompt = false;
const isSmokeTest = process.argv.includes('--smoke-test');
const mediaToken = randomBytes(16).toString('hex');
const registeredMediaFiles = new Map<string, string>(); // id -> absolute path

const appRoot = path.resolve(__dirname, '..');

function logFatalError(label: string, err: unknown): void {
  const text = `[${new Date().toISOString()}] ${label}: ${err instanceof Error ? err.stack || err.message : String(err)}\n`;
  console.error(text);
  try {
    const dir = app.getPath('userData');
    mkdirSync(dir, { recursive: true });
    appendFileSync(path.join(dir, 'richsub-error.log'), text, 'utf8');
  } catch {
    // ignore
  }
}

process.on('uncaughtException', (err) => {
  logFatalError('uncaughtException', err);
  if (app.isReady() && !isSmokeTest) {
    dialog.showErrorBox('RichSub Başlatma Hatası', String(err?.stack || err));
  }
});

process.on('unhandledRejection', (reason) => {
  logFatalError('unhandledRejection', reason);
});

function getRichSubDataDir(): string {
  const dir = app.getPath('userData');
  mkdirSync(path.join(dir, 'backups'), { recursive: true });
  return dir;
}

function getRecentFilesPath(): string {
  return path.join(getRichSubDataDir(), 'recent.json');
}

function recordRecentFile(filePath: string): void {
  try {
    const p = getRecentFilesPath();
    let list: string[] = [];
    if (existsSync(p)) {
      list = JSON.parse(readFileSync(p, 'utf8'));
    }
    list = [filePath, ...list.filter((item) => item !== filePath)].slice(0, 12);
    writeFileSync(p, JSON.stringify(list, null, 2), 'utf8');
  } catch {
    // non-fatal
  }
}

function startMediaServer(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      try {
        const url = new URL(req.url || '/', 'http://127.0.0.1');
        if (url.searchParams.get('token') !== mediaToken) {
          res.writeHead(403);
          res.end('Forbidden');
          return;
        }
        const id = url.pathname.replace(/^\/media\//, '');
        const filePath = registeredMediaFiles.get(id);
        if (!filePath || !existsSync(filePath)) {
          res.writeHead(404);
          res.end('Not found');
          return;
        }

        const stat = statSync(filePath);
        const fileSize = stat.size;
        const ext = path.extname(filePath).toLowerCase();
        const mime =
          ext === '.webm' ? 'video/webm' :
          ext === '.mkv' ? 'video/x-matroska' :
          'video/mp4';

        const range = req.headers.range;
        if (range) {
          const match = /bytes=(\d+)-(\d*)/.exec(range);
          if (!match) {
            res.writeHead(416);
            res.end();
            return;
          }
          const start = parseInt(match[1], 10);
          const end = match[2] ? Math.min(parseInt(match[2], 10), fileSize - 1) : fileSize - 1;
          if (start >= fileSize || start > end) {
            res.writeHead(416, { 'Content-Range': `bytes */${fileSize}` });
            res.end();
            return;
          }
          const chunkSize = end - start + 1;
          res.writeHead(206, {
            'Content-Range': `bytes ${start}-${end}/${fileSize}`,
            'Accept-Ranges': 'bytes',
            'Content-Length': chunkSize,
            'Content-Type': mime,
            'Cache-Control': 'no-store',
          });
          createReadStream(filePath, { start, end }).pipe(res);
        } else {
          res.writeHead(200, {
            'Accept-Ranges': 'bytes',
            'Content-Length': fileSize,
            'Content-Type': mime,
            'Cache-Control': 'no-store',
          });
          createReadStream(filePath).pipe(res);
        }
      } catch (err) {
        res.writeHead(500);
        res.end(String(err));
      }
    });

    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (addr && typeof addr === 'object') {
        mediaServer = server;
        mediaServerPort = addr.port;
        resolve(addr.port);
      } else {
        reject(new Error('Failed to bind media server'));
      }
    });
  });
}

function registerMediaUrl(filePath: string): string {
  const id = randomBytes(8).toString('hex');
  registeredMediaFiles.set(id, filePath);
  return `http://127.0.0.1:${mediaServerPort}/media/${id}?token=${mediaToken}`;
}

function createWindow(): void {
  Menu.setApplicationMenu(null);

  const iconFile = process.platform === 'win32' ? 'icon.ico' : 'icon.png';
  const packagedIcon = path.join(process.resourcesPath || '', iconFile);
  const localIcon = path.join(appRoot, 'build', iconFile);
  const iconPath = existsSync(packagedIcon) ? packagedIcon : localIcon;

  mainWindow = new BrowserWindow({
    width: 1520,
    height: 940,
    minWidth: 1080,
    minHeight: 680,
    show: !isSmokeTest,
    backgroundColor: '#0d0914',
    title: 'RichSub',
    ...(existsSync(iconPath) ? { icon: iconPath } : {}),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  mainWindow.webContents.on('did-fail-load', (_evt, code, desc, url) => {
    logFatalError('did-fail-load', `${code} ${desc} (${url})`);
    if (isSmokeTest) {
      app.exit(1);
    }
  });

  if (isSmokeTest) {
    mainWindow.webContents.once('did-finish-load', async () => {
      try {
        const assOk = Boolean(libass?.isAvailable() && (await libass.init(640, 360)));
        console.log(`RICHSUB_SMOKE_OK ass=${assOk}`);
        app.exit(assOk ? 0 : 2);
      } catch (err) {
        logFatalError('smoke-test', err);
        app.exit(1);
      }
    });
  }

  const devUrl = process.env.RICHSUB_DEV_URL;
  if (devUrl) {
    mainWindow.loadURL(devUrl);
  } else {
    mainWindow.loadFile(path.join(appRoot, 'dist', 'index.html'));
  }

  mainWindow.on('close', (event) => {
    if (allowCloseWithoutPrompt || !isDocumentDirty) return;
    event.preventDefault();

    dialog
      .showMessageBox(mainWindow!, {
        type: 'warning',
        title: 'Kaydedilmemiş Değişiklikler',
        message: `"${currentDocumentName}" dosyasında kaydedilmemiş değişiklikler var.`,
        detail: 'Kaydetmeden çıkmak istediğine emin misin?',
        buttons: ['Kaydet ve Çık', 'Kaydetmeden Çık', 'İptal'],
        defaultId: 0,
        cancelId: 2,
        noLink: true,
      })
      .then(({ response }) => {
        if (response === 0) {
          // Ask renderer to save first, then confirm close
          mainWindow?.webContents.send('app:requestSaveAndClose');
        } else if (response === 1) {
          allowCloseWithoutPrompt = true;
          mainWindow?.close();
        }
      })
      .catch(() => {});
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function registerIpc(): void {
  ipcMain.on('app:setDirty', (_evt, dirty: boolean, fileName: string) => {
    isDocumentDirty = Boolean(dirty);
    currentDocumentName = fileName || 'Yeni Altyazı.ass';
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.setTitle(`${isDocumentDirty ? '• ' : ''}${currentDocumentName} — RichSub`);
    }
  });

  ipcMain.on('app:confirmClose', () => {
    allowCloseWithoutPrompt = true;
    mainWindow?.close();
  });

  ipcMain.handle('dialog:confirmUnsaved', async (_evt, actionLabel: string) => {
    const { response } = await dialog.showMessageBox(mainWindow!, {
      type: 'warning',
      title: 'Kaydedilmemiş Değişiklikler',
      message: `"${currentDocumentName}" dosyasında kaydedilmemiş değişiklikler var.`,
      detail: `${actionLabel} devam etmek istediğine emin misin?`,
      buttons: ['Kaydet ve Devam Et', 'Kaydetmeden Devam Et', 'İptal'],
      defaultId: 0,
      cancelId: 2,
      noLink: true,
    });
    return response; // 0 = save, 1 = discard, 2 = cancel
  });

  ipcMain.handle('dialog:openSubtitle', async () => {
    const res = await dialog.showOpenDialog(mainWindow!, {
      title: 'Altyazı veya MKV Dosyası Aç',
      properties: ['openFile'],
      filters: [
        { name: 'Altyazı & MKV', extensions: ['ass', 'ssa', 'srt', 'mkv'] },
        { name: 'ASS / SSA Altyazı', extensions: ['ass', 'ssa'] },
        { name: 'SRT Altyazı', extensions: ['srt'] },
        { name: 'Matroska Video (MKV)', extensions: ['mkv'] },
        { name: 'Tüm Dosyalar', extensions: ['*'] },
      ],
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    return res.filePaths[0];
  });

  ipcMain.handle('dialog:openReference', async () => {
    const res = await dialog.showOpenDialog(mainWindow!, {
      title: 'Referans / Orijinal Altyazı Aç (Çeviri & Redakte)',
      properties: ['openFile'],
      filters: [
        { name: 'Altyazı & MKV', extensions: ['ass', 'ssa', 'srt', 'mkv'] },
        { name: 'Tüm Dosyalar', extensions: ['*'] },
      ],
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    return res.filePaths[0];
  });

  ipcMain.handle('dialog:openVideo', async () => {
    const res = await dialog.showOpenDialog(mainWindow!, {
      title: 'Video Dosyası Aç',
      properties: ['openFile'],
      filters: [
        { name: 'Video Dosyaları', extensions: ['mkv', 'mp4', 'webm', 'mov', 'avi', 'm4v'] },
        { name: 'Tüm Dosyalar', extensions: ['*'] },
      ],
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    return res.filePaths[0];
  });

  ipcMain.handle('dialog:saveSubtitle', async (_evt, defaultPath?: string, preferredFormat?: 'ass' | 'srt') => {
    const assFilter = { name: 'Advanced SubStation Alpha (*.ass)', extensions: ['ass'] };
    const srtFilter = { name: 'SubRip Subtitle (*.srt)', extensions: ['srt'] };
    const filters = preferredFormat === 'srt' ? [srtFilter, assFilter] : [assFilter, srtFilter];
    const res = await dialog.showSaveDialog(mainWindow!, {
      title: preferredFormat === 'srt' ? 'SRT Olarak Dışa Aktar' : 'ASS Olarak Farklı Kaydet',
      defaultPath: defaultPath || (preferredFormat === 'srt' ? 'untitled.srt' : 'untitled.ass'),
      filters,
    });
    if (res.canceled || !res.filePath) return null;
    let out = res.filePath;
    if (preferredFormat === 'srt' && !/\.srt$/i.test(out)) out += '.srt';
    else if (preferredFormat === 'ass' && !/\.(ass|ssa)$/i.test(out)) out += '.ass';
    return out;
  });

  ipcMain.handle('app:listFonts', async () => {
    const fallback = [
      'Open Sans SemiBold',
      'Open Sans',
      'Google Sans Flex',
      'Readex Pro',
      'Space Grotesk',
      'Roboto',
      'Noto Sans',
      'Noto Serif',
      'Segoe UI',
      'Arial',
    ];

    return new Promise<string[]>((resolve) => {
      if (process.platform === 'win32') {
        execFile(
          'powershell.exe',
          [
            '-NoProfile',
            '-Command',
            'Add-Type -AssemblyName System.Drawing; (New-Object System.Drawing.Text.InstalledFontCollection).Families | ForEach-Object { $_.Name }',
          ],
          { maxBuffer: 4 * 1024 * 1024 },
          (err, stdout) => {
            if (err || !stdout) {
              resolve(fallback);
              return;
            }
            const list = Array.from(
              new Set(stdout.split(/\r?\n/).map((s) => s.trim()).filter(Boolean))
            ).sort((a, b) => a.localeCompare(b));
            resolve(list.length > 0 ? list : fallback);
          }
        );
        return;
      }

      execFile('fc-list', [':', 'family'], { maxBuffer: 4 * 1024 * 1024 }, (err, stdout) => {
        if (err || !stdout) {
          resolve(fallback);
          return;
        }
        const set = new Set<string>();
        for (const line of stdout.split('\n')) {
          for (const part of line.split(',')) {
            const name = part.trim();
            if (name && !name.includes('.pcf')) set.add(name);
          }
        }
        resolve(Array.from(set).sort((a, b) => a.localeCompare(b)));
      });
    });
  });

  ipcMain.handle('fs:readText', async (_evt, filePath: string) => {
    const content = readFileSync(filePath, 'utf8');
    recordRecentFile(filePath);
    return {
      filePath,
      fileName: path.basename(filePath),
      content,
    };
  });

  ipcMain.handle('fs:writeText', async (_evt, filePath: string, content: string, withBom = true) => {
    // Save automatic backup before overwriting an existing file
    try {
      if (existsSync(filePath)) {
        const backupDir = path.join(getRichSubDataDir(), 'backups');
        const ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
        const base = path.basename(filePath);
        writeFileSync(path.join(backupDir, `${base}.${ts}.bak`), readFileSync(filePath));
      }
    } catch {
      // non-fatal backup failure
    }

    const payload = withBom && !content.startsWith('\uFEFF') ? `\uFEFF${content}` : content;
    writeFileSync(filePath, payload, 'utf8');
    recordRecentFile(filePath);
    return { ok: true, filePath };
  });

  ipcMain.handle('fs:autosave', async (_evt, fileName: string, content: string) => {
    try {
      const dir = path.join(getRichSubDataDir(), 'autosave');
      mkdirSync(dir, { recursive: true });
      const safeName = (fileName || 'Untitled.ass').replace(/[^a-zA-Z0-9._\-\[\]() ]/g, '_');
      const target = path.join(dir, `${safeName}.AUTOSAVE.ass`);
      writeFileSync(target, content, 'utf8');
      return { ok: true, target };
    } catch (err) {
      return { ok: false, error: String(err) };
    }
  });

  ipcMain.handle('fs:resolveRelative', async (_evt, baseFilePath: string, relativePath: string) => {
    if (!relativePath) return null;
    const resolved = path.isAbsolute(relativePath)
      ? relativePath
      : path.resolve(path.dirname(baseFilePath), relativePath);
    return existsSync(resolved) ? resolved : null;
  });

  ipcMain.handle('app:getRecentFiles', async () => {
    const recent: string[] = [];
    try {
      const p = getRecentFilesPath();
      if (existsSync(p)) {
        const arr = JSON.parse(readFileSync(p, 'utf8'));
        if (Array.isArray(arr)) recent.push(...arr.filter((f) => typeof f === 'string' && existsSync(f)));
      }
    } catch {
      // ignore
    }

    // Also include existing recent Aegisub subtitles for instant transition
    try {
      const aegiMru = path.join(os.homedir(), '.aegisub', 'mru.json');
      if (existsSync(aegiMru)) {
        const data = JSON.parse(readFileSync(aegiMru, 'utf8'));
        if (Array.isArray(data?.Subtitle)) {
          for (const f of data.Subtitle) {
            if (typeof f === 'string' && /\.(ass|ssa|srt)$/i.test(f) && existsSync(f) && !recent.includes(f)) {
              recent.push(f);
            }
          }
        }
      }
    } catch {
      // ignore
    }

    return recent.slice(0, 10);
  });

  ipcMain.handle('media:probe', async (_evt, filePath: string) => {
    return probeMedia(filePath);
  });

  ipcMain.handle('media:extractSubtitle', async (_evt, mkvPath: string, streamIndex: number, codec: string) => {
    return extractSubtitleTrack(mkvPath, streamIndex, codec);
  });

  ipcMain.handle('media:prepareVideo', async (_evt, filePath: string) => {
    const probe = await probeMedia(filePath);

    // Load MKV embedded fonts into libass so custom anime signs render identically to mpv!
    if (probe.fontAttachments.length > 0 && libass?.isAvailable()) {
      try {
        mainWindow?.webContents.send('media:progress', { percent: 1, stage: `Gömülü fontlar yükleniyor (${probe.fontAttachments.length})...` });
        const fonts = await extractEmbeddedFonts(filePath);
        for (const f of fonts) {
          await libass.addFont(f.name, f.data);
        }
      } catch (err) {
        console.warn('[RichSub] Font extraction warning:', err);
      }
    }

    const playablePath = await prepareVideoForPlayback(probe, (percent, stage) => {
      mainWindow?.webContents.send('media:progress', { percent, stage });
    });

    const streamUrl = registerMediaUrl(playablePath);
    return {
      probe,
      streamUrl,
      playablePath,
    };
  });

  ipcMain.handle('media:extractKeyframes', async (_evt, filePath: string) => {
    return extractKeyframes(filePath);
  });

  ipcMain.handle('media:extractAudio', async (_evt, filePath: string) => {
    return extractAudioPcm(filePath);
  });

  ipcMain.handle('media:readAudioSlice', async (_evt, pcmPath: string, startMs: number, endMs: number, sampleRate?: number) => {
    return readAudioPcmSlice(pcmPath, startMs, endMs, sampleRate);
  });

  ipcMain.handle('ass:available', () => {
    return Boolean(libass?.isAvailable());
  });

  ipcMain.handle('ass:init', async (_evt, width: number, height: number) => {
    if (!libass?.isAvailable()) return false;
    return libass.init(width, height);
  });

  ipcMain.handle('ass:loadTrack', async (_evt, assUtf8: string) => {
    if (!libass?.isAvailable()) return false;
    return libass.loadTrack(assUtf8);
  });

  ipcMain.handle('ass:renderFrame', async (_evt, timeMs: number, force = false) => {
    if (!libass?.isAvailable()) return { status: 'empty' };
    return libass.renderFrame(timeMs, force);
  });

  // Discord Rich Presence IPC
  ipcMain.handle('rpc:get', () => {
    return {
      settings: discordRpc?.getSettings(),
      status: discordRpc?.getStatus(),
    };
  });

  ipcMain.handle('rpc:update', (_evt, patch: Partial<DiscordRpcSettings>) => {
    if (!discordRpc) return null;
    return discordRpc.updateSettings(patch);
  });

  ipcMain.on('rpc:setFile', (_evt, fileName: string) => {
    discordRpc?.setCurrentFile(fileName);
  });

  ipcMain.handle('rpc:reconnect', async () => {
    if (!discordRpc) return null;
    await discordRpc.connectAndSync();
    return discordRpc.getStatus();
  });
}

app.whenReady().then(async () => {
  try {
    libass = new LibassBridge(appRoot, app.isPackaged);
    discordRpc = new DiscordRpcManager(getRichSubDataDir(), (status) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('rpc:status', status);
      }
    });
    await startMediaServer();
    registerIpc();
    createWindow();
    if (!isSmokeTest) {
      discordRpc.startIfEnabled();
    }
  } catch (err) {
    logFatalError('whenReady', err);
    if (isSmokeTest) {
      app.exit(1);
    } else {
      dialog.showErrorBox('RichSub Başlatılamadı', String(err));
      app.quit();
    }
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  discordRpc?.dispose();
  libass?.dispose();
  mediaServer?.close();
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
