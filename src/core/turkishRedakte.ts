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
  // Expanded TDK Yazım Kılavuzu & GTS rules
  [/\begzos(u|a|un|lar)?\b/gi, 'egzoz$1', 'egzos → egzoz'],
  [/\begsoz(u|a|un|lar)?\b/gi, 'egzoz$1', 'egsoz → egzoz'],
  [/\bstajer(i|e|in|ler|lik)?\b/gi, 'stajyer$1', 'stajer → stajyer'],
  [/\bklavuz(u|a|un|luk)?\b/gi, 'kılavuz$1', 'klavuz → kılavuz'],
  [/\btraş(ı|a|lı|sız)?\b/gi, 'tıraş$1', 'traş → tıraş'],
  [/\bkıravat(ı|a|ın|lar)?\b/gi, 'kravat$1', 'kıravat → kravat'],
  [/\blabaratuvar(ı|a|da|dan)?\b/gi, 'laboratuvar$1', 'labaratuvar → laboratuvar'],
  [/\blaboratuar(ı|a|da|dan)?\b/gi, 'laboratuvar$1', 'laboratuar → laboratuvar'],
  [/\bmeyva(yı|ya|lar|ları)?\b/gi, 'meyve$1', 'meyva → meyve'],
  [/\bpoaça(yı|ya|lar)?\b/gi, 'poğaça$1', 'poaça → poğaça'],
  [/\bsandiviç(i|e|ler)?\b/gi, 'sandviç$1', 'sandiviç → sandviç'],
  [/\bentellektüel(i|ler|lik)?\b/gi, 'entelektüel$1', 'entellektüel → entelektüel'],
  [/\binsiyatif(i|in|le)?\b/gi, 'inisiyatif$1', 'insiyatif → inisiyatif'],
  [/\bkolleksiyon(u|a|lar)?\b/gi, 'koleksiyon$1', 'kolleksiyon → koleksiyon'],
  [/\bkomidin(i|e|de|in)?\b/gi, 'komodin$1', 'komidin → komodin'],
  [/\bkurdela(yı|ya|lar)?\b/gi, 'kurdele$1', 'kurdela → kurdele'],
  [/\bmütevazi\b/gi, 'mütevazı', 'mütevazi → mütevazı'],
  [/\bpardesü(yü|sü|ler)?\b/gi, 'pardösü$1', 'pardesü → pardösü'],
  [/\bpiskopat(ı|lar|lık)?\b/gi, 'psikopat$1', 'piskopat → psikopat'],
  [/\bpiskoloji(si|k|m)?\b/gi, 'psikoloji$1', 'piskoloji → psikoloji'],
  [/\bproğram(ı|a|lar|da)?\b/gi, 'program$1', 'proğram → program'],
  [/\btenefüs(ü|e|te|ten)?\b/gi, 'teneffüs$1', 'tenefüs → teneffüs'],
  [/\bvejeteryan(lar|lık)?\b/gi, 'vejetaryen$1', 'vejeteryan → vejetaryen'],
  [/\bzatüre\b/gi, 'zatürre', 'zatüre → zatürre'],
  [/\bünvan(ı|a|ın|lar)?\b/gi, 'unvan$1', 'ünvan → unvan'],
  [/\barzet(ti|tim|tin|mek|meye|miyor)?\b/gi, 'arz et$1', 'arzetmek → arz etmek'],
  [/\bsözet(ti|tim|tin|mek|meye|miyor)?\b/gi, 'söz et$1', 'sözetmek → söz etmek'],
  [/\bkabulet(ti|tim|tin|mek|meye|miyor)?\b/gi, 'kabul et$1', 'kabuletmek → kabul etmek'],
  [/\bredet(ti|tim|tin|mek|meye|miyor)?\b/gi, 'reddet$1', 'redetmek → reddetmek'],
  [/\bafet(ti|tim|tin|mek|meye|miyor)?\b/gi, 'affet$1', 'afetmek → affetmek'],
  [/\bhiset(ti|tim|tin|mek|meye|miyor)?\b/gi, 'hisset$1', 'hisetmek → hissetmek'],
  [/\bzanet(ti|tim|tin|mek|meye|miyor)?\b/gi, 'zannet$1', 'zanetmek → zannetmek'],
  [/\bhalet(ti|tim|tin|mek|meye|miyor)?\b/gi, 'hallet$1', 'haletmek → halletmek'],
  [/\bbilinç\s+altı(nı|na|nda|ndan)?\b/gi, 'bilinçaltı$1', 'bilinç altı → bilinçaltı'],
  [/\bakşam\s+üstü\b/gi, 'akşamüstü', 'akşam üstü → akşamüstü'],
  [/\bayak\s+üstü\b/gi, 'ayaküstü', 'ayak üstü → ayaküstü'],
  [/\byüz\s+üstü\b/gi, 'yüzüstü', 'yüz üstü → yüzüstü'],
  [/\bbirden\s+bire\b/gi, 'birdenbire', 'birden bire → birdenbire'],
  [/\brast\s+gele\b/gi, 'rastgele', 'rast gele → rastgele'],
  [/\böteyandan\b/gi, 'öte yandan', 'öteyandan → öte yandan'],
  [/\bgündengüne\b/gi, 'günden güne', 'gündengüne → günden güne'],
  [/\bhergün\b/gi, 'her gün', 'hergün → her gün'],
  [/\bdemekki\b/gi, 'demek ki', 'demekki → demek ki'],
  [/\biyiki\b/gi, 'iyi ki', 'iyiki → iyi ki'],
  [/\byeterki\b/gi, 'yeter ki', 'yeterki → yeter ki'],
  [/\bbelliki\b/gi, 'belli ki', 'belliki → belli ki'],
  [/\bneyseki\b/gi, 'neyse ki', 'neyseki → neyse ki'],
  [/\böyleki\b/gi, 'öyle ki', 'öyleki → öyle ki'],
  [/\bhalbu\s+ki\b/gi, 'halbuki', 'halbu ki → halbuki'],
  [/\bmadem\s+ki\b/gi, 'mademki', 'madem ki → mademki'],
  [/\bsan\s+ki\b/gi, 'sanki', 'san ki → sanki'],
  [/\bdeğilmi\b/gi, 'değil mi', 'değilmi → değil mi'],
  [/\bolurmu\b/gi, 'olur mu', 'olurmu → olur mu'],
  [/\bvarmı\b/gi, 'var mı', 'varmı → var mı'],
  [/\byokmu\b/gi, 'yok mu', 'yokmu → yok mu'],
  [/\böylemi\b/gi, 'öyle mi', 'öylemi → öyle mi'],
  [/\bgerçektenmi\b/gi, 'gerçekten mi', 'gerçektenmi → gerçekten mi'],
  [/\bciddimisin(iz)?\b/gi, 'ciddi misin$1', 'ciddimisin → ciddi misin'],
  [/\biyimisin(iz)?\b/gi, 'iyi misin$1', 'iyimisin → iyi misin'],
  [/\bhazırmısın(ız)?\b/gi, 'hazır mısın$1', 'hazırmısın → hazır mısın'],
  [/\bbiliyormusun(uz)?\b/gi, 'biliyor musun$1', 'biliyormusun → biliyor musun'],
  [/\bgeliyormusun(uz)?\b/gi, 'geliyor musun$1', 'geliyormusun → geliyor musun'],
  [/\byapıyormusun(uz)?\b/gi, 'yapıyor musun$1', 'yapıyormusun → yapıyor musun'],
  [/\bgördünmü\b/gi, 'gördün mü', 'gördünmü → gördün mü'],
  [/\bduydunmu\b/gi, 'duydun mu', 'duydunmu → duydun mu'],
  [/\boldumu\b/gi, 'oldu mu', 'oldumu → oldu mu'],
  [/\bbittimi\b/gi, 'bitti mi', 'bittimi → bitti mi'],
  [/\bgittimi\b/gi, 'gitti mi', 'gittimi → gitti mi'],
  [/\bgeldimi\b/gi, 'geldi mi', 'geldimi → geldi mi'],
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

/**
 * Replaces an exact word token outside ASS `{...}` tags and `\N`/`\n`/`\h` tokens,
 * preserving Turkish capitalization.
 */
export function replaceWordOutsideTags(rawText: string, word: string, replacement: string): string {
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const rx = new RegExp(`(?<![A-Za-zÇĞİÖŞÜçğıöşü'’])${escaped}(?![A-Za-zÇĞİÖŞÜçğıöşü'’])`, 'g');
  return transformOutsideTags(rawText, (seg) =>
    seg.replace(rx, (m) => matchTurkishCase(m, replacement))
  );
}

/**
 * Detects whether RichPanel credit lines have mismatched start/end timestamps
 * (e.g., Encode disappearing before Çevirmen/Redaktör).
 */
export function hasRichPanelTimingMismatch(events: SubtitleLine[]): boolean {
  const panelLines = events.filter(
    (e) => !e.isComment && (/^richpanel/i.test(e.actor) || e.style.toLowerCase() === 'richpanel')
  );
  if (panelLines.length < 2) return false;
  const firstStart = panelLines[0].startMs;
  const firstEnd = panelLines[0].endMs;
  return panelLines.some((p) => p.startMs !== firstStart || p.endMs !== firstEnd);
}
