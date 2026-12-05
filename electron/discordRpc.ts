import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

export interface DiscordRpcSettings {
  enabled: boolean;
  autoStart: boolean;
  clientId: string;
  activityType: string;
  customDetails: string;
  showFilename: boolean;
  cleanFilename: boolean;
  customState: string;
  showElapsedTime: boolean;
  resetTimerOnFileChange: boolean;
  largeImageKey: string;
  largeImageText: string;
}

export interface DiscordRpcStatus {
  enabled: boolean;
  connected: boolean;
  startTimestamp: number | null;
  effectiveDetails: string;
  effectiveState: string;
  currentFileName: string;
  lastError: string | null;
}

export const DEFAULT_RPC_CLIENT_ID = '1578826307146489866';
export const LEGACY_AEGISUB_CLIENT_ID = '592657785368477728';
export const RICHSUB_ICON_URL = 'https://raw.githubusercontent.com/KaranlikPasa/RichSub/main/build/icon.png';

export const DEFAULT_RPC_SETTINGS: DiscordRpcSettings = {
  enabled: false,
  autoStart: false,
  clientId: DEFAULT_RPC_CLIENT_ID,
  activityType: 'Bölüm Çeviriyor',
  customDetails: '',
  showFilename: true,
  cleanFilename: true,
  customState: '',
  showElapsedTime: true,
  resetTimerOnFileChange: true,
  largeImageKey: RICHSUB_ICON_URL,
  largeImageText: 'RichSub — Modern Altyazı Editörü',
};

const OP_HANDSHAKE = 0;
const OP_FRAME = 1;
const OP_CLOSE = 2;
const OP_PING = 3;
const OP_PONG = 4;

export function simplifySubtitleFileName(rawName: string): string {
  if (!rawName) return '';
  let name = rawName.replace(/\.(ass|ssa|srt|mkv|mp4|webm)$/i, '');
  name = name.replace(/^(Redakte[-_\s]*)/i, '');
  name = name.replace(/\[[^\]]*\]/g, ' ');
  name = name.replace(/\((?:1080p|720p|480p|2160p|4k|bd|bluray|web-?dl|hevc|x264|x265|10bit|aac|flac|jpn|eng|tur|tr|sub|dub|[^)]*\d{3,4}p[^)]*)\)/gi, ' ');
  name = name.replace(/\b(?:1080p|720p|480p|2160p|WEB-?DL|WEBRip|BluRay|BDRip|CR|NF|AMZN|JPN|ENG|TUR|AAC\d?(?:\.\d)?|FLAC|H\.?264|H\.?265|x264|x265|HEVC|10bit|MSubs|VARYG|ToonsHub|SubsPlease|Okay-Subs)\b/gi, ' ');
  name = name.replace(/(_TR|_EN|_FINAL|_v\d+)$/i, '');
  name = name.replace(/[._]+/g, ' ');
  name = name.replace(/\s*-\s*$/g, '');
  name = name.replace(/\s{2,}/g, ' ').trim();
  return name || rawName.replace(/\.(ass|ssa|srt|mkv)$/i, '');
}

function encodePacket(op: number, payload: unknown): Buffer {
  const jsonBuf = Buffer.from(JSON.stringify(payload), 'utf8');
  const pkt = Buffer.allocUnsafe(8 + jsonBuf.length);
  pkt.writeUInt32LE(op, 0);
  pkt.writeUInt32LE(jsonBuf.length, 4);
  jsonBuf.copy(pkt, 8);
  return pkt;
}

function getCandidateIpcPaths(): string[] {
  if (process.platform === 'win32') {
    const pipes: string[] = [];
    for (let i = 0; i < 10; i++) {
      pipes.push(`\\\\?\\pipe\\discord-ipc-${i}`);
    }
    return pipes;
  }

  const dirs = Array.from(
    new Set(
      [
        process.env.XDG_RUNTIME_DIR,
        process.env.TMPDIR,
        process.env.TMP,
        process.env.TEMP,
        '/tmp',
      ].filter((d): d is string => Boolean(d))
    )
  );

  const paths: string[] = [];
  for (const dir of dirs) {
    for (let i = 0; i < 10; i++) {
      const p1 = path.join(dir, `discord-ipc-${i}`);
      if (existsSync(p1)) paths.push(p1);
      const pFlatpak = path.join(dir, 'app', 'com.discordapp.Discord', `discord-ipc-${i}`);
      if (existsSync(pFlatpak)) paths.push(pFlatpak);
      const pSnap = path.join(dir, 'snap.discord', `discord-ipc-${i}`);
      if (existsSync(pSnap)) paths.push(pSnap);
    }
  }
  return paths;
}

