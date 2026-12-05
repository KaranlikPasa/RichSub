import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  AlignCenter,
  Bold,
  CheckCircle2,
  Copy,
  FileDiff,
  FolderOpen,
  Italic,
  Palette,
  SkipForward,
  Wand2,
  WrapText,
} from 'lucide-react';
import {
  computeLineMetrics,
  computeWordDiff,
  hasMeaningfulTextChange,
  stripAssTags,
} from '../core/assMetrics';
import { analyzeLineForRedakte } from '../core/turkishRedakte';
import { tokenizeAssText } from '../core/assSyntax';
import { formatAssTime, formatDurationCompact, parseAssTime } from '../core/timeUtils';
import { findReferenceLine, useSubtitleStore } from '../store/useSubtitleStore';

interface EditPanelProps {
  onOpenStyleManager: () => void;
  onOpenReference: () => void;
}

const TOKEN_CLASSES: Record<string, string> = {
  normal: 'text-[#f4effa]',
  bracket: 'text-[#60a5fa] font-semibold',
  slash: 'text-[#f472b6]',
  tag: 'text-[#c084fc] font-semibold',
  param: 'text-[#34d399]',
  linebreak: 'text-[#fbbf24] font-bold bg-[#fbbf24]/10 rounded',
  comment: 'text-[#94a3b8] italic',
  error: 'text-rose-400 bg-rose-500/20 underline decoration-wavy',
};

