import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, renameSync, statSync, unlinkSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function resolveFfmpegBin(name: 'ffmpeg' | 'ffprobe'): string {
  const exe = process.platform === 'win32' ? `${name}.exe` : name;
  const candidates = [
    path.join(process.resourcesPath || '', 'ffmpeg', exe),
    path.join(process.resourcesPath || '', 'native', exe),
    path.resolve(__dirname, '..', 'native', 'ffmpeg', exe),
    path.resolve(__dirname, '..', 'native', 'bin', exe),
  ];
  for (const c of candidates) {
    if (c && existsSync(c)) return c;
  }
  return exe;
}

const BITMAP_SUBTITLE_CODECS = new Set([
  'hdmv_pgs_subtitle',
  'pgssub',
  'dvd_subtitle',
  'vobsub',
  'dvb_subtitle',
  'xsub',
]);

export function isBitmapSubtitleCodec(codec: string): boolean {
  const c = (codec || '').toLowerCase().trim();
  return BITMAP_SUBTITLE_CODECS.has(c) || c.includes('pgs') || c.includes('dvd_sub') || c.includes('dvb_sub');
}

export interface AudioStreamInfo {
  streamIndex: number;
  audioIndex: number;
  codec: string;
  language: string;
  title: string;
  channels: number;
  isDefault: boolean;
}

export interface SubtitleStreamInfo {
  streamIndex: number;
  subIndex: number;
  codec: string;
  language: string;
  title: string;
  isDefault: boolean;
  isBitmap: boolean;
}

export interface FontAttachmentInfo {
  streamIndex: number;
  filename: string;
  mimetype: string;
}

export interface MediaProbeInfo {
  filePath: string;
  durationMs: number;
  width: number;
  height: number;
  fps: number;
  fpsString: string;
  videoCodec: string;
  videoProfile: string;
  videoLevel: number;
  pixFmt: string;
  audioCodec: string;
  hasAudio: boolean;
  audioStreams: AudioStreamInfo[];
  defaultAudioIndex: number;
  subtitleStreams: SubtitleStreamInfo[];
  fontAttachments: FontAttachmentInfo[];
}

function pickPreferredAudioIndex(streams: AudioStreamInfo[]): number {
  if (streams.length === 0) return 0;
  // Prefer Japanese audio by default on dual-audio anime releases
  const jpn = streams.find(
    (s) =>
      /^(jpn|ja|jp)$/i.test(s.language) ||
      /\b(japanese|jap|jpn|nihongo)\b|日本語/i.test(s.title)
  );
  if (jpn) return jpn.audioIndex;
  const def = streams.find((s) => s.isDefault);
  return def ? def.audioIndex : 0;
}

function getCacheDir(): string {
  const dir = path.join(os.tmpdir(), 'richsub-cache');
  mkdirSync(dir, { recursive: true });
  return dir;
}

function runProcessCapture(cmd: 'ffmpeg' | 'ffprobe', args: string[]): Promise<{ stdout: string; stderr: string; code: number }> {
  const bin = resolveFfmpegBin(cmd);
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    const outChunks: Buffer[] = [];
    const errChunks: Buffer[] = [];
    child.stdout.on('data', (c) => outChunks.push(c));
    child.stderr.on('data', (c) => errChunks.push(c));
    child.on('error', (err: NodeJS.ErrnoException) => {
      if (err.code === 'ENOENT') {
        reject(new Error(`${cmd} bulunamadı. Video ve MKV desteği için FFmpeg gereklidir.`));
      } else {
        reject(err);
      }
    });
    child.on('close', (code) => {
      resolve({
        stdout: Buffer.concat(outChunks).toString('utf8'),
        stderr: Buffer.concat(errChunks).toString('utf8'),
        code: code ?? 1,
      });
    });
  });
}

function parseFps(rateStr: string | undefined): { fps: number; fpsString: string } {
  if (!rateStr || rateStr === '0/0') {
    return { fps: 24000 / 1001, fpsString: '23.976' };
  }
  const parts = rateStr.split('/');
  if (parts.length === 2) {
    const num = Number(parts[0]);
    const den = Number(parts[1]);
    if (den > 0 && num > 0) {
      const fps = num / den;
      return { fps, fpsString: fps.toFixed(3) };
    }
  }
  const val = Number(rateStr);
  if (Number.isFinite(val) && val > 0) {
    return { fps: val, fpsString: val.toFixed(3) };
  }
  return { fps: 24000 / 1001, fpsString: '23.976' };
}

