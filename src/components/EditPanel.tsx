import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  AlignCenter,
  Bold,
  BookA,
  BookOpen,
  CheckCircle2,
  Code2,
  Copy,
  FileDiff,
  FolderOpen,
  Italic,
  Palette,
  Plus,
  RefreshCw,
  Search,
  SkipForward,
  Strikethrough,
  Underline,
  Wand2,
  WrapText,
  X,
} from 'lucide-react';
import type { TdkLookupResult } from '../../electron/preload';
import {
  computeLineMetrics,
  computeWordDiff,
  hasMeaningfulTextChange,
  stripAssTags,
} from '../core/assMetrics';
import {
  assOverrideBgrToHex,
  hexToAssOverrideBgr,
  readLeadingTag,
  removeLeadingTag,
  upsertLeadingTag,
} from '../core/assTagEditor';
import { RECOMMENDED_SUBTITLE_FONTS } from '../core/presets';
import {
  analyzeLineForRedakte,
  hasRichPanelTimingMismatch,
  replaceWordOutsideTags,
} from '../core/turkishRedakte';
import { tokenizeAssText } from '../core/assSyntax';
import { formatAssTime, formatDurationCompact, parseAssTime } from '../core/timeUtils';
import { findReferenceLine, useSubtitleStore } from '../store/useSubtitleStore';
import { AudioTimeline } from './AudioTimeline';

