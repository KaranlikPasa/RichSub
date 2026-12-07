import { SubtitleLine } from './assParser';
import { computeLineMetrics, isDrawingLine, stripAssTags } from './assMetrics';

export interface RedakteIssue {
  id: string;
  severity: 'error' | 'warn';
  category: 'yazim' | 'noktalama' | 'zaman' | 'bicim';
  message: string;
  suggestion?: string;
  /** Returns fixed full ASS text (preserving all override tags) when auto-fixable. */
  fixText?: (rawText: string) => string;
}

/**
 * Unambiguous Turkish spelling mistakes (TDK-certain, zero false positives on anime names/slang).
 */
const TURKISH_TYPO_MAP: Array<[RegExp, string, string]> = [
  [/\bherkez(i|e|in|le|ten|de|den)?\b/gi, 'herkes$1', 'herkez → herkes'],
  [/\byalnış(ı|a|la|lık|lıkla|tır|lar|ları)?\b/gi, 'yanlış$1', 'yalnış → yanlış'],
  [/\byanlız(ca|lık|ım|sın|ız|lar|dı|dım)?\b/gi, 'yalnız$1', 'yanlız → yalnız'],
  [/\bherşey(i|e|in|le|im|imiz|dir|den|de)?\b/gi, 'her şey$1', 'herşey → her şey'],
  [/\bhiçbirşey(i|e|in|le|im|dir|den|de)?\b/gi, 'hiçbir şey$1', 'hiçbirşey → hiçbir şey'],
  [/\bbi\s?şey(i|e|in|le|ler|leri|dir|den|de)?\b/gi, 'bir şey$1', 'bişey → bir şey'],
  [/\bbirşey(i|e|in|le|ler|leri|dir|den|de)?\b/gi, 'bir şey$1', 'birşey → bir şey'],
  [/\byada\b/gi, 'ya da', 'yada → ya da'],
  [/\bşuan(da)?\b/gi, 'şu an$1', 'şuan → şu an'],
  [/\bozaman\b/gi, 'o zaman', 'ozaman → o zaman'],
  [/\bbuarada\b/gi, 'bu arada', 'buarada → bu arada'],
  [/\bhergün\b/gi, 'her gün', 'hergün → her gün'],
  [/\bherzaman\b/gi, 'her zaman', 'herzaman → her zaman'],
  [/\bpekçok\b/gi, 'pek çok', 'pekçok → pek çok'],
  [/\bhiç\s+bir\b/gi, 'hiçbir', 'hiç bir → hiçbir'],
  [/\bbir\s+çok\b/gi, 'birçok', 'bir çok → birçok'],
  [/\bbir\s+kaç\b/gi, 'birkaç', 'bir kaç → birkaç'],
  [/\bher\s+hangi\b/gi, 'herhangi', 'her hangi → herhangi'],
  [/\bhiçkimse(yi|ye|nin|yle|de|den)?\b/gi, 'hiç kimse$1', 'hiçkimse → hiç kimse'],
  [/\bhoşgeldin(iz)?\b/gi, 'hoş geldin$1', 'hoşgeldin → hoş geldin'],
  [/\bhoşbulduk\b/gi, 'hoş bulduk', 'hoşbulduk → hoş bulduk'],
  [/\bhoşçakal(ın)?\b/gi, 'hoşça kal$1', 'hoşçakal → hoşça kal'],
  [/\bsağol(un|asın)?\b/gi, 'sağ ol$1', 'sağol → sağ ol'],
  [/\bçünki\b/gi, 'çünkü', 'çünki → çünkü'],
  [/\bmalesef\b/gi, 'maalesef', 'malesef → maalesef'],
  [/\bsüpriz(i|e|ler|leri)?\b/gi, 'sürpriz$1', 'süpriz → sürpriz'],
  [/\borjinal(i|e|ini|de|den)?\b/gi, 'orijinal$1', 'orjinal → orijinal'],
  [/\bafedersin(iz)?\b/gi, 'affedersin$1', 'afedersin → affedersin'],
  [/\bteşekür(ler| ederim)?\b/gi, 'teşekkür$1', 'teşekür → teşekkür'],
  [/\bteşşekür(ler| ederim)?\b/gi, 'teşekkür$1', 'teşşekür → teşekkür'],
  [/\bözürdilerim\b/gi, 'özür dilerim', 'özürdilerim → özür dilerim'],
  [/\bmükemel\b/gi, 'mükemmel', 'mükemel → mükemmel'],
  [/\bdeyil(im|sin|iz|ler|di|dim|miş)?\b/gi, 'değil$1', 'deyil → değil'],
  [/\bfarket(ti|tim|tin|tik|tiniz|tiler|mek|meye|mem|mez|miyor|meden|miş)?\b/gi, 'fark et$1', 'farketmek → fark etmek'],
  [/\bhaket(ti|tim|tin|tik|tiniz|tiler|mek|meye|mem|mez|miyor|meden|miş)?\b/gi, 'hak et$1', 'haketmek → hak etmek'],
  [/\bterket(ti|tim|tin|tik|tiniz|tiler|mek|meye|mem|mez|miyor|meden|miş)?\b/gi, 'terk et$1', 'terketmek → terk etmek'],
  [/\btabiki\b/gi, 'tabii ki', 'tabiki → tabii ki'],
  [/\byinede\b/gi, 'yine de', 'yinede → yine de'],
  [/\bbelkide\b/gi, 'belki de', 'belkide → belki de'],
  [/\byanyana\b/gi, 'yan yana', 'yanyana → yan yana'],
  [/\belele\b/gi, 'el ele', 'elele → el ele'],
  [/\bgözgöze\b/gi, 'göz göze', 'gözgöze → göz göze'],
  [/\bbaşbaşa\b/gi, 'baş başa', 'başbaşa → baş başa'],
  [/\bpeşpeşe\b/gi, 'peş peşe', 'peşpeşe → peş peşe'],
  [/\bardarda\b/gi, 'art arda', 'ardarda → art arda'],
  [/\bartarda\b/gi, 'art arda', 'artarda → art arda'],
  [/\bsıradışı\b/gi, 'sıra dışı', 'sıradışı → sıra dışı'],
  [/\bolağan\s+üstü\b/gi, 'olağanüstü', 'olağan üstü → olağanüstü'],
  [/\bşöför(ü|e|ler|ün)?\b/gi, 'şoför$1', 'şöför → şoför'],
  [/\bşarz(ı|a|ım|ın)?\b/gi, 'şarj$1', 'şarz → şarj'],
  [/\bgerçekden\b/gi, 'gerçekten', 'gerçekden → gerçekten'],
  [/\bgit\s+gide\b/gi, 'gitgide', 'git gide → gitgide'],
];