export async function probeMedia(filePath: string): Promise<MediaProbeInfo> {
  const { stdout, stderr, code } = await runProcessCapture('ffprobe', [
    '-v', 'quiet',
    '-print_format', 'json',
    '-show_format',
    '-show_streams',
    filePath,
  ]);
  if (code !== 0) {
    throw new Error(`ffprobe failed: ${stderr || 'Unknown error'}`);
  }

  const parsed = JSON.parse(stdout);
  const streams: any[] = parsed.streams || [];
  const format = parsed.format || {};

  const videoStream = streams.find((s) => s.codec_type === 'video' && s.disposition?.attached_pic !== 1);

  const audioStreams: AudioStreamInfo[] = [];
  let audioCounter = 0;
  for (const s of streams) {
    if (s.codec_type === 'audio') {
      audioStreams.push({
        streamIndex: s.index,
        audioIndex: audioCounter++,
        codec: s.codec_name || 'unknown',
        language: s.tags?.language || 'und',
        title: s.tags?.title || '',
        channels: Number(s.channels || 2),
        isDefault: Boolean(s.disposition?.default),
      });
    }
  }
  const defaultAudioIndex = pickPreferredAudioIndex(audioStreams);
  const preferredAudio = audioStreams[defaultAudioIndex] ?? audioStreams[0];

  const subtitleStreams: SubtitleStreamInfo[] = [];
  let subCounter = 0;
  for (const s of streams) {
    if (s.codec_type === 'subtitle') {
      const codec = s.codec_name || 'unknown';
      subtitleStreams.push({
        streamIndex: s.index,
        subIndex: subCounter++,
        codec,
        language: s.tags?.language || 'und',
        title: s.tags?.title || '',
        isDefault: Boolean(s.disposition?.default),
        isBitmap: isBitmapSubtitleCodec(codec),
      });
    }
  }

  const fontAttachments: FontAttachmentInfo[] = [];
  for (const s of streams) {
    if (s.codec_type === 'attachment') {
      const filename = s.tags?.filename || s.tags?.FILENAME || '';
      const mimetype = s.tags?.mimetype || s.tags?.MIMETYPE || '';
      if (
        /\.(ttf|otf|ttc|woff|woff2)$/i.test(filename) ||
        /font|truetype|opentype/i.test(mimetype)
      ) {
        fontAttachments.push({
          streamIndex: s.index,
          filename: filename || `font_${s.index}.ttf`,
          mimetype,
        });
      }
    }
  }

  const fpsInfo = parseFps(videoStream?.avg_frame_rate !== '0/0' ? videoStream?.avg_frame_rate : videoStream?.r_frame_rate);
  const durationSec = Number(format.duration || videoStream?.duration || 0);

  return {
    filePath,
    durationMs: Math.round(durationSec * 1000),
    width: Number(videoStream?.width || 1280),
    height: Number(videoStream?.height || 720),
    fps: fpsInfo.fps,
    fpsString: fpsInfo.fpsString,
    videoCodec: videoStream?.codec_name || 'unknown',
    videoProfile: String(videoStream?.profile || ''),
    videoLevel: Number(videoStream?.level || 0),
    pixFmt: videoStream?.pix_fmt || 'yuv420p',
    audioCodec: preferredAudio?.codec || '',
    hasAudio: audioStreams.length > 0,
    audioStreams,
    defaultAudioIndex,
    subtitleStreams,
    fontAttachments,
  };
}

export async function extractSubtitleTrack(mkvPath: string, streamIndex: number, codec: string): Promise<{ content: string; format: 'ass' | 'srt' }> {
  if (isBitmapSubtitleCodec(codec)) {
    throw new Error(
      `Bu altyazı izi (${codec.toUpperCase()}) resim/bitmap tabanlıdır (Blu-ray PGS / DVD VobSub). Metin (.ass/.srt) olarak doğrudan çıkarılamaz; önce OCR (örn. Subtitle Edit) ile metne çevrilmesi gerekir.`
    );
  }
  const lower = (codec || '').toLowerCase();
  const isAss = lower === 'ass' || lower === 'ssa';
  const outFormat = isAss ? 'ass' : 'srt';
  const { stdout, stderr, code } = await runProcessCapture('ffmpeg', [
    '-v', 'error',
    '-i', mkvPath,
    '-map', `0:${streamIndex}`,
    '-f', outFormat,
    'pipe:1',
  ]);
  if (code !== 0) {
    if (/only possible from text to text or bitmap to bitmap/i.test(stderr)) {
      throw new Error(
        `Bu altyazı izi (${codec.toUpperCase()}) resim/bitmap tabanlıdır ve metin (.ass/.srt) olarak doğrudan çıkarılamaz. Önce OCR yapılması gerekir.`
      );
    }
    throw new Error(`Altyazı izi çıkarılamadı: ${stderr.trim()}`);
  }
  return { content: stdout, format: outFormat };
}

