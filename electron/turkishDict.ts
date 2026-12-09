import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export interface SpellCheckHit {
  word: string;
  suggestions: string[];
}

export interface TdkLookupResult {
  word: string;
  inOfflineTdk: boolean;
  suggestions: string[];
  onlineAvailable: boolean;
  meanings: Array<{ order: string; meaning: string; example?: string }>;
}

export interface TurengEntry {
  category: string;
  term: string;
  pos: string;
  translation: string;
}

export interface TurengLookupResult {
  query: string;
  summary?: string;
  entries: TurengEntry[];
  suggestions: string[];
  error?: string;
}

interface NSpellInstance {
  correct(word: string): boolean;
  suggest(word: string): string[];
  add(word: string): void;
}

const ANIME_AND_INTERJECTION_WHITELIST = new Set([
  // Anime / Japanese honorifics & common fansub terms
  'senpai', 'sensei', 'chan', 'kun', 'san', 'sama', 'dono', 'tan',
  'onii', 'onee', 'nii', 'nee', 'oniisan', 'oniichan', 'oneesan', 'oneechan',
  'kawaii', 'sugoi', 'baka', 'nani', 'hai', 'yosh', 'yoshi', 'ara', 'hora',
  'anime', 'manga', 'ova', 'ona', 'ost', 'chibi', 'tsundere', 'yandere', 'kuudere',
  'isekai', 'shonen', 'shounen', 'shojo', 'shoujo', 'seinen', 'mecha', 'ecchi', 'harem',
  'otaku', 'cosplay', 'waifu', 'husbando', 'senchou', 'taichou', 'kaichou', 'buchou',
  'kami', 'shogun', 'samuray', 'ninja', 'shinobi', 'katana', 'dojo', 'ramen', 'sushi',
  'suşi', 'onigiri', 'bento', 'matcha', 'mochi', 'takoyaki', 'tempura', 'udon', 'soba',
  'yakitori', 'kimono', 'yukata', 'futon', 'tatami', 'kotatsu', 'shrine', 'torii',
  'mana', 'aura', 'buff', 'debuff', 'nerf', 'boss', 'raid', 'guild', 'lonca', 'exp', 'lvl', 'level',
  // App / community / fansub
  'discord', 'richsub', 'animerich', 'encode', 'encoder', 'redakte', 'redaktör', 'fansub',
  'typeset', 'typesetter', 'timing', 'karaoke', 'bluray', 'webdl', 'please', 'okay', 'ok',
  // Turkish spoken interjections / laughs / fillers
  'hmm', 'hımm', 'hım', 'hmmm', 'ahh', 'ah', 'ohh', 'oh', 'ehh', 'eh', 'uhh', 'uh', 'ıhh',
  'şşş', 'şş', 'pff', 'pfff', 'hah', 'haha', 'hahaha', 'hahahaha', 'hehe', 'hehehe', 'hihi',
  'hihihi', 'hoho', 'uff', 'uf', 'off', 'of', 'oof', 'tüh', 'vay', 'eyvah', 'ay', 'oy', 'hey',
  'yo', 'ya', 'yaa', 'yaaa', 'lan', 'la', 'haa', 'ha', 'hee', 'he', 'hı', 'hıh', 'ııı', 'eee',
  'ee', 'mmm', 'mm', 'aaa', 'aa', 'ooo', 'oo', 'uuu', 'uu', 'ööö', 'üüü', 'vuhuu', 'woah',
  'wow', 'yay', 'yep', 'nope', 'brr', 'tsk', 'cıks', 'höh', 'pöh', 'yuh', 'oha', 'çüş',
  'valla', 'vallahi', 'billahi', 'aynen', 'neyse', 'boşver', 'salla',
]);

