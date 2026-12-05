import React, { useState } from 'react';
import { Replace, Search, X } from 'lucide-react';
import { useSubtitleStore } from '../../store/useSubtitleStore';

interface FindReplaceModalProps {
  onClose: () => void;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Replaces matches only outside ASS `{...}` override blocks when skipTags is true.
 */
function replaceOutsideTags(text: string, regex: RegExp, replacement: string): string {
  const parts = text.split(/(\{[^}]*\})/g);
  return parts
    .map((part) => (part.startsWith('{') && part.endsWith('}') ? part : part.replace(regex, replacement)))
    .join('');
}

export const FindReplaceModal: React.FC<FindReplaceModalProps> = ({ onClose }) => {
  const doc = useSubtitleStore((s) => s.doc);
  const activeIndex = useSubtitleStore((s) => s.activeIndex);
  const selectedIds = useSubtitleStore((s) => s.selectedIds);
  const selectIndex = useSubtitleStore((s) => s.selectIndex);
  const batchUpdateEvents = useSubtitleStore((s) => s.batchUpdateEvents);
  const setToast = useSubtitleStore((s) => s.setToast);

  const [query, setQuery] = useState('');
  const [replacement, setReplacement] = useState('');
  const [matchCase, setMatchCase] = useState(false);
  const [useRegex, setUseRegex] = useState(false);
  const [skipTags, setSkipTags] = useState(true);
  const [skipComments, setSkipComments] = useState(true);
  const [onlySelected, setOnlySelected] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');

  const buildRegex = (globalFlag: boolean): RegExp | null => {
    if (!query) return null;
    try {
      const pattern = useRegex ? query : escapeRegExp(query);
      const flags = `${globalFlag ? 'g' : ''}${matchCase ? '' : 'i'}`;
      return new RegExp(pattern, flags);
    } catch (err) {
      setStatusMsg(`Geçersiz Regex: ${(err as Error).message}`);
      return null;
    }
  };

  const handleFindNext = () => {
    const rx = buildRegex(false);
    if (!rx) return;
    const total = doc.events.length;
    for (let offset = 1; offset <= total; offset++) {
      const idx = (activeIndex + offset) % total;
      const ev = doc.events[idx];
      if (skipComments && ev.isComment) continue;
      if (onlySelected && !selectedIds.has(ev.id)) continue;
      const haystack = skipTags ? ev.text.replace(/\{[^}]*\}/g, '') : ev.text;
      if (rx.test(haystack)) {
        selectIndex(idx);
        setStatusMsg(`Satır #${idx + 1} bulundu.`);
        return;
      }
    }
    setStatusMsg('Eşleşme bulunamadı.');
  };

  const handleReplaceAll = () => {
    const rx = buildRegex(true);
    if (!rx) return;
    let changedCount = 0;

    batchUpdateEvents((events) =>
      events.map((ev) => {
        if (skipComments && ev.isComment) return ev;
        if (onlySelected && !selectedIds.has(ev.id)) return ev;
        const nextText = skipTags
          ? replaceOutsideTags(ev.text, rx, replacement)
          : ev.text.replace(rx, replacement);
        if (nextText !== ev.text) {
          changedCount++;
          return { ...ev, text: nextText };
        }
        return ev;
      })
    );

    const msg = `${changedCount} satırda değişiklik yapıldı.`;
    setStatusMsg(msg);
    setToast(msg);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-xl bg-[#161024] border border-[#342652] shadow-2xl overflow-hidden">
        <div className="px-4 py-3 bg-[#1d1530] border-b border-[#2d2244] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Replace className="w-4 h-4 text-[#34d399]" />
            <h2 className="text-sm font-semibold text-white">Bul ve Değiştir</h2>
          </div>
          <button onClick={onClose} className="text-[#9b8eb3] hover:text-white cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3 text-xs">
          <div className="space-y-1">
            <label className="text-[#9b8eb3]">Aranan</label>
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleFindNext()}
              placeholder="Kelime veya regex..."
              className="w-full px-3 py-1.5 rounded-md bg-[#0e0a16] border border-[#32244d] focus:border-[#8b5cf6] text-white outline-none"
            />
          </div>

          <div className="space-y-1">
            <label className="text-[#9b8eb3]">Yeni Değer</label>
            <input
              value={replacement}
              onChange={(e) => setReplacement(e.target.value)}
              placeholder="Değiştirilecek metin..."
              className="w-full px-3 py-1.5 rounded-md bg-[#0e0a16] border border-[#32244d] focus:border-[#8b5cf6] text-white outline-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-2 pt-1 text-[#d7cce8]">
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={matchCase} onChange={(e) => setMatchCase(e.target.checked)} className="accent-[#8b5cf6]" />
              <span>Büyük/küçük harf</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={useRegex} onChange={(e) => setUseRegex(e.target.checked)} className="accent-[#8b5cf6]" />
              <span>Düzenli İfade (Regex)</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={skipTags} onChange={(e) => setSkipTags(e.target.checked)} className="accent-[#8b5cf6]" />
              <span>ASS Tag&#39;lerini Atla</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={skipComments} onChange={(e) => setSkipComments(e.target.checked)} className="accent-[#8b5cf6]" />
              <span>Yorumları Atla</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer col-span-2">
              <input type="checkbox" checked={onlySelected} onChange={(e) => setOnlySelected(e.target.checked)} className="accent-[#8b5cf6]" />
              <span>Sadece seçili satırlarda ({selectedIds.size})</span>
            </label>
          </div>

          {statusMsg && <div className="text-[11px] text-[#a78bfa] pt-1">{statusMsg}</div>}
        </div>

        <div className="px-4 py-3 bg-[#120d1d] border-t border-[#261d38] flex justify-end gap-2">
          <button
            onClick={handleFindNext}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#1f1733] hover:bg-[#2d224a] text-white text-xs cursor-pointer"
          >
            <Search className="w-3.5 h-3.5" />
            Sonrakini Bul
          </button>
          <button
            onClick={handleReplaceAll}
            className="px-4 py-1.5 rounded-md bg-[#8b5cf6] hover:bg-[#7c3aed] text-white text-xs font-medium cursor-pointer"
          >
            Tümünü Değiştir
          </button>
        </div>
      </div>
    </div>
  );
};