export async function extractEmbeddedFonts(mkvPath: string): Promise<Array<{ name: string; data: Buffer }>> {
  const stat = statSync(mkvPath);
  const hash = createHash('sha1').update(`${mkvPath}:${stat.size}:${stat.mtimeMs}`).digest('hex').slice(0, 12);
  const fontDir = path.join(getCacheDir(), 'fonts', hash);
  mkdirSync(fontDir, { recursive: true });

  const existing = readdirSync(fontDir).filter((f) => /\.(ttf|otf|ttc)$/i.test(f));
  if (existing.length === 0) {
    await new Promise<void>((resolve) => {
      const child = spawn(
        resolveFfmpegBin('ffmpeg'),
        ['-v', 'error', '-dump_attachment:t', '', '-i', mkvPath],
        { cwd: fontDir, stdio: 'ignore', windowsHide: true }
      );
      child.on('close', () => resolve());
      child.on('error', () => resolve());
    });
  }

  const files = readdirSync(fontDir).filter((f) => /\.(ttf|otf|ttc)$/i.test(f));
  return files.map((name) => ({
    name,
    data: readFileSync(path.join(fontDir, name)),
  }));
}

export async function prepareVideoForPlayback(
  probe: MediaProbeInfo,
  onProgress?: (percent: number, stage: string) => void,
  preferredAudioIndex?: number
): Promise<{ playablePath: string; activeAudioIndex: number }> {
  const ext = path.extname(probe.filePath).toLowerCase();
  const maxAudioIdx = Math.max(0, probe.audioStreams.length - 1);
  const activeAudioIndex = probe.hasAudio
    ? Math.max(0, Math.min(maxAudioIdx, preferredAudioIndex ?? probe.defaultAudioIndex ?? 0))
    : 0;
  const chosenAudio = probe.audioStreams[activeAudioIndex];
  const chosenAudioCodec = chosenAudio?.codec || probe.audioCodec;

  const is8BitH264 =
    probe.videoCodec === 'h264' &&
    (probe.pixFmt === 'yuv420p' || probe.pixFmt === 'yuvj420p') &&
    (!probe.videoLevel || probe.videoLevel <= 42) &&
    !/10|4:2:2|4:4:4/i.test(probe.videoProfile || '');
  const isWebVideo = is8BitH264 || probe.videoCodec === 'vp9' || probe.videoCodec === 'vp8' || probe.videoCodec === 'av1';
  const isWebAudio = !probe.hasAudio || ['aac', 'mp3', 'opus', 'vorbis'].includes(chosenAudioCodec);

  // Directly playable container + codecs (only when single audio track or track 0 selected)
  if (
    (ext === '.mp4' || ext === '.webm' || ext === '.m4v') &&
    isWebVideo &&
    isWebAudio &&
    (probe.audioStreams.length <= 1 || activeAudioIndex === 0)
  ) {
    return { playablePath: probe.filePath, activeAudioIndex };
  }

  const stat = statSync(probe.filePath);
  const hash = createHash('sha1').update(`${probe.filePath}:${stat.size}:${stat.mtimeMs}`).digest('hex').slice(0, 16);
  const outDir = path.join(getCacheDir(), 'videos');
  mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, `${hash}_v2_a${activeAudioIndex}.mp4`);

  if (existsSync(outPath) && statSync(outPath).size > 1024) {
    onProgress?.(100, 'Önbellekten yüklendi');
    return { playablePath: outPath, activeAudioIndex };
  }

  // Check if another v2 audio-track proxy of this exact video already exists so we can swap audio in ~1s without re-encoding video!
  const existingVideoProxy = readdirSync(outDir)
    .filter((f) => f.startsWith(`${hash}_v2_a`) && f.endsWith('.mp4') && !f.endsWith('.part.mp4'))
    .map((f) => path.join(outDir, f))
    .find((p) => existsSync(p) && statSync(p).size > 1024);

  const tmpPath = `${outPath}.part.mp4`;
  let args: string[];
  let stageLabel: string;
  const audioLabel = chosenAudio ? `${chosenAudio.language.toUpperCase()} ses` : 'ses';

  if (existingVideoProxy && probe.hasAudio) {
    stageLabel = `Ses izi değiştiriliyor (${audioLabel}, video kopya)...`;
    args = [
      '-y', '-v', 'error', '-progress', 'pipe:1',
      '-i', existingVideoProxy,
      '-i', probe.filePath,
      '-map', '0:v:0',
      '-map', `1:a:${activeAudioIndex}`,
      '-c:v', 'copy',
      ...(isWebAudio ? ['-c:a', 'copy'] : ['-c:a', 'aac', '-b:a', '192k', '-ac', '2']),
      '-movflags', '+faststart',
      tmpPath,
    ];
  } else if (is8BitH264 && isWebAudio) {
    // Lightning-fast zero-reencode remux (~0.5-1.5s for 24-min 1080p anime!)
    stageLabel = `MKV hızlı remux (${audioLabel})...`;
    args = [
      '-y', '-v', 'error', '-progress', 'pipe:1',
      '-i', probe.filePath,
      '-map', '0:v:0',
      ...(probe.hasAudio ? ['-map', `0:a:${activeAudioIndex}`] : []),
      '-c', 'copy',
      '-movflags', '+faststart',
      tmpPath,
    ];
  } else if (is8BitH264) {
    // Copy video, transcode audio (e.g. FLAC/AC3 -> AAC)
    stageLabel = `Ses AAC formatına çevriliyor (${audioLabel})...`;
    args = [
      '-y', '-v', 'error', '-progress', 'pipe:1',
      '-i', probe.filePath,
      '-map', '0:v:0',
      '-map', `0:a:${activeAudioIndex}`,
      '-c:v', 'copy',
      '-c:a', 'aac', '-b:a', '192k', '-ac', '2',
      '-movflags', '+faststart',
      tmpPath,
    ];
  } else {
    // 10-bit H.264 / High@L5.1 (16-ref BD) / HEVC releases -> fast 8-bit Level 4.1 preview proxy
    stageLabel = `Hızlı önizleme proxy oluşturuluyor (${audioLabel})...`;
    args = [
      '-y', '-v', 'error', '-progress', 'pipe:1',
      '-i', probe.filePath,
      '-map', '0:v:0',
      ...(probe.hasAudio ? ['-map', `0:a:${activeAudioIndex}`] : []),
      '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '22', '-pix_fmt', 'yuv420p', '-profile:v', 'high', '-level:v', '4.1',
      ...(probe.hasAudio ? ['-c:a', 'aac', '-b:a', '192k', '-ac', '2'] : []),
      '-movflags', '+faststart',
      tmpPath,
    ];
  }

  onProgress?.(2, stageLabel);

  await new Promise<void>((resolve, reject) => {
    const child = spawn(resolveFfmpegBin('ffmpeg'), args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let stderrText = '';
    child.stderr.on('data', (c) => {
      stderrText += c.toString('utf8');
    });
    child.stdout.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf8');
      const m = text.match(/out_time_us=(\d+)/);
      if (m && probe.durationMs > 0) {
        const curMs = Number(m[1]) / 1000;
        const pct = Math.min(99, Math.max(2, Math.round((curMs / probe.durationMs) * 100)));
        onProgress?.(pct, stageLabel);
      }
    });
    child.on('error', (err: NodeJS.ErrnoException) => {
      if (err.code === 'ENOENT') {
        reject(new Error('ffmpeg bulunamadı. Video işlemek için FFmpeg gereklidir.'));
      } else {
        reject(err);
      }
    });
    child.on('close', (code) => {
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(`FFmpeg video hazırlama hatası (${code}): ${stderrText}`));
      }
    });
  });

  if (existsSync(outPath)) {
    try {
      unlinkSync(outPath);
    } catch {
      // ignore
    }
  }
  renameSync(tmpPath, outPath);
  onProgress?.(100, 'Hazır');
  return { playablePath: outPath, activeAudioIndex };
}