// Priority TDK suggestions where edit distance alone may rank a rare word above the true TDK form
const TDK_PRIORITY_SUGGESTIONS: Record<string, string[]> = {
  herkez: ['herkes'],
  herkeze: ['herkese'],
  herkezi: ['herkesi'],
  herkezin: ['herkesin'],
  herkezle: ['herkesle'],
  yalnış: ['yanlış'],
  yalnışı: ['yanlışı'],
  yalnışlık: ['yanlışlık'],
  yalnışlıkla: ['yanlışlıkla'],
  yanlız: ['yalnız'],
  yanlızlık: ['yalnızlık'],
  yanlızca: ['yalnızca'],
  deyil: ['değil'],
  deyilim: ['değilim'],
  deyilsin: ['değilsin'],
  deyiliz: ['değiliz'],
  deyildi: ['değildi'],
  şarz: ['şarj'],
  şarzı: ['şarjı'],
  şarzım: ['şarjım'],
  şöför: ['şoför'],
  şöförü: ['şoförü'],
  klavuz: ['kılavuz'],
  klavuzu: ['kılavuzu'],
  traş: ['tıraş'],
  stajer: ['stajyer'],
  egzos: ['egzoz'],
  egsoz: ['egzoz'],
  piskopat: ['psikopat'],
  piskoloji: ['psikoloji'],
  piskolojik: ['psikolojik'],
  tenefüs: ['teneffüs'],
  meyva: ['meyve'],
  entellektüel: ['entelektüel'],
  orjinal: ['orijinal'],
  süpriz: ['sürpriz'],
  malesef: ['maalesef'],
  çünki: ['çünkü'],
  mükemel: ['mükemmel'],
  teşekür: ['teşekkür'],
  teşekürler: ['teşekkürler'],
  teşşekür: ['teşekkür'],
  teşşekürler: ['teşekkürler'],
  afedersin: ['affedersin'],
  afedersiniz: ['affedersiniz'],
  gerçekden: ['gerçekten'],
  ünvan: ['unvan'],
  kravat: ['kravat'],
  kıravat: ['kravat'],
  labaratuvar: ['laboratuvar'],
  labaratuar: ['laboratuvar'],
  laboratuar: ['laboratuvar'],
  poaça: ['poğaça'],
  sandiviç: ['sandviç'],
  sandöviç: ['sandviç'],
  insiyatif: ['inisiyatif'],
  kollaksiyon: ['koleksiyon'],
  kolleksiyon: ['koleksiyon'],
  komidin: ['komodin'],
  kurdela: ['kurdele'],
  mütevazi: ['mütevazı'],
  pardesü: ['pardösü'],
  proğram: ['program'],
  vejeteryan: ['vejetaryen'],
  zature: ['zatürre'],
  zatüre: ['zatürre'],
  gelicem: ['geleceğim'],
  gidicem: ['gideceğim'],
  yapıcam: ['yapacağım'],
  edicem: ['edeceğim'],
  alcam: ['alacağım'],
  vercem: ['vereceğim'],
  bakıcam: ['bakacağım'],
  olucak: ['olacak'],
  olcak: ['olacak'],
  yapcam: ['yapacağım'],
  gitcem: ['gideceğim'],
  gelcem: ['geleceğim'],
  napıyorsun: ['ne yapıyorsun'],
  napıyon: ['ne yapıyorsun'],
  napcam: ['ne yapacağım'],
  napıcaz: ['ne yapacağız'],
  noldu: ['ne oldu'],
  noluyor: ['ne oluyor'],
  noluyo: ['ne oluyor'],
  naber: ['ne haber'],
};

const VALID_APOSTROPHE_SUFFIX =
  /^(a|e|ı|i|u|ü|da|de|ta|te|dan|den|tan|ten|ın|in|un|ün|nın|nin|nun|nün|ya|ye|yı|yi|yu|yü|la|le|yla|yle|ca|ce|ça|çe|ki|daki|deki|taki|teki|dır|dir|dur|dür|tır|tir|tur|tür|mış|miş|muş|müş|sız|siz|suz|süz|lı|li|lu|lü|lar|ler|ları|leri|lara|lere|lardan|lerden|larda|lerde|m|n|sın|sin|sun|sün|ız|iz|uz|üz|yım|yim|yum|yüm|yız|yiz|yuz|yüz|dım|dim|dum|düm|tı|ti|tu|tü|dı|di|du|dü|ken|sa|se|ysa|yse)$/i;

const JAPANESE_HYPHEN_SUFFIX = /^(san|kun|chan|sama|sensei|senpai|dono|tan|cchi|pyon|chin)$/i;

function trLower(s: string): string {
  return s.toLocaleLowerCase('tr-TR');
}

function trUpper(s: string): string {
  return s.toLocaleUpperCase('tr-TR');
}

function trCapitalize(s: string): string {
  if (!s) return s;
  return trUpper(s[0]) + trLower(s.slice(1));
}

function isCapitalizedWord(w: string): boolean {
  if (!w) return false;
  const first = w[0];
  return first === trUpper(first) && first !== trLower(first);
}