export class DiscordRpcManager {
  private settingsPath: string;
  private settings: DiscordRpcSettings;
  private socket: net.Socket | null = null;
  private connected = false;
  private connecting = false;
  private recvBuf: Buffer = Buffer.alloc(0);
  private reconnectTimer: NodeJS.Timeout | null = null;
  private startTimestamp: number | null = null;
  private currentFileName = 'Yeni Altyazı.ass';
  private lastStateKey = '';
  private lastError: string | null = null;
  private onStatusChange: ((status: DiscordRpcStatus) => void) | null = null;

  constructor(dataDir: string, onStatusChange?: (status: DiscordRpcStatus) => void) {
    mkdirSync(dataDir, { recursive: true });
    this.settingsPath = path.join(dataDir, 'discord-rpc.json');
    this.onStatusChange = onStatusChange ?? null;
    this.settings = this.loadSettings();

    if (this.settings.autoStart) {
      this.settings.enabled = true;
    }
  }

  private loadSettings(): DiscordRpcSettings {
    try {
      if (existsSync(this.settingsPath)) {
        const parsed = JSON.parse(readFileSync(this.settingsPath, 'utf8'));
        const merged = { ...DEFAULT_RPC_SETTINGS, ...parsed };
        if (!merged.clientId || merged.clientId === LEGACY_AEGISUB_CLIENT_ID) {
          merged.clientId = DEFAULT_RPC_CLIENT_ID;
        }
        if (!merged.largeImageKey || merged.largeImageKey === 'aegisub') {
          merged.largeImageKey = RICHSUB_ICON_URL;
        }
        return merged;
      }
    } catch {
      // ignore corrupted config
    }
    return { ...DEFAULT_RPC_SETTINGS };
  }

  private saveSettings(): void {
    try {
      writeFileSync(this.settingsPath, JSON.stringify(this.settings, null, 2), 'utf8');
    } catch {
      // non-fatal
    }
  }

  public getSettings(): DiscordRpcSettings {
    return { ...this.settings };
  }

  public computeEffectiveText(): { details: string; state: string } {
    const details = (this.settings.customDetails.trim() || this.settings.activityType || 'Bölüm Çeviriyor').slice(0, 128);

    let state = '';
    if (this.settings.showFilename) {
      if (this.settings.customState.trim()) {
        state = this.settings.customState.trim();
      } else {
        state = this.settings.cleanFilename
          ? simplifySubtitleFileName(this.currentFileName)
          : this.currentFileName;
      }
    }
    return { details, state: state.slice(0, 128) };
  }

  public getStatus(): DiscordRpcStatus {
    const { details, state } = this.computeEffectiveText();
    return {
      enabled: this.settings.enabled,
      connected: this.connected,
      startTimestamp: this.startTimestamp,
      effectiveDetails: details,
      effectiveState: state,
      currentFileName: this.currentFileName,
      lastError: this.lastError,
    };
  }

  private emitStatus(): void {
    this.onStatusChange?.(this.getStatus());
  }

  public startIfEnabled(): void {
    if (this.settings.enabled) {
      this.ensureReconnectLoop();
      this.connectAndSync();
    }
  }

  public updateSettings(patch: Partial<DiscordRpcSettings>): { settings: DiscordRpcSettings; status: DiscordRpcStatus } {
    const clientIdChanged =
      typeof patch.clientId === 'string' &&
      patch.clientId.trim() !== this.settings.clientId.trim();

    this.settings = {
      ...this.settings,
      ...patch,
      clientId: (patch.clientId ?? this.settings.clientId).trim() || DEFAULT_RPC_CLIENT_ID,
    };
    this.saveSettings();

    if (!this.settings.enabled) {
      this.disconnect();
    } else {
      if (clientIdChanged) {
        this.disconnect(false);
      }
      this.ensureReconnectLoop();
      if (this.connected) {
        this.sendActivity();
      } else {
        this.connectAndSync();
      }
    }

    const status = this.getStatus();
    this.emitStatus();
    return { settings: this.getSettings(), status };
  }

  public setCurrentFile(fileName: string): void {
    this.currentFileName = fileName || 'Yeni Altyazı.ass';
    const { state } = this.computeEffectiveText();
    if (this.settings.resetTimerOnFileChange && state !== this.lastStateKey) {
      this.startTimestamp = Math.floor(Date.now() / 1000);
      this.lastStateKey = state;
    }
    if (this.settings.enabled && this.connected) {
      this.sendActivity();
    }
    this.emitStatus();
  }

  private ensureReconnectLoop(): void {
    if (this.reconnectTimer) return;
    this.reconnectTimer = setInterval(() => {
      if (this.settings.enabled && !this.connected && !this.connecting) {
        this.connectAndSync();
      }
    }, 6000);
  }