export async function extractKeyframes(filePath: string): Promise<number[]> {
  // Fast packet-level keyframe scan (reads only container index/packet flags, does NOT decode video!)
  const { stdout, code } = await runProcessCapture('ffprobe', [
    '-v', 'error',
    '-select_streams', 'v:0',
    '-show_entries', 'packet=pts_time,flags',
    '-of', 'csv=p=0',
    filePath,
  ]);
  if (code !== 0) return [];

  const keyframes: number[] = [];
  const lines = stdout.split('\n');
  for (const line of lines) {
    if (!line.includes('K')) continue;
    const commaIdx = line.indexOf(',');
    if (commaIdx <= 0) continue;
    const sec = Number(line.slice(0, commaIdx));
    if (Number.isFinite(sec) && sec >= 0) {
      keyframes.push(Math.round(sec * 1000));
    }
  }
  keyframes.sort((a, b) => a - b);
  return keyframes;
}

export const AUDIO_PCM_SAMPLE_RATE = 16000;

export interface AudioPcmInfo {
  pcmPath: string;
  sampleRate: number;
  durationMs: number;
  totalSamples: number;
}

/**
 * Extracts a fast, compact 16kHz mono s16le PCM cache file for real-time spectrogram & waveform rendering.
 */
export async function extractAudioPcm(filePath: string, audioIndex = 0): Promise<AudioPcmInfo> {
  const stat = statSync(filePath);
  const safeAudioIdx = Math.max(0, Math.floor(audioIndex));
  const hash = createHash('sha1').update(`${filePath}:${stat.size}:${stat.mtimeMs}`).digest('hex').slice(0, 16);
  const audioDir = path.join(getCacheDir(), 'audio');
  mkdirSync(audioDir, { recursive: true });
  const pcmPath = path.join(audioDir, `${hash}_a${safeAudioIdx}.pcm`);

  if (!existsSync(pcmPath) || statSync(pcmPath).size < 32) {
    const tmpPath = `${pcmPath}.part`;
    await new Promise<void>((resolve, reject) => {
      const child = spawn(
        resolveFfmpegBin('ffmpeg'),
        [
          '-y',
          '-v', 'error',
          '-i', filePath,
          '-map', `0:a:${safeAudioIdx}`,
          '-vn',
          '-ac', '1',
          '-ar', String(AUDIO_PCM_SAMPLE_RATE),
          '-f', 's16le',
          '-acodec', 'pcm_s16le',
          tmpPath,
        ],
        { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true }
      );
      let errStr = '';
      child.stderr.on('data', (c) => (errStr += c.toString('utf8')));
      child.on('error', reject);
      child.on('close', (code) => {
        if (code === 0) resolve();
        else reject(new Error(`Ses çıkarılamadı (${code}): ${errStr}`));
      });
    });

    if (existsSync(pcmPath)) {
      try {
        unlinkSync(pcmPath);
      } catch {
        // ignore
      }
    }
    renameSync(tmpPath, pcmPath);
  }

  const bytes = statSync(pcmPath).size;
  const totalSamples = Math.floor(bytes / 2);
  const durationMs = Math.round((totalSamples / AUDIO_PCM_SAMPLE_RATE) * 1000);
  return {
    pcmPath,
    sampleRate: AUDIO_PCM_SAMPLE_RATE,
    durationMs,
    totalSamples,
  };
}

