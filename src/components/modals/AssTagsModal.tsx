import React, { useMemo, useState } from 'react';
import { Check, Code2, Copy, Plus, Search, X } from 'lucide-react';
import { upsertLeadingTag } from '../../core/assTagEditor';
import { useSubtitleStore } from '../../store/useSubtitleStore';

interface AssTagsModalProps {
  onClose: () => void;
}

type TagCategory = 'all' | 'pos' | 'text' | 'color' | 'effect' | 'anim' | 'special';

interface AssTagEntry {
  id: string;
  code: string;
  insertTag: string;
  title: string;
  description: string;
  example?: string;
  category: Exclude<TagCategory, 'all'>;
  mode?: 'leading-merge' | 'an' | 'prepend-raw' | 'append-raw';
  anValue?: string;
}

const CATEGORIES: Array<{ id: TagCategory; label: string }> = [
  { id: 'all', label: 'Tümü' },
  { id: 'pos', label: 'Konum & Hiza' },
  { id: 'text', label: 'Metin & Biçim' },
  { id: 'color', label: 'Renk & Saydamlık' },
  { id: 'effect', label: 'Kenar & Blur' },
  { id: 'anim', label: 'Animasyon & Açı' },
  { id: 'special', label: 'Karaoke & Özel' },
];

const ASS_TAGS: AssTagEntry[] = [
  // Konum & Hiza
  {
    id: 'an8',
    code: '{\\an8}',
    insertTag: '\\an8',
    title: 'Üst Orta Hizalama',
    description: 'Altyazıyı ekranın üst ortasına yerleştirir (çakışan konuşmalar ve üst notlar için).',
    example: '{\\an8}Üst diyalog',
    category: 'pos',
    mode: 'an',
    anValue: '8',
  },
  {
    id: 'an5',
    code: '{\\an5}',
    insertTag: '\\an5',
    title: 'Tam Ekran Ortası',
    description: 'Yazıyı ekranın tam merkezine hizalar (bölüm başlıkları, ortalanmış tabelalar).',
    example: '{\\an5}Bölüm 1: Başlangıç',
    category: 'pos',
    mode: 'an',
    anValue: '5',
  },
  {
    id: 'an2',
    code: '{\\an2}',
    insertTag: '\\an2',
    title: 'Alt Orta (Varsayılan)',
    description: 'Standart alt-orta altyazı hizalaması. Numpad düzeni: 1-3 alt, 4-6 orta, 7-9 üst.',
    example: '{\\an2}Normal diyalog',
    category: 'pos',
    mode: 'an',
    anValue: '2',
  },
  {
    id: 'pos',
    code: '{\\pos(x,y)}',
    insertTag: '\\pos(960,540)',
    title: 'Sabit Konum (Koordinat)',
    description: 'Yazıyı tam (x, y) piksel koordinatına sabitler. Video üstünde Konum (\\pos) aracıyla sürükleyerek de ayarlayabilirsin.',
    example: '{\\pos(960,200)}Tabela yazısı',
    category: 'pos',
  },
  {
    id: 'move',
    code: '{\\move(x1,y1,x2,y2,t1,t2)}',
    insertTag: '\\move(100,100,200,100,0,500)',
    title: 'Hareketli Konum',
    description: 'Yazıyı (x1,y1) noktasından (x2,y2) noktasına t1–t2 milisaniye arasında kaydırır.',
    example: '{\\move(50,80,80,80,0,350)}Kayan başlık',
    category: 'pos',
  },
  {
    id: 'org',
    code: '{\\org(x,y)}',
    insertTag: '\\org(960,540)',
    title: 'Döndürme Merkezi (Origin)',
    description: '\\frz / \\frx / \\fry döndürmelerinin hangi merkez noktası etrafında yapılacağını belirler.',
    category: 'pos',
  },

  // Metin & Biçim
  {
    id: 'i1',
    code: '{\\i1}...{\\i0}',
    insertTag: '{\\i1}',
    title: 'İtalik (Eğik Yazı)',
    description: 'İç ses, düşünce, telefon konuşması veya flashback sahnelerinde yazıyı eğik yapar. \\i0 italikliği kapatır.',
    example: '{\\i1}Ne yapacağım şimdi?{\\i0}',
    category: 'text',
  },
  {
    id: 'b1',
    code: '{\\b1}...{\\b0}',
    insertTag: '\\b1',
    title: 'Kalın Yazı (Bold)',
    description: 'Yazıyı kalınlaştırır. 100–900 arası ağırlık değeri de verilebilir (örn. \\b700).',
    example: '{\\b1}Önemli!{\\b0}',
    category: 'text',
  },
  {
    id: 'u1',
    code: '{\\u1}...{\\u0}',
    insertTag: '\\u1',
    title: 'Altı Çizili',
    description: 'Metnin altını çizer. \\u0 ile kapatılır.',
    category: 'text',
  },
  {
    id: 's1',
    code: '{\\s1}...{\\s0}',
    insertTag: '\\s1',
    title: 'Üstü Çizili',
    description: 'Metnin üstünü çizer. \\s0 ile kapatılır.',
    category: 'text',
  },
  {
    id: 'fn',
    code: '{\\fnFontAdı}',
    insertTag: '\\fnOpen Sans SemiBold',
    title: 'Satıra Özel Font',
    description: 'Sadece o satırın (veya sonrası metnin) yazı tipini değiştirir.',
    example: '{\\fnSpace Grotesk}Özel başlık',
    category: 'text',
  },
  {
    id: 'fs',
    code: '{\\fsBoyut}',
    insertTag: '\\fs72',
    title: 'Yazı Boyutu',
    description: 'Satırın punto boyutunu değiştirir (1080p için genelde 55–72 arası).',
    example: '{\\fs85}BÜYÜK YAZI',
    category: 'text',
  },
  {
    id: 'fsc',
    code: '{\\fscx100\\fscy100}',
    insertTag: '\\fscx115\\fscy115',
    title: 'Yatay / Dikey Ölçek (%)',
    description: 'Yazıyı yüzde cinsinden yatay (x) veya dikey (y) esnetir veya büyütür.',
    example: '{\\fscx120\\fscy90}Genişletilmiş',
    category: 'text',
  },
  {
    id: 'fsp',
    code: '{\\fspDeğer}',
    insertTag: '\\fsp2',
    title: 'Harf Aralığı (Spacing)',
    description: 'Harfler arasındaki piksel boşluğunu açar veya daraltır (negatif değer de alır).',
    category: 'text',
  },
  {
    id: 'q2',
    code: '{\\q2}',
    insertTag: '\\q2',
    title: 'Otomatik Satır Kırmayı Kapat',
    description: 'Metnin ekran kenarından otomatik bölünmesini engeller; sadece \\N koyduğun yerde bölünür.',
    category: 'text',
  },
  {
    id: 'reset',
    code: '{\\r} / {\\rStilAdı}',
    insertTag: '\\r',
    title: 'Etiketleri Sıfırla (Reset)',
    description: 'Önceki tüm geçici etiketleri sıfırlar; yanına stil adı yazılırsa o stile geçer.',
    example: '{\\i1}Eğik{\\r} Normal',
    category: 'text',
  },

  // Renk & Saydamlık
  {
    id: '1c',
    code: '{\\1c&HBBGGRR&}',
    insertTag: '\\1c&HFFFFFF&',
    title: 'Ana Yazı Rengi (Dolgu)',
    description: 'Yazının iç dolgu rengini değiştirir. Not: ASS renk sırası RGB değil BBGGRR (Mavi-Yeşil-Kırmızı) şeklindedir!',
    example: '{\\1c&H80E5FF&}Sarımsı yazı',
    category: 'color',
  },
  {
    id: '3c',
    code: '{\\3c&HBBGGRR&}',
    insertTag: '\\3c&H000000&',
    title: 'Kontur (Dış Çizgi) Rengi',
    description: 'Yazının etrafındaki kenarlık rengini değiştirir.',
    category: 'color',
  },
  {
    id: '4c',
    code: '{\\4c&HBBGGRR&}',
    insertTag: '\\4c&H000000&',
    title: 'Gölge Rengi',
    description: 'Yazının arka gölge rengini değiştirir.',
    category: 'color',
  },
  {
    id: '2c',
    code: '{\\2c&HBBGGRR&}',
    insertTag: '\\2c&H0000FF&',
    title: 'İkincil Renk (Karaoke)',
    description: 'Karaoke etiketlerinde (\\k, \\kf) dolmadan önce görünen ikinci renktir.',
    category: 'color',
  },
  {
    id: 'alpha',
    code: '{\\alpha&H80&}',
    insertTag: '\\alpha&H80&',
    title: 'Genel Saydamlık (Alpha)',
    description: 'Yazının tüm katmanlarını saydamlaştırır: 00 = tamamen görünür, 80 = %50 saydam, FF = tamamen görünmez.',
    category: 'color',
  },
  {
    id: '1a3a',
    code: '{\\1a&HFF&} / {\\3a&H80&}',
    insertTag: '\\1a&H00&\\3a&H80&',
    title: 'Dolgu / Kontur / Gölge Saydamlığı',
    description: '\\1a yazı dolgusu, \\3a kontur, \\4a gölge saydamlığını ayrı ayrı kontrol eder.',
    category: 'color',
  },

  // Kenar & Blur
  {
    id: 'blur',
    code: '{\\blurDeğer}',
    insertTag: '\\blur1.5',
    title: 'Gauss Bulanıklık (Blur)',
    description: 'Yazının kenarlarını yumuşatır; tabelaları videoya doğal yedirmek için en çok kullanılan etikettir (0.5–3 arası).',
    example: '{\\blur1.2}Doğal tabela',
    category: 'effect',
  },
  {
    id: 'be',
    code: '{\\be1}',
    insertTag: '\\be1',
    title: 'Kenar Yumuşatma (Blur Edges)',
    description: 'Sadece dış kenarlara hafif yumuşatma uygular (eski tip blur).',
    category: 'effect',
  },
  {
    id: 'bord',
    code: '{\\bordDeğer}',
    insertTag: '\\bord3',
    title: 'Kontur Kalınlığı (Border)',
    description: 'Dış çizgi kalınlığını ayarlar. \\bord0 konturu tamamen kapatır (\\xbord ve \\ybord ayrı eksen verir).',
    category: 'effect',
  },
  {
    id: 'shad',
    code: '{\\shadDeğer}',
    insertTag: '\\shad2',
    title: 'Gölge Mesafesi (Shadow)',
    description: 'Gölge derinliğini ayarlar. \\shad0 gölgeyi kapatır (\\xshad ve \\yshad yönlü gölge verir).',
    category: 'effect',
  },

  // Animasyon & Açı
  {
    id: 'fad',
    code: '{\\fad(giriş,çıkış)}',
    insertTag: '\\fad(300,300)',
    title: 'Yumuşak Giriş / Çıkış (Fade)',
    description: 'Altyazının milisaniye cinsinden yumuşakça belirip kaybolmasını sağlar. Örn: \\fad(300,400).',
    example: '{\\fad(250,250)}Yumuşak geçiş',
    category: 'anim',
  },
  {
    id: 't',
    code: '{\\t(t1,t2,\\etiket)}',
    insertTag: '\\t(0,500,\\fscx120\\fscy120)',
    title: 'Zamanlı Animasyon (Transform)',
    description: 't1 ile t2 ms arasında herhangi bir etiketi (renk, boyut, açı, blur, alpha) akıcı biçimde animasyonlu değiştirir.',
    example: '{\\t(0,400,\\1c&H0000FF&\\blur3)}',
    category: 'anim',
  },
  {
    id: 'frz',
    code: '{\\frzDerece}',
    insertTag: '\\frz15',
    title: '2D Döndürme (Z Ekseni)',
    description: 'Yazıyı saat yönünün tersine derece cinsinden eğip döndürür (eğik tabelalar için). Negatif değer saat yönüne çevirir.',
    example: '{\\frz-12}Eğik tabela',
    category: 'anim',
  },
  {
    id: 'frxy',
    code: '{\\frxDerece\\fryDerece}',
    insertTag: '\\frx15\\fry-10',
    title: '3D Perspektif Döndürme (X / Y)',
    description: 'Yazıya 3 boyutlu yatay (frx) veya dikey (fry) derinlik perspektifi verir.',
    category: 'anim',
  },
  {
    id: 'faxy',
    code: '{\\faxDeğer\\fayDeğer}',
    insertTag: '\\fax0.2',
    title: 'Eğme / Kesme (Shear)',
    description: 'Yazıyı paralelkenar gibi yatay (\\fax) veya dikey (\\fay) yatırır (perspektif tabelalarda harika iş görür).',
    category: 'anim',
  },
  {
    id: 'clip',
    code: '{\\clip(x1,y1,x2,y2)}',
    insertTag: '\\clip(0,0,960,1080)',
    title: 'Görünür Alan Kırpma (Clip)',
    description: 'Yazının sadece belirtilen dikdörtgen (veya vektör) alan içinde görünmesini sağlar. \\iclip tam tersini gizler.',
    category: 'anim',
  },

  // Karaoke & Özel
  {
    id: 'nl',
    code: '\\N',
    insertTag: '\\N',
    title: 'Zorunlu Satır Sonu',
    description: 'Altyazıyı tam bu noktadan alt satıra böler (kısayol: Shift+Enter).',
    example: 'İlk satır\\Nİkinci satır',
    category: 'special',
    mode: 'append-raw',
  },
  {
    id: 'nbsp',
    code: '\\h',
    insertTag: '\\h',
    title: 'Bölünmez Boşluk (Hard Space)',
    description: 'Satır sonu kırılmasını engelleyen ve baş/sonda silinmeyen sabit boşluk ekler.',
    category: 'special',
    mode: 'append-raw',
  },
  {
    id: 'comment',
    code: '{not / yorum}',
    insertTag: '{not}',
    title: 'Görünmeyen Satır İçi Yorum',
    description: 'Süslü parantez içine ters eğik çizgi (\\) olmadan yazılan metin videoda görünmez; çevirmen notu için kullanılır.',
    example: '{ÇN: kelime oyunu}Merhaba',
    category: 'special',
    mode: 'prepend-raw',
  },
  {
    id: 'kf',
    code: '{\\kfSüre} / {\\kSüre}',
    insertTag: '\\kf50',
    title: 'Karaoke Zamanlama (1/100 sn)',
    description: 'Şarkı sözlerinde heceyi yumuşak doldurur (\\kf) veya anlık yakar (\\k). 50 = 0.50 saniye.',
    example: '{\\kf40}Ha{\\kf60}yat',
    category: 'special',
  },
  {
    id: 'draw',
    code: '{\\p1}m 0 0 l 100 0 l 100 40 l 0 40{\\p0}',
    insertTag: '{\\p1}m 0 0 l 120 0 l 120 40 l 0 40{\\p0}',
    title: 'Vektör Çizim Modu',
    description: 'ASS içinde kutu, çizgi veya maske çizmek için vektör çizim modunu açar (\\p1) ve kapatır (\\p0).',
    category: 'special',
    mode: 'prepend-raw',
  },
];

