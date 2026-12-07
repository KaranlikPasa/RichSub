import React, { useMemo } from 'react';
import { computeLineMetrics } from '../core/assMetrics';
import { useSubtitleStore } from '../store/useSubtitleStore';

export const StatusBar: React.FC = () => {
  const doc = useSubtitleStore((s) => s.doc);
  const activeIndex = useSubtitleStore((s) => s.activeIndex);
  const selectedIds = useSubtitleStore((s) => s.selectedIds);
  const lastAutosaveAt = useSubtitleStore((s) => s.lastAutosaveAt);
  const referenceLines = useSubtitleStore((s) => s.referenceLines);
  const fpsString = useSubtitleStore((s) => s.fpsString);
  const toast = useSubtitleStore((s) => s.toast);

  const stats = useMemo(() => {
    let highCps = 0;
    let comments = 0;
    for (const ev of doc.events) {
      if (ev.isComment) {
        comments++;
        continue;
      }
      if (computeLineMetrics(ev).cps >= 20) highCps++;
    }
    return { highCps, comments };
  }, [doc.events]);

  const resX = doc.scriptInfo['PlayResX'] || '1920';
  const resY = doc.scriptInfo['PlayResY'] || '1080';

  return (
    <footer className="h-6 bg-[#100b1a] border-t border-[#261d38] px-3 flex items-center justify-between gap-3 text-[11px] text-[#8d7fa8] shrink-0 select-none overflow-hidden">
      <div className="flex items-center gap-3 shrink-0 whitespace-nowrap">
        <span>
          Satır <strong className="text-[#e9e0f8]">{activeIndex + 1}</strong> / {doc.events.length}
        </span>
        {selectedIds.size > 1 && <span className="text-[#a78bfa]">{selectedIds.size} seçili</span>}
        <span className="font-mono-code">PlayRes: {resX}×{resY}</span>
        <span className="font-mono-code">{fpsString} fps</span>
        {stats.highCps > 0 && (
          <span className="text-amber-300/90">⚠ {stats.highCps} yüksek CPS</span>
        )}
        {referenceLines.length > 0 && (
          <span className="text-[#34d399]">Referans: {referenceLines.length} satır</span>
        )}
      </div>

      <div className="flex items-center gap-3 min-w-0 justify-end">
        {toast && (
          <span title={toast} className="text-[#f472b6] font-medium truncate max-w-[46vw]">
            {toast}
          </span>
        )}
        {lastAutosaveAt && (
          <span className="text-[#6e608a] shrink-0">
            Oto-kayıt: {new Date(lastAutosaveAt).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}
          </span>
        )}
        <span className="hidden xl:inline text-[#6e608a] shrink-0">
          Ctrl+1/2: Git · Ctrl+3/4: Zaman Al · Shift+←/→: Keyframe
        </span>
      </div>
    </footer>
  );
};