/**
 * Reads an exact Int16 PCM window [startMs, endMs] from the cached PCM file (<0.5ms).
 */
export function readAudioPcmSlice(
  pcmPath: string,
  startMs: number,
  endMs: number,
  sampleRate = AUDIO_PCM_SAMPLE_RATE
): { startMs: number; sampleRate: number; samples: Int16Array } {
  if (!pcmPath || !existsSync(pcmPath)) {
    return { startMs: Math.max(0, startMs), sampleRate, samples: new Int16Array(0) };
  }
  const fileBytes = statSync(pcmPath).size;
  const totalSamples = Math.floor(fileBytes / 2);

  const startSample = Math.max(0, Math.min(totalSamples, Math.floor((Math.max(0, startMs) / 1000) * sampleRate)));
  const endSample = Math.max(startSample, Math.min(totalSamples, Math.ceil((Math.max(0, endMs) / 1000) * sampleRate)));
  // Cap single read to 40 seconds max (640k samples = 1.28MB) to stay instantaneous
  const count = Math.min(endSample - startSample, sampleRate * 40);
  if (count <= 0) {
    return { startMs: Math.round((startSample / sampleRate) * 1000), sampleRate, samples: new Int16Array(0) };
  }

  const buf = Buffer.allocUnsafe(count * 2);
  const fd = openSync(pcmPath, 'r');
  try {
    readSync(fd, buf, 0, count * 2, startSample * 2);
  } finally {
    closeSync(fd);
  }

  const samples = new Int16Array(count);
  for (let i = 0; i < count; i++) {
    samples[i] = buf.readInt16LE(i * 2);
  }
  return {
    startMs: Math.round((startSample / sampleRate) * 1000),
    sampleRate,
    samples,
  };
}
