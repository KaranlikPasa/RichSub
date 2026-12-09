import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Bookmark, BookmarkCheck, Check, Copy, Eye, Palette, Plus, Sparkles, Star, Trash2, X } from 'lucide-react';
import { AssStyle, createDefaultStyle } from '../../core/assParser';
import { readLeadingTag, removeLeadingTag } from '../../core/assTagEditor';
import { RECOMMENDED_SUBTITLE_FONTS, RICHSUB_STYLE_PRESETS } from '../../core/presets';
import { assColorToHex, hexToAssColor } from '../../core/timeUtils';
import { useSubtitleStore } from '../../store/useSubtitleStore';

interface StyleManagerModalProps {
  onClose: () => void;
}

const ALIGN_GRID = [7, 8, 9, 4, 5, 6, 1, 2, 3];

export const StyleManagerModal: React.FC<StyleManagerModalProps> = ({ onClose }) => {
  const storeStyles = useSubtitleStore((s) => s.doc.styles);
  const events = useSubtitleStore((s) => s.doc.events);
  const activeIndex = useSubtitleStore((s) => s.activeIndex);
  const previewStyles = useSubtitleStore((s) => s.previewStyles);
  const setRenderPreviewOverride = useSubtitleStore((s) => s.setRenderPreviewOverride);
  const updateStyles = useSubtitleStore((s) => s.updateStyles);
  const updateLine = useSubtitleStore((s) => s.updateLine);
  const selectIndex = useSubtitleStore((s) => s.selectIndex);
  const requestSeek = useSubtitleStore((s) => s.requestSeek);
  const setToast = useSubtitleStore((s) => s.setToast);

  const activeLine = events[activeIndex] ?? null;

  const initialStylesRef = useRef<AssStyle[]>(storeStyles.map((s) => ({ ...s })));
  const [styles, setStyles] = useState<AssStyle[]>(() => storeStyles.map((s) => ({ ...s })));
  const [selectedIdx, setSelectedIdx] = useState<number>(() => {
    if (activeLine) {
      const idx = storeStyles.findIndex((s) => s.name === activeLine.style);
      if (idx >= 0) return idx;
    }
    return 0;
  });
  const [tab, setTab] = useState<'script' | 'saved' | 'gallery'>('script');
  const [systemFonts, setSystemFonts] = useState<string[]>(RECOMMENDED_SUBTITLE_FONTS);
  const [savedStyles, setSavedStyles] = useState<AssStyle[]>([]);

  useEffect(() => {
    window.richsub?.getSavedStyles?.().then((list) => {
      if (Array.isArray(list)) setSavedStyles(list as AssStyle[]);
    }).catch(() => {});
  }, []);

  const persistSavedStyles = (next: AssStyle[]) => {
    setSavedStyles(next);
    window.richsub?.saveSavedStyles?.(next).catch(() => {});
  };

  const handleSaveCurrentToApp = () => {
    if (!current) return;
    const trimmedName = current.name.trim() || 'Özel Stil';
    const entry: AssStyle = { ...current, name: trimmedName };
    const existingIdx = savedStyles.findIndex((s) => s.name.toLowerCase() === trimmedName.toLowerCase());
    if (existingIdx !== -1) {
      const next = savedStyles.map((s, i) => (i === existingIdx ? entry : s));
      persistSavedStyles(next);
      setToast(`"${trimmedName}" kayıtlı stillerde güncellendi!`);
    } else {
      persistSavedStyles([...savedStyles, entry]);
      setToast(`"${trimmedName}" uygulamaya kalıcı olarak kaydedildi!`);
    }
  };

  const handleDeleteSavedStyle = (name: string) => {
    const next = savedStyles.filter((s) => s.name.toLowerCase() !== name.toLowerCase());
    persistSavedStyles(next);
    setToast(`"${name}" kayıtlı stillerden kaldırıldı`);
  };

  const isCurrentSaved = Boolean(
    styles[selectedIdx] &&
      savedStyles.some((s) => s.name.toLowerCase() === styles[selectedIdx].name.trim().toLowerCase())
  );

  const styleUsageCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const ev of events) {
      map.set(ev.style, (map.get(ev.style) ?? 0) + 1);
    }
    return map;
  }, [events]);

  useEffect(() => {
    window.richsub?.listSystemFonts?.().then((fonts) => {
      if (fonts && fonts.length > 0) setSystemFonts(fonts);
    }).catch(() => {});
  }, []);

  const ensureActiveLineVisible = () => {
    const st = useSubtitleStore.getState();
    const ev = st.doc.events[st.activeIndex];
    if (!ev) return;
    if (st.currentTimeMs < ev.startMs || st.currentTimeMs >= ev.endMs) {
      requestSeek(Math.round((ev.startMs + ev.endMs) / 2));
    }
  };

  // Live real-time video preview via libass on every style edit & style selection!
  useEffect(() => {
    previewStyles(styles);
    const cur = styles[selectedIdx];
    const st = useSubtitleStore.getState();
    const ev = st.doc.events[st.activeIndex];
    if (cur && ev && cur.name !== ev.style) {
      setRenderPreviewOverride({ lineIndex: st.activeIndex, styleName: cur.name });
    } else {
      setRenderPreviewOverride(null);
    }
  }, [styles, selectedIdx, activeIndex, previewStyles, setRenderPreviewOverride]);

  // Always clear transient style preview override on unmount
  useEffect(() => {
    return () => {
      setRenderPreviewOverride(null);
    };
  }, [setRenderPreviewOverride]);

  const handleCancel = () => {
    setRenderPreviewOverride(null);
    previewStyles(initialStylesRef.current);
    onClose();
  };

  const current = styles[selectedIdx];
  const activeInlineFn = activeLine ? readLeadingTag(activeLine.text, 'fn') : null;

  const orderedFonts = useMemo(() => {
    const rec = RECOMMENDED_SUBTITLE_FONTS.filter((f) => systemFonts.includes(f) || f === 'Open Sans SemiBold');
    const rest = systemFonts.filter((f) => !rec.includes(f));
    return { rec, rest };
  }, [systemFonts]);

  const patchCurrent = (patch: Partial<AssStyle>) => {
    setStyles((prev) => prev.map((s, i) => (i === selectedIdx ? { ...s, ...patch } : s)));
    ensureActiveLineVisible();
  };

  const handleSelectStyle = (idx: number) => {
    setSelectedIdx(idx);
    ensureActiveLineVisible();
  };

  const handleAssignToActiveLine = () => {
    if (!current || !activeLine) return;
    updateStyles(styles, initialStylesRef.current);
    initialStylesRef.current = styles.map((s) => ({ ...s }));
    updateLine(activeIndex, { style: current.name }, true);
    setRenderPreviewOverride(null);
    setToast(`Satır #${activeIndex + 1} "${current.name}" stiline atandı`);
  };

  const handleJumpToStyleLine = () => {
    if (!current) return;
    const idx = events.findIndex((ev) => !ev.isComment && ev.style === current.name);
    if (idx >= 0) {
      selectIndex(idx, { seekVideo: true });
      const ev = events[idx];
      requestSeek(Math.round((ev.startMs + ev.endMs) / 2));
    }
  };

  const handleAdd = () => {
    const newStyle = createDefaultStyle(`Stil_${styles.length + 1}`);
    setStyles((prev) => [...prev, newStyle]);
    setSelectedIdx(styles.length);
    setTab('script');
  };

  const handleDuplicate = () => {
    if (!current) return;
    const copy: AssStyle = { ...current, name: `${current.name}_Kopya` };
    setStyles((prev) => [...prev, copy]);
    setSelectedIdx(styles.length);
  };

  const handleDelete = () => {
    if (styles.length <= 1) return;
    const next = styles.filter((_, i) => i !== selectedIdx);
    setStyles(next);
    setSelectedIdx(Math.max(0, selectedIdx - 1));
  };

  const handleAddPreset = (presetStyle: AssStyle) => {
    const existingIdx = styles.findIndex((s) => s.name.toLowerCase() === presetStyle.name.toLowerCase());
    if (existingIdx !== -1) {
      setStyles((prev) => prev.map((s, i) => (i === existingIdx ? { ...presetStyle } : s)));
      setSelectedIdx(existingIdx);
      setToast(`"${presetStyle.name}" stili güncellendi`);
    } else {
      setStyles((prev) => [...prev, { ...presetStyle }]);
      setSelectedIdx(styles.length);
      setToast(`"${presetStyle.name}" stili eklendi`);
    }
    setTab('script');
  };

  const handleApplyToDefault = (presetStyle: AssStyle) => {
    const defIdx = styles.findIndex((s) => s.name.toLowerCase() === 'default');
    const targetIdx = defIdx !== -1 ? defIdx : 0;
    const targetName = styles[targetIdx]?.name || 'Default';
    const nextStyle: AssStyle = { ...presetStyle, name: targetName };
    setStyles((prev) => prev.map((s, i) => (i === targetIdx ? nextStyle : s)));
    setSelectedIdx(targetIdx);
    setTab('script');
    setToast(`"${targetName}" stili "${presetStyle.name}" olarak ayarlandı`);
  };

  const handleAddAllCore = () => {
    const toAdd = RICHSUB_STYLE_PRESETS.map((p) => p.style).filter(
      (p) => !styles.some((s) => s.name.toLowerCase() === p.name.toLowerCase())
    );
    if (toAdd.length === 0) {
      setToast('Tüm RichSub stilleri zaten dosyada mevcut.');
      return;
    }
    setStyles((prev) => [...prev, ...toAdd.map((s) => ({ ...s }))]);
    setToast(`${toAdd.length} yeni RichSub yazı stili eklendi!`);
    setTab('script');
  };

  const handleSave = () => {
    setRenderPreviewOverride(null);
    updateStyles(styles, initialStylesRef.current);
    setToast('Stiller kaydedildi');
    onClose();
  };

  const primary = current ? assColorToHex(current.primaryColour) : { hex: '#FFFFFF', alpha: 0 };
  const outlineCol = current ? assColorToHex(current.outlineColour) : { hex: '#16121A', alpha: 0 };
  const backCol = current ? assColorToHex(current.backColour) : { hex: '#000000', alpha: 120 };

  return (
    <div className="fixed inset-0 z-50 pointer-events-none flex items-center justify-end p-3">
      <div className="pointer-events-auto w-[54%] min-w-[540px] max-w-[780px] rounded-xl bg-[#150f22]/96 border border-[#3e2d63] shadow-2xl overflow-hidden flex flex-col max-h-[90vh] backdrop-blur-md">
        {/* Header */}
        <div className="px-4 py-3 bg-[#1c142e] border-b border-[#2d2244] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 flex-wrap">
            <div className="flex items-center gap-2">
              <Palette className="w-4 h-4 text-[#a78bfa]" />
              <h2 className="text-sm font-semibold text-white">Yazı Stilleri</h2>
            </div>

            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 text-[10px] font-medium">
              <Eye className="w-3 h-3" /> Video Üstünde Canlı
            </span>

            <div className="flex items-center rounded-md bg-[#110c1c] border border-[#2b2140] p-0.5 text-xs">
              <button
                onClick={() => setTab('script')}
                className={`px-2.5 py-1 rounded transition cursor-pointer ${
                  tab === 'script' ? 'bg-[#8b5cf6] text-white font-medium' : 'text-[#9b8eb3] hover:text-white'
                }`}
              >
                Dosyadaki ({styles.length})
              </button>
              <button
                onClick={() => setTab('saved')}
                className={`px-2.5 py-1 rounded transition cursor-pointer inline-flex items-center gap-1 ${
                  tab === 'saved' ? 'bg-[#8b5cf6] text-white font-medium' : 'text-[#9b8eb3] hover:text-white'
                }`}
              >
                <Bookmark className="w-3 h-3 text-[#34d399]" />
                Kayıtlı ({savedStyles.length})
              </button>
              <button
                onClick={() => setTab('gallery')}
                className={`px-2.5 py-1 rounded transition cursor-pointer inline-flex items-center gap-1 ${
                  tab === 'gallery' ? 'bg-[#8b5cf6] text-white font-medium' : 'text-[#9b8eb3] hover:text-white'
                }`}
              >
                <Sparkles className="w-3 h-3 text-[#f472b6]" />
                Galeri ({RICHSUB_STYLE_PRESETS.length})
              </button>
            </div>
          </div>

          <button onClick={handleCancel} className="text-[#9b8eb3] hover:text-white cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        {tab === 'saved' ? (
          /* User Saved Styles Library */
          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            <div className="flex items-center justify-between gap-2 bg-[#1c142e] border border-[#32244e] rounded-lg px-3.5 py-2.5 text-xs">
              <div>
                <div className="text-white font-medium">Uygulamaya Kaydedilen Stillerin</div>
                <div className="text-[#9b8eb3] text-[11px]">
                  Buraya kaydettiğin stiller tüm bölümlerde kalıcı olarak saklanır; tek tıkla dosyaya ekleyebilirsin.
                </div>
              </div>
              <button
                onClick={() => setTab('script')}
                className="px-3 py-1.5 rounded-md bg-[#241a38] hover:bg-[#32244d] text-[#d8ccf0] font-medium shrink-0 cursor-pointer"
              >
                Dosyadaki Stillere Dön
              </button>
            </div>

            {savedStyles.length === 0 ? (
              <div className="rounded-xl bg-[#110c1b] border border-dashed border-[#342652] p-8 text-center space-y-2 text-xs">
                <Bookmark className="w-7 h-7 text-[#7c6e98] mx-auto" />
                <div className="text-[#e9e0f8] font-medium">Henüz uygulamaya kayıtlı stil yok</div>
                <div className="text-[#8d7fa8]">
                  <strong>Dosyadaki</strong> sekmesinden yeni bir stil oluşturup (veya düzenleyip){' '}
                  <strong>Uygulamaya Kaydet</strong> butonuna basarak buraya kalıcı kaydedebilirsin.
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {savedStyles.map((saved) => {
                  const pCol = assColorToHex(saved.primaryColour).hex;
                  const oCol = assColorToHex(saved.outlineColour).hex;
                  const isBox = saved.borderStyle === 3;
                  return (
                    <div
                      key={saved.name}
                      className="rounded-lg bg-[#110c1b] border border-[#2b2140] hover:border-[#533d82] p-3 flex flex-col gap-2.5 transition"
                    >
                      <div className="h-14 rounded-md bg-gradient-to-br from-[#1f2937] via-[#111827] to-[#1e1b2e] flex items-center justify-center px-3 overflow-hidden border border-[#261d38]">
                        <span
                          style={{
                            fontFamily: `"${saved.fontname}", sans-serif`,
                            fontWeight: saved.bold ? 700 : 600,
                            fontStyle: saved.italic ? 'italic' : 'normal',
                            color: pCol,
                            backgroundColor: isBox ? 'rgba(16, 11, 26, 0.72)' : 'transparent',
                            padding: isBox ? '3px 10px' : '0',
                            borderRadius: isBox ? '4px' : '0',
                            textShadow: isBox
                              ? 'none'
                              : `-1.5px -1.5px 0 ${oCol}, 1.5px -1.5px 0 ${oCol}, -1.5px 1.5px 0 ${oCol}, 1.5px 1.5px 0 ${oCol}, 0 2px 4px rgba(0,0,0,0.85)`,
                          }}
                          className="text-[17px] tracking-wide truncate"
                        >
                          Yağmur dinene kadar bekleyelim.
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-white truncate">{saved.name}</div>
                          <div className="text-[11px] text-[#8d7fa8] truncate">
                            {saved.fontname} · {saved.fontsize}pt
                          </div>
                        </div>
                        <button
                          onClick={() => handleDeleteSavedStyle(saved.name)}
                          title="Kayıtlı stillerden sil"
                          className="p-1.5 rounded bg-[#1d1530] hover:bg-rose-500/30 text-rose-300 cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <div className="flex items-center gap-2 pt-0.5">
                        <button
                          onClick={() => handleAddPreset(saved)}
                          className="flex-1 py-1.5 rounded-md bg-[#1f1733] hover:bg-[#2d214a] text-[#e9e0f8] border border-[#342652] text-[11px] font-medium inline-flex items-center justify-center gap-1 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5 text-[#a78bfa]" /> Dosyaya Ekle
                        </button>
                        <button
                          onClick={() => handleApplyToDefault(saved)}
                          className="flex-1 py-1.5 rounded-md bg-[#8b5cf6]/20 hover:bg-[#8b5cf6] text-[#d8b4fe] hover:text-white border border-[#8b5cf6]/50 text-[11px] font-medium inline-flex items-center justify-center gap-1 transition cursor-pointer"
                        >
                          <Star className="w-3 h-3" /> Default Yap
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : tab === 'gallery' ? (
          /* Style Preset Gallery */
          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            <div className="flex items-center justify-between gap-2 bg-[#1c142e] border border-[#32244e] rounded-lg px-3.5 py-2.5 text-xs">
              <div>
                <div className="text-white font-medium">RichSub İmza Altyazı Stilleri</div>
                <div className="text-[#9b8eb3] text-[11px]">
                  İstediğin stili dosyaya ekleyebilir veya tek tıkla <strong>Default</strong> stiline uygulayabilirsin.
                </div>
              </div>
              <button
                onClick={handleAddAllCore}
                className="px-3 py-1.5 rounded-md bg-[#8b5cf6] hover:bg-[#7c3aed] text-white font-medium shrink-0 cursor-pointer"
              >
                Hepsini Ekle
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {RICHSUB_STYLE_PRESETS.map((preset) => {
                const pCol = assColorToHex(preset.style.primaryColour).hex;
                const oCol = assColorToHex(preset.style.outlineColour).hex;
                const isBox = preset.style.borderStyle === 3;
                return (
                  <div
                    key={preset.id}
                    className="rounded-lg bg-[#110c1b] border border-[#2b2140] hover:border-[#533d82] p-3 flex flex-col gap-2.5 transition"
                  >
                    {/* Live visual mini-preview */}
                    <div className="h-14 rounded-md bg-gradient-to-br from-[#1f2937] via-[#111827] to-[#1e1b2e] flex items-center justify-center px-3 overflow-hidden border border-[#261d38]">
                      <span
                        style={{
                          fontFamily: `"${preset.style.fontname}", sans-serif`,
                          fontWeight: preset.style.bold ? 700 : 600,
                          fontStyle: preset.style.italic ? 'italic' : 'normal',
                          color: pCol,
                          backgroundColor: isBox ? 'rgba(16, 11, 26, 0.72)' : 'transparent',
                          padding: isBox ? '3px 10px' : '0',
                          borderRadius: isBox ? '4px' : '0',
                          textShadow: isBox
                            ? 'none'
                            : `-1.5px -1.5px 0 ${oCol}, 1.5px -1.5px 0 ${oCol}, -1.5px 1.5px 0 ${oCol}, 1.5px 1.5px 0 ${oCol}, 0 2px 4px rgba(0,0,0,0.85)`,
                        }}
                        className="text-[17px] tracking-wide truncate"
                      >
                        Yağmur dinene kadar bekleyelim.
                      </span>
                    </div>

                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-semibold text-white">{preset.label}</span>
                          {preset.badge && (
                            <span className="px-1.5 py-0.5 rounded bg-[#f472b6]/20 text-[#f472b6] text-[10px] font-medium">
                              {preset.badge}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-[#8d7fa8] mt-0.5">{preset.description}</div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 pt-0.5">
                      <button
                        onClick={() => handleAddPreset(preset.style)}
                        className="flex-1 py-1.5 rounded-md bg-[#1f1733] hover:bg-[#2d214a] text-[#e9e0f8] border border-[#342652] text-[11px] font-medium inline-flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5 text-[#a78bfa]" /> Stile Ekle
                      </button>
                      <button
                        onClick={() => handleApplyToDefault(preset.style)}
                        className="flex-1 py-1.5 rounded-md bg-[#8b5cf6]/20 hover:bg-[#8b5cf6] text-[#d8b4fe] hover:text-white border border-[#8b5cf6]/50 text-[11px] font-medium inline-flex items-center justify-center gap-1 transition cursor-pointer"
                        title="Bu görünümü dosyanın Default stiline uygula"
                      >
                        <Star className="w-3 h-3" /> Default Yap
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          /* Script Styles Editor */
          <div className="flex flex-1 min-h-0">
            {/* Left Style List */}
            <div className="w-56 bg-[#110c1b] border-r border-[#261d38] flex flex-col">
              <div className="p-2 flex items-center gap-1 border-b border-[#261d38]">
                <button
                  onClick={handleAdd}
                  className="flex-1 inline-flex items-center justify-center gap-1 py-1.5 rounded bg-[#1f1733] hover:bg-[#8b5cf6]/30 text-xs text-[#e9e0f8] cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> Yeni
                </button>
                <button
                  onClick={handleDuplicate}
                  title="Çoğalt"
                  className="p-1.5 rounded bg-[#1f1733] hover:bg-[#2d2247] text-[#c7bce0] cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={handleDelete}
                  disabled={styles.length <= 1}
                  title="Sil"
                  className="p-1.5 rounded bg-[#1f1733] hover:bg-rose-500/30 text-rose-300 disabled:opacity-30 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-1.5 space-y-1">
                {styles.map((s, idx) => {
                  const isActiveStyle = activeLine?.style === s.name;
                  const count = styleUsageCounts.get(s.name) ?? 0;
                  return (
                    <button
                      key={`${s.name}-${idx}`}
                      onClick={() => handleSelectStyle(idx)}
                      className={`w-full text-left px-2.5 py-2 rounded-md text-xs transition cursor-pointer ${
                        idx === selectedIdx
                          ? 'bg-[#8b5cf6]/30 text-white border border-[#8b5cf6]/60'
                          : 'text-[#b5a7cf] hover:bg-[#1c142e]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="font-medium truncate">{s.name}</span>
                        {isActiveStyle && (
                          <span className="px-1.5 py-0.2 rounded bg-emerald-500/20 text-emerald-300 text-[9px] font-medium shrink-0">
                            Aktif
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] text-[#7c6e98] truncate">
                        {s.fontname} · {s.fontsize}pt · {count} satır
                      </div>
                    </button>
                  );
                })}

                {savedStyles.length > 0 && (
                  <div className="pt-2 mt-2 border-t border-[#261d38] space-y-1">
                    <div className="px-1.5 text-[10px] font-semibold uppercase tracking-wider text-emerald-300/80 flex items-center gap-1">
                      <Bookmark className="w-3 h-3" />
                      Kayıtlı Stillerim ({savedStyles.length})
                    </div>
                    {savedStyles.map((saved) => (
                      <div
                        key={`saved-${saved.name}`}
                        className="group flex items-center gap-1 px-2 py-1.5 rounded-md bg-[#161026] hover:bg-[#211738] border border-[#291f42] transition"
                      >
                        <button
                          onClick={() => handleAddPreset(saved)}
                          title={`"${saved.name}" stilini bu dosyaya ekle`}
                          className="flex-1 min-w-0 text-left cursor-pointer"
                        >
                          <div className="text-[11px] font-medium text-[#e9e0f8] truncate flex items-center gap-1">
                            <Plus className="w-3 h-3 text-[#a78bfa] shrink-0" />
                            <span className="truncate">{saved.name}</span>
                          </div>
                          <div className="text-[9.5px] text-[#8d7fa8] truncate pl-4">
                            {saved.fontname} · {saved.fontsize}pt
                          </div>
                        </button>
                        <button
                          onClick={() => handleDeleteSavedStyle(saved.name)}
                          title="Kayıtlı stillerden kaldır"
                          className="opacity-0 group-hover:opacity-100 p-1 text-[#8d7fa8] hover:text-rose-300 transition cursor-pointer shrink-0"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Right Editor */}
            {current && (
              <div className="flex-1 p-4 overflow-y-auto space-y-3.5 text-xs">
                {/* Live Video Preview Sync Bar */}
                {activeLine && current.name !== activeLine.style && (
                  <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#8b5cf6]/15 border border-[#8b5cf6]/40 text-[11px] text-[#e9e0f8]">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <Eye className="w-3.5 h-3.5 text-[#c4b5fd] shrink-0" />
                      <span className="truncate">
                        Sol videoda Satır #{activeIndex + 1} üzerinde <strong>{current.name}</strong> önizleniyor
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {(styleUsageCounts.get(current.name) ?? 0) > 0 && (
                        <button
                          onClick={handleJumpToStyleLine}
                          className="px-2 py-0.5 rounded bg-[#1f1733] hover:bg-[#2d214a] text-[#d8ccf0] border border-[#3a2a5c] cursor-pointer"
                        >
                          Satırına Git
                        </button>
                      )}
                      <button
                        onClick={handleAssignToActiveLine}
                        className="px-2 py-0.5 rounded bg-[#8b5cf6] hover:bg-[#7c3aed] text-white font-medium cursor-pointer"
                      >
                        Aktif Satıra Ata
                      </button>
                    </div>
                  </div>
                )}

                {activeLine && activeInlineFn && (
                  <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-amber-500/12 border border-amber-500/35 text-[11px] text-amber-200">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                      <span className="truncate">
                        Aktif satırda özel <code className="font-mono-code">\fn{activeInlineFn}</code> etiketi var (stil fontunu ezer).
                      </span>
                    </div>
                    <button
                      onClick={() => updateLine(activeIndex, { text: removeLeadingTag(activeLine.text, 'fn') }, true)}
                      className="px-2 py-0.5 rounded bg-amber-500/20 hover:bg-amber-500/35 text-amber-100 font-medium shrink-0 cursor-pointer"
                    >
                      \fn Temizle
                    </button>
                  </div>
                )}

                {/* Live Style Preview */}
                <div className="h-20 rounded-lg bg-gradient-to-br from-[#1f2937] via-[#121624] to-[#231936] border border-[#2f234a] flex items-center justify-center px-4 overflow-hidden">
                  <span
                    style={{
                      fontFamily: `"${current.fontname}", sans-serif`,
                      fontWeight: current.bold ? 700 : 600,
                      fontStyle: current.italic ? 'italic' : 'normal',
                      textDecoration: current.underline ? 'underline' : 'none',
                      color: primary.hex,
                      backgroundColor: current.borderStyle === 3 ? 'rgba(16,11,26,0.72)' : 'transparent',
                      padding: current.borderStyle === 3 ? '4px 12px' : '0',
                      borderRadius: current.borderStyle === 3 ? '4px' : '0',
                      textShadow:
                        current.borderStyle === 3
                          ? 'none'
                          : `-2px -2px 0 ${outlineCol.hex}, 2px -2px 0 ${outlineCol.hex}, -2px 2px 0 ${outlineCol.hex}, 2px 2px 0 ${outlineCol.hex}, 0 3px 6px rgba(0,0,0,0.85)`,
                    }}
                    className="text-xl tracking-wide text-center"
                  >
                    Yağmur dinene kadar burada bekleyelim, değil mi?
                  </span>
                </div>

                {/* Name, Font Picker, Size */}
                <div className="grid grid-cols-3 gap-3">
                  <label className="space-y-1">
                    <span className="text-[#9b8eb3]">Stil Adı</span>
                    <input
                      value={current.name}
                      onChange={(e) => patchCurrent({ name: e.target.value })}
                      className="w-full px-2.5 py-1.5 rounded-md bg-[#0e0a16] border border-[#2f234a] text-white outline-none focus:border-[#8b5cf6]"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[#9b8eb3]">Yazı Tipi (Font)</span>
                    <select
                      value={current.fontname}
                      onChange={(e) => patchCurrent({ fontname: e.target.value })}
                      className="w-full px-2.5 py-1.5 rounded-md bg-[#0e0a16] border border-[#2f234a] text-white outline-none focus:border-[#8b5cf6] cursor-pointer"
                    >
                      {!systemFonts.includes(current.fontname) && !orderedFonts.rec.includes(current.fontname) && (
                        <option value={current.fontname}>{current.fontname} (Mevcut)</option>
                      )}
                      <optgroup label="Önerilen Altyazı Fontları">
                        {orderedFonts.rec.map((f) => (
                          <option key={`rec-${f}`} value={f}>
                            {f}
                          </option>
                        ))}
                      </optgroup>
                      <optgroup label="Sistem Fontları">
                        {orderedFonts.rest.map((f) => (
                          <option key={`sys-${f}`} value={f}>
                            {f}
                          </option>
                        ))}
                      </optgroup>
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span className="text-[#9b8eb3]">Boyut (1080p)</span>
                    <input
                      type="number"
                      value={current.fontsize}
                      onChange={(e) => patchCurrent({ fontsize: Number(e.target.value) || 24 })}
                      className="w-full px-2.5 py-1.5 rounded-md bg-[#0e0a16] border border-[#2f234a] text-white font-mono-code outline-none focus:border-[#8b5cf6]"
                    />
                  </label>
                </div>

                {/* Quick flags + 1-click RichSub Default */}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-4">
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input type="checkbox" checked={current.bold} onChange={(e) => patchCurrent({ bold: e.target.checked })} className="accent-[#8b5cf6]" />
                      <span>Kalın</span>
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input type="checkbox" checked={current.italic} onChange={(e) => patchCurrent({ italic: e.target.checked })} className="accent-[#8b5cf6]" />
                      <span>İtalik</span>
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input type="checkbox" checked={current.underline} onChange={(e) => patchCurrent({ underline: e.target.checked })} className="accent-[#8b5cf6]" />
                      <span>Altı Çizili</span>
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={current.borderStyle === 3}
                        onChange={(e) => patchCurrent({ borderStyle: e.target.checked ? 3 : 1 })}
                        className="accent-[#8b5cf6]"
                      />
                      <span>Kutu Arka Plan</span>
                    </label>
                  </div>

                  <button
                    onClick={() => patchCurrent({ ...createDefaultStyle(current.name), name: current.name })}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#23173a] hover:bg-[#322154] text-[#d8b4fe] border border-[#8b5cf6]/40 text-[11px] cursor-pointer"
                  >
                    <Star className="w-3 h-3 text-[#f472b6]" /> RichSub Varsayılanını Uygula
                  </button>
                </div>

                {/* Colors */}
                <div className="grid grid-cols-3 gap-3">
                  <div className="p-2.5 rounded-lg bg-[#110c1b] border border-[#281e3d] space-y-1.5">
                    <div className="text-[#9b8eb3] text-[11px]">Yazı Rengi</div>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={primary.hex}
                        onChange={(e) => patchCurrent({ primaryColour: hexToAssColor(e.target.value, primary.alpha) })}
                        className="w-8 h-7 rounded bg-transparent border-0 cursor-pointer"
                      />
                      <span className="font-mono-code text-[11px] text-[#d7cce8]">{primary.hex}</span>
                    </div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-[#110c1b] border border-[#281e3d] space-y-1.5">
                    <div className="text-[#9b8eb3] text-[11px]">Kontur Rengi</div>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={outlineCol.hex}
                        onChange={(e) => patchCurrent({ outlineColour: hexToAssColor(e.target.value, outlineCol.alpha) })}
                        className="w-8 h-7 rounded bg-transparent border-0 cursor-pointer"
                      />
                      <span className="font-mono-code text-[11px] text-[#d7cce8]">{outlineCol.hex}</span>
                    </div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-[#110c1b] border border-[#281e3d] space-y-1.5">
                    <div className="text-[#9b8eb3] text-[11px]">Gölge Rengi</div>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={backCol.hex}
                        onChange={(e) => patchCurrent({ backColour: hexToAssColor(e.target.value, backCol.alpha) })}
                        className="w-8 h-7 rounded bg-transparent border-0 cursor-pointer"
                      />
                      <span className="font-mono-code text-[11px] text-[#d7cce8]">{backCol.hex}</span>
                    </div>
                  </div>
                </div>

                {/* Outline, Shadow, MarginV, Alignment */}
                <div className="grid grid-cols-2 gap-4 items-start">
                  <div className="grid grid-cols-2 gap-2.5">
                    <label className="space-y-1">
                      <span className="text-[#9b8eb3]">Kontur</span>
                      <input
                        type="number"
                        step={0.1}
                        value={current.outline}
                        onChange={(e) => patchCurrent({ outline: Number(e.target.value) || 0 })}
                        className="w-full px-2 py-1.5 rounded bg-[#0e0a16] border border-[#2f234a] text-white font-mono-code outline-none"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-[#9b8eb3]">Gölge</span>
                      <input
                        type="number"
                        step={0.1}
                        value={current.shadow}
                        onChange={(e) => patchCurrent({ shadow: Number(e.target.value) || 0 })}
                        className="w-full px-2 py-1.5 rounded bg-[#0e0a16] border border-[#2f234a] text-white font-mono-code outline-none"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-[#9b8eb3]">Alt/Üst Boşluk</span>
                      <input
                        type="number"
                        value={current.marginV}
                        onChange={(e) => patchCurrent({ marginV: Number(e.target.value) || 0 })}
                        className="w-full px-2 py-1.5 rounded bg-[#0e0a16] border border-[#2f234a] text-white font-mono-code outline-none"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-[#9b8eb3]">Harf Aralığı</span>
                      <input
                        type="number"
                        step={0.1}
                        value={current.spacing}
                        onChange={(e) => patchCurrent({ spacing: Number(e.target.value) || 0 })}
                        className="w-full px-2 py-1.5 rounded bg-[#0e0a16] border border-[#2f234a] text-white font-mono-code outline-none"
                      />
                    </label>
                  </div>

                  <div className="space-y-1.5">
                    <div className="text-[#9b8eb3]">Konum (\an1 – \an9)</div>
                    <div className="grid grid-cols-3 gap-1.5 w-36">
                      {ALIGN_GRID.map((an) => (
                        <button
                          key={an}
                          onClick={() => patchCurrent({ alignment: an })}
                          className={`h-8 rounded border font-mono-code text-xs cursor-pointer transition ${
                            current.alignment === an
                              ? 'bg-[#8b5cf6] border-[#a78bfa] text-white font-bold'
                              : 'bg-[#0e0a16] border-[#2b2140] text-[#9b8eb3] hover:border-[#53407a]'
                          }`}
                        >
                          {an}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Footer */}
        <div className="px-4 py-3 bg-[#110c1b] border-t border-[#261d38] flex items-center justify-between gap-2">
          <div>
            {tab === 'script' && current && (
              <button
                onClick={handleSaveCurrentToApp}
                title="Bu stili RichSub uygulamasına kalıcı olarak kaydet (tüm bölümlerde görünür)"
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border transition cursor-pointer ${
                  isCurrentSaved
                    ? 'bg-emerald-500/15 hover:bg-emerald-500/25 border-emerald-500/40 text-emerald-200'
                    : 'bg-[#1f1636] hover:bg-[#2c1f4d] border-[#8b5cf6]/50 text-[#e9e0f8]'
                }`}
              >
                {isCurrentSaved ? (
                  <>
                    <BookmarkCheck className="w-3.5 h-3.5 text-emerald-300" />
                    Kayıtlı Stili Güncelle
                  </>
                ) : (
                  <>
                    <Bookmark className="w-3.5 h-3.5 text-[#f472b6]" />
                    Uygulamaya Kaydet
                  </>
                )}
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={handleCancel}
              className="px-3 py-1.5 rounded-md bg-[#1e172f] hover:bg-[#2a2042] text-[#c7bce0] text-xs cursor-pointer"
            >
              İptal
            </button>
            <button
              onClick={handleSave}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-md bg-[#8b5cf6] hover:bg-[#7c3aed] text-white text-xs font-medium cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              Stilleri Uygula
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