function matchTurkishCase(original: string, replacement: string): string {
  if (!original || !replacement) return replacement;
  if (original.length > 1 && original === trUpper(original)) {
    return trUpper(replacement);
  }
  if (isCapitalizedWord(original)) {
    return trUpper(replacement[0]) + replacement.slice(1);
  }
  return replacement;
}

function stripAssTagsForDict(text: string): string {
  return text.replace(/\{[^}]*\}/g, '').replace(/\\h/g, ' ');
}

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_m, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripHtmlTags(str: string): string {
  return decodeHtmlEntities(str.replace(/<[^>]+>/g, ' '));
}

async function electronFetch(url: string, init?: RequestInit): Promise<Response> {
  try {
    // Prefer Electron's Chromium network stack (net.fetch) inside Electron main process
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const electron = require('electron') as { net?: { fetch?: typeof fetch } };
    if (electron?.net?.fetch) {
      return await electron.net.fetch(url, init);
    }
  } catch {
    // Outside Electron (e.g. Node unit tests), fall back to global fetch
  }
  return fetch(url, init);
}

export class TurkishDictionaryService {
  private spell: NSpellInstance | null = null;
  private initPromise: Promise<boolean> | null = null;
  private userWords = new Set<string>();
  private userDictPath: string;
  private appRoot: string;
  private dictWordCount = 0;
  private turengCache = new Map<string, TurengLookupResult>();

  constructor(appRoot: string, userDataDir: string) {
    this.appRoot = appRoot;
    this.userDictPath = path.join(userDataDir, 'richsub-user-dict.json');
    this.loadUserWords();
  }

  private loadUserWords(): void {
    try {
      if (existsSync(this.userDictPath)) {
        const parsed = JSON.parse(readFileSync(this.userDictPath, 'utf8'));
        if (Array.isArray(parsed)) {
          for (const w of parsed) {
            if (typeof w === 'string' && w.trim()) {
              this.userWords.add(trLower(w.trim()));
            }
          }
        }
      }
    } catch {
      // ignore corrupted user dict
    }
  }

  private saveUserWords(): void {
    try {
      mkdirSync(path.dirname(this.userDictPath), { recursive: true });
      writeFileSync(this.userDictPath, JSON.stringify(Array.from(this.userWords).sort(), null, 2), 'utf8');
    } catch {
      // ignore write error
    }
  }

  private resolveDictDir(): string | null {
    const candidates = [
      path.join(process.resourcesPath || '', 'dict', 'tr'),
      path.resolve(this.appRoot, 'node_modules', 'dictionary-tr'),
      path.resolve(__dirname, '..', 'node_modules', 'dictionary-tr'),
    ];
    for (const dir of candidates) {
      if (dir && existsSync(path.join(dir, 'index.aff')) && existsSync(path.join(dir, 'index.dic'))) {
        return dir;
      }
    }
    return null;
  }

  async ensureLoaded(): Promise<boolean> {
    if (this.spell) return true;
    if (this.initPromise) return this.initPromise;

    this.initPromise = new Promise<boolean>((resolve) => {
      try {
        const dictDir = this.resolveDictDir();
        if (!dictDir) {
          resolve(false);
          return;
        }
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        const nspell = require('nspell');
        const aff = readFileSync(path.join(dictDir, 'index.aff'));
        const dic = readFileSync(path.join(dictDir, 'index.dic'));
        const firstNewline = dic.indexOf(10);
        if (firstNewline > 0) {
          const parsedCount = Number(dic.subarray(0, firstNewline).toString('utf8').trim());
          if (Number.isFinite(parsedCount) && parsedCount > 0) {
            this.dictWordCount = parsedCount;
          }
        }
        this.spell = nspell(aff, dic) as NSpellInstance;
        resolve(true);
      } catch (err) {
        console.error('[TurkishDict] Failed to load TDK/Hunspell dictionary:', err);
        resolve(false);
      }
    });

    return this.initPromise;
  }

  getStatus(): { loaded: boolean; wordCount: number; userWordCount: number } {
    return {
      loaded: Boolean(this.spell),
      wordCount: this.dictWordCount || 371056,
      userWordCount: this.userWords.size,
    };
  }

