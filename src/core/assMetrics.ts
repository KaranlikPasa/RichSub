import { SubtitleLine } from './assParser';

export interface LineMetrics {
  cps: number;
  charCount: number;
  maxLineChars: number;
  lineCount: number;
  cpsLevel: 'ok' | 'warn' | 'error';
  lenWarn: boolean;
}

export function stripAssTags(text: string): string {
  return text.replace(/\{[^}]*\}/g, '');
}

export function hideAssTags(text: string, replacement = '☀'): string {
  return text.replace(/\{[^}]*\}/g, replacement);
}

export function isDrawingLine(text: string): boolean {
  return /\{\\[^}]*\\?p[1-9]\d*/.test(text);
}

/**
 * Matches Aegisub's CPS rules: ignores override tags, \N, whitespace, and punctuation.
 */
export function computeLineMetrics(
  line: SubtitleLine,
  cpsWarn = 15,
  cpsError = 30,
  maxLineLimit = 42
): LineMetrics {
  if (isDrawingLine(line.text)) {
    return { cps: 0, charCount: 0, maxLineChars: 0, lineCount: 1, cpsLevel: 'ok', lenWarn: false };
  }

  const noTags = stripAssTags(line.text);
  const visualLines = noTags.split(/\\[Nn]/);
  let maxLineChars = 0;
  for (const vl of visualLines) {
    const cleanLen = vl.replace(/\\h/g, ' ').trim().length;
    if (cleanLen > maxLineChars) maxLineChars = cleanLen;
  }

  const countedText = noTags
    .replace(/\\[Nnh]/g, '')
    .replace(/[\s\p{P}]/gu, '');
  const charCount = countedText.length;

  const durSec = Math.max(0.01, (line.endMs - line.startMs) / 1000);
  const cps = charCount === 0 ? 0 : Math.round(charCount / durSec);

  let cpsLevel: 'ok' | 'warn' | 'error' = 'ok';
  if (cps >= cpsError) cpsLevel = 'error';
  else if (cps >= cpsWarn) cpsLevel = 'warn';

  return {
    cps,
    charCount,
    maxLineChars,
    lineCount: visualLines.length,
    cpsLevel,
    lenWarn: maxLineChars > maxLineLimit,
  };
}

/**
 * Returns Set of line IDs that overlap in time with the active line (excluding comments).
 */
export function findCollidingIds(events: SubtitleLine[], activeLine: SubtitleLine | null): Set<string> {
  const result = new Set<string>();
  if (!activeLine || activeLine.isComment) return result;
  for (const ev of events) {
    if (ev.id === activeLine.id || ev.isComment) continue;
    if (ev.startMs < activeLine.endMs && ev.endMs > activeLine.startMs) {
      result.add(ev.id);
    }
  }
  return result;
}

export interface DiffToken {
  type: 'same' | 'removed' | 'added';
  text: string;
}

/**
 * Normalizes cosmetic typography differences (straight vs curly quotes/apostrophes,
 * ellipsis, dashes, extra spaces, ASS tags) so Redakte diff never flags fake changes
 * like `Fuyutsuki'yi` vs `Fuyutsuki’yi`.
 */
export function normalizeForRedakte(text: string): string {
  return stripAssTags(text)
    .replace(/\\[Nn]/g, ' ')
    .replace(/\\h/g, ' ')
    .replace(/[\u2018\u2019\u201A\u201B\u02BC`´]/g, "'")
    .replace(/[\u201C\u201D\u201E\u201F«»]/g, '"')
    .replace(/\u2026/g, '...')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

export function hasMeaningfulTextChange(original: string, edited: string): boolean {
  return normalizeForRedakte(original) !== normalizeForRedakte(edited);
}

function normalizeTokenForCompare(tok: string): string {
  return tok
    .replace(/[\u2018\u2019\u201A\u201B\u02BC`´]/g, "'")
    .replace(/[\u201C\u201D\u201E\u201F«»]/g, '"')
    .replace(/\u2026/g, '...')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\s+/g, ' ');
}

/**
 * Smart word-level diff for Redakte mode.
 * Ignores cosmetic quote/apostrophe/tag/linebreak differences so only real wording edits appear.
 */
export function computeWordDiff(original: string, edited: string): DiffToken[] {
  if (!hasMeaningfulTextChange(original, edited)) return [];

  const cleanOrig = stripAssTags(original).replace(/\\[Nn]/g, ' ').replace(/\\h/g, ' ').replace(/\s+/g, ' ').trim();
  const cleanEdit = stripAssTags(edited).replace(/\\[Nn]/g, ' ').replace(/\\h/g, ' ').replace(/\s+/g, ' ').trim();

  const a = cleanOrig.split(/(\s+)/).filter(Boolean);
  const b = cleanEdit.split(/(\s+)/).filter(Boolean);
  const aNorm = a.map(normalizeTokenForCompare);
  const bNorm = b.map(normalizeTokenForCompare);

  const m = a.length;
  const n = b.length;
  if (m === 0 && n === 0) return [];
  if (m > 120 || n > 120) {
    return [
      { type: 'removed', text: cleanOrig },
      { type: 'added', text: cleanEdit },
    ];
  }

  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (aNorm[i] === bNorm[j]) dp[i][j] = dp[i + 1][j + 1] + 1;
      else dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }

  const tokens: DiffToken[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (aNorm[i] === bNorm[j]) {
      tokens.push({ type: 'same', text: b[j] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      tokens.push({ type: 'removed', text: a[i++] });
    } else {
      tokens.push({ type: 'added', text: b[j++] });
    }
  }
  while (i < m) tokens.push({ type: 'removed', text: a[i++] });
  while (j < n) tokens.push({ type: 'added', text: b[j++] });

  const merged: DiffToken[] = [];
  for (const tok of tokens) {
    const prev = merged[merged.length - 1];
    if (prev && prev.type === tok.type) {
      prev.text += tok.text;
    } else {
      merged.push({ ...tok });
    }
  }
  return merged;
}

/**
 * Flags only genuine, unmistakable subtitle issues (no nitpicky or noisy rewrites).
 */
export function detectRealSubtitleIssues(line: SubtitleLine): string[] {
  if (line.isComment || isDrawingLine(line.text)) return [];
  const issues: string[] = [];

  const openBraces = (line.text.match(/\{/g) || []).length;
  const closeBraces = (line.text.match(/\}/g) || []).length;
  if (openBraces !== closeBraces) {
    issues.push('Kapanmamış { } tagı');
  }

  const plain = stripAssTags(line.text);
  const visualLines = plain.split(/\\[Nn]/);
  if (visualLines.some((vl) => / {2,}/.test(vl))) {
    issues.push('Çift boşluk');
  }
  if (visualLines.some((vl) => /\s+[,.;!?]/.test(vl))) {
    issues.push('Noktalama öncesi boşluk');
  }

  const m = computeLineMetrics(line);
  if (m.maxLineChars > 46) {
    issues.push(`Uzun satır (${m.maxLineChars} krk)`);
  }
  if (m.cps >= 28) {
    issues.push(`Çok hızlı (${m.cps} CPS)`);
  }

  return issues;
}
