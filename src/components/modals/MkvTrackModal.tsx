import React, { useState } from 'react';
import { AlertTriangle, Film, Subtitles, X } from 'lucide-react';
import type { MediaProbeInfo, SubtitleStreamInfo } from '../../../electron/preload';

interface MkvTrackModalProps {
  probe: MediaProbeInfo;
  mode: 'subtitle' | 'reference';
  onClose: () => void;
  onSelect: (stream: SubtitleStreamInfo, alsoLoadVideo: boolean) => void;
  onLoadVideoOnly?: () => void;
}

function formatCodecLabel(codec: string): string {
  const lower = (codec || '').toLowerCase();
  if (lower === 'hdmv_pgs_subtitle' || lower === 'pgssub') return 'PGS (Blu-ray Resim)';
  if (lower === 'dvd_subtitle' || lower === 'vobsub') return 'VobSub (DVD Resim)';
  if (lower === 'dvb_subtitle') return 'DVB (Resim)';
  if (lower === 'subrip') return 'SRT (SubRip)';
  return (codec || 'UNKNOWN').toUpperCase();
}

export const MkvTrackModal: React.FC<MkvTrackModalProps> = ({
  probe,
  mode,
  onClose,
  onSelect,
  onLoadVideoOnly,
}) => {
  const textStreams = probe.subtitleStreams.filter((s) => !s.isBitmap);
  const bitmapCount = probe.subtitleStreams.length - textStreams.length;

  const [selectedIdx, setSelectedIdx] = useState<number>(
    textStreams.find((s) => s.isDefault)?.streamIndex ?? textStreams[0]?.streamIndex ?? -1
  );
  const [alsoLoadVideo, setAlsoLoadVideo] = useState(mode === 'subtitle');

  const chosen = probe.subtitleStreams.find((s) => s.streamIndex === selectedIdx && !s.isBitmap);

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-lg rounded-xl bg-[#161024] border border-[#342652] shadow-2xl overflow-hidden">
        <div className="px-4 py-3 bg-[#1d1530] border-b border-[#2d2244] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Subtitles className="w-4 h-4 text-[#a78bfa]" />
            <h2 className="text-sm font-semibold text-white">
              {mode === 'reference' ? 'MKV Referans Altyazı İzi Seç' : 'MKV Gömülü Altyazı İzi Seç'}
            </h2>
          </div>
          <button onClick={onClose} className="text-[#9b8eb3] hover:text-white cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3">
          <div className="text-xs text-[#9b8eb3] bg-[#100b1a] rounded-md px-3 py-2 border border-[#261d38] truncate">
            {probe.filePath.split(/[\\/]/).pop()} · {probe.width}×{probe.height} · {probe.fpsString} fps ·{' '}
            {probe.fontAttachments.length} gömülü font
          </div>

          {probe.subtitleStreams.length === 0 ? (
            <div className="text-xs text-amber-300 py-4 text-center">
              Bu MKV dosyasında gömülü altyazı izi bulunamadı.
            </div>
          ) : (
            <>
              <div className="space-y-1.5 max-h-64 overflow-y-auto">
                {probe.subtitleStreams.map((stream) => {
                  const disabled = Boolean(stream.isBitmap);
                  const isSelected = !disabled && selectedIdx === stream.streamIndex;
                  return (
                    <label
                      key={stream.streamIndex}
                      className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg border transition ${
                        disabled
                          ? 'bg-[#120d1d]/60 border-amber-500/25 text-[#8d7fa8] opacity-75 cursor-not-allowed'
                          : isSelected
                          ? 'bg-[#8b5cf6]/20 border-[#8b5cf6] text-white cursor-pointer'
                          : 'bg-[#120d1d] border-[#291f3d] text-[#c7bce0] hover:border-[#493770] cursor-pointer'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <input
                          type="radio"
                          name="mkv-sub"
                          disabled={disabled}
                          checked={isSelected}
                          onChange={() => !disabled && setSelectedIdx(stream.streamIndex)}
                          className="accent-[#8b5cf6] disabled:opacity-40"
                        />
                        <div className="min-w-0">
                          <div className="text-xs font-medium truncate">
                            İz #{stream.subIndex + 1} {stream.title ? `— ${stream.title}` : ''}
                          </div>
                          <div className="text-[10px] text-[#8d7fa8]">
                            Dil: {stream.language.toUpperCase()} · Codec: {formatCodecLabel(stream.codec)}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {disabled && (
                          <span className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 text-amber-300 text-[10px] font-medium">
                            Resim · OCR gerekir
                          </span>
                        )}
                        {stream.isDefault && (
                          <span className="px-1.5 py-0.5 rounded bg-[#f472b6]/20 text-[#f472b6] text-[10px] font-medium">
                            Varsayılan
                          </span>
                        )}
                      </div>
                    </label>
                  );
                })}
              </div>

              {textStreams.length === 0 && bitmapCount > 0 && (
                <div className="flex items-start gap-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 px-3 py-2.5 text-[11px] text-amber-200/95 leading-relaxed">
                  <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
                  <div>
                    Bu MKV dosyasındaki altyazı izleri <strong>resim/bitmap tabanlı</strong> (Blu-ray PGS / DVD VobSub).
                    Resim altyazılar doğrudan metin (.ass/.srt) olarak çıkarılamaz; metne çevirmek için önce{' '}
                    <strong>Subtitle Edit</strong> gibi bir araçla OCR yapman gerekir.
                    {mode === 'subtitle' && ' İstersen aşağıdan sadece videoyu açıp harici altyazı yükleyebilirsin.'}
                  </div>
                </div>
              )}
            </>
          )}

          {mode === 'subtitle' && textStreams.length > 0 && (
            <label className="flex items-center gap-2 text-xs text-[#d7cce8] pt-1 cursor-pointer">
              <input
                type="checkbox"
                checked={alsoLoadVideo}
                onChange={(e) => setAlsoLoadVideo(e.target.checked)}
                className="accent-[#8b5cf6]"
              />
              <Film className="w-3.5 h-3.5 text-[#f472b6]" />
              <span>Bu MKV dosyasının videosunu ve gömülü fontlarını da yükle</span>
            </label>
          )}
        </div>

        <div className="px-4 py-3 bg-[#120d1d] border-t border-[#261d38] flex items-center justify-between gap-2">
          <div>
            {mode === 'subtitle' && onLoadVideoOnly && (
              <button
                onClick={onLoadVideoOnly}
                className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer flex items-center gap-1.5 ${
                  textStreams.length === 0
                    ? 'bg-[#8b5cf6] hover:bg-[#7c3aed] text-white'
                    : 'bg-[#1e172f] hover:bg-[#2a2042] text-[#d7cce8]'
                }`}
              >
                <Film className="w-3.5 h-3.5" />
                Sadece Videoyu Aç
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={onClose}
              className="px-3 py-1.5 rounded-md bg-[#1e172f] hover:bg-[#2a2042] text-[#c7bce0] text-xs cursor-pointer"
            >
              İptal
            </button>
            {textStreams.length > 0 && (
              <button
                disabled={!chosen}
                onClick={() => chosen && onSelect(chosen, alsoLoadVideo)}
                className="px-4 py-1.5 rounded-md bg-[#8b5cf6] hover:bg-[#7c3aed] disabled:opacity-40 text-white text-xs font-medium cursor-pointer"
              >
                Altyazıyı Çıkar ve Aç
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