  addUserWord(word: string): { ok: boolean; userWordCount: number } {
    const clean = trLower(word.trim().replace(/^[^A-Za-zÇĞİÖŞÜçğıöşü]+|[^A-Za-zÇĞİÖŞÜçğıöşü]+$/g, ''));
    if (!clean) return { ok: false, userWordCount: this.userWords.size };
    this.userWords.add(clean);
    this.saveUserWords();
    return { ok: true, userWordCount: this.userWords.size };
  }

  private checkBaseWord(word: string): boolean {
    if (!this.spell) return true;
    const low = trLower(word);
    if (this.userWords.has(low) || ANIME_AND_INTERJECTION_WHITELIST.has(low)) return true;
    if (TDK_PRIORITY_SUGGESTIONS[low]) return false;

    if (this.spell.correct(word)) return true;
    if (this.spell.correct(low)) return true;
    if (this.spell.correct(trCapitalize(word))) return true;

    // Expressive stretched anime speech (e.g. "haaaayır" -> "hayır", "lütfeeen" -> "lütfen")
    if (/(.)\1{2,}/u.test(low)) {
      const collapsed1 = low.replace(/(.)\1{2,}/gu, '$1');
      const collapsed2 = low.replace(/(.)\1{2,}/gu, '$1$1');
      if (
        ANIME_AND_INTERJECTION_WHITELIST.has(collapsed1) ||
        this.spell.correct(collapsed1) ||
        this.spell.correct(collapsed2)
      ) {
        return true;
      }
    }

    return false;
  }

