import { ChildProcessWithoutNullStreams, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';

export interface RenderResult {
  status: 'unchanged' | 'empty' | 'frame';
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  rgba?: Uint8Array;
}

interface PendingRequest {
  type: 'ack' | 'render';
  resolve: (value: any) => void;
  reject: (err: Error) => void;
}

export class LibassBridge {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private binPath: string;
  private queue: PendingRequest[] = [];
  private buffer: Buffer = Buffer.alloc(0);
  private lastWidth = 1280;
  private lastHeight = 720;
  private lastTrackUtf8: string | null = null;

  constructor(appRoot: string, isPackaged = false) {
    const exeName = process.platform === 'win32' ? 'richsub-assd.exe' : 'richsub-assd';
    const packagedPath = path.join(process.resourcesPath || '', 'native', exeName);
    const localPath = path.join(appRoot, 'native', 'bin', exeName);
    if (isPackaged && existsSync(packagedPath)) {
      this.binPath = packagedPath;
    } else if (existsSync(localPath)) {
      this.binPath = localPath;
    } else {
      this.binPath = isPackaged ? packagedPath : localPath;
    }
  }

  public isAvailable(): boolean {
    return existsSync(this.binPath);
  }

  private ensureRunning(): void {
    if (this.proc && !this.proc.killed && this.proc.exitCode === null) {
      return;
    }
    if (!existsSync(this.binPath)) {
      throw new Error(`Native libass daemon not found at ${this.binPath}. Run "npm run build:native".`);
    }

    this.buffer = Buffer.alloc(0);
    const proc = spawn(this.binPath, [], {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });
    this.proc = proc;

    proc.stdout.on('data', (chunk: Buffer) => {
      this.buffer = this.buffer.length === 0 ? chunk : Buffer.concat([this.buffer, chunk]);
      this.drainBuffer();
    });

    proc.stderr.on('data', (chunk: Buffer) => {
      const msg = chunk.toString('utf8').trim();
      if (msg) console.error('[richsub-assd]', msg);
    });

    proc.on('exit', (code) => {
      if (this.proc === proc) {
        this.proc = null;
      }
      const err = new Error(`richsub-assd exited unexpectedly (code ${code})`);
      while (this.queue.length > 0) {
        this.queue.shift()!.reject(err);
      }
    });
  }

  private drainBuffer(): void {
    while (this.queue.length > 0 && this.buffer.length > 0) {
      const req = this.queue[0];
      if (req.type === 'ack') {
        const code = this.buffer.readUInt8(0);
        this.buffer = this.buffer.subarray(1);
        this.queue.shift();
        if (code === 0x4f) {
          req.resolve(true);
        } else {
          req.reject(new Error(`Unexpected libass ack byte: ${code}`));
        }
      } else {
        const status = this.buffer.readUInt8(0);
        if (status === 0) {
          this.buffer = this.buffer.subarray(1);
          this.queue.shift();
          req.resolve({ status: 'unchanged' } as RenderResult);
        } else if (status === 1) {
          this.buffer = this.buffer.subarray(1);
          this.queue.shift();
          req.resolve({ status: 'empty' } as RenderResult);
        } else if (status === 2) {
          if (this.buffer.length < 17) return; // Wait for header
          const x = this.buffer.readUInt32LE(1);
          const y = this.buffer.readUInt32LE(5);
          const w = this.buffer.readUInt32LE(9);
          const h = this.buffer.readUInt32LE(13);
          const payloadSize = w * h * 4;
          const totalSize = 17 + payloadSize;
          if (this.buffer.length < totalSize) return; // Wait for RGBA bytes

          const rgba = new Uint8Array(payloadSize);
          this.buffer.copy(rgba, 0, 17, totalSize);
          this.buffer = this.buffer.subarray(totalSize);
          this.queue.shift();
          req.resolve({ status: 'frame', x, y, w, h, rgba } as RenderResult);
        } else {
          this.buffer = this.buffer.subarray(1);
          this.queue.shift();
          req.reject(new Error(`Unknown libass render status: ${status}`));
        }
      }
    }
  }

  public async init(width: number, height: number): Promise<boolean> {
    this.ensureRunning();
    this.lastWidth = Math.max(16, Math.round(width));
    this.lastHeight = Math.max(16, Math.round(height));
    const pkt = Buffer.allocUnsafe(9);
    pkt.writeUInt8(0x49, 0); // 'I'
    pkt.writeUInt32LE(this.lastWidth, 1);
    pkt.writeUInt32LE(this.lastHeight, 5);
    return new Promise((resolve, reject) => {
      this.queue.push({ type: 'ack', resolve, reject });
      this.proc!.stdin.write(pkt);
    });
  }

  public async addFont(name: string, data: Buffer): Promise<boolean> {
    this.ensureRunning();
    const nameBuf = Buffer.from(name, 'utf8');
    const hdr = Buffer.allocUnsafe(9);
    hdr.writeUInt8(0x46, 0); // 'F'
    hdr.writeUInt32LE(nameBuf.length, 1);
    hdr.writeUInt32LE(data.length, 5);
    return new Promise((resolve, reject) => {
      this.queue.push({ type: 'ack', resolve, reject });
      this.proc!.stdin.write(Buffer.concat([hdr, nameBuf, data]));
    });
  }

  public async loadTrack(assUtf8: string): Promise<boolean> {
    this.ensureRunning();
    this.lastTrackUtf8 = assUtf8;
    const data = Buffer.from(assUtf8, 'utf8');
    const hdr = Buffer.allocUnsafe(5);
    hdr.writeUInt8(0x54, 0); // 'T'
    hdr.writeUInt32LE(data.length, 1);
    return new Promise((resolve, reject) => {
      this.queue.push({ type: 'ack', resolve, reject });
      this.proc!.stdin.write(Buffer.concat([hdr, data]));
    });
  }

  public async renderFrame(timeMs: number, force = false): Promise<RenderResult> {
    this.ensureRunning();
    const pkt = Buffer.allocUnsafe(10);
    pkt.writeUInt8(0x52, 0); // 'R'
    pkt.writeBigInt64LE(BigInt(Math.max(0, Math.round(timeMs))), 1);
    pkt.writeUInt8(force ? 1 : 0, 9);
    return new Promise((resolve, reject) => {
      this.queue.push({ type: 'render', resolve, reject });
      this.proc!.stdin.write(pkt);
    });
  }

  public dispose(): void {
    if (this.proc && !this.proc.killed) {
      try {
        this.proc.stdin.write(Buffer.from([0x51])); // 'Q'
      } catch {
        // ignore
      }
      setTimeout(() => {
        if (this.proc && !this.proc.killed) {
          this.proc.kill();
        }
      }, 200);
    }
  }
}
