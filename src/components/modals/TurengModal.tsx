import React, { useEffect, useRef, useState } from 'react';
import { BookA, Check, Copy, Loader2, Plus, Search, X } from 'lucide-react';
import type { TurengLookupResult } from '../../../electron/preload';
import { useSubtitleStore } from '../../store/useSubtitleStore';

interface TurengModalProps {
  initialQuery?: string;
  onClose: () => void;
}

export const TurengModal: React.FC<TurengModalProps> = ({ initialQuery = '', onClose }) => {
  const doc = useSubtitleStore((s) => s.doc);
  const activeIndex = useSubtitleStore((s) => s.activeIndex);
  const updateLine = useSubtitleStore((s) => s.updateLine);
  const setToast = useSubtitleStore((s) => s.setToast);

  const [query, setQuery] = useState(initialQuery);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<TurengLookupResult | null>(null);
  const [history, setHistory] = useState<string[]>([]);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const activeLine = doc.events[activeIndex] ?? null;

  const runSearch = async (termToSearch: string) => {
    const q = termToSearch.trim();
    if (!q || !window.richsub?.dictLookupTureng) return;
    setQuery(q);
    setLoading(true);
    try {
      const res = await window.richsub.dictLookupTureng(q);
      setResult(res);
      setHistory((prev) => [q, ...prev.filter((h) => h.toLowerCase() !== q.toLowerCase())].slice(0, 8));
    } catch {
      setResult({ query: q, entries: [], suggestions: [], error: 'Tureng araması sırasında hata oluştu.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    inputRef.current?.focus();
    if (initialQuery.trim()) {
      runSearch(initialQuery);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialQuery]);

  const handleCopy = (text: string, key: string) => {
    (window.richsub?.writeClipboardText
      ? window.richsub.writeClipboardText(text)
      : navigator.clipboard.writeText(text)
    ).then(() => {
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((p) => (p === key ? null : p)), 1200);
    });
  };

  const handleInsertIntoLine = (translation: string) => {
    if (!activeLine) return;
    const sep = activeLine.text && !activeLine.text.endsWith(' ') && !activeLine.text.endsWith('}') ? ' ' : '';
    updateLine(activeIndex, { text: `${activeLine.text}${sep}${translation}` }, true);
    setToast(`"${translation}" satıra eklendi`);
  };

  return (
    <div className="fixed inset-0 z-50 pointer-events-none flex items-center justify-end p-3">
      <div className="pointer-events-auto w-[46%] min-w-[430px] max-w-[660px] rounded-xl bg-[#150f22]/96 border border-[#3e2d63] shadow-2xl overflow-hidden flex flex-col max-h-[88vh] backdrop-blur-md">
        {/* Header */}
        <div className="px-4 py-3 bg-[#1c142e] border-b border-[#2d2244] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <BookA className="w-4 h-4 text-[#38bdf8]" />
            <h2 className="text-sm font-semibold text-white">Tureng Sözlük (EN ↔ TR)</h2>
            <span className="px-1.5 py-0.5 rounded bg-[#38bdf8]/15 text-[#7dd3fc] text-[10px] font-medium">
              Canlı
            </span>
          </div>
          <button onClick={onClose} className="text-[#9b8eb3] hover:text-white cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Search Bar */}
        <div className="px-4 py-3 bg-[#120d1e] border-b border-[#261d38] space-y-2">
          <div className="flex items-center gap-2">
            <div className="flex-1 flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-[#0d0916] border border-[#2f234a] focus-within:border-[#38bdf8]">
              <Search className="w-3.5 h-3.5 text-[#8d7fa8] shrink-0" />
              <input
                ref={inputRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && runSearch(query)}
                placeholder="İngilizce veya Türkçe kelime / deyim ara... (örn: give up, blood)"
                className="flex-1 bg-transparent text-xs text-white outline-none placeholder:text-[#6b5d8a]"
              />
              {query && (
                <button onClick={() => setQuery('')} className="text-[#8d7fa8] hover:text-white cursor-pointer">
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            <button
              onClick={() => runSearch(query)}
              disabled={loading || !query.trim()}
              className="px-3.5 py-1.5 rounded-lg bg-[#0ea5e9] hover:bg-[#0284c7] disabled:opacity-40 text-white text-xs font-medium cursor-pointer shrink-0 inline-flex items-center gap-1.5"
            >
              {loading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Ara
            </button>
          </div>

          {history.length > 0 && (
            <div className="flex items-center gap-1 flex-wrap text-[10px]">
              <span className="text-[#7c6e98]">Son:</span>
              {history.map((h) => (
                <button
                  key={h}
                  onClick={() => runSearch(h)}
                  className="px-2 py-0.5 rounded bg-[#1b142c] hover:bg-[#2a1f45] text-[#c7bce0] cursor-pointer"
                >
                  {h}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Results */}
        <div className="flex-1 overflow-y-auto p-3 space-y-2.5 text-xs">
          {loading ? (
            <div className="py-12 flex flex-col items-center justify-center gap-2 text-[#9b8eb3]">
              <Loader2 className="w-5 h-5 animate-spin text-[#38bdf8]" />
              <span>Tureng sözlükten aranıyor...</span>
            </div>
          ) : !result ? (
            <div className="py-10 text-center space-y-1.5 text-[#8d7fa8]">
              <BookA className="w-7 h-7 mx-auto text-[#4b3a6e]" />
              <div className="text-[#d7cce8] font-medium">İngilizce veya Türkçe bir kelime yazıp Enter'a bas</div>
              <div className="text-[11px]">
                Deyimler, argo, yaygın kullanım ve kategori bazlı çeviriler anında gelir.
              </div>
            </div>
          ) : result.error ? (
            <div className="rounded-lg bg-rose-500/12 border border-rose-500/30 p-3 text-rose-200 text-center">
              {result.error}
            </div>
          ) : (
            <>
              {result.summary && (
                <div className="rounded-lg bg-[#110c1c] border border-[#2d2247] px-3 py-2 text-[11px] text-[#d7cce8] leading-relaxed">
                  {result.summary}
                </div>
              )}

              {result.entries.length > 0 ? (
                <div className="rounded-lg border border-[#291f3e] overflow-hidden">
                  <div className="grid grid-cols-[110px_1fr_1fr_58px] bg-[#1a132b] px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#9b8eb3] border-b border-[#291f3e]">
                    <div>Kategori</div>
                    <div>Kaynak</div>
                    <div>Karşılık</div>
                    <div className="text-right">İşlem</div>
                  </div>
                  <div className="divide-y divide-[#221936]">
                    {result.entries.map((entry, idx) => {
                      const rowKey = `${idx}-${entry.translation}`;
                      return (
                        <div
                          key={rowKey}
                          className="grid grid-cols-[110px_1fr_1fr_58px] items-center gap-1.5 px-2.5 py-1.5 bg-[#110c1b] hover:bg-[#191229] transition"
                        >
                          <div className="text-[10px] text-[#8d7fa8] truncate" title={entry.category}>
                            {entry.category}
                          </div>
                          <div className="min-w-0">
                            <span className="text-[#d7cce8] break-words">{entry.term}</span>
                            {entry.pos && (
                              <span className="ml-1 text-[10px] italic text-[#7c6e98]">{entry.pos}</span>
                            )}
                          </div>
                          <div className="text-white font-medium break-words">{entry.translation}</div>
                          <div className="flex items-center justify-end gap-1">
                            <button
                              onClick={() => handleCopy(entry.translation, rowKey)}
                              title="Kopyala"
                              className="p-1 rounded bg-[#1d1530] hover:bg-[#2b2047] text-[#c7bce0] hover:text-white cursor-pointer"
                            >
                              {copiedKey === rowKey ? (
                                <Check className="w-3 h-3 text-emerald-400" />
                              ) : (
                                <Copy className="w-3 h-3" />
                              )}
                            </button>
                            <button
                              disabled={!activeLine}
                              onClick={() => handleInsertIntoLine(entry.translation)}
                              title="Aktif satıra ekle"
                              className="p-1 rounded bg-[#8b5cf6]/80 hover:bg-[#8b5cf6] disabled:opacity-35 text-white cursor-pointer"
                            >
                              <Plus className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div className="rounded-lg bg-[#110c1c] border border-[#2b2140] p-4 text-center space-y-2">
                  <div className="text-[#d7cce8]">
                    <strong>"{result.query}"</strong> için Tureng'de doğrudan sonuç bulunamadı.
                  </div>
                  {result.suggestions.length > 0 && (
                    <div className="flex items-center justify-center flex-wrap gap-1.5 pt-1">
                      <span className="text-[11px] text-[#8d7fa8]">Bunları mı demek istedin?</span>
                      {result.suggestions.map((s) => (
                        <button
                          key={s}
                          onClick={() => runSearch(s)}
                          className="px-2 py-0.5 rounded bg-[#231938] hover:bg-[#38bdf8]/25 text-[#e9e0f8] text-[11px] cursor-pointer"
                        >
                          {s}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 py-2.5 bg-[#110c1b] border-t border-[#261d38] flex items-center justify-between text-[11px] text-[#8d7fa8]">
          <span>
            Aktif Satır: <strong className="text-[#e9e0f8]">#{activeIndex + 1}</strong> · <strong className="text-[#c4b5fd]">+</strong> ile doğrudan satıra ekle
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