  private stopReconnectLoop(): void {
    if (this.reconnectTimer) {
      clearInterval(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private tryConnectPath(ipcPath: string): Promise<net.Socket> {
    return new Promise((resolve, reject) => {
      const sock = net.createConnection(ipcPath);
      const timer = setTimeout(() => {
        sock.destroy();
        reject(new Error('timeout'));
      }, 1500);

      sock.once('connect', () => {
        clearTimeout(timer);
        resolve(sock);
      });
      sock.once('error', (err) => {
        clearTimeout(timer);
        sock.destroy();
        reject(err);
      });
    });
  }

  public async connectAndSync(): Promise<boolean> {
    if (!this.settings.enabled) return false;
    if (this.connected && this.socket) {
      this.sendActivity();
      return true;
    }
    if (this.connecting) return false;

    this.connecting = true;
    this.lastError = null;
    const candidates = getCandidateIpcPaths();

    let sock: net.Socket | null = null;
    for (const p of candidates) {
      try {
        sock = await this.tryConnectPath(p);
        break;
      } catch {
        // try next slot
      }
    }

    this.connecting = false;

    if (!sock) {
      this.connected = false;
      this.lastError = 'Discord açık değil veya IPC bağlantısı bulunamadı.';
      this.emitStatus();
      return false;
    }

    this.socket = sock;
    this.recvBuf = Buffer.alloc(0);

    sock.on('data', (chunk: Buffer) => {
      this.recvBuf = this.recvBuf.length === 0 ? chunk : Buffer.concat([this.recvBuf, chunk]);
      this.handleIncoming();
    });

    sock.on('close', () => {
      if (this.socket === sock) {
        this.socket = null;
        this.connected = false;
        this.emitStatus();
      }
    });

    sock.on('error', () => {
      if (this.socket === sock) {
        this.socket = null;
        this.connected = false;
        this.emitStatus();
      }
    });

    try {
      sock.write(
        encodePacket(OP_HANDSHAKE, {
          v: 1,
          client_id: this.settings.clientId || DEFAULT_RPC_CLIENT_ID,
        })
      );
      return true;
    } catch {
      sock.destroy();
      this.socket = null;
      this.connected = false;
      this.emitStatus();
      return false;
    }
  }

  private handleIncoming(): void {
    while (this.recvBuf.length >= 8) {
      const op = this.recvBuf.readUInt32LE(0);
      const len = this.recvBuf.readUInt32LE(4);
      if (this.recvBuf.length < 8 + len) return;

      const body = this.recvBuf.subarray(8, 8 + len).toString('utf8');
      this.recvBuf = this.recvBuf.subarray(8 + len);

      if (op === OP_PING && this.socket) {
        try {
          this.socket.write(encodePacket(OP_PONG, JSON.parse(body)));
        } catch {
          // ignore
        }
        continue;
      }

      if (op === OP_CLOSE) {
        this.disconnect(false);
        return;
      }

      if (op === OP_FRAME) {
        try {
          const msg = JSON.parse(body);
          if (msg?.evt === 'READY') {
            this.connected = true;
            this.lastError = null;
            if (!this.startTimestamp) {
              this.startTimestamp = Math.floor(Date.now() / 1000);
            }
            this.sendActivity();
            this.emitStatus();
          } else if (msg?.evt === 'ERROR') {
            this.lastError = msg?.data?.message || 'Discord RPC hatası';
            this.emitStatus();
          }
        } catch {
          // ignore malformed frame
        }
      }
    }
  }

  public sendActivity(): void {
    if (!this.socket || !this.connected || !this.settings.enabled) return;

    const { details, state } = this.computeEffectiveText();
    if (!this.startTimestamp) {
      this.startTimestamp = Math.floor(Date.now() / 1000);
      this.lastStateKey = state;
    }

    const activity: Record<string, unknown> = {
      details,
      assets: {
        large_image: this.settings.largeImageKey || RICHSUB_ICON_URL,
        large_text: this.settings.largeImageText || 'RichSub',
      },
    };
    if (state) activity.state = state;
    if (this.settings.showElapsedTime && this.startTimestamp) {
      activity.timestamps = { start: this.startTimestamp };
    }

    try {
      this.socket.write(
        encodePacket(OP_FRAME, {
          cmd: 'SET_ACTIVITY',
          args: {
            pid: process.pid,
            activity,
          },
          nonce: randomUUID(),
        })
      );
    } catch {
      this.disconnect(false);
    }
  }

  public disconnect(stopLoop = true): void {
    if (stopLoop) {
      this.stopReconnectLoop();
      this.startTimestamp = null;
    }
    if (this.socket) {
      try {
        if (this.connected) {
          this.socket.write(
            encodePacket(OP_FRAME, {
              cmd: 'SET_ACTIVITY',
              args: { pid: process.pid },
              nonce: randomUUID(),
            })
          );
        }
        this.socket.end();
        this.socket.destroy();
      } catch {
        // ignore
      }
      this.socket = null;
    }
    this.connected = false;
    this.emitStatus();
  }

  public dispose(): void {
    this.disconnect(true);
  }
}
