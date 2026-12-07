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
  Strikethrough,
  Underline,
  Wand2,
  WrapText,
} from 'lucide-react';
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
  upsertLeadingTag,
} from '../core/assTagEditor';
import { RECOMMENDED_SUBTITLE_FONTS } from '../core/presets';
import { analyzeLineForRedakte } from '../core/turkishRedakte';
import { tokenizeAssText } from '../core/assSyntax';
import { formatAssTime, formatDurationCompact, parseAssTime } from '../core/timeUtils';
import { findReferenceLine, useSubtitleStore } from '../store/useSubtitleStore';
import { AudioTimeline } from './AudioTimeline';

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
  const requestSeek = useSubtitleStore((s) => s.requestSeek);
  const setRenderPreviewOverride = useSubtitleStore((s) => s.setRenderPreviewOverride);
  const setShowDiffInRedakte = useSubtitleStore((s) => s.setShowDiffInRedakte);
  const approveAndNext = useSubtitleStore((s) => s.approveAndNext);

  const line = doc.events[activeIndex];
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const highlightRef = useRef<HTMLDivElement | null>(null);

  const [startDraft, setStartDraft] = useState('');
  const [endDraft, setEndDraft] = useState('');
  const [fnOpen, setFnOpen] = useState(false);
  const [systemFonts, setSystemFonts] = useState<string[]>(RECOMMENDED_SUBTITLE_FONTS);
  const [fnDraft, setFnDraft] = useState('');
  const [fsDraft, setFsDraft] = useState('');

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
    setFnDraft(readLeadingTag(line.text, 'fn') || activeStyleObj?.fontname || 'Open Sans SemiBold');
    setFsDraft(readLeadingTag(line.text, 'fs') || String(activeStyleObj?.fontsize || 68));
    setFnOpen(true);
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

              {fnOpen && (
                <>
                  <div className="fixed inset-0 z-30" onClick={closeFnPopover} />
                  <div className="absolute left-0 top-8 z-40 w-72 rounded-xl bg-[#191227] border border-[#3a2a5c] shadow-2xl p-3 space-y-2.5 text-xs">
                    <div className="font-semibold text-white">Satıra Özel Font &amp; Boyut (\fn / \fs)</div>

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
                        className="flex-1 py-1.5 rounded bg-[#8b5cf6] hover:bg-[#7c3aed] text-white font-medium text-[11px] cursor-pointer"
                      >
                        İkisini Uygula
                      </button>
                    </div>
                  </div>
                </>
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

            {redakteIssues.length > 0 ? (
              <div className="space-y-1">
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
              </div>
            ) : (
              <div className="text-[11px] text-emerald-300/80 flex items-center gap-1.5 px-1">
                <CheckCircle2 className="w-3 h-3" />
                <span>Bu satırda yazım veya zamanlama hatası görünmüyor.</span>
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