interface EditPanelProps {
  onOpenStyleManager: () => void;
  onOpenReference: () => void;
  onOpenAssTags: () => void;
  onOpenTureng: (initialQuery?: string) => void;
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

export const EditPanel: React.FC<EditPanelProps> = ({
  onOpenStyleManager,
  onOpenReference,
  onOpenAssTags,
  onOpenTureng,
}) => {
  const doc = useSubtitleStore((s) => s.doc);
  const activeIndex = useSubtitleStore((s) => s.activeIndex);
  const redakteMode = useSubtitleStore((s) => s.redakteMode);
  const showDiffInRedakte = useSubtitleStore((s) => s.showDiffInRedakte);
  const referenceLines = useSubtitleStore((s) => s.referenceLines);
  const referenceFileName = useSubtitleStore((s) => s.referenceFileName);
  const reviewedIds = useSubtitleStore((s) => s.reviewedIds);
  const tdkHitsByLineId = useSubtitleStore((s) => s.tdkHitsByLineId);
  const tdkScanning = useSubtitleStore((s) => s.tdkScanning);

  const updateLine = useSubtitleStore((s) => s.updateLine);
  const insertLine = useSubtitleStore((s) => s.insertLine);
  const selectIndex = useSubtitleStore((s) => s.selectIndex);
  const stepActiveLine = useSubtitleStore((s) => s.stepActiveLine);
  const requestSeek = useSubtitleStore((s) => s.requestSeek);
  const setRenderPreviewOverride = useSubtitleStore((s) => s.setRenderPreviewOverride);
  const setShowDiffInRedakte = useSubtitleStore((s) => s.setShowDiffInRedakte);
  const approveAndNext = useSubtitleStore((s) => s.approveAndNext);
  const syncRichPanelTimings = useSubtitleStore((s) => s.syncRichPanelTimings);
  const setTdkHitsByLineId = useSubtitleStore((s) => s.setTdkHitsByLineId);
  const setTdkHitsForLine = useSubtitleStore((s) => s.setTdkHitsForLine);
  const setTdkScanning = useSubtitleStore((s) => s.setTdkScanning);
  const setToast = useSubtitleStore((s) => s.setToast);

  const line = doc.events[activeIndex];
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const highlightRef = useRef<HTMLDivElement | null>(null);
  const fnBtnRef = useRef<HTMLButtonElement | null>(null);

  const [startDraft, setStartDraft] = useState('');
  const [endDraft, setEndDraft] = useState('');
  const [fnOpen, setFnOpen] = useState(false);
  const [fnPos, setFnPos] = useState<{ left: number; top: number }>({ left: 100, top: 100 });
  const [systemFonts, setSystemFonts] = useState<string[]>(RECOMMENDED_SUBTITLE_FONTS);
  const [fnDraft, setFnDraft] = useState('');
  const [fsDraft, setFsDraft] = useState('');
  const [tdkStatus, setTdkStatus] = useState<{ loaded: boolean; wordCount: number; userWordCount: number } | null>(null);
  const [tdkLookupOpen, setTdkLookupOpen] = useState(false);
  const [tdkQuery, setTdkQuery] = useState('');
  const [tdkLookupLoading, setTdkLookupLoading] = useState(false);
  const [tdkLookupResult, setTdkLookupResult] = useState<TdkLookupResult | null>(null);

  const runFullTdkScan = useCallback(async () => {
    if (!window.richsub?.dictCheckBatch) return;
    setTdkScanning(true);
    try {
      const events = useSubtitleStore.getState().doc.events;
      const items = events
        .filter((ev) => !ev.isComment && !/^richpanel/i.test(ev.actor) && ev.style.toLowerCase() !== 'richpanel')
        .map((ev) => ({ id: ev.id, text: ev.text }));
      const [status, batch] = await Promise.all([
        window.richsub.dictStatus?.(),
        window.richsub.dictCheckBatch(items),
      ]);
      if (status) setTdkStatus(status);
      setTdkHitsByLineId(batch || {});
    } catch {
      // ignore
    } finally {
      setTdkScanning(false);
    }
  }, [setTdkHitsByLineId, setTdkScanning]);

  // Run full TDK scan automatically when Redakte mode opens
  useEffect(() => {
    if (!redakteMode) return;
    runFullTdkScan();
  }, [redakteMode, runFullTdkScan]);

  // Live debounced TDK check on active line text
  useEffect(() => {
    if (!redakteMode || !line || line.isComment || !window.richsub?.dictCheckLine) return;
    if (/^richpanel/i.test(line.actor) || line.style.toLowerCase() === 'richpanel') return;
    const lineId = line.id;
    const text = line.text;
    const timer = window.setTimeout(() => {
      window.richsub
        .dictCheckLine(text)
        .then((hits) => {
          setTdkHitsForLine(lineId, hits || []);
        })
        .catch(() => {});
    }, 160);
    return () => window.clearTimeout(timer);
  }, [redakteMode, line?.id, line?.text, line?.isComment, line?.actor, line?.style, setTdkHitsForLine]);

  const handleLookupTdk = async (wordToSearch?: string) => {
    const q = (wordToSearch ?? tdkQuery).trim();
    if (!q || !window.richsub?.dictLookupTdk) return;
    setTdkQuery(q);
    setTdkLookupOpen(true);
    setTdkLookupLoading(true);
    try {
      const res = await window.richsub.dictLookupTdk(q);
      setTdkLookupResult(res);
    } catch {
      setTdkLookupResult(null);
    } finally {
      setTdkLookupLoading(false);
    }
  };

  const handleAddWordToDict = async (word: string) => {
    if (!window.richsub?.dictAddWord) return;
    const res = await window.richsub.dictAddWord(word);
    if (res.ok) {
      setTdkStatus((prev) => (prev ? { ...prev, userWordCount: res.userWordCount } : prev));
      setToast(`"${word}" özel sözlüğe eklendi`);
      runFullTdkScan();
    }
  };

  useEffect(() => {
    window.richsub?.listSystemFonts?.().then((fonts) => {
      if (fonts && fonts.length > 0) setSystemFonts(fonts);
    }).catch(() => {});
  }, []);

  useEffect(() => {
    if (line) {
      setStartDraft(formatAssTime(line.startMs));
      setEndDraft(formatAssTime(line.endMs));
    }
  }, [line?.id, line?.startMs, line?.endMs]);

  const orderedFonts = useMemo(() => {
    const rec = RECOMMENDED_SUBTITLE_FONTS.filter((f) => systemFonts.includes(f) || f === 'Open Sans SemiBold');
    const rest = systemFonts.filter((f) => !rec.includes(f));
    return { rec, rest };
  }, [systemFonts]);

  const uniqueActors = useMemo(() => {
    const s = new Set<string>();
    for (const ev of doc.events) {
      if (ev.actor) s.add(ev.actor);
    }
    return Array.from(s).sort();
  }, [doc.events]);

  const metrics = useMemo(() => (line ? computeLineMetrics(line) : null), [line]);
  const redakteIssues = useMemo(() => (line ? analyzeLineForRedakte(line) : []), [line]);
  const panelMismatch = useMemo(() => hasRichPanelTimingMismatch(doc.events), [doc.events]);

  // Filter out TDK dictionary hits that are already covered by an explicit TURKISH_TYPO_MAP rule
  const activeTdkHits = useMemo(() => {
    if (!line) return [];
    const raw = tdkHitsByLineId[line.id] || [];
    if (raw.length === 0) return [];
    const coveredWords = new Set(
      redakteIssues
        .filter((i) => i.category === 'yazim')
        .map((i) => i.message.toLocaleLowerCase('tr-TR'))
    );
    return raw.filter((h) => {
      const low = h.word.toLocaleLowerCase('tr-TR');
      for (const msg of coveredWords) {
        if (msg.includes(`"${low}"`)) return false;
      }
      return true;
    });
  }, [line, tdkHitsByLineId, redakteIssues]);

  const issueLineIndices = useMemo(() => {
    if (!redakteMode) return [] as number[];
    const list: number[] = [];
    for (let i = 0; i < doc.events.length; i++) {
      const ev = doc.events[i];
      if (analyzeLineForRedakte(ev).length > 0 || (tdkHitsByLineId[ev.id]?.length ?? 0) > 0) {
        list.push(i);
      }
    }
    return list;
  }, [redakteMode, doc.events, tdkHitsByLineId]);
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

  // Read current line's style defaults & inline color/font overrides
  const activeStyleObj = useMemo(
    () => doc.styles.find((s) => s.name === line?.style) ?? doc.styles[0],
    [doc.styles, line?.style]
  );

  const curColor1 = useMemo(() => {
    const ov = line ? readLeadingTag(line.text, '1c') : null;
    if (ov) return assOverrideBgrToHex(ov);
    return activeStyleObj ? assOverrideBgrToHex(`&H${activeStyleObj.primaryColour.slice(-6)}&`) : '#FFFFFF';
  }, [line?.text, activeStyleObj]);

  const curColor2 = useMemo(() => {
    const ov = line ? readLeadingTag(line.text, '2c') : null;
    if (ov) return assOverrideBgrToHex(ov);
    return '#FF0000';
  }, [line?.text]);

  const curColor3 = useMemo(() => {
    const ov = line ? readLeadingTag(line.text, '3c') : null;
    if (ov) return assOverrideBgrToHex(ov);
    return activeStyleObj ? assOverrideBgrToHex(`&H${activeStyleObj.outlineColour.slice(-6)}&`) : '#000000';
  }, [line?.text, activeStyleObj]);

  const curColor4 = useMemo(() => {
    const ov = line ? readLeadingTag(line.text, '4c') : null;
    if (ov) return assOverrideBgrToHex(ov);
    return '#000000';
  }, [line?.text]);

  if (!line) {
    return (
      <div className="flex flex-col h-full bg-[#130e1e]">
        <AudioTimeline />
        <div className="flex-1 flex items-center justify-center text-sm text-[#7c6e98]">
          Düzenlemek için bir satır seçin.
        </div>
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

  const closeFnPopover = () => {
    setFnOpen(false);
    setRenderPreviewOverride(null);
  };

  const previewFnFs = (nextFont: string, nextSize: string) => {
    if (!line) return;
    let preview = line.text;
    if (nextFont.trim()) preview = upsertLeadingTag(preview, 'fn', nextFont.trim());
    if (nextSize.trim() && Number(nextSize) > 0) preview = upsertLeadingTag(preview, 'fs', String(Number(nextSize)));
    setRenderPreviewOverride({ lineIndex: activeIndex, text: preview });
    const st = useSubtitleStore.getState();
    if (st.currentTimeMs < line.startMs || st.currentTimeMs >= line.endMs) {
      requestSeek(Math.round((line.startMs + line.endMs) / 2));
    }
  };

  const openFnPopover = () => {
    if (fnOpen) {
      closeFnPopover();
      return;
    }
    const rect = fnBtnRef.current?.getBoundingClientRect();
    if (rect) {
      const popW = 304;
      const popH = 240;
      const left = Math.max(8, Math.min(window.innerWidth - popW - 8, rect.left));
      const belowTop = rect.bottom + 6;
      const top =
        belowTop + popH <= window.innerHeight - 8
          ? belowTop
          : Math.max(8, rect.top - popH - 6);
      setFnPos({ left, top });
    }
    setFnDraft(readLeadingTag(line.text, 'fn') || activeStyleObj?.fontname || 'Open Sans SemiBold');
    setFsDraft(readLeadingTag(line.text, 'fs') || String(activeStyleObj?.fontsize || 68));
    setFnOpen(true);
  };

  const resetFnFs = () => {
    const cleaned = removeLeadingTag(removeLeadingTag(line.text, 'fn'), 'fs');
    setRenderPreviewOverride(null);
    updateLine(activeIndex, { text: cleaned }, true);
    setFnOpen(false);
  };

  const applyFnFs = (applyFont: boolean, applySize: boolean) => {
    let next = line.text;
    if (applyFont && fnDraft.trim()) {
      next = upsertLeadingTag(next, 'fn', fnDraft.trim());
    }
    if (applySize && fsDraft.trim() && Number(fsDraft) > 0) {
      next = upsertLeadingTag(next, 'fs', String(Number(fsDraft)));
    }
    setRenderPreviewOverride(null);
    updateLine(activeIndex, { text: next }, true);
    setFnOpen(false);
  };

  const applyInlineColor = (tag: '1c' | '2c' | '3c' | '4c', hex: string) => {
    const next = upsertLeadingTag(line.text, tag, hexToAssOverrideBgr(hex));
    updateLine(activeIndex, { text: next }, true);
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
    <div className="flex flex-col h-full bg-[#130e1e] overflow-hidden">
      {/* Aegisub-Style Audio Spectrum & Waveform Timing Panel */}
      <AudioTimeline />

      {/* Edit Controls + Redakte + Text Box */}
      <div className="flex-1 min-h-0 flex flex-col p-2.5 gap-2 overflow-y-auto">
        {/* Row 1: Timing + Style + Actor + Comment */}
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <div className="flex items-center gap-1.5 bg-[#1b142a] rounded-md px-2 py-1">
            <input
              value={startDraft}
              onChange={(e) => setStartDraft(e.target.value)}
              onBlur={commitStart}
              onKeyDown={(e) => e.key === 'Enter' && commitStart()}
              title="Başlangıç Zamanı"
              className="w-[74px] bg-transparent text-[#f4effa] font-mono-code outline-none"
            />
            <span className="text-[#5c4a82]">→</span>
            <input
              value={endDraft}
              onChange={(e) => setEndDraft(e.target.value)}
              onBlur={commitEnd}
              onKeyDown={(e) => e.key === 'Enter' && commitEnd()}
              title="Bitiş Zamanı"
              className="w-[74px] bg-transparent text-[#f4effa] font-mono-code outline-none"
            />
            <span className="text-[10px] text-[#8d7fa8] font-mono-code pl-1.5 border-l border-[#2d2244]">
              {formatDurationCompact(line.endMs - line.startMs)}
            </span>
          </div>

          <div className="flex items-center bg-[#1b142a] rounded-md">
            <select
              value={line.style}
              onChange={(e) => updateLine(activeIndex, { style: e.target.value }, true)}
              title="Satır Stili"
              className="bg-transparent text-[#f4effa] px-2 py-1 outline-none cursor-pointer max-w-[135px]"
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

          <input
            list="richsub-actors"
            value={line.actor}
            placeholder="Aktör..."
            onChange={(e) => updateLine(activeIndex, { actor: e.target.value })}
            className="flex-1 min-w-[95px] px-2 py-1 rounded-md bg-[#1b142a] text-[#f4effa] outline-none placeholder:text-[#5e4f7d]"
          />
          <datalist id="richsub-actors">
            {uniqueActors.map((a) => (
              <option key={a} value={a} />
            ))}
          </datalist>

          <label className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#1b142a] text-[#c7bce0] cursor-pointer hover:text-white">
            <input
              type="checkbox"
              checked={line.isComment}
              onChange={(e) => updateLine(activeIndex, { isComment: e.target.checked }, true)}
              className="accent-[#8b5cf6]"
            />
            <span>Yorum</span>
          </label>
        </div>

        {/* Row 2: Per-Line Formatting Bar (B I U S fn + 1c 2c 3c 4c colors + Üst + \N + CPS) */}
        <div className="flex flex-wrap items-center justify-between gap-1.5 relative">
          <div className="flex flex-wrap items-center gap-1">
            {/* B / I / U / S */}
            <div className="flex items-center rounded-md bg-[#1b142a] overflow-hidden">
              <button
                onClick={() => insertAroundSelection('{\\b1}', '{\\b0}')}
                title="Kalın (\\b1)"
                className="p-1.5 hover:bg-[#2a1f42] text-[#e9e0f8] cursor-pointer"
              >
                <Bold className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => insertAroundSelection('{\\i1}', '{\\i0}')}
                title="İtalik (\\i1)"
                className="p-1.5 hover:bg-[#2a1f42] text-[#e9e0f8] border-l border-[#281e3d] cursor-pointer"
              >
                <Italic className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => insertAroundSelection('{\\u1}', '{\\u0}')}
                title="Altı Çizili (\\u1)"
                className="p-1.5 hover:bg-[#2a1f42] text-[#e9e0f8] border-l border-[#281e3d] cursor-pointer"
              >
                <Underline className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => insertAroundSelection('{\\s1}', '{\\s0}')}
                title="Üstü Çizili (\\s1)"
                className="p-1.5 hover:bg-[#2a1f42] text-[#e9e0f8] border-l border-[#281e3d] cursor-pointer"
              >
                <Strikethrough className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Per-line Font & Size (fn / fs) Popover Button */}
            <div className="relative">
              <button
                ref={fnBtnRef}
                onClick={openFnPopover}
                title="Satıra Özel Yazı Tipi (\\fn) ve Boyut (\\fs)"
                className={`px-2 py-1 rounded-md text-[11px] font-mono-code font-bold transition cursor-pointer ${
                  fnOpen
                    ? 'bg-[#8b5cf6] text-white'
                    : 'bg-[#1b142a] hover:bg-[#2a1f42] text-[#c4b5fd]'
                }`}
              >
                fn
              </button>