  isWordValid(word: string): boolean {
    if (!this.spell) return true;

    // Apostrophe words (e.g. "İstanbul'da", "Naruto'nun", "Discord'a")
    if (/['’]/.test(word)) {
      const parts = word.split(/['’]/);
      if (parts.length === 2 && parts[0] && parts[1]) {
        const [root, suffix] = parts;
        const lowRoot = trLower(root);
        // Proper noun with apostrophe (e.g. Naruto'nun, Chiikawa'ya, Discord'a)
        if (isCapitalizedWord(root)) {
          return VALID_APOSTROPHE_SUFFIX.test(trLower(suffix)) || this.checkBaseWord(root);
        }
        if (this.userWords.has(lowRoot) || ANIME_AND_INTERJECTION_WHITELIST.has(lowRoot)) {
          return true;
        }
        return this.checkBaseWord(root) && VALID_APOSTROPHE_SUFFIX.test(trLower(suffix));
      }
    }

    // Hyphenated words (e.g. "Naruto-kun", "onii-chan", "yüz-yüze")
    if (word.includes('-')) {
      const segs = word.split('-').filter(Boolean);
      if (segs.length >= 2) {
        if (JAPANESE_HYPHEN_SUFFIX.test(trLower(segs[segs.length - 1]))) {
          return true;
        }
        return segs.every((seg) => seg.length <= 2 || isCapitalizedWord(seg) || this.checkBaseWord(seg));
      }
    }

    return this.checkBaseWord(word);
  }

  getSuggestions(word: string, maxCount = 4): string[] {
    if (!this.spell) return [];
    const low = trLower(word);
    const out: string[] = [];
    const seen = new Set<string>();

    const pushCandidate = (cand: string) => {
      const clean = cand.trim();
      if (!clean) return;
      const key = trLower(clean);
      if (key === low || seen.has(key)) return;
      // Avoid noisy ALL-CAPS acronym suggestions for normal lowercase words
      if (clean.length > 1 && clean === trUpper(clean) && word !== trUpper(word)) return;
      seen.add(key);
      out.push(matchTurkishCase(word, clean));
    };

    const priority = TDK_PRIORITY_SUGGESTIONS[low];
    if (priority) {
      for (const p of priority) pushCandidate(p);
    }

    const rawSugs = this.spell.suggest(low);
    for (const s of rawSugs) {
      if (out.length >= maxCount) break;
      pushCandidate(s);
    }

    return out.slice(0, maxCount);
  }

  async checkLine(rawText: string): Promise<SpellCheckHit[]> {
    const ok = await this.ensureLoaded();
    if (!ok || !this.spell) return [];

    // Ignore drawing commands
    if (/\\p[1-9]\d*/.test(rawText)) return [];

    const plain = stripAssTagsForDict(rawText);
    const hits: SpellCheckHit[] = [];
    const seenInLine = new Set<string>();

    // Split by ASS line breaks first so we know sentence starts cleanly
    const visualLines = plain.split(/\\[Nn]/);
    const tokenRx = /[A-Za-zÇĞİÖŞÜçğıöşü]+(?:['’-][A-Za-zÇĞİÖŞÜçğıöşü]+)*/g;

    for (const vline of visualLines) {
      tokenRx.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = tokenRx.exec(vline)) !== null) {
        const token = match[0];
        const low = trLower(token);

        // Skip very short tokens (1-2 chars) unless in explicit priority typo table
        if (token.length <= 2 && !TDK_PRIORITY_SUGGESTIONS[low]) continue;
        // Skip ALL-CAPS short acronyms (e.g. FPS, MKV, TDK, OP, ED)
        if (token.length <= 5 && token === trUpper(token) && !TDK_PRIORITY_SUGGESTIONS[low]) continue;
        // Skip Roman numerals
        if (/^[IVXLCDM]+$/.test(token) && token.length <= 5) continue;
        // Skip deduplicated tokens within same line
        if (seenInLine.has(low)) continue;

        // Check whether this token is at sentence start vs mid-sentence
        const before = vline.slice(0, match.index).trimEnd();
        const atSentenceStart =
          before.length === 0 || /[.!?…—–:„"«(\[-]$/.test(before);

        // Capitalized word mid-sentence is almost always a proper noun / anime character name
        // (unless it's in our TDK priority typo table!)
        if (!atSentenceStart && isCapitalizedWord(token) && !TDK_PRIORITY_SUGGESTIONS[low]) {
          continue;
        }

        // Skip mixed-case CamelCase identifiers / nicknames (e.g. RichSub, KaranlıkPaşa, AnimeRich)
        if (/[a-zçğıöşü][A-ZÇĞİÖŞÜ]/.test(token)) {
          continue;
        }

        if (!this.isWordValid(token)) {
          seenInLine.add(low);
          hits.push({
            word: token,
            suggestions: this.getSuggestions(token, 4),
          });
        }
      }
    }

    return hits;
  }

  async checkBatch(items: Array<{ id: string; text: string }>): Promise<Record<string, SpellCheckHit[]>> {
    const ok = await this.ensureLoaded();
    if (!ok || !this.spell) return {};
    const result: Record<string, SpellCheckHit[]> = {};
    for (const item of items) {
      const hits = await this.checkLine(item.text);
      if (hits.length > 0) {
        result[item.id] = hits;
      }
    }
    return result;
  }

  async lookupTdk(word: string): Promise<TdkLookupResult> {
    await this.ensureLoaded();
    const clean = word.trim();
    const low = trLower(clean);
    const inOfflineTdk = clean ? this.isWordValid(clean) : false;
    const suggestions = clean && !inOfflineTdk ? this.getSuggestions(clean, 5) : [];

    const meanings: Array<{ order: string; meaning: string; example?: string }> = [];
    let onlineAvailable = false;

    if (clean) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3500);
      try {
        const res = await electronFetch(`https://sozluk.gov.tr/gts?ara=${encodeURIComponent(low)}`, {
          headers: {
            Accept: 'application/json',
          },
          signal: controller.signal,
        });
        if (res.ok) {
          const data = (await res.json()) as unknown;
          onlineAvailable = true;
          if (Array.isArray(data) && data.length > 0) {
            const first = data[0] as {
              anlamlarListe?: Array<{
                anlam_sira?: string;
                anlam?: string;
                orneklerListe?: Array<{ ornek?: string }>;
              }>;
            };
            if (Array.isArray(first.anlamlarListe)) {
              for (const entry of first.anlamlarListe.slice(0, 4)) {
                if (entry.anlam) {
                  meanings.push({
                    order: entry.anlam_sira || String(meanings.length + 1),
                    meaning: entry.anlam,
                    example: entry.orneklerListe?.[0]?.ornek,
                  });
                }
              }
            }
          }
        }
      } catch {
        // Offline or TDK server unreachable — gracefully fall back to bundled offline TDK
      } finally {
        clearTimeout(timer);
      }
    }

    return {
      word: clean,
      inOfflineTdk: inOfflineTdk || meanings.length > 0,
      suggestions,
      onlineAvailable,
      meanings,
    };
  }

  async lookupTureng(rawQuery: string): Promise<TurengLookupResult> {
    const query = rawQuery.trim();
    if (!query) {
      return { query: '', entries: [], suggestions: [] };
    }

    const cacheKey = query.toLowerCase();
    const cached = this.turengCache.get(cacheKey);
    if (cached) return cached;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);

    try {
      const url = `https://tureng.com/tr/turkce-ingilizce/${encodeURIComponent(query)}`;
      const res = await electronFetch(url, {
        headers: {
          Accept: 'text/html,application/xhtml+xml',
          'Accept-Language': 'tr-TR,tr;q=0.9,en-US;q=0.8,en;q=0.7',
        },
        signal: controller.signal,
      });

      if (!res.ok) {
        return {
          query,
          entries: [],
          suggestions: [],
          error: `Tureng yanıt vermedi (HTTP ${res.status}).`,
        };
      }

      const html = await res.text();

      // Optional JSON-LD DefinedTerm summary
      let summary: string | undefined;
      const ldMatch = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/i.exec(html);
      if (ldMatch) {
        try {
          const ld = JSON.parse(ldMatch[1]);
          if (typeof ld?.description === 'string' && ld.description.trim()) {
            summary = decodeHtmlEntities(ld.description.trim());
          }
        } catch {
          // ignore malformed ld+json
        }
      }

      // Parse translation rows from Tureng result tables
      const entries: TurengEntry[] = [];
      const seen = new Set<string>();
      const rowRx =
        /<tr[^>]*class="[^"]*tureng-manual-stripe-(?:even|odd)[^"]*"[^>]*>([\s\S]*?)<\/tr>/gi;
      let rowMatch: RegExpExecArray | null;

      while ((rowMatch = rowRx.exec(html)) !== null) {
        const rowHtml = rowMatch[1];
        if (!rowHtml.includes('class="en tm"') && !rowHtml.includes('class="tr tm"')) continue;

        const catMatch = /<td class="hidden-xs">([\s\S]*?)<\/td>/i.exec(rowHtml);
        const tmMatch = /<td class="(?:en|tr) tm"[^>]*>([\s\S]*?)<\/td>/i.exec(rowHtml);
        const tsMatch = /<td class="(?:en|tr) ts"[^>]*>([\s\S]*?)<\/td>/i.exec(rowHtml);
        if (!tmMatch || !tsMatch) continue;

        const category = catMatch ? stripHtmlTags(catMatch[1]) : 'Genel';
        const posMatch = /<i>([\s\S]*?)<\/i>/i.exec(tmMatch[1]);
        const pos = posMatch ? stripHtmlTags(posMatch[1]) : '';
        const termRaw = tmMatch[1].replace(/<i>[\s\S]*?<\/i>/gi, '');
        const term = stripHtmlTags(termRaw);
        const translation = stripHtmlTags(tsMatch[1].replace(/<i>[\s\S]*?<\/i>/gi, ''));

        if (!term || !translation) continue;
        const dedupeKey = `${category.toLowerCase()}|${term.toLowerCase()}|${translation.toLowerCase()}`;
        if (seen.has(dedupeKey)) continue;
        seen.add(dedupeKey);

        entries.push({ category, term, pos, translation });
        if (entries.length >= 30) break;
      }

      // Parse "Did you mean" suggestions if no direct entries found
      const suggestions: string[] = [];
      if (entries.length === 0) {
        const sugSection = /<ul class="suggestion-list">([\s\S]*?)<\/ul>/i.exec(html);
        if (sugSection) {
          const linkRx = /<a[^>]*>([\s\S]*?)<\/a>/gi;
          let lm: RegExpExecArray | null;
          while ((lm = linkRx.exec(sugSection[1])) !== null) {
            const s = stripHtmlTags(lm[1]);
            if (s && !suggestions.includes(s)) suggestions.push(s);
            if (suggestions.length >= 10) break;
          }
        }
      }

      const result: TurengLookupResult = { query, summary, entries, suggestions };
      if (entries.length > 0 || suggestions.length > 0) {
        if (this.turengCache.size > 200) {
          const firstKey = this.turengCache.keys().next().value;
          if (firstKey) this.turengCache.delete(firstKey);
        }
        this.turengCache.set(cacheKey, result);
      }
      return result;
    } catch (err) {
      const msg = (err as Error).name === 'AbortError' ? 'Tureng zaman aşımına uğradı.' : 'Tureng bağlantısı kurulamadı.';
      return { query, entries: [], suggestions: [], error: msg };
    } finally {
      clearTimeout(timer);
    }
  }
}
