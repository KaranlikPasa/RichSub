import React, { useState } from 'react';
import { Clock, X } from 'lucide-react';
import { frameToMs, parseAssTime } from '../../core/timeUtils';
import { ShiftTimesOptions, useSubtitleStore } from '../../store/useSubtitleStore';

interface ShiftTimesModalProps {
  onClose: () => void;
}

export const ShiftTimesModal: React.FC<ShiftTimesModalProps> = ({ onClose }) => {
  const fps = useSubtitleStore((s) => s.fps);
  const fpsString = useSubtitleStore((s) => s.fpsString);
  const selectedCount = useSubtitleStore((s) => s.selectedIds.size);
  const activeIndex = useSubtitleStore((s) => s.activeIndex);
  const shiftTimes = useSubtitleStore((s) => s.shiftTimes);
  const setToast = useSubtitleStore((s) => s.setToast);

  const [mode, setMode] = useState<'time' | 'frames'>('frames');
  const [timeStr, setTimeStr] = useState('0:00:01.00');
  const [frames, setFrames] = useState(0);
  const [direction, setDirection] = useState<1 | -1>(1);
  const [scope, setScope] = useState<'all' | 'selected' | 'onward'>('all');
  const [target, setTarget] = useState<'both' | 'start' | 'end'>('both');

  const previewMs = mode === 'frames' ? frameToMs(frames, fps) : parseAssTime(timeStr);

  const handleApply = () => {
    const opts: ShiftTimesOptions = {
      mode,
      amountMs: parseAssTime(timeStr),
      amountFrames: frames,
      direction,
      scope,
      target,
    };
    shiftTimes(opts);
    const sign = direction === 1 ? '+' : '-';
    setToast(
      mode === 'frames'
        ? `Zaman kaydırıldı: ${sign}${frames} kare (${sign}${(previewMs / 1000).toFixed(2)} sn)`
        : `Zaman kaydırıldı: ${sign}${timeStr}`
    );
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-xl bg-[#161024] border border-[#342652] shadow-2xl overflow-hidden">
        <div className="px-4 py-3 bg-[#1d1530] border-b border-[#2d2244] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-[#60a5fa]" />
            <h2 className="text-sm font-semibold text-white">Zaman Kaydır (Shift Times)</h2>
          </div>
          <button onClick={onClose} className="text-[#9b8eb3] hover:text-white cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-4 text-xs">
          {/* Mode: Time vs Frames */}
          <div className="space-y-2">
            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => setMode('time')}
                className={`py-2 rounded-lg border font-medium cursor-pointer transition ${
                  mode === 'time'
                    ? 'bg-[#8b5cf6]/25 border-[#8b5cf6] text-white'
                    : 'bg-[#120d1d] border-[#2a2040] text-[#9b8eb3]'
                }`}
              >
                Süre Bazlı
              </button>
              <button
                onClick={() => setMode('frames')}
                className={`py-2 rounded-lg border font-medium cursor-pointer transition ${
                  mode === 'frames'
                    ? 'bg-[#8b5cf6]/25 border-[#8b5cf6] text-white'
                    : 'bg-[#120d1d] border-[#2a2040] text-[#9b8eb3]'
                }`}
              >
                Kare Bazlı ({fpsString} fps)
              </button>
            </div>

            {mode === 'time' ? (
              <div className="flex items-center gap-2">
                <span className="text-[#9b8eb3] w-20">Süre:</span>
                <input
                  value={timeStr}
                  onChange={(e) => setTimeStr(e.target.value)}
                  placeholder="0:00:01.00"
                  className="flex-1 px-3 py-1.5 rounded-md bg-[#0e0a16] border border-[#32244d] focus:border-[#8b5cf6] text-white font-mono-code outline-none"
                />
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <span className="text-[#9b8eb3] w-20">Kare Sayısı:</span>
                <input
                  type="number"
                  min={0}
                  value={frames}
                  onChange={(e) => setFrames(Math.max(0, Number(e.target.value) || 0))}
                  className="flex-1 px-3 py-1.5 rounded-md bg-[#0e0a16] border border-[#32244d] focus:border-[#8b5cf6] text-white font-mono-code outline-none"
                />
                <span className="text-[11px] font-mono-code text-[#a78bfa]">
                  ≈ {(previewMs / 1000).toFixed(2)} sn
                </span>
              </div>
            )}
          </div>

          {/* Direction */}
          <div className="grid grid-cols-2 gap-2">
            <label className="flex items-center gap-2 px-3 py-2 rounded-lg bg-[#120d1d] border border-[#2a2040] cursor-pointer">
              <input
                type="radio"
                checked={direction === 1}
                onChange={() => setDirection(1)}
                className="accent-[#8b5cf6]"
              />
              <span>İleri (+ Geciktir)</span>
            </label>
            <label className="flex items-center gap-2 px-3 py-2 rounded-lg bg-[#120d1d] border border-[#2a2040] cursor-pointer">
              <input
                type="radio"
                checked={direction === -1}
                onChange={() => setDirection(-1)}
                className="accent-[#f472b6]"
              />
              <span>Geri (- Erkenleştir)</span>
            </label>
          </div>

          {/* Scope & Target */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <div className="text-[11px] text-[#9b8eb3] font-medium">Kapsam</div>
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="radio" checked={scope === 'all'} onChange={() => setScope('all')} className="accent-[#8b5cf6]" />
                <span>Tüm Satırlar</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="radio" checked={scope === 'selected'} onChange={() => setScope('selected')} className="accent-[#8b5cf6]" />
                <span>Seçili Satırlar ({selectedCount})</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="radio" checked={scope === 'onward'} onChange={() => setScope('onward')} className="accent-[#8b5cf6]" />
                <span>#{activeIndex + 1} ve Sonrası</span>
              </label>
            </div>

            <div className="space-y-1.5">
              <div className="text-[11px] text-[#9b8eb3] font-medium">Uygulanacak Zaman</div>
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="radio" checked={target === 'both'} onChange={() => setTarget('both')} className="accent-[#8b5cf6]" />
                <span>Başlangıç ve Bitiş</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="radio" checked={target === 'start'} onChange={() => setTarget('start')} className="accent-[#8b5cf6]" />
                <span>Sadece Başlangıç</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="radio" checked={target === 'end'} onChange={() => setTarget('end')} className="accent-[#8b5cf6]" />
                <span>Sadece Bitiş</span>
              </label>
            </div>
          </div>
        </div>

        <div className="px-4 py-3 bg-[#120d1d] border-t border-[#261d38] flex justify-end gap-2">
          <button
            onClick={onClose}
            className="px-3 py-1.5 rounded-md bg-[#1e172f] hover:bg-[#2a2042] text-[#c7bce0] text-xs cursor-pointer"
          >
            İptal
          </button>
          <button
            onClick={handleApply}
            className="px-4 py-1.5 rounded-md bg-[#8b5cf6] hover:bg-[#7c3aed] text-white text-xs font-medium cursor-pointer"
          >
            Uygula
          </button>
        </div>
      </div>
    </div>
  );
};
