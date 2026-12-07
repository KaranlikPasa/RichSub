/**
 * Clean ASS override tag read/upsert/remove helpers for per-line formatting
 * (\pos, \fn, \fs, \1c, \2c, \3c, \4c, etc.) without producing duplicate blocks.
 */

export function hexToAssOverrideBgr(hex: string): string {
  const clean = hex.replace('#', '').padEnd(6, '0').slice(0, 6).toUpperCase();
  const rr = clean.slice(0, 2);
  const gg = clean.slice(2, 4);
  const bb = clean.slice(4, 6);
  return `&H${bb}${gg}${rr}&`;
}

export function assOverrideBgrToHex(bgr: string): string {
  const m = /&H([0-9a-fA-F]{6})&?/.exec(bgr.trim());
  if (!m) return '#FFFFFF';
  const hex6 = m[1].toUpperCase();
  const bb = hex6.slice(0, 2);
  const gg = hex6.slice(2, 4);
  const rr = hex6.slice(4, 6);
  return `#${rr}${gg}${bb}`;
}

/**
 * Splits a line into its leading `{...}` override block (if present) and the rest of the text.
 */
function splitLeadingBlock(text: string): { hasBlock: boolean; blockInner: string; rest: string } {
  if (text.startsWith('{')) {
    const endIdx = text.indexOf('}');
    if (endIdx !== -1) {
      return {
        hasBlock: true,
        blockInner: text.slice(1, endIdx),
        rest: text.slice(endIdx + 1),
      };
    }
  }
  return { hasBlock: false, blockInner: '', rest: text };
}

/**
 * Reads \pos(x,y) from a line if present.
 */
export function getLinePos(text: string): { x: number; y: number } | null {
  const m = /\\pos\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\)/.exec(text);
  if (!m) return null;
  return { x: Math.round(Number(m[1])), y: Math.round(Number(m[2])) };
}

/**
 * Inserts or updates \pos(x,y) in the leading override block (also replaces \move if present).
 */
export function setLinePos(text: string, x: number, y: number): string {
  const rx = Math.round(x);
  const ry = Math.round(y);
  const tag = `\\pos(${rx},${ry})`;
  const { hasBlock, blockInner, rest } = splitLeadingBlock(text);
  if (!hasBlock) {
    return `{${tag}}${text}`;
  }
  let updated = blockInner;
  if (/\\pos\([^)]*\)/.test(updated)) {
    updated = updated.replace(/\\pos\([^)]*\)/, tag);
  } else if (/\\move\([^)]*\)/.test(updated)) {
    updated = updated.replace(/\\move\([^)]*\)/, tag);
  } else {
    updated = `${tag}${updated}`;
  }
  return `{${updated}}${rest}`;
}

export function removeLinePos(text: string): string {
  const { hasBlock, blockInner, rest } = splitLeadingBlock(text);
  if (!hasBlock) return text;
  const cleaned = blockInner.replace(/\\pos\([^)]*\)/g, '');
  return cleaned ? `{${cleaned}}${rest}` : rest;
}

/**
 * Upserts a simple leading override tag such as \fn, \fs, \1c, \2c, \3c, \4c.
 */
export function upsertLeadingTag(
  text: string,
  tagName: 'fn' | 'fs' | '1c' | '2c' | '3c' | '4c' | 'c' | 'an',
  value: string
): string {
  const { hasBlock, blockInner, rest } = splitLeadingBlock(text);
  const newTag = `\\${tagName}${value}`;
  if (!hasBlock) {
    return `{${newTag}}${text}`;
  }

  let pattern: RegExp;
  if (tagName === 'fn') {
    pattern = /\\fn[^\\}]*/;
  } else if (tagName === 'fs') {
    pattern = /\\fs\d+(?:\.\d+)?/;
  } else if (tagName === 'an') {
    pattern = /\\an\d/;
  } else if (tagName === '1c' || tagName === 'c') {
    pattern = /\\(?:1c|c)&H[0-9a-fA-F]+&?/;
  } else {
    pattern = new RegExp(`\\\\${tagName}&H[0-9a-fA-F]+&?`);
  }

  const updated = pattern.test(blockInner)
    ? blockInner.replace(pattern, newTag)
    : `${blockInner}${newTag}`;
  return `{${updated}}${rest}`;
}

export function readLeadingTag(
  text: string,
  tagName: 'fn' | 'fs' | '1c' | '2c' | '3c' | '4c'
): string | null {
  const { hasBlock, blockInner } = splitLeadingBlock(text);
  if (!hasBlock) return null;

  let m: RegExpExecArray | null = null;
  if (tagName === 'fn') m = /\\fn([^\\}]*)/.exec(blockInner);
  else if (tagName === 'fs') m = /\\fs(\d+(?:\.\d+)?)/.exec(blockInner);
  else if (tagName === '1c') m = /\\(?:1c|c)(&H[0-9a-fA-F]+&?)/.exec(blockInner);
  else m = new RegExp(`\\\\${tagName}(&H[0-9a-fA-F]+&?)`).exec(blockInner);

  return m ? m[1] : null;
}

export function removeLeadingTag(
  text: string,
  tagName: 'fn' | 'fs'
): string {
  const { hasBlock, blockInner, rest } = splitLeadingBlock(text);
  if (!hasBlock) return text;
  const pattern = tagName === 'fn' ? /\\fn[^\\}]*/g : /\\fs\d+(?:\.\d+)?/g;
  const cleaned = blockInner.replace(pattern, '');
  return cleaned ? `{${cleaned}}${rest}` : rest;
}
