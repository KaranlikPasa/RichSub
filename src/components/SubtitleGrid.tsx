import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ClipboardCopy,
  ClipboardPaste,
  Copy,
  Eye,
  EyeOff,
  Link2,
  MessageSquareOff,
  Plus,
  Scissors,
  Search,
  Trash2,
} from 'lucide-react';
import { parseLinesFromClipboard, serializeLinesForClipboard } from '../core/assParser';
import { computeLineMetrics, findCollidingIds, hasMeaningfulTextChange, hideAssTags, stripAssTags } from '../core/assMetrics';
import { analyzeLineForRedakte } from '../core/turkishRedakte';
import { formatAssTime, formatDurationCompact } from '../core/timeUtils';
import { findReferenceLine, useSubtitleStore } from '../store/useSubtitleStore';

const ROW_HEIGHT = 32;
const OVERSCAN = 12;

type QuickFilter = 'all' | 'issues' | 'changed';

export const SubtitleGrid: React.FC = () => {
  const doc = useSubtitleStore((s) => s.doc);
  const activeIndex = useSubtitleStore((s) => s.activeIndex);
  const selectedIds = useSubtitleStore((s) => s.selectedIds);
  const currentTimeMs = useSubtitleStore((s) => s.currentTimeMs);
  const hideTagsInGrid = useSubtitleStore((s) => s.hideTagsInGrid);
  const syncVideoOnSelect = useSubtitleStore((s) => s.syncVideoOnSelect);
  const redakteMode = useSubtitleStore((s) => s.redakteMode);
  const referenceLines = useSubtitleStore((s) => s.referenceLines);
  const reviewedIds = useSubtitleStore((s) => s.reviewedIds);
  const tdkHitsByLineId = useSubtitleStore((s) => s.tdkHitsByLineId);
  const searchFilter = useSubtitleStore((s) => s.searchFilter);

  const selectIndex = useSubtitleStore((s) => s.selectIndex);
  const insertLine = useSubtitleStore((s) => s.insertLine);
  const pasteLinesAfter = useSubtitleStore((s) => s.pasteLinesAfter);
  const duplicateSelected = useSubtitleStore((s) => s.duplicateSelected);
  const splitLineAtTime = useSubtitleStore((s) => s.splitLineAtTime);
  const deleteSelected = useSubtitleStore((s) => s.deleteSelected);
  const updateLine = useSubtitleStore((s) => s.updateLine);
  const setToast = useSubtitleStore((s) => s.setToast);
  const setHideTagsInGrid = useSubtitleStore((s) => s.setHideTagsInGrid);
  const setSyncVideoOnSelect = useSubtitleStore((s) => s.setSyncVideoOnSelect);
  const setSearchFilter = useSubtitleStore((s) => s.setSearchFilter);
  const requestSeek = useSubtitleStore((s) => s.requestSeek);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportH, setViewportH] = useState(400);
  const [quickFilter, setQuickFilter] = useState<QuickFilter>('all');
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; index: number } | null>(null);

  const activeLine = doc.events[activeIndex] ?? null;

  const collidingIds = useMemo(
    () => findCollidingIds(doc.events, activeLine),
    [doc.events, activeLine]
  );

  const totalIssueCount = useMemo(() => {
    let count = 0;
    for (const ev of doc.events) {
      if (analyzeLineForRedakte(ev).length > 0 || (tdkHitsByLineId[ev.id]?.length ?? 0) > 0) count++;
    }
    return count;
  }, [doc.events, tdkHitsByLineId]);

  // Build filtered index list (each entry maps visible row -> original event index)
  const visibleRows = useMemo(() => {
    const q = searchFilter.trim().toLowerCase();
    const rows: Array<{ origIndex: number }> = [];
    for (let i = 0; i < doc.events.length; i++) {
      const ev = doc.events[i];
      if (q) {
        const hay = `${ev.text} ${ev.actor} ${ev.style}`.toLowerCase();
        if (!hay.includes(q)) continue;
      }
      if (quickFilter === 'issues') {
        if (analyzeLineForRedakte(ev).length === 0 && (tdkHitsByLineId[ev.id]?.length ?? 0) === 0) continue;
      } else if (quickFilter === 'changed' && referenceLines.length > 0) {
        const ref = findReferenceLine(referenceLines, i, ev, doc.events.length);
        if (!ref || !hasMeaningfulTextChange(ref.text, ev.text)) continue;
      }
      rows.push({ origIndex: i });
    }
    return rows;
  }, [doc.events, searchFilter, quickFilter, referenceLines, tdkHitsByLineId]);

  // Track container height for virtualization
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        setViewportH(entry.contentRect.height);
      }
    });
    ro.observe(el);
    setViewportH(el.clientHeight);
    return () => ro.disconnect();
  }, []);

  // Auto-scroll active line into view
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const visPos = visibleRows.findIndex((r) => r.origIndex === activeIndex);
    if (visPos === -1) return;
    const top = visPos * ROW_HEIGHT;
    const bottom = top + ROW_HEIGHT;
    if (top < el.scrollTop) {
      el.scrollTop = Math.max(0, top - ROW_HEIGHT);
    } else if (bottom > el.scrollTop + el.clientHeight) {
      el.scrollTop = bottom - el.clientHeight + ROW_HEIGHT;
    }
  }, [activeIndex, visibleRows]);

  // Close context menu on outside click
  useEffect(() => {
    if (!ctxMenu) return;
    const close = () => setCtxMenu(null);
    window.addEventListener('click', close);
    window.addEventListener('blur', close);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('blur', close);
    };
  }, [ctxMenu]);

  const totalHeight = visibleRows.length * ROW_HEIGHT;
  const startRow = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN);
  const endRow = Math.min(
    visibleRows.length,
    Math.ceil((scrollTop + viewportH) / ROW_HEIGHT) + OVERSCAN
  );
  const slice = visibleRows.slice(startRow, endRow);

  const showRefCol = redakteMode && referenceLines.length > 0;

  return (
    <div className="flex flex-col h-full bg-[#0f0b18] border-t border-[#2b2140] select-none">
      {/* Grid Utility Header */}
      <div className="flex items-center justify-between gap-2 px-3 py-1.5 bg-[#140f21] border-b border-[#261d38] text-xs">
        <div className="flex items-center gap-2">
          <div className="relative flex items-center">
            <Search className="w-3.5 h-3.5 text-[#7c6e98] absolute left-2 pointer-events-none" />
            <input
              value={searchFilter}
              onChange={(e) => setSearchFilter(e.target.value)}
              placeholder="Satır, aktör veya stil filtrele..."
              className="pl-7 pr-2 py-1 w-56 rounded-md bg-[#0e0a16] border border-[#2b2140] focus:border-[#8b5cf6] text-[#f4effa] placeholder:text-[#5d4e7a] text-xs outline-none"
            />
            {searchFilter && (
              <button
                onClick={() => setSearchFilter('')}
                className="absolute right-1.5 text-[#7c6e98] hover:text-white cursor-pointer"
              >
                ×
              </button>
            )}
          </div>

          <div className="flex items-center rounded-md bg-[#0e0a16] border border-[#2b2140] p-0.5 text-[11px]">
            <button
              onClick={() => setQuickFilter('all')}
              className={`px-2 py-0.5 rounded transition cursor-pointer ${
                quickFilter === 'all' ? 'bg-[#8b5cf6] text-white font-medium' : 'text-[#9b8eb3] hover:text-white'
              }`}
            >
              Tümü ({doc.events.length})
            </button>
            <button
              onClick={() => setQuickFilter('issues')}
              className={`px-2 py-0.5 rounded transition cursor-pointer ${
                quickFilter === 'issues' ? 'bg-amber-500/80 text-white font-medium' : 'text-[#9b8eb3] hover:text-white'
              }`}
            >
              Sorunlu ({totalIssueCount})
            </button>
            {referenceLines.length > 0 && (
              <button
                onClick={() => setQuickFilter('changed')}
                className={`px-2 py-0.5 rounded transition cursor-pointer ${
                  quickFilter === 'changed' ? 'bg-[#f472b6]/80 text-white font-medium' : 'text-[#9b8eb3] hover:text-white'
                }`}
              >
                Değişenler
              </button>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            onClick={() => insertLine(activeIndex + 1)}
            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#1d162e] hover:bg-[#8b5cf6]/30 text-[#d7cce8] border border-[#2d2244] text-[11px] cursor-pointer"
            title="Aktif satırın altına yeni satır ekle"
          >
            <Plus className="w-3 h-3 text-[#a78bfa]" />
            Satır Ekle
          </button>

          <button
            onClick={() => setHideTagsInGrid(!hideTagsInGrid)}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] transition cursor-pointer ${
              hideTagsInGrid
                ? 'bg-[#8b5cf6]/20 border-[#8b5cf6]/60 text-[#d8b4fe]'
                : 'bg-[#1d162e] border-[#2d2244] text-[#9b8eb3]'
            }`}
            title="Tabloda ASS tag'lerini ☀ simgesiyle gizle/göster"
          >
            {hideTagsInGrid ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
            Tag Gizle (☀)
          </button>

          <button
            onClick={() => setSyncVideoOnSelect(!syncVideoOnSelect)}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] transition cursor-pointer ${
              syncVideoOnSelect
                ? 'bg-[#f472b6]/20 border-[#f472b6]/60 text-[#fbcfe8]'
                : 'bg-[#1d162e] border-[#2d2244] text-[#9b8eb3]'
            }`}
            title="Satıra tek tıklayınca videoyu otomatik o satırın başına götür"
          >
            <Link2 className="w-3 h-3" />
            Video Senkron
          </button>
        </div>
      </div>

      {/* Column Headers */}
      <div
        className="grid items-center bg-[#161024] border-b border-[#251c38] text-[11px] font-medium text-[#8d7fa8] px-2.5 h-7 shrink-0"
        style={{
          gridTemplateColumns: showRefCol
            ? '46px 84px 84px 54px 104px 104px 46px minmax(180px, 1fr) minmax(220px, 1.2fr)'
            : '46px 84px 84px 54px 112px 116px 46px 1fr',
        }}
      >
        <div className="text-center">#</div>
        <div>Başlangıç</div>
        <div>Bitiş</div>
        <div>Süre</div>
        <div>Stil</div>
        <div>Aktör</div>
        <div className="text-center">CPS</div>
        {showRefCol && <div className="text-[#a78bfa] pl-2">Orijinal</div>}
        <div className="pl-2">Metin</div>
      </div>

      {/* Virtualized Rows Viewport */}
      <div
        ref={scrollRef}
        onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
        className="flex-1 overflow-y-auto overflow-x-hidden relative"
      >
        <div style={{ height: `${totalHeight}px`, position: 'relative' }}>
          {slice.map(({ origIndex }, idx) => {
            const visualIndex = startRow + idx;
            const ev = doc.events[origIndex];
            const isActive = origIndex === activeIndex;
            const isSelected = selectedIds.has(ev.id);
            const isInFrame = !ev.isComment && currentTimeMs >= ev.startMs && currentTimeMs <= ev.endMs;
            const isColliding = collidingIds.has(ev.id);
            const metrics = computeLineMetrics(ev);
            const refLine = showRefCol
              ? findReferenceLine(referenceLines, origIndex, ev, doc.events.length)
              : null;
            const isModifiedVsRef = Boolean(refLine && hasMeaningfulTextChange(refLine.text, ev.text));
            const isReviewed = reviewedIds.has(ev.id);
            const hasTdkWarn = (tdkHitsByLineId[ev.id]?.length ?? 0) > 0;

            const displayText = hideTagsInGrid ? hideAssTags(ev.text, '☀') : ev.text;

            let rowBg = visualIndex % 2 === 0 ? 'bg-[#100b1a]' : 'bg-[#130e1f]';
            if (ev.isComment) rowBg = 'bg-[#17182b]/80 text-[#8b92b8] italic';
            if (isInFrame) rowBg = 'bg-[#2a1d44]/65';
            if (isSelected) rowBg = 'bg-[#8b5cf6]/25';
            if (isActive) rowBg = 'bg-[#8b5cf6]/35';

            const cpsColor =
              metrics.cpsLevel === 'error'
                ? 'text-rose-300 bg-rose-500/25'
                : metrics.cpsLevel === 'warn'
                  ? 'text-amber-300 bg-amber-500/20'
                  : 'text-emerald-300/80';

            return (
              <div
                key={ev.id}
                onClick={(e) =>
                  selectIndex(origIndex, {
                    multi: e.ctrlKey || e.metaKey,
                    range: e.shiftKey,
                  })
                }
                onDoubleClick={() => {
                  selectIndex(origIndex);
                  requestSeek(ev.startMs);
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  if (!selectedIds.has(ev.id)) {
                    selectIndex(origIndex);
                  }
                  setCtxMenu({ x: e.clientX, y: e.clientY, index: origIndex });
                }}
                style={{
                  position: 'absolute',
                  top: `${visualIndex * ROW_HEIGHT}px`,
                  left: 0,
                  right: 0,
                  height: `${ROW_HEIGHT}px`,
                  gridTemplateColumns: showRefCol
                    ? '46px 84px 84px 54px 104px 104px 46px minmax(180px, 1fr) minmax(220px, 1.2fr)'
                    : '46px 84px 84px 54px 112px 116px 46px 1fr',
                }}
                className={`grid items-center px-2.5 text-xs border-b border-[#1c142d] cursor-pointer transition-colors ${rowBg} ${
                  isActive ? 'ring-1 ring-inset ring-[#f472b6]/80' : 'hover:bg-[#211834]/80'
                }`}
              >
                <div className="text-center font-mono-code text-[11px] text-[#7c6e98] flex items-center justify-center gap-1">
                  {isColliding && (
                    <span className="w-1.5 h-1.5 rounded-full bg-rose-400 shrink-0" title="Aktif satırla zaman çakışması" />
                  )}
                  {isModifiedVsRef && (
                    <span className="w-1.5 h-1.5 rounded-full bg-[#a78bfa] shrink-0" title="Referansa göre düzenlendi" />
                  )}
                  {hasTdkWarn && (
                    <span className="w-1.5 h-1.5 rounded-full bg-fuchsia-400 shrink-0" title="TDK yazım uyarısı" />
                  )}
                  {isReviewed && (
                    <span className="text-[10px] text-emerald-400 font-bold shrink-0" title="Redakte onaylandı">✓</span>
                  )}
                  <span>{origIndex + 1}</span>
                </div>
                <div className="font-mono-code text-[11px] text-[#c7bce0]">{formatAssTime(ev.startMs)}</div>
                <div className="font-mono-code text-[11px] text-[#c7bce0]">{formatAssTime(ev.endMs)}</div>
                <div className="font-mono-code text-[10px] text-[#8d7fa8]">
                  {formatDurationCompact(ev.endMs - ev.startMs)}
                </div>
                <div className="truncate pr-1 text-[11px] text-[#b8a9d6]">{ev.style}</div>
                <div className="truncate pr-1 text-[11px] text-[#f472b6]/85">{ev.actor}</div>
                <div className="text-center">
                  {!ev.isComment && metrics.cps > 0 && (
                    <span className={`px-1.5 py-0.5 rounded font-mono-code text-[10px] ${cpsColor}`}>
                      {metrics.cps}
                    </span>
                  )}
                </div>
                {showRefCol && (
                  <div className="truncate pl-2 pr-2 text-[12px] text-[#9b8eb3] border-r border-[#241b36]">
                    {refLine ? stripAssTags(refLine.text) : ''}
                  </div>
                )}
                <div className="truncate pl-2 text-[12.5px] text-[#f4effa]">{displayText}</div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Right-Click Context Menu */}
      {ctxMenu && (
        <div
          style={{ top: Math.min(ctxMenu.y, window.innerHeight - 310), left: Math.min(ctxMenu.x, window.innerWidth - 225) }}
          className="fixed z-50 w-56 rounded-lg bg-[#1c152c] border border-[#382a57] shadow-2xl py-1 text-xs text-[#e9e0f8]"
        >
          <button
            onClick={async () => {
              const selected = doc.events.filter((e) => selectedIds.has(e.id));
              if (selected.length === 0) return;
              const text = serializeLinesForClipboard(selected);
              if (window.richsub?.writeClipboardText) await window.richsub.writeClipboardText(text);
              else await navigator.clipboard.writeText(text);
              setToast(`${selected.length} satır kopyalandı (Ctrl+V ile yapıştırabilirsin)`);
            }}
            className="w-full px-3 py-1.5 text-left hover:bg-[#8b5cf6]/30 flex items-center justify-between cursor-pointer"
          >
            <span className="flex items-center gap-2">
              <ClipboardCopy className="w-3.5 h-3.5 text-[#38bdf8]" /> Satırları Kopyala
            </span>
            <span className="text-[10px] text-[#7c6e98]">Ctrl+C</span>
          </button>
          <button
            onClick={async () => {
              const selected = doc.events.filter((e) => selectedIds.has(e.id));
              if (selected.length === 0) return;
              const text = serializeLinesForClipboard(selected);
              if (window.richsub?.writeClipboardText) await window.richsub.writeClipboardText(text);
              else await navigator.clipboard.writeText(text);
              deleteSelected();
              setToast(`${selected.length} satır kesildi`);
            }}
            className="w-full px-3 py-1.5 text-left hover:bg-[#8b5cf6]/30 flex items-center justify-between cursor-pointer"
          >
            <span className="flex items-center gap-2">
              <Scissors className="w-3.5 h-3.5 text-amber-300" /> Satırları Kes
            </span>
            <span className="text-[10px] text-[#7c6e98]">Ctrl+X</span>
          </button>
          <button
            onClick={async () => {
              const raw = window.richsub?.readClipboardText
                ? await window.richsub.readClipboardText()
                : await navigator.clipboard.readText();
              const parsed = parseLinesFromClipboard(raw, doc.styles[0]?.name || 'Default');
              if (parsed.length > 0) {
                pasteLinesAfter(ctxMenu.index, parsed);
                setToast(`${parsed.length} satır yapıştırıldı`);
              }
            }}
            className="w-full px-3 py-1.5 text-left hover:bg-[#8b5cf6]/30 flex items-center justify-between cursor-pointer"
          >
            <span className="flex items-center gap-2">
              <ClipboardPaste className="w-3.5 h-3.5 text-emerald-300" /> Satırları Yapıştır
            </span>
            <span className="text-[10px] text-[#7c6e98]">Ctrl+V</span>
          </button>
          <div className="my-1 border-t border-[#2d2244]" />
          <button
            onClick={() => insertLine(ctxMenu.index)}
            className="w-full px-3 py-1.5 text-left hover:bg-[#8b5cf6]/30 flex items-center gap-2 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 text-[#a78bfa]" /> Üste Satır Ekle
          </button>
          <button
            onClick={() => insertLine(ctxMenu.index + 1)}
            className="w-full px-3 py-1.5 text-left hover:bg-[#8b5cf6]/30 flex items-center gap-2 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 text-[#a78bfa]" /> Alta Satır Ekle
          </button>
          <button
            onClick={() => duplicateSelected()}
            className="w-full px-3 py-1.5 text-left hover:bg-[#8b5cf6]/30 flex items-center gap-2 cursor-pointer"
          >
            <Copy className="w-3.5 h-3.5 text-[#60a5fa]" /> Seçili Satırları Çoğalt
          </button>
          <button
            onClick={() => splitLineAtTime(ctxMenu.index, currentTimeMs)}
            className="w-full px-3 py-1.5 text-left hover:bg-[#8b5cf6]/30 flex items-center gap-2 cursor-pointer"
          >
            <Scissors className="w-3.5 h-3.5 text-[#34d399]" /> Video Konumunda Böl
          </button>
          <button
            onClick={() => {
              const target = doc.events[ctxMenu.index];
              if (target) updateLine(ctxMenu.index, { isComment: !target.isComment }, true);
            }}
            className="w-full px-3 py-1.5 text-left hover:bg-[#8b5cf6]/30 flex items-center gap-2 cursor-pointer"
          >
            <MessageSquareOff className="w-3.5 h-3.5 text-amber-300" /> Yorum Yap / Kaldır
          </button>
          <div className="my-1 border-t border-[#2d2244]" />
          <button
            onClick={() => deleteSelected()}
            className="w-full px-3 py-1.5 text-left hover:bg-rose-500/25 text-rose-300 flex items-center gap-2 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" /> Seçili Satırları Sil
          </button>
        </div>
      )}
    </div>
  );
};
