import React, { useMemo, useState } from 'react';
import { AlertTriangle, Sparkles, X } from 'lucide-react';
import { stripAssTags } from '../../core/assMetrics';
import { DEFAULT_RICHPANEL_CONFIG, RichPanelConfig } from '../../core/presets';
import { formatAssTime, parseAssTime } from '../../core/timeUtils';
import { useSubtitleStore } from '../../store/useSubtitleStore';

interface RichPanelModalProps {
  onClose: () => void;
}

const SIZE_PRESETS = [
  { label: 'Küçük', value: 75 },
  { label: 'Normal', value: 100 },
  { label: 'Büyük', value: 125 },
  { label: 'Dev', value: 150 },
];

export const RichPanelModal: React.FC<RichPanelModalProps> = ({ onClose }) => {
  const injectRichPanel = useSubtitleStore((s) => s.injectRichPanel);
  const syncRichPanelTimings = useSubtitleStore((s) => s.syncRichPanelTimings);
  const setToast = useSubtitleStore((s) => s.setToast);
  const scriptInfo = useSubtitleStore((s) => s.doc.scriptInfo);
  const events = useSubtitleStore((s) => s.doc.events);

  const existingPanelInfo = useMemo(() => {
    const panelLines = events.filter(
      (e) => !e.isComment && (/^richpanel/i.test(e.actor) || e.style.toLowerCase() === 'richpanel')
    );
    if (panelLines.length === 0) return null;

    const starts = new Set(panelLines.map((p) => p.startMs));
    const ends = new Set(panelLines.map((p) => p.endMs));
    const hasMismatch = starts.size > 1 || ends.size > 1;
    const minStart = Math.min(...panelLines.map((p) => p.startMs));
    const maxEnd = Math.max(...panelLines.map((p) => p.endMs));

    const findVal = (actor: string): string | null => {
      const found = panelLines.find((p) => p.actor.toLowerCase() === actor.toLowerCase());
      return found ? stripAssTags(found.text).trim() : null;
    };

    return {
      hasMismatch,
      startMs: minStart,
      endMs: Math.max(minStart + 1000, maxEnd),
      translator: findVal('RichPanelV1'),
      editor: findVal('RichPanelV2'),
      encoder: findVal('RichPanelV3'),
      note: findVal('RichPanelNote'),
    };
  }, [events]);

  const [cfg, setCfg] = useState<RichPanelConfig>(() => ({
    ...DEFAULT_RICHPANEL_CONFIG,
    ...(existingPanelInfo?.translator ? { translator: existingPanelInfo.translator } : {}),
    ...(existingPanelInfo?.editor ? { editor: existingPanelInfo.editor } : {}),
    ...(existingPanelInfo?.encoder ? { encoder: existingPanelInfo.encoder } : {}),
    ...(existingPanelInfo?.note !== undefined && existingPanelInfo?.note !== null
      ? { note: existingPanelInfo.note }
      : {}),
    startMs: existingPanelInfo?.startMs ?? DEFAULT_RICHPANEL_CONFIG.startMs,
    endMs: existingPanelInfo?.endMs ?? DEFAULT_RICHPANEL_CONFIG.endMs,
  }));
  const [startStr, setStartStr] = useState(
    formatAssTime(existingPanelInfo?.startMs ?? DEFAULT_RICHPANEL_CONFIG.startMs)
  );
  const [endStr, setEndStr] = useState(
    formatAssTime(existingPanelInfo?.endMs ?? DEFAULT_RICHPANEL_CONFIG.endMs)
  );

  const resX = Number(scriptInfo['PlayResX']) || 1920;
  const resY = Number(scriptInfo['PlayResY']) || 1080;
  const previewScale = Math.max(0.55, Math.min(1.25, cfg.scalePercent / 100));

  const handleInject = () => {
    const startMs = parseAssTime(startStr);
    const endMs = Math.max(startMs + 1000, parseAssTime(endStr));
    injectRichPanel({ ...cfg, startMs, endMs });
    setToast(`RichPanel (%${cfg.scalePercent}) eklendi!`);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-xl bg-[#161024] border border-[#3e2b63] shadow-2xl overflow-hidden">
        <div className="px-4 py-3 bg-gradient-to-r from-[#23153b] to-[#2e1738] border-b border-[#3a2658] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[#f472b6]" />
            <h2 className="text-sm font-semibold text-white">RichPanel Kredi Şablonu</h2>
          </div>
          <button onClick={onClose} className="text-[#9b8eb3] hover:text-white cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3.5 text-xs">
          {existingPanelInfo?.hasMismatch && (
            <div className="flex items-center justify-between gap-2 rounded-lg bg-amber-500/12 border border-amber-500/35 px-3 py-2 text-[11px] text-amber-200">
              <div className="flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                <span>Mevcut RichPanel satırlarının bitiş zamanları uyumsuz!</span>
              </div>
              <button
                onClick={() => {
                  syncRichPanelTimings();
                  onClose();
                }}
                className="px-2 py-0.5 rounded bg-amber-500/25 hover:bg-amber-500/40 text-amber-100 font-medium shrink-0 cursor-pointer"
              >
                Zamanları Eşitle
              </button>
            </div>
          )}

          {/* Live scaled mini preview */}
          <div className="rounded-lg bg-[#0d0914] border border-[#2d2144] p-3 h-[132px] flex items-center overflow-hidden">
            <div
              className="flex gap-3 items-stretch origin-left transition-transform duration-150"
              style={{ transform: `scale(${previewScale})` }}
            >
              <div className="w-1 rounded-full bg-[#8b5cf6]" />
              <div className="space-y-1">
                <div className="text-base font-bold tracking-tight leading-none">
                  <span className="text-white">{cfg.brandLeft}</span>
                  <span className="text-[#a78bfa]">{cfg.brandRight}</span>
                </div>
                <div className="h-[1px] bg-[#8b5cf6]/50 w-44" />
                <div className="grid grid-cols-[84px_1fr] gap-y-0.5 text-[11px] pt-0.5">
                  <span className="text-[#d7cce8]">Çevirmen</span>
                  <span className="text-white font-semibold">{cfg.translator}</span>
                  <span className="text-[#d7cce8]">Redaktör</span>
                  <span className="text-white font-semibold">{cfg.editor}</span>
                  <span className="text-[#d7cce8]">Encode</span>
                  <span className="text-[#a78bfa] font-semibold">{cfg.encoder}</span>
                </div>
                {cfg.note && <div className="text-[10px] italic text-[#f5e8ee]/80 pt-0.5">{cfg.note}</div>}
              </div>
            </div>
          </div>

          {/* Panel Size Control */}
          <div className="rounded-lg bg-[#120d1e] border border-[#2b2140] p-2.5 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[#c7bce0] font-medium">Panel Boyutu</span>
              <div className="flex items-center gap-2">
                <span className="text-[10px] text-[#7c6e98] font-mono-code">
                  {resX}×{resY} uyumlu
                </span>
                <span className="px-2 py-0.5 rounded bg-[#8b5cf6]/25 text-[#d8b4fe] font-mono-code font-semibold text-[11px]">
                  %{cfg.scalePercent}
                </span>
              </div>
            </div>

            <input
              type="range"
              min={45}
              max={180}
              step={5}
              value={cfg.scalePercent}
              onChange={(e) => setCfg({ ...cfg, scalePercent: Number(e.target.value) })}
              className="w-full accent-[#8b5cf6] cursor-pointer"
            />

            <div className="grid grid-cols-4 gap-1.5">
              {SIZE_PRESETS.map((p) => (
                <button
                  key={p.value}
                  onClick={() => setCfg({ ...cfg, scalePercent: p.value })}
                  className={`py-1 rounded text-[11px] border transition cursor-pointer ${
                    cfg.scalePercent === p.value
                      ? 'bg-[#8b5cf6]/30 border-[#8b5cf6] text-white font-medium'
                      : 'bg-[#191229] border-[#2d2244] text-[#9b8eb3] hover:text-white'
                  }`}
                >
                  {p.label} (%{p.value})
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <label className="space-y-1">
              <span className="text-[#9b8eb3]">Çevirmen</span>
              <input
                value={cfg.translator}
                onChange={(e) => setCfg({ ...cfg, translator: e.target.value })}
                className="w-full px-2.5 py-1.5 rounded bg-[#0e0a16] border border-[#2f234a] text-white outline-none focus:border-[#8b5cf6]"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[#9b8eb3]">Redaktör</span>
              <input
                value={cfg.editor}
                onChange={(e) => setCfg({ ...cfg, editor: e.target.value })}
                className="w-full px-2.5 py-1.5 rounded bg-[#0e0a16] border border-[#2f234a] text-white outline-none focus:border-[#8b5cf6]"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[#9b8eb3]">Encode</span>
              <input
                value={cfg.encoder}
                onChange={(e) => setCfg({ ...cfg, encoder: e.target.value })}
                className="w-full px-2.5 py-1.5 rounded bg-[#0e0a16] border border-[#2f234a] text-white outline-none focus:border-[#8b5cf6]"
              />
            </label>
            <div className="grid grid-cols-2 gap-1.5">
              <label className="space-y-1">
                <span className="text-[#9b8eb3]">Başlangıç</span>
                <input
                  value={startStr}
                  onChange={(e) => setStartStr(e.target.value)}
                  className="w-full px-2 py-1.5 rounded bg-[#0e0a16] border border-[#2f234a] text-white font-mono-code outline-none"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[#9b8eb3]">Bitiş</span>
                <input
                  value={endStr}
                  onChange={(e) => setEndStr(e.target.value)}
                  className="w-full px-2 py-1.5 rounded bg-[#0e0a16] border border-[#2f234a] text-white font-mono-code outline-none"
                />
              </label>
            </div>
          </div>

          <label className="space-y-1 block">
            <span className="text-[#9b8eb3]">Alt Not</span>
            <input
              value={cfg.note}
              onChange={(e) => setCfg({ ...cfg, note: e.target.value })}
              className="w-full px-2.5 py-1.5 rounded bg-[#0e0a16] border border-[#2f234a] text-white outline-none focus:border-[#8b5cf6]"
            />
          </label>
        </div>

        <div className="px-4 py-3 bg-[#120d1d] border-t border-[#261d38] flex justify-end gap-2">
          <button
            onClick={onClose}
            className="px-3 py-1.5 rounded-md bg-[#1e172f] hover:bg-[#2a2042] text-[#c7bce0] text-xs cursor-pointer"
          >
            İptal
          </button>
          <button
            onClick={handleInject}
            className="px-4 py-1.5 rounded-md bg-gradient-to-r from-[#8b5cf6] to-[#ec4899] hover:opacity-95 text-white text-xs font-semibold cursor-pointer"
          >
            Altyazıya Enjekte Et
          </button>
        </div>
      </div>
    </div>
  );
};