/**
 * Applies a replacement function ONLY to plain text outside ASS `{...}` override blocks
 * and outside `\N` / `\n` / `\h` escape tokens.
 */
function transformOutsideTags(rawText: string, fn: (segment: string) => string): string {
  const parts = rawText.split(/(\{[^}]*\}|\\[Nnh])/g);
  return parts
    .map((part, idx) => (idx % 2 === 1 ? part : fn(part)))
    .join('');
}

function matchTurkishCase(original: string, replacement: string): string {
  if (!original || !replacement) return replacement;
  if (original === original.toLocaleUpperCase('tr-TR') && original.length > 1) {
    return replacement.toLocaleUpperCase('tr-TR');
  }
  const first = original[0];
  if (first === first.toLocaleUpperCase('tr-TR') && first !== first.toLocaleLowerCase('tr-TR')) {
    return replacement[0].toLocaleUpperCase('tr-TR') + replacement.slice(1);
  }
  return replacement;
}

function replaceWithCase(text: string, regex: RegExp, replTemplate: string): string {
  return text.replace(regex, (fullMatch, g1 = '') => {
    const built = replTemplate.replace('$1', g1 || '');
    return matchTurkishCase(fullMatch, built);
  });
}

export function analyzeLineForRedakte(line: SubtitleLine): RedakteIssue[] {
  if (line.isComment || isDrawingLine(line.text)) return [];

  const issues: RedakteIssue[] = [];

  // 1. Broken ASS tag braces
  const openBraces = (line.text.match(/\{/g) || []).length;
  const closeBraces = (line.text.match(/\}/g) || []).length;
  if (openBraces !== closeBraces) {
    issues.push({
      id: 'unclosed-brace',
      severity: 'error',
      category: 'bicim',
      message: 'Kapanmamış ASS { } süslü parantezi var',
    });
  }

  const plain = stripAssTags(line.text);
  const visualLines = plain.split(/\\[Nn]/);

  // 2. Indisputable Turkish spelling typos
  for (const [rx, repl, label] of TURKISH_TYPO_MAP) {
    rx.lastIndex = 0;
    const m = rx.exec(plain);
    if (m) {
      const found = m[0];
      const fixedWord = replaceWithCase(found, new RegExp(rx.source, 'i'), repl);
      issues.push({
        id: `typo-${label}`,
        severity: 'error',
        category: 'yazim',
        message: `Yazım hatası: "${found}" → "${fixedWord}"`,
        suggestion: fixedWord,
        fixText: (raw) => transformOutsideTags(raw, (seg) => replaceWithCase(seg, new RegExp(rx.source, 'gi'), repl)),
      });
    }
  }

  // 3. Double spaces inside text
  if (visualLines.some((vl) => / {2,}/.test(vl))) {
    issues.push({
      id: 'double-space',
      severity: 'warn',
      category: 'noktalama',
      message: 'Birden fazla bitişik boşluk var',
      fixText: (raw) => transformOutsideTags(raw, (seg) => seg.replace(/ {2,}/g, ' ')),
    });
  }

  // 4. Leading or trailing whitespace on visual lines
  if (visualLines.some((vl) => vl.length > 0 && (vl.startsWith(' ') || vl.endsWith(' ')))) {
    issues.push({
      id: 'trim-space',
      severity: 'warn',
      category: 'noktalama',
      message: 'Satır başında veya sonunda gereksiz boşluk var',
      fixText: (raw) =>
        raw
          .replace(/^ +| +$/g, '')
          .replace(/ +(\\[Nn])/g, '$1')
          .replace(/(\\[Nn]) +/g, '$1'),
    });
  }

  // 5. Space before punctuation (e.g. "merhaba , nasılsın ?")
  if (visualLines.some((vl) => /\S +[,.;!?]/.test(vl))) {
    issues.push({
      id: 'space-before-punct',
      severity: 'warn',
      category: 'noktalama',
      message: 'Noktalama işaretinden önce gereksiz boşluk var',
      fixText: (raw) => transformOutsideTags(raw, (seg) => seg.replace(/ +([,.;!?])/g, '$1')),
    });
  }

  // 6. Invalid mixed or repeated punctuation (e.g. "gidelim.,", ",.", "!,", "?,", ",,")
  const mixedPunctMatch = /(\.,|,\.|!,|\?,|,,|\.;|;\.|:\.|,:)/.exec(plain);
  if (mixedPunctMatch) {
    issues.push({
      id: 'mixed-punct',
      severity: 'error',
      category: 'noktalama',
      message: `Hatalı noktalama birleşimi: "${mixedPunctMatch[0]}"`,
      fixText: (raw) =>
        transformOutsideTags(raw, (seg) =>
          seg
            .replace(/\.,|,\./g, '.')
            .replace(/!,/g, '!')
            .replace(/\?,/g, '?')
            .replace(/,,+/g, ',')
            .replace(/\.;|;\./g, '.')
            .replace(/:\./g, ':')
            .replace(/,:/g, ',')
        ),
    });
  }

  // 7. Missing space after comma / semicolon / question / exclamation before a letter
  // Carefully avoids decimals (1,5), repeated punct (?!, !!), quotes (,"), and ellipses (...)
  const missingSpaceMatch = /([,;!?])([A-Za-zÇĞİÖŞÜçğıöşü])/.exec(plain);
  if (missingSpaceMatch) {
    issues.push({
      id: 'missing-space-after-punct',
      severity: 'warn',
      category: 'noktalama',
      message: `"${missingSpaceMatch[0]}" noktalama sonrası boşluk eksik`,
      fixText: (raw) =>
        transformOutsideTags(raw, (seg) => seg.replace(/([,;!?])([A-Za-zÇĞİÖŞÜçğıöşü])/g, '$1 $2')),
    });
  }

  // 8. Missing space after period between words (e.g. "Sayende.bir...")
  // Ignores single-letter abbreviations (Ç.N, T.C, M.Ö) and common domains (.com, .net, .org, .tr, .gg, .tv)
  const dotStuckRx = /([A-Za-zÇĞİÖŞÜçğıöşü]{2,})\.([A-Za-zÇĞİÖŞÜçğıöşü]{2,})/g;
  let dotMatch: RegExpExecArray | null;
  let foundDotStuck: string | null = null;
  while ((dotMatch = dotStuckRx.exec(plain)) !== null) {
    const right = dotMatch[2].toLowerCase();
    if (/^(com|net|org|edu|gov|io|gg|tv|tr|jp|me|co|uk|de|xyz|app|dev)$/.test(right)) continue;
    foundDotStuck = dotMatch[0];
    break;
  }
  if (foundDotStuck) {
    issues.push({
      id: 'missing-space-after-dot',
      severity: 'error',
      category: 'noktalama',
      message: `Noktadan sonra boşluk eksik: "${foundDotStuck}"`,
      fixText: (raw) =>
        transformOutsideTags(raw, (seg) =>
          seg.replace(/([A-Za-zÇĞİÖŞÜçğıöşü]{2,})\.([A-Za-zÇĞİÖŞÜçğıöşü]{2,})/g, (full, l, r) => {
            if (/^(com|net|org|edu|gov|io|gg|tv|tr|jp|me|co|uk|de|xyz|app|dev)$/i.test(r)) return full;
            return `${l}. ${r}`;
          })
        ),
    });
  }

  // 9. Abnormally long unspaced word (e.g. "birharemesahipolmanın")
  const words = plain.replace(/\\[Nnh]/g, ' ').split(/[\s.,!?;:()"'«»—–-]+/);
  const stuckWord = words.find(
    (w) => w.length >= 20 && /^[A-Za-zÇĞİÖŞÜçğıöşü]+$/.test(w)
  );
  if (stuckWord) {
    issues.push({
      id: `merged-word-${stuckWord}`,
      severity: 'warn',
      category: 'yazim',
      message: `Bitişik yazılmış olabilir: "${stuckWord}" (${stuckWord.length} harf)`,
    });
  }

  // 10. Invalid dot count: exactly 2 dots (`..`) or 4+ dots (`....`) instead of `...`
  if (/(^|[^.])(\.\.|\.{4,})(?!\.)/.test(plain)) {
    issues.push({
      id: 'bad-ellipsis',
      severity: 'warn',
      category: 'noktalama',
      message: 'Üç nokta hatası (.. veya .... yerine ... olmalı)',
      fixText: (raw) =>
        transformOutsideTags(raw, (seg) => seg.replace(/(^|[^.])(\.\.|\.{4,})(?!\.)/g, '$1...')),
    });
  }

  // 8. Timing & Readability checks (skip positioned typesetting signs & RichPanel)
  const isTypesetSign =
    /\\(pos|move)\(/.test(line.text) ||
    /^(sign|richpanel)/i.test(line.style) ||
    line.actor.startsWith('RichPanel');

  const durMs = line.endMs - line.startMs;
  const metrics = computeLineMetrics(line);

  if (durMs <= 0) {
    issues.push({
      id: 'zero-duration',
      severity: 'error',
      category: 'zaman',
      message: 'Satır süresi 0 sn veya geçersiz',
    });
  } else if (!isTypesetSign && durMs < 500 && metrics.charCount >= 4) {
    issues.push({
      id: 'too-short',
      severity: 'error',
      category: 'zaman',
      message: `Çok kısa süre (${(durMs / 1000).toFixed(2)} sn) — okunması zor`,
    });
  }

  if (!isTypesetSign && metrics.cps >= 26) {
    issues.push({
      id: 'high-cps',
      severity: metrics.cps >= 35 ? 'error' : 'warn',
      category: 'zaman',
      message: `Okuma hızı çok yüksek (${metrics.cps} CPS)`,
    });
  }

  if (!isTypesetSign && metrics.maxLineChars > 46) {
    issues.push({
      id: 'long-line',
      severity: 'warn',
      category: 'bicim',
      message: `Satır çok uzun (${metrics.maxLineChars} karakter) — \\N ile bölmeyi düşün`,
    });
  }

  if (!isTypesetSign && metrics.lineCount >= 3) {
    issues.push({
      id: 'too-many-lines',
      severity: 'warn',
      category: 'bicim',
      message: `${metrics.lineCount} satıra bölünmüş (genellikle en fazla 2 satır önerilir)`,
    });
  }

  return issues;
}
