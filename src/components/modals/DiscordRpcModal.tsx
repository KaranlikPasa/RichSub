import React, { useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, RefreshCw, X } from 'lucide-react';
import type { DiscordRpcSettings, DiscordRpcStatus } from '../../../electron/preload';

interface DiscordRpcModalProps {
  onClose: () => void;
  onStatusSync?: (status: DiscordRpcStatus) => void;
}

const ACTIVITY_PRESETS = [
  'Bölüm Çeviriyor',
  'Altyazı Çeviriyor',
  'Redakte Yapıyor',
  'Zamanlama Yapıyor',
  'Typesetting Yapıyor',
  'Bölüm Kontrol Ediyor',
];

function formatElapsed(startTimestamp: number | null, nowSec: number): string {
  if (!startTimestamp) return '00:00:00 geçti';
  const diff = Math.max(0, nowSec - startTimestamp);
  const h = Math.floor(diff / 3600);
  const m = Math.floor((diff % 3600) / 60);
  const s = diff % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')} geçti`;
}

export const DiscordRpcModal: React.FC<DiscordRpcModalProps> = ({ onClose, onStatusSync }) => {
  const [settings, setSettings] = useState<DiscordRpcSettings | null>(null);
  const [status, setStatus] = useState<DiscordRpcStatus | null>(null);
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));
  const [showAdvanced, setShowAdvanced] = useState(false);

  useEffect(() => {
    window.richsub?.rpcGet?.().then((res) => {
      if (res?.settings) setSettings(res.settings);
      if (res?.status) {
        setStatus(res.status);
        onStatusSync?.(res.status);
      }
    });

    const unsub = window.richsub?.onRpcStatus?.((st) => {
      setStatus(st);
      onStatusSync?.(st);
    });

    const timer = window.setInterval(() => {
      setNowSec(Math.floor(Date.now() / 1000));
    }, 1000);

    return () => {
      unsub?.();
      window.clearInterval(timer);
    };
  }, [onStatusSync]);

  const patch = async (partial: Partial<DiscordRpcSettings>) => {
    if (!settings) return;
    const optimistic = { ...settings, ...partial };
    setSettings(optimistic);
    const res = await window.richsub?.rpcUpdate?.(partial);
    if (res?.settings) setSettings(res.settings);
    if (res?.status) {
      setStatus(res.status);
      onStatusSync?.(res.status);
    }
  };

  const handleReconnect = async () => {
    const st = await window.richsub?.rpcReconnect?.();
    if (st) {
      setStatus(st);
      onStatusSync?.(st);
    }
  };

  if (!settings || !status) return null;

  const isConnected = status.enabled && status.connected;

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-[460px] rounded-2xl bg-[#161122] border border-[#32254d] shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="px-5 py-4 bg-[#1c152c] border-b border-[#2c2144] flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#8b5cf6] to-[#f472b6] flex items-center justify-center shadow-lg shadow-[#8b5cf6]/30 shrink-0">
              <span className="text-base font-bold text-white tracking-tighter">RS</span>
            </div>
            <div className="min-w-0">
              <h2 className="text-[15px] font-bold text-white leading-tight">RichSub Discord RPC</h2>
              <p className="text-[11px] text-[#9b8eb3]">Discord Profilinde Çeviri Durumu</p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => patch({ enabled: !settings.enabled })}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition cursor-pointer ${
                isConnected
                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40 hover:bg-emerald-500/25'
                  : settings.enabled
                    ? 'bg-amber-500/15 text-amber-300 border-amber-500/40 hover:bg-amber-500/25'
                    : 'bg-[#241b38] text-[#9b8eb3] border-[#382b57] hover:text-white'
              }`}
              title="Discord RPC'yi Aç / Kapat"
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  isConnected ? 'bg-emerald-400' : settings.enabled ? 'bg-amber-400 animate-pulse' : 'bg-[#6e608a]'
                }`}
              />
              {isConnected ? 'Discord Aktif' : settings.enabled ? 'Bekleniyor...' : 'Kapalı'}
            </button>

            <button onClick={onClose} className="text-[#9b8eb3] hover:text-white p-1 cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="p-4 space-y-3.5 overflow-y-auto text-xs">
          {/* Live Discord Appearance Preview Card */}
          <div className="rounded-xl bg-[#1d162c] border border-[#2d2246] p-3.5 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold tracking-wider uppercase text-[#8d7fa8]">
                DİSCORD GÖRÜNÜMÜ
              </span>
              {settings.enabled && !status.connected && (
                <button
                  onClick={handleReconnect}
                  className="inline-flex items-center gap-1 text-[10px] text-[#a78bfa] hover:text-white cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" /> Tekrar Bağlan
                </button>
              )}
            </div>

            <div className="rounded-xl bg-[#110d1b] border border-[#261d3a] p-3.5 flex items-center gap-3.5">
              <div className="w-14 h-14 rounded-xl bg-gradient-to-br from-[#8b5cf6] to-[#f472b6] flex flex-col items-center justify-center shrink-0 shadow-md">
                <span className="text-xl font-bold text-white leading-none tracking-tighter">RS</span>
                <span className="w-7 h-1 rounded-full bg-white/80 mt-1" />
              </div>
              <div className="min-w-0 space-y-0.5">
                <div className="text-[13px] font-bold text-white">RichSub</div>
                <div className="text-[12px] text-[#e5dcf5] truncate">{status.effectiveDetails}</div>
                {status.effectiveState && (
                  <div className="text-[12px] text-[#a798c4] truncate">{status.effectiveState}</div>
                )}
                {settings.showElapsedTime && (
                  <div className="text-[11px] text-[#7c6e98] font-mono-code pt-0.5">
                    {formatElapsed(status.startTimestamp, nowSec)}
                  </div>
                )}
              </div>
            </div>

            {settings.enabled && status.lastError && !status.connected && (
              <div className="text-[11px] text-amber-300/90 px-1">
                {status.lastError} (Discord açıldığında otomatik bağlanır.)
              </div>
            )}
          </div>

          {/* Activity Details & File State Settings */}
          <div className="rounded-xl bg-[#1d162c] border border-[#2d2246] p-3.5 space-y-3.5">
            {/* Details */}
            <div className="space-y-2">
              <div className="text-xs font-semibold text-[#e9e0f8]">Aktivite Durumu (Details):</div>
              <select
                value={settings.activityType}
                onChange={(e) => patch({ activityType: e.target.value })}
                className="w-full px-3 py-2 rounded-lg bg-[#110d1b] border border-[#342652] focus:border-[#8b5cf6] text-white outline-none cursor-pointer"
              >
                {ACTIVITY_PRESETS.map((preset) => (
                  <option key={preset} value={preset} className="bg-[#161122]">
                    {preset}
                  </option>
                ))}
              </select>
              <input
                value={settings.customDetails}
                onChange={(e) => patch({ customDetails: e.target.value })}
                placeholder="Özel çeviri durumu yazın (örn: Final Bölümü Çeviriyor...)"
                className="w-full px-3 py-2 rounded-lg bg-[#110d1b] border border-[#342652] focus:border-[#8b5cf6] text-white placeholder:text-[#655682] outline-none"
              />
            </div>

            {/* State / Filename */}
            <div className="space-y-2 pt-1">
              <div className="text-xs font-semibold text-[#e9e0f8]">Dosya Adı &amp; Bölüm Seçenekleri (State):</div>
              <label className="flex items-center gap-2.5 text-[#d7cce8] cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.showFilename}
                  onChange={(e) => patch({ showFilename: e.target.checked })}
                  className="w-4 h-4 accent-[#8b5cf6] rounded"
                />
                <span>Açık olan dosya / bölüm adını Discord&#39;da göster</span>
              </label>

              <label className="flex items-center gap-2.5 text-[#d7cce8] cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.cleanFilename}
                  onChange={(e) => patch({ cleanFilename: e.target.checked })}
                  className="w-4 h-4 accent-[#8b5cf6] rounded"
                />
                <span>Dosya adını sadeleştir ([SubsPlease], [1080p], .ass gizle)</span>
              </label>

              <input
                value={settings.customState}
                onChange={(e) => patch({ customState: e.target.value })}
                placeholder={`Özel bölüm/seri adı (boş = otomatik: ${status.effectiveState || 'dosya adı'})`}
                className="w-full px-3 py-2 rounded-lg bg-[#110d1b] border border-[#342652] focus:border-[#8b5cf6] text-white placeholder:text-[#655682] outline-none"
              />
            </div>

            {/* System Options */}
            <div className="space-y-2 pt-1">
              <div className="text-xs font-semibold text-[#e9e0f8]">Sistem Seçenekleri:</div>
              <label className="flex items-center gap-2.5 text-[#d7cce8] cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.autoStart}
                  onChange={(e) => patch({ autoStart: e.target.checked, ...(e.target.checked ? { enabled: true } : {}) })}
                  className="w-4 h-4 accent-[#8b5cf6] rounded"
                />
                <span>RichSub açıldığında Discord RPC&#39;yi otomatik başlat</span>
              </label>
              <label className="flex items-center gap-2.5 text-[#d7cce8] cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.showElapsedTime}
                  onChange={(e) => patch({ showElapsedTime: e.target.checked })}
                  className="w-4 h-4 accent-[#8b5cf6] rounded"
                />
                <span>Geçen süreyi (00:00 geçti) Discord&#39;da göster</span>
              </label>
              <label className="flex items-center gap-2.5 text-[#d7cce8] cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.resetTimerOnFileChange}
                  onChange={(e) => patch({ resetTimerOnFileChange: e.target.checked })}
                  className="w-4 h-4 accent-[#8b5cf6] rounded"
                />
                <span>Yeni dosya açıldığında süreyi sıfırla</span>
              </label>
            </div>

            {/* Collapsible Custom Discord App Client ID */}
            <div className="pt-1 border-t border-[#2d2246]">
              <button
                onClick={() => setShowAdvanced((v) => !v)}
                className="inline-flex items-center gap-1 text-[11px] text-[#9b8eb3] hover:text-white cursor-pointer"
              >
                {showAdvanced ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                Gelişmiş: Özel Discord Application ID
              </button>
              {showAdvanced && (
                <div className="mt-2 space-y-1.5">
                  <input
                    value={settings.clientId}
                    onChange={(e) => patch({ clientId: e.target.value })}
                    placeholder="Discord Application Client ID"
                    className="w-full px-3 py-1.5 rounded-lg bg-[#110d1b] border border-[#342652] focus:border-[#8b5cf6] text-white font-mono-code text-[11px] outline-none"
                  />
                  <div className="text-[10px] text-[#7c6e98]">
                    Discord Developer Portal&#39;dan kendi &quot;RichSub&quot; uygulamanı oluşturursan Client ID&#39;sini buraya yapıştırabilirsin.
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
