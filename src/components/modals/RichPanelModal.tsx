import React, { useState } from 'react';
import { Sparkles, X } from 'lucide-react';
import { DEFAULT_RICHPANEL_CONFIG, RichPanelConfig } from '../../core/presets';
import { formatAssTime, parseAssTime } from '../../core/timeUtils';
import { useSubtitleStore } from '../../store/useSubtitleStore';

interface RichPanelModalProps {
  onClose: () => void;
}

export const RichPanelModal: React.FC<RichPanelModalProps> = ({ onClose }) => {
  const injectRichPanel = useSubtitleStore((s) => s.injectRichPanel);
  const setToast = useSubtitleStore((s) => s.setToast);

  const [cfg, setCfg] = useState<RichPanelConfig>({ ...DEFAULT_RICHPANEL_CONFIG });
  const [startStr, setStartStr] = useState(formatAssTime(DEFAULT_RICHPANEL_CONFIG.startMs));
  const [endStr, setEndStr] = useState(formatAssTime(DEFAULT_RICHPANEL_CONFIG.endMs));

  const handleInject = () => {
    const startMs = parseAssTime(startStr);
    const endMs = Math.max(startMs + 1000, parseAssTime(endStr));
    injectRichPanel({ ...cfg, startMs, endMs });
    setToast('RichPanel intro kredileri ve richpanel stili eklendi!');
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-xl bg-[#161024] border border-[#3e2b63] shadow-2xl overflow-hidden">
        <div className="px-4 py-3 bg-gradient-to-r from-[#23153b] to-[#2e1738] border-b border-[#3a2658] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[#f472b6]" />
            <h2 className="text-sm font-semibold text-white">RichPanel Kredi Şablonu Ekle</h2>
          </div>
          <button onClick={onClose} className="text-[#9b8eb3] hover:text-white cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3 text-xs">
          {/* Live mini card preview */}
          <div className="rounded-lg bg-[#0d0914] border border-[#2d2144] p-3 flex gap-3 items-stretch">
            <div className="w-1 rounded-full bg-[#8b5cf6]" />
            <div className="flex-1 space-y-1">
              <div className="text-base font-bold tracking-tight">
                <span className="text-white">{cfg.brandLeft}</span>
                <span className="text-[#a78bfa]">{cfg.brandRight}</span>
              </div>
              <div className="h-[1px] bg-[#8b5cf6]/50 w-44" />
              <div className="grid grid-cols-[90px_1fr] gap-y-0.5 text-[11px] pt-0.5">
                <span className="text-[#d7cce8]">Çevirmen</span>
                <span className="text-white font-semibold">{cfg.translator}</span>
                <span className="text-[#d7cce8]">Redaktör</span>
                <span className="text-white font-semibold">{cfg.editor}</span>
                <span className="text-[#d7cce8]">Encode</span>
                <span className="text-[#a78bfa] font-semibold">{cfg.encoder}</span>
              </div>
              {cfg.note && <div className="text-[10px] italic text-[#f5e8ee]/80 pt-1">{cfg.note}</div>}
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