              {fnOpen &&
                createPortal(
                  <>
                    <div className="fixed inset-0 z-40" onClick={closeFnPopover} />
                    <div
                      style={{ left: `${fnPos.left}px`, top: `${fnPos.top}px` }}
                      className="fixed z-50 w-[304px] rounded-xl bg-[#191227] border border-[#44316b] shadow-2xl p-3 space-y-2.5 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="font-semibold text-white">Satıra Özel Font &amp; Boyut (\fn / \fs)</div>
                        <button
                          onClick={closeFnPopover}
                          className="text-[#9b8eb3] hover:text-white cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <label className="space-y-1 block">
                        <span className="text-[11px] text-[#9b8eb3]">Yazı Tipi (\fn)</span>
                        <select
                          value={fnDraft}
                          onChange={(e) => {
                            const v = e.target.value;
                            setFnDraft(v);
                            previewFnFs(v, fsDraft);
                          }}
                          className="w-full px-2 py-1.5 rounded bg-[#0e0a16] border border-[#32244e] text-white outline-none cursor-pointer"
                        >
                          {!systemFonts.includes(fnDraft) && !orderedFonts.rec.includes(fnDraft) && (
                            <option value={fnDraft}>{fnDraft}</option>
                          )}
                          <optgroup label="Önerilen">
                            {orderedFonts.rec.map((f) => (
                              <option key={`r-${f}`} value={f}>{f}</option>
                            ))}
                          </optgroup>
                          <optgroup label="Sistem Fontları">
                            {orderedFonts.rest.map((f) => (
                              <option key={`s-${f}`} value={f}>{f}</option>
                            ))}
                          </optgroup>
                        </select>
                      </label>

                      <label className="space-y-1 block">
                        <span className="text-[11px] text-[#9b8eb3]">Yazı Boyutu (\fs)</span>
                        <div className="flex items-center gap-2">
                          <input
                            type="range"
                            min={10}
                            max={140}
                            value={Number(fsDraft) || 48}
                            onChange={(e) => {
                              const v = e.target.value;
                              setFsDraft(v);
                              previewFnFs(fnDraft, v);
                            }}
                            className="flex-1 accent-[#8b5cf6]"
                          />
                          <input
                            type="number"
                            min={6}
                            max={300}
                            value={fsDraft}
                            onChange={(e) => {
                              const v = e.target.value;
                              setFsDraft(v);
                              previewFnFs(fnDraft, v);
                            }}
                            className="w-16 px-2 py-1 rounded bg-[#0e0a16] border border-[#32244e] text-white font-mono-code text-center outline-none"
                          />
                        </div>
                      </label>

                      <div className="flex items-center gap-1.5 pt-1">
                        <button
                          onClick={() => applyFnFs(true, false)}
                          className="flex-1 py-1.5 rounded bg-[#241b38] hover:bg-[#32254d] text-[#d8ccf0] text-[11px] cursor-pointer"
                        >
                          Sadece Font
                        </button>
                        <button
                          onClick={() => applyFnFs(false, true)}
                          className="flex-1 py-1.5 rounded bg-[#241b38] hover:bg-[#32254d] text-[#d8ccf0] text-[11px] cursor-pointer"
                        >
                          Sadece Boyut
                        </button>
                        <button
                          onClick={() => applyFnFs(true, true)}
                          className="flex-1 py-1.5 rounded bg-[#8b5cf6] hover:bg-[#7c3aed] text-white font-semibold text-[11px] cursor-pointer"
                        >
                          Uygula
                        </button>
                      </div>
                      <div className="flex items-center justify-between text-[10px] text-[#8d7fa8] pt-0.5">
                        <span>Sol videoda canlı önizlenir</span>
                        <button
                          onClick={resetFnFs}
                          className="text-rose-300 hover:text-rose-200 underline cursor-pointer"
                        >
                          \fn / \fs Sıfırla
                        </button>
                      </div>
                    </div>
                  </>,
                  document.body
                )}
            </div>