export const EditPanel: React.FC<EditPanelProps> = ({ onOpenStyleManager, onOpenReference }) => {
  const doc = useSubtitleStore((s) => s.doc);
  const activeIndex = useSubtitleStore((s) => s.activeIndex);
  const redakteMode = useSubtitleStore((s) => s.redakteMode);
  const showDiffInRedakte = useSubtitleStore((s) => s.showDiffInRedakte);
  const referenceLines = useSubtitleStore((s) => s.referenceLines);
  const referenceFileName = useSubtitleStore((s) => s.referenceFileName);
  const reviewedIds = useSubtitleStore((s) => s.reviewedIds);

  const updateLine = useSubtitleStore((s) => s.updateLine);
  const insertLine = useSubtitleStore((s) => s.insertLine);
  const selectIndex = useSubtitleStore((s) => s.selectIndex);
  const stepActiveLine = useSubtitleStore((s) => s.stepActiveLine);
  const setShowDiffInRedakte = useSubtitleStore((s) => s.setShowDiffInRedakte);
  const approveAndNext = useSubtitleStore((s) => s.approveAndNext);

  const line = doc.events[activeIndex];
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const highlightRef = useRef<HTMLDivElement | null>(null);

  const [startDraft, setStartDraft] = useState('');
  const [endDraft, setEndDraft] = useState('');

  useEffect(() => {
    if (line) {
      setStartDraft(formatAssTime(line.startMs));
      setEndDraft(formatAssTime(line.endMs));
    }
  }, [line?.id, line?.startMs, line?.endMs]);

  const uniqueActors = useMemo(() => {
    const s = new Set<string>();
    for (const ev of doc.events) {
      if (ev.actor) s.add(ev.actor);
    }
    return Array.from(s).sort();
  }, [doc.events]);

  const metrics = useMemo(() => (line ? computeLineMetrics(line) : null), [line]);
  const redakteIssues = useMemo(() => (line ? analyzeLineForRedakte(line) : []), [line]);
  const issueLineIndices = useMemo(() => {
    if (!redakteMode) return [] as number[];
    const list: number[] = [];
    for (let i = 0; i < doc.events.length; i++) {
      if (analyzeLineForRedakte(doc.events[i]).length > 0) list.push(i);
    }
    return list;
  }, [redakteMode, doc.events]);
  const tokens = useMemo(() => (line ? tokenizeAssText(line.text) : []), [line?.text]);

  const jumpToNextIssue = () => {
    if (issueLineIndices.length === 0) return;
    const next = issueLineIndices.find((idx) => idx > activeIndex) ?? issueLineIndices[0];
    selectIndex(next);
  };

  const refLine = useMemo(
    () => findReferenceLine(referenceLines, activeIndex, line, doc.events.length),
    [referenceLines, activeIndex, line, doc.events.length]
  );

  const diffTokens = useMemo(() => {
    if (!redakteMode || !showDiffInRedakte || !refLine || !line) return null;
    if (!hasMeaningfulTextChange(refLine.text, line.text)) return null;
    const toks = computeWordDiff(refLine.text, line.text);
    return toks.length > 0 ? toks : null;
  }, [redakteMode, showDiffInRedakte, refLine, line]);

  if (!line) {
    return (
      <div className="flex items-center justify-center h-full text-sm text-[#7c6e98]">
        Düzenlemek için bir satır seçin.
      </div>
    );
  }

  const commitStart = () => {
    const ms = parseAssTime(startDraft);
    updateLine(activeIndex, { startMs: ms, endMs: Math.max(ms, line.endMs) }, true);
  };

  const commitEnd = () => {
    const ms = parseAssTime(endDraft);
    updateLine(activeIndex, { endMs: Math.max(line.startMs, ms) }, true);
  };

  const insertAroundSelection = (before: string, after = '') => {
    const el = textareaRef.current;
    if (!el) {
      updateLine(activeIndex, { text: `${before}${line.text}${after}` }, true);
      return;
    }
    const start = el.selectionStart ?? line.text.length;
    const end = el.selectionEnd ?? line.text.length;
    const selected = line.text.slice(start, end);
    const nextText = line.text.slice(0, start) + before + selected + after + line.text.slice(end);
    updateLine(activeIndex, { text: nextText }, true);
    requestAnimationFrame(() => {
      el.focus();
      const cursor = start + before.length + selected.length + after.length;
      el.setSelectionRange(cursor, cursor);
    });
  };

  const handleTextareaKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && redakteMode) {
      e.preventDefault();
      approveAndNext();
      return;
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      if (activeIndex < doc.events.length - 1) {
        stepActiveLine(1);
      } else {
        insertLine(activeIndex + 1);
      }
      return;
    }
    if (e.key === 'Enter' && e.shiftKey) {
      e.preventDefault();
      insertAroundSelection('\\N');
      return;
    }
    if (e.key === 'Insert' && refLine) {
      e.preventDefault();
      updateLine(activeIndex, { text: refLine.text }, true);
      return;
    }
  };

  const handleScrollSync = () => {
    if (textareaRef.current && highlightRef.current) {
      highlightRef.current.scrollTop = textareaRef.current.scrollTop;
      highlightRef.current.scrollLeft = textareaRef.current.scrollLeft;
    }
  };

  const cpsBadgeClass =
    metrics?.cpsLevel === 'error'
      ? 'bg-rose-500/20 text-rose-300'
      : metrics?.cpsLevel === 'warn'
        ? 'bg-amber-500/20 text-amber-300'
        : 'bg-emerald-500/15 text-emerald-300';

  return (
    <div className="flex flex-col h-full bg-[#130e1e] p-3.5 gap-3 overflow-y-auto">
      {/* Row 1: Clean Timing + Style + Actor + Comment */}
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <div className="flex items-center gap-1.5 bg-[#1b142a] rounded-md px-2.5 py-1.5">
          <input
            value={startDraft}
            onChange={(e) => setStartDraft(e.target.value)}
            onBlur={commitStart}
            onKeyDown={(e) => e.key === 'Enter' && commitStart()}
            title="Başlangıç Zamanı"
            className="w-[76px] bg-transparent text-[#f4effa] font-mono-code outline-none"
          />
          <span className="text-[#5c4a82]">→</span>
          <input
            value={endDraft}
            onChange={(e) => setEndDraft(e.target.value)}
            onBlur={commitEnd}
            onKeyDown={(e) => e.key === 'Enter' && commitEnd()}
            title="Bitiş Zamanı"
            className="w-[76px] bg-transparent text-[#f4effa] font-mono-code outline-none"
          />
          <span className="text-[11px] text-[#8d7fa8] font-mono-code pl-1.5 border-l border-[#2d2244]">
            {formatDurationCompact(line.endMs - line.startMs)}
          </span>
        </div>

        {/* Style selector */}
        <div className="flex items-center bg-[#1b142a] rounded-md">
          <select
            value={line.style}
            onChange={(e) => updateLine(activeIndex, { style: e.target.value }, true)}
            title="Satır Stili"
            className="bg-transparent text-[#f4effa] px-2.5 py-1.5 outline-none cursor-pointer max-w-[150px]"
          >
            {doc.styles.map((s) => (
              <option key={s.name} value={s.name} className="bg-[#1b142a]">
                {s.name}
              </option>
            ))}
            {!doc.styles.some((s) => s.name === line.style) && (
              <option value={line.style} className="bg-[#1b142a]">
                {line.style}
              </option>
            )}
          </select>
          <button
            onClick={onOpenStyleManager}
            title="Yazı Stillerini Düzenle"
            className="p-1.5 text-[#a78bfa] hover:text-white border-l border-[#2a1f42] cursor-pointer"
          >
            <Palette className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Actor */}
        <input
          list="richsub-actors"
          value={line.actor}
          placeholder="Karakter / Aktör..."
          onChange={(e) => updateLine(activeIndex, { actor: e.target.value })}
          className="flex-1 min-w-[110px] px-2.5 py-1.5 rounded-md bg-[#1b142a] text-[#f4effa] outline-none placeholder:text-[#5e4f7d]"
        />
        <datalist id="richsub-actors">
          {uniqueActors.map((a) => (
            <option key={a} value={a} />
          ))}
        </datalist>

        <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-[#1b142a] text-[#c7bce0] cursor-pointer hover:text-white">
          <input
            type="checkbox"
            checked={line.isComment}
            onChange={(e) => updateLine(activeIndex, { isComment: e.target.checked }, true)}
            className="accent-[#8b5cf6]"
          />
          <span>Yorum</span>
        </label>
      </div>

      {/* Automatic Redakte & Translation Assistant Box */}
      {redakteMode && (
        <div className="rounded-lg bg-[#191227] border border-[#342652] p-2.5 flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <div className="flex items-center gap-2 min-w-0">
              <span className="px-1.5 py-0.5 rounded bg-[#8b5cf6]/25 text-[#c4b5fd] font-semibold text-[10px]">
                Redakte
              </span>
              <span className="text-[#9b8eb3] truncate">
                {referenceFileName || 'Eşitlendi'}
              </span>
              {reviewedIds.size > 0 && (
                <span className="text-[10px] text-emerald-300 font-mono-code shrink-0">
                  ✓ {reviewedIds.size}/{doc.events.length}
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                onClick={approveAndNext}
                className="inline-flex items-center gap-1 px-2 py-1 rounded bg-emerald-500/20 hover:bg-emerald-500/35 text-emerald-300 transition cursor-pointer font-medium"
                title="Bu satırı onayla ve sonrakine geç (Ctrl+Enter)"
              >
                <CheckCircle2 className="w-3 h-3" /> Onayla
              </button>
              {issueLineIndices.length > 0 && (
                <button
                  onClick={jumpToNextIssue}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded bg-amber-500/20 hover:bg-amber-500/35 text-amber-300 transition cursor-pointer font-medium"
                  title="Sorun tespit edilen bir sonraki satıra atla"
                >
                  <SkipForward className="w-3 h-3" /> Sorun ({issueLineIndices.length})
                </button>
              )}
              <button
                onClick={onOpenReference}
                className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#241a38] hover:bg-[#32244d] text-[#d8ccf0] transition cursor-pointer"
                title="Farklı bir orijinal/İngilizce referans dosyası aç"
              >
                <FolderOpen className="w-3 h-3" /> Orijinal Aç
              </button>
              {refLine && (
                <>
                  <button
                    onClick={() => setShowDiffInRedakte(!showDiffInRedakte)}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded transition cursor-pointer ${
                      showDiffInRedakte ? 'bg-[#8b5cf6]/35 text-white' : 'bg-[#241a38] text-[#9b8eb3]'
                    }`}
                    title="Sadece gerçek kelime değişikliklerini göster"
                  >
                    <FileDiff className="w-3 h-3" /> Diff
                  </button>
                  <button
                    onClick={() => updateLine(activeIndex, { text: refLine.text }, true)}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#241a38] hover:bg-[#8b5cf6]/30 text-[#c4b5fd] transition cursor-pointer"
                    title="Referans satırı editöre geri yükle (Insert)"
                  >
                    <Copy className="w-3 h-3" /> Geri Al
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Synced reference text */}
          {refLine && (
            <div className="text-[13px] text-[#d7cce8] bg-[#110c1c] rounded px-2.5 py-1.5 font-mono-code leading-relaxed whitespace-pre-wrap break-words">
              {stripAssTags(refLine.text).replace(/\\N/g, '\n')}
            </div>
          )}

          {/* Smart Word Diff (only appears when real wording changed) */}
          {diffTokens && (
            <div className="text-[12px] bg-[#0f0a18] rounded px-2.5 py-1 leading-relaxed flex flex-wrap gap-0.5">
              {diffTokens.map((tok, i) => (
                <span
                  key={i}
                  className={
                    tok.type === 'removed'
                      ? 'bg-rose-500/20 text-rose-300 line-through px-0.5 rounded'
                      : tok.type === 'added'
                        ? 'bg-emerald-500/20 text-emerald-300 px-0.5 rounded font-medium'
                        : 'text-[#a394bd]'
                  }
                >
                  {tok.text}
                </span>
              ))}
            </div>
          )}

          {/* Automatic Issue Detector */}
          {redakteIssues.length > 0 ? (
            <div className="space-y-1 pt-0.5">
              {redakteIssues.map((issue) => (
                <div
                  key={issue.id}
                  className={`flex items-center justify-between gap-2 px-2.5 py-1 rounded text-[11px] ${
                    issue.severity === 'error'
                      ? 'bg-rose-500/15 text-rose-200 border border-rose-500/30'
                      : 'bg-amber-500/15 text-amber-200 border border-amber-500/25'
                  }`}
                >
                  <span className="flex items-center gap-1.5 min-w-0">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{issue.message}</span>
                  </span>
                  {issue.fixText && (
                    <button
                      onClick={() => updateLine(activeIndex, { text: issue.fixText!(line.text) }, true)}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#8b5cf6] hover:bg-[#7c3aed] text-white text-[10px] font-medium shrink-0 cursor-pointer"
                    >
                      <Wand2 className="w-3 h-3" /> Düzelt
                    </button>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <div className="text-[11px] text-emerald-300/80 flex items-center gap-1.5 px-1">
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>Bu satırda yazım veya zamanlama hatası görünmüyor.</span>
            </div>
          )}
        </div>
      )}

      {/* Compact Essential Formatting Bar + Metrics */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <button
            onClick={() => insertAroundSelection('{\\i1}', '{\\i0}')}
            title="İtalik"
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#1b142a] hover:bg-[#2a1f42] text-[#e9e0f8] text-[11px] cursor-pointer"
          >
            <Italic className="w-3 h-3 text-[#a78bfa]" /> İtalik
          </button>
          <button
            onClick={() => insertAroundSelection('{\\b1}', '{\\b0}')}
            title="Kalın"
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#1b142a] hover:bg-[#2a1f42] text-[#e9e0f8] text-[11px] cursor-pointer"
          >
            <Bold className="w-3 h-3 text-[#a78bfa]" /> Kalın
          </button>
          <button
            onClick={() => insertAroundSelection('{\\an8}')}
            title="Ekran Üstü (\\an8)"
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#1b142a] hover:bg-[#2a1f42] text-[#e9e0f8] text-[11px] cursor-pointer"
          >
            <AlignCenter className="w-3 h-3 text-[#f472b6]" /> Üst
          </button>
          <button
            onClick={() => insertAroundSelection('\\N')}
            title="Satır Kır (Shift+Enter)"
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#1b142a] hover:bg-[#2a1f42] text-[#fbbf24] text-[11px] font-mono-code cursor-pointer"
          >
            <WrapText className="w-3 h-3" /> \N
          </button>
        </div>

        {metrics && (
          <div className="flex items-center gap-1.5 text-[11px] font-mono-code">
            <span className={`px-2 py-0.5 rounded font-medium ${cpsBadgeClass}`}>
              {metrics.cps} CPS
            </span>
            <span
              className={`px-2 py-0.5 rounded ${
                metrics.lenWarn ? 'bg-amber-500/20 text-amber-300' : 'bg-[#1b142a] text-[#9b8eb3]'
              }`}
            >
              {metrics.maxLineChars} krk
            </span>
          </div>
        )}
      </div>

      {/* Clean Syntax-Highlighted Edit Box */}
      <div className="relative flex-1 min-h-[110px] rounded-lg bg-[#0d0916] border border-[#2f234a] focus-within:border-[#8b5cf6] transition overflow-hidden">
        <div
          ref={highlightRef}
          aria-hidden="true"
          className="absolute inset-0 p-3.5 font-mono-code text-[15px] leading-6 whitespace-pre-wrap break-words pointer-events-none overflow-hidden"
        >
          {tokens.map((t, i) => (
            <span key={i} className={TOKEN_CLASSES[t.type] || 'text-[#f4effa]'}>
              {t.value}
            </span>
          ))}
          {line.text.endsWith('\n') ? ' ' : ''}
        </div>

        <textarea
          ref={textareaRef}
          value={line.text}
          onChange={(e) => updateLine(activeIndex, { text: e.target.value })}
          onKeyDown={handleTextareaKeyDown}
          onScroll={handleScrollSync}
          spellCheck={false}
          placeholder="Altyazı metnini buraya yaz... (Enter: sonraki satır, Shift+Enter: \N)"
          className="relative w-full h-full p-3.5 bg-transparent text-transparent caret-[#f472b6] font-mono-code text-[15px] leading-6 resize-none outline-none whitespace-pre-wrap break-words"
        />
      </div>
    </div>
  );
};
