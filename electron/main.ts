import { app, BrowserWindow, clipboard, dialog, ipcMain, IpcMainEvent, IpcMainInvokeEvent, Menu } from 'electron';
import { execFile } from 'node:child_process';
import { appendFileSync, createReadStream, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { DiscordRpcManager, DiscordRpcSettings } from './discordRpc';
import { LibassBridge } from './libassBridge';
import { TurkishDictionaryService } from './turkishDict';
import {
  extractAudioPcm,
  extractEmbeddedFonts,
  extractKeyframes,
  extractSubtitleTrack,
  prepareVideoForPlayback,
  probeMedia,
  readAudioPcmSlice,
} from './mediaEngine';

interface WindowContext {
  win: BrowserWindow;
  libass: LibassBridge;
  dirty: boolean;
  fileName: string;
  allowClose: boolean;
}

const windowContexts = new Map<number, WindowContext>(); // webContents.id -> WindowContext
let discordRpc: DiscordRpcManager | null = null;
let turkishDict: TurkishDictionaryService | null = null;
let mediaServer: http.Server | null = null;
let mediaServerPort = 0;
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

function getCtx(evt: IpcMainEvent | IpcMainInvokeEvent): WindowContext | undefined {
  return windowContexts.get(evt.sender.id);
}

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

function createWindow(): BrowserWindow {
  Menu.setApplicationMenu(null);

  const iconFile = process.platform === 'win32' ? 'icon.ico' : 'icon.png';
  const packagedIcon = path.join(process.resourcesPath || '', iconFile);
  const localIcon = path.join(appRoot, 'build', iconFile);
  const iconPath = existsSync(packagedIcon) ? packagedIcon : localIcon;

  // Offset cascaded windows slightly when opening a second RichSub window
  const existing = BrowserWindow.getFocusedWindow();
  let x: number | undefined;
  let y: number | undefined;
  if (existing && !existing.isMaximized()) {
    const [ex, ey] = existing.getPosition();
    x = ex + 36;
    y = ey + 36;
  }

  const win = new BrowserWindow({
    width: 1520,
    height: 940,
    minWidth: 960,
    minHeight: 640,
    ...(x !== undefined && y !== undefined ? { x, y } : {}),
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

  const ctx: WindowContext = {
    win,
    libass: new LibassBridge(appRoot, app.isPackaged),
    dirty: false,
    fileName: 'Yeni Altyazı.ass',
    allowClose: false,
  };
  const wcId = win.webContents.id;
  windowContexts.set(wcId, ctx);

  win.webContents.on('did-fail-load', (_evt, code, desc, url) => {
    logFatalError('did-fail-load', `${code} ${desc} (${url})`);
    if (isSmokeTest) {
      app.exit(1);
    }
  });

  if (isSmokeTest) {
    win.webContents.once('did-finish-load', async () => {
      try {
        const assOk = Boolean(ctx.libass.isAvailable() && (await ctx.libass.init(640, 360)));
        const dictOk = Boolean(turkishDict && (await turkishDict.ensureLoaded()));
        console.log(`RICHSUB_SMOKE_OK ass=${assOk} dict=${dictOk}`);
        app.exit(assOk && dictOk ? 0 : 2);
      } catch (err) {
        logFatalError('smoke-test', err);
        app.exit(1);
      }
    });
  }

  const devUrl = process.env.RICHSUB_DEV_URL;
  if (devUrl) {
    win.loadURL(devUrl);
  } else {
    win.loadFile(path.join(appRoot, 'dist', 'index.html'));
  }

  win.on('focus', () => {
    discordRpc?.setCurrentFile(ctx.fileName);
  });

  win.on('close', (event) => {
    if (ctx.allowClose || !ctx.dirty) return;
    event.preventDefault();

    dialog
      .showMessageBox(win, {
        type: 'warning',
        title: 'Kaydedilmemiş Değişiklikler',
        message: `"${ctx.fileName}" dosyasında kaydedilmemiş değişiklikler var.`,
        detail: 'Kaydetmeden çıkmak istediğine emin misin?',
        buttons: ['Kaydet ve Çık', 'Kaydetmeden Çık', 'İptal'],
        defaultId: 0,
        cancelId: 2,
        noLink: true,
      })
      .then(({ response }) => {
        if (response === 0) {
          win.webContents.send('app:requestSaveAndClose');
        } else if (response === 1) {
          ctx.allowClose = true;
          win.close();
        }
      })
      .catch(() => {});
  });

  win.on('closed', () => {
    ctx.libass.dispose();
    windowContexts.delete(wcId);
  });

  return win;
}

function registerIpc(): void {
  ipcMain.handle('window:new', () => {
    createWindow();
    return true;
  });

  ipcMain.handle('clipboard:readText', () => clipboard.readText());
  ipcMain.handle('clipboard:writeText', (_evt, text: string) => {
    clipboard.writeText(text);
    return true;
  });

  ipcMain.on('app:setDirty', (evt, dirty: boolean, fileName: string) => {
    const ctx = getCtx(evt);
    if (!ctx) return;
    ctx.dirty = Boolean(dirty);
    ctx.fileName = fileName || 'Yeni Altyazı.ass';
    if (!ctx.win.isDestroyed()) {
      ctx.win.setTitle(`${ctx.dirty ? '• ' : ''}${ctx.fileName} — RichSub`);
    }
  });

  ipcMain.on('app:confirmClose', (evt) => {
    const ctx = getCtx(evt);
    if (!ctx) return;
    ctx.allowClose = true;
    ctx.win.close();
  });

  ipcMain.handle('dialog:confirmUnsaved', async (evt, actionLabel: string) => {
    const ctx = getCtx(evt);
    if (!ctx) return 1;
    const { response } = await dialog.showMessageBox(ctx.win, {
      type: 'warning',
      title: 'Kaydedilmemiş Değişiklikler',
      message: `"${ctx.fileName}" dosyasında kaydedilmemiş değişiklikler var.`,
      detail: `${actionLabel} devam etmek istediğine emin misin?`,
      buttons: ['Kaydet ve Devam Et', 'Kaydetmeden Devam Et', 'İptal'],
      defaultId: 0,
      cancelId: 2,
      noLink: true,
    });
    return response;
  });

  ipcMain.handle('dialog:openSubtitle', async (evt) => {
    const ctx = getCtx(evt);
    const res = await dialog.showOpenDialog(ctx!.win, {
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

  ipcMain.handle('dialog:openReference', async (evt) => {
    const ctx = getCtx(evt);
    const res = await dialog.showOpenDialog(ctx!.win, {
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

  ipcMain.handle('dialog:openVideo', async (evt) => {
    const ctx = getCtx(evt);
    const res = await dialog.showOpenDialog(ctx!.win, {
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

  ipcMain.handle('dialog:saveSubtitle', async (evt, defaultPath?: string, preferredFormat?: 'ass' | 'srt') => {
    const ctx = getCtx(evt);
    const assFilter = { name: 'Advanced SubStation Alpha (*.ass)', extensions: ['ass'] };
    const srtFilter = { name: 'SubRip Subtitle (*.srt)', extensions: ['srt'] };
    const filters = preferredFormat === 'srt' ? [srtFilter, assFilter] : [assFilter, srtFilter];
    const res = await dialog.showSaveDialog(ctx!.win, {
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
          { maxBuffer: 4 * 1024 * 1024, windowsHide: true },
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

  const getVideoLinksPath = () => path.join(getRichSubDataDir(), 'subtitle-video-links.json');
  const normalizeLinkKey = (p: string) => (process.platform === 'win32' ? path.resolve(p).toLowerCase() : path.resolve(p));

  ipcMain.handle('app:rememberVideoLink', (_evt, subtitlePath: string, videoPath: string) => {
    if (!subtitlePath || !videoPath) return false;
    try {
      const linksPath = getVideoLinksPath();
      let map: Record<string, string> = {};
      if (existsSync(linksPath)) {
        const parsed = JSON.parse(readFileSync(linksPath, 'utf8'));
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          map = parsed as Record<string, string>;
        }
      }
      const key = normalizeLinkKey(subtitlePath);
      delete map[key];
      map[key] = videoPath;
      const entries = Object.entries(map);
      if (entries.length > 200) {
        map = Object.fromEntries(entries.slice(-200));
      }
      writeFileSync(linksPath, JSON.stringify(map, null, 2), 'utf8');
      return true;
    } catch {
      return false;
    }
  });

  ipcMain.handle('app:getRememberedVideoLink', (_evt, subtitlePath: string) => {
    if (!subtitlePath) return null;
    try {
      const linksPath = getVideoLinksPath();
      if (!existsSync(linksPath)) return null;
      const parsed = JSON.parse(readFileSync(linksPath, 'utf8')) as Record<string, string>;
      const videoPath = parsed?.[normalizeLinkKey(subtitlePath)];
      if (typeof videoPath === 'string' && videoPath && existsSync(videoPath)) {
        return videoPath;
      }
    } catch {
      // ignore
    }
    return null;
  });

  const getSavedStylesPath = () => path.join(getRichSubDataDir(), 'saved-styles.json');

  ipcMain.handle('app:getSavedStyles', () => {
    try {
      const p = getSavedStylesPath();
      if (!existsSync(p)) return [];
      const parsed = JSON.parse(readFileSync(p, 'utf8'));
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });

  ipcMain.handle('app:saveSavedStyles', (_evt, styles: unknown[]) => {
    try {
      if (!Array.isArray(styles)) return false;
      const p = getSavedStylesPath();
      mkdirSync(path.dirname(p), { recursive: true });
      writeFileSync(p, JSON.stringify(styles, null, 2), 'utf8');
      return true;
    } catch {
      return false;
    }
  });

  ipcMain.handle('media:probe', async (_evt, filePath: string) => {
    return probeMedia(filePath);
  });

  ipcMain.handle('media:extractSubtitle', async (_evt, mkvPath: string, streamIndex: number, codec: string) => {
    return extractSubtitleTrack(mkvPath, streamIndex, codec);
  });

  ipcMain.handle('media:prepareVideo', async (evt, filePath: string, preferredAudioIndex?: number) => {
    const ctx = getCtx(evt);
    const probe = await probeMedia(filePath);

    if (probe.fontAttachments.length > 0 && ctx?.libass.isAvailable()) {
      try {
        ctx.win.webContents.send('media:progress', {
          percent: 1,
          stage: `Gömülü fontlar yükleniyor (${probe.fontAttachments.length})...`,
        });
        const fonts = await extractEmbeddedFonts(filePath);
        for (const f of fonts) {
          await ctx.libass.addFont(f.name, f.data);
        }
      } catch (err) {
        console.warn('[RichSub] Font extraction warning:', err);
      }
    }

    const { playablePath, activeAudioIndex } = await prepareVideoForPlayback(
      probe,
      (percent, stage) => {
        if (ctx && !ctx.win.isDestroyed()) {
          ctx.win.webContents.send('media:progress', { percent, stage });
        }
      },
      preferredAudioIndex
    );

    const streamUrl = registerMediaUrl(playablePath);
    return {
      probe,
      streamUrl,
      playablePath,
      activeAudioIndex,
    };
  });

  ipcMain.handle('media:extractKeyframes', async (_evt, filePath: string) => {
    return extractKeyframes(filePath);
  });

  ipcMain.handle('media:extractAudio', async (_evt, filePath: string, audioIndex?: number) => {
    return extractAudioPcm(filePath, audioIndex ?? 0);
  });

  ipcMain.handle('media:readAudioSlice', async (_evt, pcmPath: string, startMs: number, endMs: number, sampleRate?: number) => {
    return readAudioPcmSlice(pcmPath, startMs, endMs, sampleRate);
  });

  ipcMain.handle('ass:available', (evt) => {
    return Boolean(getCtx(evt)?.libass.isAvailable());
  });

  ipcMain.handle('ass:init', async (evt, width: number, height: number) => {
    const ctx = getCtx(evt);
    if (!ctx?.libass.isAvailable()) return false;
    return ctx.libass.init(width, height);
  });

  ipcMain.handle('ass:loadTrack', async (evt, assUtf8: string) => {
    const ctx = getCtx(evt);
    if (!ctx?.libass.isAvailable()) return false;
    return ctx.libass.loadTrack(assUtf8);
  });

  ipcMain.handle('ass:renderFrame', async (evt, timeMs: number, force = false) => {
    const ctx = getCtx(evt);
    if (!ctx?.libass.isAvailable()) return { status: 'empty' };
    return ctx.libass.renderFrame(timeMs, force);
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

  // TDK / Turkish Dictionary IPC
  ipcMain.handle('dict:status', async () => {
    if (!turkishDict) return { loaded: false, wordCount: 0, userWordCount: 0 };
    await turkishDict.ensureLoaded();
    return turkishDict.getStatus();
  });

  ipcMain.handle('dict:checkLine', async (_evt, text: string) => {
    if (!turkishDict) return [];
    return turkishDict.checkLine(text);
  });

  ipcMain.handle('dict:checkBatch', async (_evt, items: Array<{ id: string; text: string }>) => {
    if (!turkishDict) return {};
    return turkishDict.checkBatch(items);
  });

  ipcMain.handle('dict:addWord', (_evt, word: string) => {
    if (!turkishDict) return { ok: false, userWordCount: 0 };
    return turkishDict.addUserWord(word);
  });

  ipcMain.handle('dict:lookupTdk', async (_evt, word: string) => {
    if (!turkishDict) {
      return { word, inOfflineTdk: false, suggestions: [], onlineAvailable: false, meanings: [] };
    }
    return turkishDict.lookupTdk(word);
  });

  ipcMain.handle('dict:lookupTureng', async (_evt, query: string) => {
    if (!turkishDict) {
      return { query, entries: [], suggestions: [], error: 'Sözlük servisi hazır değil.' };
    }
    return turkishDict.lookupTureng(query);
  });
}

app.whenReady().then(async () => {
  try {
    turkishDict = new TurkishDictionaryService(appRoot, getRichSubDataDir());
    discordRpc = new DiscordRpcManager(getRichSubDataDir(), (status) => {
      for (const ctx of windowContexts.values()) {
        if (!ctx.win.isDestroyed()) {
          ctx.win.webContents.send('rpc:status', status);
        }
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
  for (const ctx of windowContexts.values()) {
    ctx.libass.dispose();
  }
  windowContexts.clear();
  mediaServer?.close();
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