            {/* 4 Per-Line Color Overrides (1c, 2c, 3c, 4c — like Aegisub AB buttons!) */}
            <div className="flex items-center rounded-md bg-[#1b142a] overflow-hidden">
              {(
                [
                  { tag: '1c', label: '1c', title: 'Satır Yazı Rengi (\\1c)', hex: curColor1 },
                  { tag: '2c', label: '2c', title: 'Satır İkincil Renk (\\2c)', hex: curColor2 },
                  { tag: '3c', label: '3c', title: 'Satır Kontur Rengi (\\3c)', hex: curColor3 },
                  { tag: '4c', label: '4c', title: 'Satır Gölge Rengi (\\4c)', hex: curColor4 },
                ] as const
              ).map((c, idx) => (
                <label
                  key={c.tag}
                  title={c.title}
                  className={`relative px-1.5 py-1 hover:bg-[#2a1f42] flex items-center gap-1 cursor-pointer ${
                    idx > 0 ? 'border-l border-[#281e3d]' : ''
                  }`}
                >
                  <span
                    className="w-2.5 h-2.5 rounded-xs border border-white/40 shrink-0"
                    style={{ backgroundColor: c.hex }}
                  />
                  <span className="text-[10px] font-mono-code text-[#d7cce8]">{c.label}</span>
                  <input
                    type="color"
                    value={c.hex}
                    onChange={(e) => applyInlineColor(c.tag, e.target.value)}
                    className="absolute inset-0 opacity-0 w-full h-full cursor-pointer"
                  />
                </label>
              ))}
            </div>