const ALIGN_PAD = [
  { an: '7', label: '↖ 7', title: 'Üst Sol' },
  { an: '8', label: '↑ 8', title: 'Üst Orta' },
  { an: '9', label: '↗ 9', title: 'Üst Sağ' },
  { an: '4', label: '← 4', title: 'Orta Sol' },
  { an: '5', label: '• 5', title: 'Tam Orta' },
  { an: '6', label: '→ 6', title: 'Orta Sağ' },
  { an: '1', label: '↙ 1', title: 'Alt Sol' },
  { an: '2', label: '↓ 2', title: 'Alt Orta' },
  { an: '3', label: '↘ 3', title: 'Alt Sağ' },
];

function mergeIntoLeadingBlock(rawText: string, tagBody: string): string {
  if (rawText.startsWith('{')) {
    const closeIdx = rawText.indexOf('}');
    if (closeIdx !== -1) {
      const inner = rawText.slice(1, closeIdx);
      const rest = rawText.slice(closeIdx + 1);
      return `{${inner}${tagBody}}${rest}`;
    }
  }
  return `{${tagBody}}${rawText}`;
}

export const AssTagsModal: React.FC<AssTagsModalProps> = ({ onClose }) => {
  const doc = useSubtitleStore((s) => s.doc);
  const activeIndex = useSubtitleStore((s) => s.activeIndex);
  const updateLine = useSubtitleStore((s) => s.updateLine);
  const requestSeek = useSubtitleStore((s) => s.requestSeek);
  const setToast = useSubtitleStore((s) => s.setToast);

  const [category, setCategory] = useState<TagCategory>('all');
  const [query, setQuery] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const activeLine = doc.events[activeIndex] ?? null;

  const filtered = useMemo(() => {
    const q = query.trim().toLocaleLowerCase('tr-TR');
    return ASS_TAGS.filter((item) => {
      if (category !== 'all' && item.category !== category) return false;
      if (!q) return true;
      const hay = `${item.code} ${item.title} ${item.description} ${item.example || ''}`.toLocaleLowerCase('tr-TR');
      return hay.includes(q);
    });
  }, [category, query]);

  const ensureActiveVisible = () => {
    const st = useSubtitleStore.getState();
    const ev = st.doc.events[st.activeIndex];
    if (!ev) return;
    if (st.currentTimeMs < ev.startMs || st.currentTimeMs >= ev.endMs) {
      requestSeek(Math.round((ev.startMs + ev.endMs) / 2));
    }
  };

  const handleInsertAlignment = (an: string) => {
    if (!activeLine) return;
    const next = upsertLeadingTag(activeLine.text, 'an', an);
    updateLine(activeIndex, { text: next }, true);
    ensureActiveVisible();
    setToast(`{\\an${an}} satıra eklendi`);
  };

  const handleInsertEntry = (entry: AssTagEntry) => {
    if (!activeLine) return;
    let next: string;
    if (entry.mode === 'an' && entry.anValue) {
      next = upsertLeadingTag(activeLine.text, 'an', entry.anValue);
    } else if (entry.mode === 'append-raw') {
      next = `${activeLine.text}${entry.insertTag}`;
    } else if (entry.mode === 'prepend-raw') {
      next = `${entry.insertTag}${activeLine.text}`;
    } else if (entry.id === 'i1') {
      next = `{\\i1}${activeLine.text}{\\i0}`;
    } else {
      next = mergeIntoLeadingBlock(activeLine.text, entry.insertTag);
    }
    updateLine(activeIndex, { text: next }, true);
    ensureActiveVisible();
    setToast(`${entry.code} aktif satıra eklendi`);
  };

  const handleCopy = (entry: AssTagEntry) => {
    const text = entry.code.includes('{') || entry.insertTag.startsWith('\\N') || entry.insertTag.startsWith('\\h')
      ? entry.mode === 'append-raw' || entry.mode === 'prepend-raw'
        ? entry.insertTag
        : `{${entry.insertTag}}`
      : entry.code;
    (window.richsub?.writeClipboardText
      ? window.richsub.writeClipboardText(text)
      : navigator.clipboard.writeText(text)
    ).then(() => {
      setCopiedId(entry.id);
      setTimeout(() => setCopiedId((prev) => (prev === entry.id ? null : prev)), 1400);
    });
  };

  return (
    <div className="fixed inset-0 z-50 pointer-events-none flex items-center justify-end p-3">
      <div className="pointer-events-auto w-[48%] min-w-[440px] max-w-[680px] rounded-xl bg-[#150f22]/96 border border-[#3e2d63] shadow-2xl overflow-hidden flex flex-col max-h-[88vh] backdrop-blur-md">
        {/* Header */}
        <div className="px-4 py-3 bg-[#1c142e] border-b border-[#2d2244] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Code2 className="w-4 h-4 text-[#f472b6]" />
            <h2 className="text-sm font-semibold text-white">ASS / Aegisub Kodları &amp; Etiket Rehberi</h2>
            <span className="px-1.5 py-0.5 rounded bg-[#8b5cf6]/25 text-[#c4b5fd] text-[10px] font-mono-code">
              {ASS_TAGS.length} kod
            </span>
          </div>
          <button onClick={onClose} className="text-[#9b8eb3] hover:text-white cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Search + Category Pills */}
        <div className="px-4 py-2.5 bg-[#120d1e] border-b border-[#261d38] space-y-2">
          <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-[#0d0916] border border-[#2f234a] focus-within:border-[#8b5cf6]">
            <Search className="w-3.5 h-3.5 text-[#8d7fa8] shrink-0" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Kod veya işlev ara... (örn: an8, blur, fad, animasyon, renk, döndür)"
              className="flex-1 bg-transparent text-xs text-white outline-none placeholder:text-[#6b5d8a]"
            />
            {query && (
              <button onClick={() => setQuery('')} className="text-[#8d7fa8] hover:text-white cursor-pointer">
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-1 flex-wrap">
            {CATEGORIES.map((cat) => (
              <button
                key={cat.id}
                onClick={() => setCategory(cat.id)}
                className={`px-2 py-1 rounded-md text-[11px] transition cursor-pointer ${
                  category === cat.id
                    ? 'bg-[#8b5cf6] text-white font-medium'
                    : 'bg-[#1a132a] hover:bg-[#261c3d] text-[#b5a7cf]'
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>
        </div>

        {/* Tag Cards */}
        <div className="flex-1 overflow-y-auto p-3 space-y-2">
          {/* Quick 3x3 \an1-\an9 Numpad Widget */}
          {(category === 'all' || category === 'pos') && !query.trim() && (
            <div className="rounded-lg bg-[#110c1b] border border-[#2e2248] p-2.5 flex items-center justify-between gap-3">
              <div className="space-y-0.5 min-w-0">
                <div className="text-xs font-semibold text-white">Hızlı Konum Tuş Takımı (\an1 – \an9)</div>
                <div className="text-[11px] text-[#9b8eb3]">
                  Tıkladığın konum aktif satıra (#{activeIndex + 1}) anında uygulanır ve sol videoda görünür.
                </div>
              </div>
              <div className="grid grid-cols-3 gap-1 shrink-0">
                {ALIGN_PAD.map((btn) => (
                  <button
                    key={btn.an}
                    disabled={!activeLine}
                    onClick={() => handleInsertAlignment(btn.an)}
                    title={`{\\an${btn.an}} — ${btn.title}`}
                    className="w-11 h-7 rounded bg-[#1b142c] hover:bg-[#8b5cf6] border border-[#342652] text-[10px] font-mono-code text-[#e9e0f8] hover:text-white transition cursor-pointer disabled:opacity-40"
                  >
                    {btn.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {filtered.length === 0 ? (
            <div className="text-center text-xs text-[#8d7fa8] py-8">
              Aramanla eşleşen ASS etiketi bulunamadı.
            </div>
          ) : (
            filtered.map((entry) => (
              <div
                key={entry.id}
                className="rounded-lg bg-[#110c1b] border border-[#281e3d] hover:border-[#4b3873] p-2.5 flex items-start justify-between gap-3 transition"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <code className="px-1.5 py-0.5 rounded bg-[#1f1635] border border-[#3c2c63] text-[#f472b6] font-mono-code text-[11px] font-semibold">
                      {entry.code}
                    </code>
                    <span className="text-xs font-semibold text-white">{entry.title}</span>
                  </div>
                  <p className="text-[11px] text-[#b9add1] leading-relaxed">{entry.description}</p>
                  {entry.example && (
                    <div className="text-[10px] text-[#8d7fa8] font-mono-code bg-[#0c0814] px-2 py-0.5 rounded inline-block border border-[#221933]">
                      Örnek: <span className="text-[#c4b5fd]">{entry.example}</span>
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-1 shrink-0 pt-0.5">
                  <button
                    onClick={() => handleCopy(entry)}
                    title="Etiketi Kopyala"
                    className="p-1.5 rounded-md bg-[#1d1530] hover:bg-[#2b2047] text-[#c7bce0] hover:text-white cursor-pointer"
                  >
                    {copiedId === entry.id ? (
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                  <button
                    disabled={!activeLine}
                    onClick={() => handleInsertEntry(entry)}
                    title="Aktif satıra ekle"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-[#8b5cf6] hover:bg-[#7c3aed] disabled:opacity-40 text-white text-[11px] font-medium cursor-pointer"
                  >
                    <Plus className="w-3 h-3" /> Ekle
                  </button>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Footer */}
        <div className="px-4 py-2.5 bg-[#110c1b] border-t border-[#261d38] flex items-center justify-between text-[11px] text-[#8d7fa8]">
          <span>
            Aktif Satır: <strong className="text-[#e9e0f8]">#{activeIndex + 1}</strong> · Değişiklikler Ctrl+Z ile geri alınabilir
          </span>
          <button
            onClick={onClose}
            className="px-3 py-1 rounded-md bg-[#1e172f] hover:bg-[#2a2042] text-[#d7cce8] cursor-pointer"
          >
            Kapat
          </button>
        </div>
      </div>
    </div>
  );
};
