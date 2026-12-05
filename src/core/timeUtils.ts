/**
 * ASS timecodes use centiseconds: H:MM:SS.cc (e.g. 0:01:34.16)
 */

export function parseAssTime(str: string): number {
  const trimmed = str.trim();
  const match = /^(\d+):(\d{1,2}):(\d{1,2})(?:\.(\d{1,3}))?$/.exec(trimmed);
  if (!match) return 0;
  const h = parseInt(match[1], 10);
  const m = parseInt(match[2], 10);
  const s = parseInt(match[3], 10);
  const fracStr = match[4] || '0';
  let ms = 0;
  if (fracStr.length === 1) ms = parseInt(fracStr, 10) * 100;
  else if (fracStr.length === 2) ms = parseInt(fracStr, 10) * 10;
  else ms = parseInt(fracStr.slice(0, 3), 10);
  return ((h * 3600 + m * 60 + s) * 1000) + ms;
}

export function formatAssTime(ms: number): string {
  const clamped = Math.max(0, Math.round(ms / 10) * 10);
  const totalCs = Math.floor(clamped / 10);
  const cs = totalCs % 100;
  const totalSec = Math.floor(totalCs / 100);
  const s = totalSec % 60;
  const totalMin = Math.floor(totalSec / 60);
  const m = totalMin % 60;
  const h = Math.floor(totalMin / 60);
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

export function parseSrtTime(str: string): number {
  const match = /^(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})$/.exec(str.trim());
  if (!match) return 0;
  const h = parseInt(match[1], 10);
  const m = parseInt(match[2], 10);
  const s = parseInt(match[3], 10);
  const ms = parseInt(match[4].padEnd(3, '0').slice(0, 3), 10);
  return ((h * 3600 + m * 60 + s) * 1000) + ms;
}

export function formatSrtTime(ms: number): string {
  const clamped = Math.max(0, Math.round(ms));
  const millis = clamped % 1000;
  const totalSec = Math.floor(clamped / 1000);
  const s = totalSec % 60;
  const totalMin = Math.floor(totalSec / 60);
  const m = totalMin % 60;
  const h = Math.floor(totalMin / 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(millis).padStart(3, '0')}`;
}

export function formatDurationCompact(ms: number): string {
  const sec = Math.max(0, ms) / 1000;
  if (sec < 60) return `${sec.toFixed(2)}s`;
  const m = Math.floor(sec / 60);
  const rem = sec % 60;
  return `${m}m ${rem.toFixed(1)}s`;
}

export function msToFrame(ms: number, fps: number): number {
  if (!fps || fps <= 0) return 0;
  return Math.round((ms / 1000) * fps);
}

export function frameToMs(frame: number, fps: number): number {
  if (!fps || fps <= 0) return 0;
  return Math.round((frame / fps) * 1000);
}

/**
 * Convert ASS &HAABBGGRR color string to CSS hex (#RRGGBB) + alpha (0..255 where 0=opaque in ASS).
 */
export function assColorToHex(assColor: string): { hex: string; alpha: number } {
  const cleaned = assColor.trim().replace(/^&H/i, '').replace(/&$/, '');
  const padded = cleaned.padStart(8, '0').slice(-8);
  const aa = parseInt(padded.slice(0, 2), 16) || 0;
  const bb = padded.slice(2, 4);
  const gg = padded.slice(4, 6);
  const rr = padded.slice(6, 8);
  return { hex: `#${rr}${gg}${bb}`.toUpperCase(), alpha: aa };
}

export function hexToAssColor(hex: string, alpha = 0): string {
  const clean = hex.replace('#', '').padEnd(6, '0').slice(0, 6);
  const rr = clean.slice(0, 2).toUpperCase();
  const gg = clean.slice(2, 4).toUpperCase();
  const bb = clean.slice(4, 6).toUpperCase();
  const aa = Math.max(0, Math.min(255, Math.round(alpha))).toString(16).padStart(2, '0').toUpperCase();
  return `&H${aa}${bb}${gg}${rr}`;
}