            <button
              onClick={() => updateLine(activeIndex, { text: upsertLeadingTag(line.text, 'an', '8') }, true)}
              title="Ekran Üstü (\\an8)"
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#1b142a] hover:bg-[#2a1f42] text-[#e9e0f8] text-[11px] cursor-pointer"
            >
              <AlignCenter className="w-3 h-3 text-[#f472b6]" /> Üst
            </button>
            <button
              onClick={() => insertAroundSelection('\\N')}
              title="Satır Kır (Shift+Enter)"
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#1b142a] hover:bg-[#2a1f42] text-[#fbbf24] text-[11px] font-mono-code cursor-pointer"
            >
              <WrapText className="w-3 h-3" /> \N
            </button>
            <button
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => insertAroundSelection(',')}
              title="İmlecin olduğu yere virgül (,) ekle"
              className="inline-flex items-center justify-center px-2 py-1 rounded-md bg-[#1b142a] hover:bg-[#2a1f42] text-[#e9e0f8] text-xs font-mono-code font-bold cursor-pointer"
            >
              ,
            </button>
            <button
              onClick={onOpenAssTags}
              title="ASS / Aegisub Etiketleri ve İşlevleri Paneli"
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#231536] hover:bg-[#311d4c] text-[#fbcfe8] text-[11px] font-medium cursor-pointer"
            >
              <Code2 className="w-3 h-3 text-[#f472b6]" /> Kodlar
            </button>
          </div>

          {metrics && (
            <div className="flex items-center gap-1 text-[11px] font-mono-code">
              <span className={`px-1.5 py-0.5 rounded font-medium ${cpsBadgeClass}`}>
                {metrics.cps} CPS
              </span>
              <span
                className={`px-1.5 py-0.5 rounded ${
                  metrics.lenWarn ? 'bg-amber-500/20 text-amber-300' : 'bg-[#1b142a] text-[#9b8eb3]'
                }`}
              >
                {metrics.maxLineChars} krk
              </span>
            </div>
          )}
        </div>

        {/* Automatic Redakte & Translation Assistant Box */}
        {redakteMode && (
          <div className="rounded-lg bg-[#191227] border border-[#342652] p-2 flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2 text-[11px] flex-wrap">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="px-1.5 py-0.5 rounded bg-[#8b5cf6]/25 text-[#c4b5fd] font-semibold text-[10px]">
                  Redakte · TDK
                </span>
                {tdkStatus?.loaded && (
                  <span
                    title={`TDK/Türkçe sözlük yüklü (${tdkStatus.wordCount.toLocaleString('tr-TR')} kök, ${tdkStatus.userWordCount} özel kelime)`}
                    className="hidden xl:inline text-[10px] text-emerald-300/85 font-mono-code shrink-0"
                  >
                    {Math.round(tdkStatus.wordCount / 1000)}K kök
                  </span>
                )}
                <span className="text-[#9b8eb3] truncate">
                  {referenceFileName || 'Eşitlendi'}
                </span>
                {reviewedIds.size > 0 && (
                  <span className="text-[10px] text-emerald-300 font-mono-code shrink-0">
                    ✓ {reviewedIds.size}/{doc.events.length}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  onClick={approveAndNext}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/20 hover:bg-emerald-500/35 text-emerald-300 transition cursor-pointer font-medium"
                  title="Bu satırı onayla ve sonrakine geç (Ctrl+Enter)"
                >
                  <CheckCircle2 className="w-3 h-3" /> Onayla
                </button>
                {issueLineIndices.length > 0 && (
                  <button
                    onClick={jumpToNextIssue}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500/20 hover:bg-amber-500/35 text-amber-300 transition cursor-pointer font-medium"
                  >
                    <SkipForward className="w-3 h-3" /> Sorun ({issueLineIndices.length})
                  </button>
                )}
                <button
                  onClick={runFullTdkScan}
                  disabled={tdkScanning}
                  title="Tüm dosyayı TDK sözlüğüne göre yeniden tara"
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#241a38] hover:bg-[#32244d] text-[#c4b5fd] disabled:opacity-50 transition cursor-pointer"
                >
                  <RefreshCw className={`w-3 h-3 ${tdkScanning ? 'animate-spin' : ''}`} /> TDK Tara
                </button>
                <button
                  onClick={() => setTdkLookupOpen((v) => !v)}
                  title="TDK Sözlükte kelime ara"
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded transition cursor-pointer ${
                    tdkLookupOpen
                      ? 'bg-[#8b5cf6] text-white'
                      : 'bg-[#241a38] hover:bg-[#32244d] text-[#d8ccf0]'
                  }`}
                >
                  <BookOpen className="w-3 h-3" /> TDK Ara
                </button>
                <button
                  onClick={() => {
                    const el = textareaRef.current;
                    const sel =
                      el && el.selectionEnd > el.selectionStart
                        ? line.text.slice(el.selectionStart, el.selectionEnd).trim()
                        : '';
                    onOpenTureng(sel);
                  }}
                  title="Tureng İngilizce–Türkçe Sözlükte ara (metinde seçili kelime varsa otomatik arar)"
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#241a38] hover:bg-[#0ea5e9]/30 text-[#7dd3fc] transition cursor-pointer"
                >
                  <BookA className="w-3 h-3" /> Tureng
                </button>
                <button
                  onClick={onOpenReference}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#241a38] hover:bg-[#32244d] text-[#d8ccf0] transition cursor-pointer"
                >
                  <FolderOpen className="w-3 h-3" /> Orijinal
                </button>
                {refLine && (
                  <>
                    <button
                      onClick={() => setShowDiffInRedakte(!showDiffInRedakte)}
                      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded transition cursor-pointer ${
                        showDiffInRedakte ? 'bg-[#8b5cf6]/35 text-white' : 'bg-[#241a38] text-[#9b8eb3]'
                      }`}
                    >
                      <FileDiff className="w-3 h-3" />
                    </button>
                    <button
                      onClick={() => updateLine(activeIndex, { text: refLine.text }, true)}
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#241a38] hover:bg-[#8b5cf6]/30 text-[#c4b5fd] transition cursor-pointer"
                      title="Referans metni geri yükle"
                    >
                      <Copy className="w-3 h-3" />
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Inline TDK Dictionary Lookup Box */}
            {tdkLookupOpen && (
              <div className="rounded-md bg-[#110c1c] border border-[#342652] p-2 space-y-1.5 text-[11px]">
                <div className="flex items-center gap-1.5">
                  <Search className="w-3.5 h-3.5 text-[#a78bfa] shrink-0" />
                  <input
                    value={tdkQuery}
                    onChange={(e) => setTdkQuery(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && handleLookupTdk()}
                    placeholder="TDK Sözlükte kelime ara (örn. yalnız, unvan, fark etmek)..."
                    className="flex-1 bg-transparent text-white outline-none placeholder:text-[#6b5d8a]"
                  />
                  <button
                    onClick={() => handleLookupTdk()}
                    disabled={tdkLookupLoading}
                    className="px-2 py-0.5 rounded bg-[#8b5cf6] hover:bg-[#7c3aed] text-white text-[10px] font-medium cursor-pointer"
                  >
                    {tdkLookupLoading ? 'Aranıyor...' : 'Ara'}
                  </button>
                  <button
                    onClick={() => setTdkLookupOpen(false)}
                    className="text-[#8d7fa8] hover:text-white cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                {tdkLookupResult && (
                  <div className="pt-1 border-t border-[#261d38] space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={
                          tdkLookupResult.inOfflineTdk ? 'text-emerald-300 font-medium' : 'text-rose-300 font-medium'
                        }
                      >
                        {tdkLookupResult.inOfflineTdk
                          ? `✓ "${tdkLookupResult.word}" TDK sözlüğünde doğru yazılmış.`
                          : `✗ "${tdkLookupResult.word}" TDK sözlüğünde bulunamadı.`}
                      </span>
                      <span className="text-[10px] text-[#7c6e98]">
                        {tdkLookupResult.onlineAvailable ? 'TDK Canlı + Yerel' : 'Yerel TDK Sözlük'}
                      </span>
                    </div>
                    {tdkLookupResult.suggestions.length > 0 && (
                      <div className="flex items-center flex-wrap gap-1">
                        <span className="text-[#9b8eb3]">Öneriler:</span>
                        {tdkLookupResult.suggestions.map((sug) => (
                          <button
                            key={sug}
                            onClick={() => handleLookupTdk(sug)}
                            className="px-1.5 py-0.5 rounded bg-[#241a38] hover:bg-[#8b5cf6]/35 text-[#e9e0f8] cursor-pointer"
                          >
                            {sug}
                          </button>
                        ))}
                      </div>
                    )}
                    {tdkLookupResult.meanings.length > 0 && (
                      <div className="space-y-0.5 text-[#d7cce8] max-h-24 overflow-y-auto">
                        {tdkLookupResult.meanings.map((m) => (
                          <div key={m.order} className="leading-snug">
                            <span className="text-[#a78bfa] font-mono-code mr-1">{m.order}.</span>
                            {m.meaning}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* RichPanel timing desync alert */}
            {panelMismatch && (
              <div className="flex items-center justify-between gap-2 px-2 py-1 rounded text-[11px] bg-amber-500/15 text-amber-200 border border-amber-500/30">
                <span className="flex items-center gap-1.5 min-w-0">
                  <AlertTriangle className="w-3 h-3 shrink-0 text-amber-300" />
                  <span className="truncate">
                    RichPanel zaman uyumsuzluğu tespit edildi (bir satır diğerlerinden önce bitiyor).
                  </span>
                </span>
                <button
                  onClick={syncRichPanelTimings}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500/25 hover:bg-amber-500/40 text-amber-100 text-[10px] font-medium shrink-0 cursor-pointer"
                >
                  <Wand2 className="w-3 h-3" /> Paneli Eşitle
                </button>
              </div>
            )}

            {refLine && (
              <div className="text-[12px] text-[#d7cce8] bg-[#110c1c] rounded px-2 py-1 font-mono-code leading-relaxed whitespace-pre-wrap break-words">
                {stripAssTags(refLine.text).replace(/\\N/g, '\n')}
              </div>
            )}

            {diffTokens && (
              <div className="text-[11px] bg-[#0f0a18] rounded px-2 py-1 leading-relaxed flex flex-wrap gap-0.5">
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

            {redakteIssues.length > 0 || activeTdkHits.length > 0 ? (
              <div className="space-y-1 max-h-32 overflow-y-auto pr-0.5">
                {redakteIssues.map((issue) => (
                  <div
                    key={issue.id}
                    className={`flex items-center justify-between gap-2 px-2 py-1 rounded text-[11px] ${
                      issue.severity === 'error'
                        ? 'bg-rose-500/15 text-rose-200 border border-rose-500/30'
                        : 'bg-amber-500/15 text-amber-200 border border-amber-500/25'
                    }`}
                  >
                    <span className="flex items-center gap-1.5 min-w-0">
                      <AlertTriangle className="w-3 h-3 shrink-0" />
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

                {activeTdkHits.map((hit) => (
                  <div
                    key={`tdk-${hit.word}`}
                    className="flex items-center justify-between gap-2 px-2 py-1 rounded text-[11px] bg-fuchsia-500/12 text-fuchsia-100 border border-fuchsia-500/30 flex-wrap"
                  >
                    <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                      <BookOpen className="w-3 h-3 shrink-0 text-fuchsia-300" />
                      <span>
                        TDK: <strong className="text-white">"{hit.word}"</strong>
                      </span>
                      {hit.suggestions.length > 0 ? (
                        <div className="flex items-center gap-1 flex-wrap">
                          <span className="text-fuchsia-300/80">→</span>
                          {hit.suggestions.map((sug) => (
                            <button
                              key={sug}
                              onClick={() =>
                                updateLine(
                                  activeIndex,
                                  { text: replaceWordOutsideTags(line.text, hit.word, sug) },
                                  true
                                )
                              }
                              title={`"${hit.word}" yerine "${sug}" yaz`}
                              className="px-1.5 py-0.5 rounded bg-[#8b5cf6] hover:bg-[#7c3aed] text-white text-[10px] font-medium cursor-pointer"
                            >
                              {sug}
                            </button>
                          ))}
                        </div>
                      ) : (
                        <span className="text-[10px] text-fuchsia-200/75">(TDK sözlükte yok)</span>
                      )}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        onClick={() => handleLookupTdk(hit.word)}
                        title="TDK Sözlükte anlamını kontrol et"
                        className="px-1.5 py-0.5 rounded bg-[#241a38] hover:bg-[#32244d] text-[#d8ccf0] text-[10px] cursor-pointer"
                      >
                        TDK?
                      </button>
                      <button
                        onClick={() => handleAddWordToDict(hit.word)}
                        title="Bu kelimeyi özel sözlüğe ekle (bir daha uyarı vermez)"
                        className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-emerald-500/15 hover:bg-emerald-500/30 text-emerald-200 text-[10px] cursor-pointer"
                      >
                        <Plus className="w-2.5 h-2.5" /> Sözlüğe Ekle
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-[11px] text-emerald-300/80 flex items-center gap-1.5 px-1">
                <CheckCircle2 className="w-3 h-3" />
                <span>Bu satırda TDK yazım veya zamanlama hatası görünmüyor.</span>
              </div>
            )}
          </div>
        )}

        {/* Syntax-Highlighted Edit Box */}
        <div className="relative flex-1 min-h-[82px] rounded-lg bg-[#0d0916] border border-[#2f234a] focus-within:border-[#8b5cf6] transition overflow-hidden">
          <div
            ref={highlightRef}
            aria-hidden="true"
            className="absolute inset-0 p-3 font-mono-code text-[14.5px] leading-6 whitespace-pre-wrap break-words pointer-events-none overflow-hidden"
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
            className="relative w-full h-full p-3 bg-transparent text-transparent caret-[#f472b6] font-mono-code text-[14.5px] leading-6 resize-none outline-none whitespace-pre-wrap break-words"
          />
        </div>
      </div>
    </div>
  );
};
