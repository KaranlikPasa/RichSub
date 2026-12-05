export type AssTokenType =
  | 'normal'
  | 'bracket'
  | 'slash'
  | 'tag'
  | 'param'
  | 'linebreak'
  | 'comment'
  | 'error';

export interface AssToken {
  type: AssTokenType;
  value: string;
}

const KNOWN_TAGS = [
  'xbord', 'ybord', 'xshad', 'yshad', 'alpha', 'clip', 'iclip', 'move', 'fade', 'fad',
  'fscx', 'fscy', 'fsp', 'frx', 'fry', 'frz', 'fax', 'fay', 'fe', 'fn', 'fs', 'fr',
  'bord', 'shad', 'blur', 'be', 'org', 'pos', 'pbo', 'kt', 'kf', 'ko', 'an', '1c',
  '2c', '3c', '4c', '1a', '2a', '3a', '4a', 'b', 'i', 'u', 's', 'c', 'a', 'k', 'K',
  'q', 'r', 't', 'p',
].sort((a, b) => b.length - a.length);

export function tokenizeAssText(text: string): AssToken[] {
  const tokens: AssToken[] = [];
  let i = 0;
  const len = text.length;

  while (i < len) {
    const ch = text[i];

    // Override block { ... }
    if (ch === '{') {
      const closeIdx = text.indexOf('}', i + 1);
      if (closeIdx === -1) {
        tokens.push({ type: 'error', value: text.slice(i) });
        break;
      }

      tokens.push({ type: 'bracket', value: '{' });
      const inner = text.slice(i + 1, closeIdx);

      if (!inner.includes('\\')) {
        if (inner.length > 0) {
          tokens.push({ type: 'comment', value: inner });
        }
      } else {
        let j = 0;
        while (j < inner.length) {
          if (inner[j] === '\\') {
            tokens.push({ type: 'slash', value: '\\' });
            j++;
            const matched = KNOWN_TAGS.find((t) => inner.startsWith(t, j));
            if (matched) {
              tokens.push({ type: 'tag', value: matched });
              j += matched.length;
            }
            // Read parameter until next backslash (respecting parens for \t(...))
            let paramStart = j;
            let parenDepth = 0;
            while (j < inner.length) {
              if (inner[j] === '(') parenDepth++;
              else if (inner[j] === ')') parenDepth = Math.max(0, parenDepth - 1);
              else if (inner[j] === '\\' && parenDepth === 0) break;
              j++;
            }
            if (j > paramStart) {
              tokens.push({ type: 'param', value: inner.slice(paramStart, j) });
            }
          } else {
            let start = j;
            while (j < inner.length && inner[j] !== '\\') j++;
            tokens.push({ type: 'comment', value: inner.slice(start, j) });
          }
        }
      }

      tokens.push({ type: 'bracket', value: '}' });
      i = closeIdx + 1;
      continue;
    }

    // Stray closing brace
    if (ch === '}') {
      tokens.push({ type: 'error', value: '}' });
      i++;
      continue;
    }

    // Line break \N, \n, \h
    if (ch === '\\' && i + 1 < len && (text[i + 1] === 'N' || text[i + 1] === 'n' || text[i + 1] === 'h')) {
      tokens.push({ type: 'linebreak', value: text.slice(i, i + 2) });
      i += 2;
      continue;
    }

    // Normal text run
    let start = i;
    i++;
    while (i < len) {
      if (text[i] === '{' || text[i] === '}') break;
      if (text[i] === '\\' && i + 1 < len && (text[i + 1] === 'N' || text[i + 1] === 'n' || text[i + 1] === 'h')) {
        break;
      }
      i++;
    }
    tokens.push({ type: 'normal', value: text.slice(start, i) });
  }

  return tokens;
}
