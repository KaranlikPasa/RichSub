import React, { useState } from 'react';
import {
  AppWindow,
  BookA,
  ChevronDown,
  Clock,
  Code2,
  FileDown,
  FilePlus2,
  Film,
  FolderOpen,
  History,
  Languages,
  Palette,
  Redo2,
  Save,
  Search,
  Sparkles,
  Undo2,
  Wrench,
} from 'lucide-react';
import { useSubtitleStore } from '../store/useSubtitleStore';

interface TopBarProps {
  recentFiles: string[];
  rpcConnected: boolean;
  rpcEnabled: boolean;
  onNew: () => void;
  onOpenSubtitle: () => void;
  onOpenRecent: (filePath: string) => void;
  onOpenVideo: () => void;
  onNewWindow: () => void;
  onSave: () => void;
  onSaveAsAss: () => void;
  onExportSrt: () => void;
  onOpenShiftTimes: () => void;
  onOpenStyles: () => void;
  onOpenFindReplace: () => void;
  onOpenAssTags: () => void;
  onOpenTureng: () => void;
  onOpenRichPanel: () => void;
  onOpenDiscordRpc: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  recentFiles,
  rpcConnected,
  rpcEnabled,
  onNew,
  onOpenSubtitle,
  onOpenRecent,
  onOpenVideo,
  onNewWindow,
  onSave,
  onSaveAsAss,
  onExportSrt,
  onOpenShiftTimes,
  onOpenStyles,
  onOpenFindReplace,
  onOpenAssTags,
  onOpenTureng,
  onOpenRichPanel,
  onOpenDiscordRpc,
}) => {
  const fileName = useSubtitleStore((s) => s.fileName);
  const dirty = useSubtitleStore((s) => s.dirty);
  const pastLen = useSubtitleStore((s) => s.past.length);
  const futureLen = useSubtitleStore((s) => s.future.length);
  const redakteMode = useSubtitleStore((s) => s.redakteMode);
  const setRedakteMode = useSubtitleStore((s) => s.setRedakteMode);
  const undo = useSubtitleStore((s) => s.undo);
  const redo = useSubtitleStore((s) => s.redo);

  const [openMenu, setOpenMenu] = useState<'recent' | 'save' | 'tools' | null>(null);
  const closeMenus = () => setOpenMenu(null);

  return (
    <header className="h-11 bg-[#120d1d] border-b border-[#251c38] px-3 flex items-center justify-between gap-3 shrink-0 select-none">
      {/* Left: Brand + Core File Actions */}
      <div className="flex items-center gap-2 min-w-0">
        <div className="flex items-center gap-1.5 shrink-0 mr-1">
          <div className="w-6 h-6 rounded-md bg-gradient-to-br from-[#8b5cf6] to-[#f472b6] flex items-center justify-center shadow-md shadow-[#8b5cf6]/25">
            <span className="text-[11px] font-bold text-white tracking-tighter">RS</span>
          </div>
          <span className="font-bold text-sm tracking-tight">
            <span className="text-white">Rich</span>
            <span className="text-[#f472b6]">Sub</span>
          </span>
        </div>

        <button
          onClick={onOpenSubtitle}
          title="Altyazı veya MKV Aç (Ctrl+O)"
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#1b142a] hover:bg-[#271d3d] text-[#f4effa] text-xs font-medium transition cursor-pointer"
        >
          <FolderOpen className="w-3.5 h-3.5 text-[#a78bfa]" />
          Aç
        </button>

        {/* Recent Files */}
        <div className="relative">
          <button
            onClick={() => setOpenMenu(openMenu === 'recent' ? null : 'recent')}
            title="Son Açılanlar"
            className="p-1.5 rounded-md text-[#9b8eb3] hover:text-white hover:bg-[#1f1733] transition cursor-pointer"
          >
            <History className="w-4 h-4" />
          </button>
          {openMenu === 'recent' && (
            <>
              <div className="fixed inset-0 z-40" onClick={closeMenus} />
              <div className="absolute left-0 top-9 z-50 w-96 rounded-lg bg-[#191227] border border-[#32244e] shadow-2xl py-1.5">
                <div className="px-3 py-1 text-[10px] uppercase tracking-wider text-[#8d7fa8] font-semibold">
                  Son Dosyalar
                </div>
                {recentFiles.length === 0 ? (
                  <div className="px-3 py-2 text-xs text-[#7c6e98]">Henüz dosya yok.</div>
                ) : (
                  recentFiles.map((fp) => (
                    <button
                      key={fp}
                      onClick={() => {
                        closeMenus();
                        onOpenRecent(fp);
                      }}
                      className="w-full px-3 py-1.5 text-left hover:bg-[#8b5cf6]/25 transition cursor-pointer"
                    >
                      <div className="text-xs text-[#f4effa] truncate">{fp.split(/[\\/]/).pop()}</div>
                      <div className="text-[10px] text-[#7c6e98] truncate">{fp}</div>
                    </button>
                  ))
                )}
              </div>
            </>
          )}
        </div>

        <button
          onClick={onOpenVideo}
          title="Video Aç"
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#1b142a] hover:bg-[#271d3d] text-[#e9e0f8] text-xs font-medium transition cursor-pointer"
        >
          <Film className="w-3.5 h-3.5 text-[#f472b6]" />
          Video
        </button>

        {/* Save + Explicit Save As (.ass / .srt) Split Control */}
        <div className="relative flex items-center">
          <button
            onClick={onSave}
            title="Kaydet (Ctrl+S)"
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-l-md text-xs font-medium transition cursor-pointer ${
              dirty
                ? 'bg-[#8b5cf6] hover:bg-[#7c3aed] text-white'
                : 'bg-[#1b142a] hover:bg-[#271d3d] text-[#d7cce8]'
            }`}
          >
            <Save className="w-3.5 h-3.5" />
            Kaydet
          </button>
          <button
            onClick={() => setOpenMenu(openMenu === 'save' ? null : 'save')}
            title="Farklı Kaydet (.ass / .srt) ve Dosya Seçenekleri"
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-r-md border-l text-xs font-medium transition cursor-pointer ${
              dirty
                ? 'bg-[#7c3aed] hover:bg-[#6d28d9] border-[#a78bfa]/30 text-white'
                : 'bg-[#1b142a] hover:bg-[#271d3d] border-[#2d2244] text-[#b5a7cf]'
            }`}
          >
            <span>Farklı</span>
            <ChevronDown className="w-3 h-3" />
          </button>

          {openMenu === 'save' && (
            <>
              <div className="fixed inset-0 z-40" onClick={closeMenus} />
              <div className="absolute left-0 top-9 z-50 w-56 rounded-lg bg-[#191227] border border-[#32244e] shadow-2xl py-1 text-xs text-[#e9e0f8]">
                <button
                  onClick={() => {
                    closeMenus();
                    onSaveAsAss();
                  }}
                  className="w-full px-3 py-2 text-left hover:bg-[#8b5cf6]/25 flex items-center justify-between cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <FileDown className="w-3.5 h-3.5 text-[#a78bfa]" />
                    ASS Farklı Kaydet
                  </span>
                  <span className="text-[10px] text-[#7c6e98]">Ctrl+Shift+S</span>
                </button>
                <button
                  onClick={() => {
                    closeMenus();
                    onExportSrt();
                  }}
                  className="w-full px-3 py-2 text-left hover:bg-[#8b5cf6]/25 flex items-center gap-2 cursor-pointer"
                >
                  <FileDown className="w-3.5 h-3.5 text-[#34d399]" />
                  SRT Olarak Dışa Aktar
                </button>
                <div className="my-1 border-t border-[#2b2140]" />
                <button
                  onClick={() => {
                    closeMenus();
                    onNew();
                  }}
                  className="w-full px-3 py-2 text-left hover:bg-[#8b5cf6]/25 flex items-center justify-between cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <FilePlus2 className="w-3.5 h-3.5 text-[#9b8eb3]" />
                    Yeni Altyazı
                  </span>
                  <span className="text-[10px] text-[#7c6e98]">Ctrl+N</span>
                </button>
                <button
                  onClick={() => {
                    closeMenus();
                    onNewWindow();
                  }}
                  className="w-full px-3 py-2 text-left hover:bg-[#8b5cf6]/25 flex items-center justify-between cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <AppWindow className="w-3.5 h-3.5 text-[#38bdf8]" />
                    Yeni Pencere (Çift Ekran)
                  </span>
                  <span className="text-[10px] text-[#7c6e98]">Ctrl+Shift+N</span>
                </button>
              </div>
            </>
          )}
        </div>

        <button
          onClick={onNewWindow}
          title="Yeni RichSub Penceresi Aç (2 Pencere Yan Yana — Ctrl+Shift+N)"
          className="p-1.5 rounded-md bg-[#1b142a] hover:bg-[#271d3d] text-[#38bdf8] hover:text-white transition cursor-pointer"
        >
          <AppWindow className="w-3.5 h-3.5" />
        </button>

        {/* Active Filename */}
        <div className="hidden xl:flex items-center gap-1.5 text-xs text-[#8d7fa8] truncate max-w-[240px] pl-1">
          <span className="truncate">{fileName}</span>
          {dirty && <span className="w-1.5 h-1.5 rounded-full bg-[#f472b6] shrink-0" />}
        </div>
      </div>

      {/* Right: Clean Practical Actions */}
      <div className="flex items-center gap-1.5 shrink-0">
        <div className="flex items-center rounded-md bg-[#191227] mr-0.5">
          <button
            onClick={undo}
            disabled={pastLen === 0}
            title="Geri Al (Ctrl+Z)"
            className="p-1.5 text-[#b5a7cf] hover:text-white disabled:opacity-30 cursor-pointer disabled:cursor-default"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={redo}
            disabled={futureLen === 0}
            title="İleri Al (Ctrl+Y)"
            className="p-1.5 text-[#b5a7cf] hover:text-white disabled:opacity-30 cursor-pointer disabled:cursor-default"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>
        </div>

        <button
          onClick={() => setRedakteMode(!redakteMode)}
          title="Çeviri & Redakte Modu"
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition cursor-pointer ${
            redakteMode
              ? 'bg-gradient-to-r from-[#8b5cf6] to-[#ec4899] text-white shadow-sm'
              : 'bg-[#1b142a] hover:bg-[#271d3d] text-[#d7cce8]'
          }`}
        >
          <Languages className="w-3.5 h-3.5" />
          Çeviri / Redakte
        </button>

        <button
          onClick={onOpenStyles}
          title="Yazı Stilleri ve RichSub Galerisi"
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#1b142a] hover:bg-[#271d3d] text-[#e9e0f8] text-xs font-medium transition cursor-pointer"
        >
          <Palette className="w-3.5 h-3.5 text-[#a78bfa]" />
          Stiller
        </button>

        <button
          onClick={onOpenAssTags}
          title="ASS / Aegisub Kodları ve Etiket Rehberi"
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#1b142a] hover:bg-[#271d3d] text-[#e9e0f8] text-xs font-medium transition cursor-pointer"
        >
          <Code2 className="w-3.5 h-3.5 text-[#f472b6]" />
          Kodlar
        </button>

        <button
          onClick={onOpenTureng}
          title="Tureng İngilizce–Türkçe Sözlük"
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#1b142a] hover:bg-[#271d3d] text-[#e9e0f8] text-xs font-medium transition cursor-pointer"
        >
          <BookA className="w-3.5 h-3.5 text-[#38bdf8]" />
          Tureng
        </button>

        <button
          onClick={onOpenRichPanel}
          title="RichPanel İntro Kredisi Ekle"
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#231536] hover:bg-[#311d4c] text-[#fbcfe8] text-xs font-medium transition cursor-pointer"
        >
          <Sparkles className="w-3.5 h-3.5 text-[#f472b6]" />
          RichPanel
        </button>

        <button
          onClick={onOpenDiscordRpc}
          title="Discord Rich Presence (DC) Ayarları"
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold transition cursor-pointer ${
            rpcConnected
              ? 'bg-[#5865F2]/25 hover:bg-[#5865F2]/35 text-[#c9ceff] ring-1 ring-[#5865F2]/50'
              : rpcEnabled
                ? 'bg-[#2a2244] hover:bg-[#362c57] text-[#d7cce8]'
                : 'bg-[#1b142a] hover:bg-[#271d3d] text-[#b5a7cf]'
          }`}
        >
          <span
            className={`w-2 h-2 rounded-full ${
              rpcConnected ? 'bg-emerald-400' : rpcEnabled ? 'bg-amber-400 animate-pulse' : 'bg-[#5865F2]'
            }`}
          />
          DC
        </button>

        {/* Compact Tools Dropdown */}
        <div className="relative">
          <button
            onClick={() => setOpenMenu(openMenu === 'tools' ? null : 'tools')}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#1b142a] hover:bg-[#271d3d] text-[#d7cce8] text-xs transition cursor-pointer"
          >
            <Wrench className="w-3.5 h-3.5 text-[#9b8eb3]" />
            Araçlar
            <ChevronDown className="w-3 h-3 text-[#7c6e98]" />
          </button>

          {openMenu === 'tools' && (
            <>
              <div className="fixed inset-0 z-40" onClick={closeMenus} />
              <div className="absolute right-0 top-9 z-50 w-56 rounded-lg bg-[#191227] border border-[#32244e] shadow-2xl py-1 text-xs text-[#e9e0f8]">
                <button
                  onClick={() => {
                    closeMenus();
                    onOpenShiftTimes();
                  }}
                  className="w-full px-3 py-2 text-left hover:bg-[#8b5cf6]/25 flex items-center justify-between cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <Clock className="w-3.5 h-3.5 text-[#60a5fa]" />
                    Zaman Kaydır
                  </span>
                  <span className="text-[10px] text-[#7c6e98]">Ctrl+I</span>
                </button>
                <button
                  onClick={() => {
                    closeMenus();
                    onOpenFindReplace();
                  }}
                  className="w-full px-3 py-2 text-left hover:bg-[#8b5cf6]/25 flex items-center justify-between cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <Search className="w-3.5 h-3.5 text-[#34d399]" />
                    Bul ve Değiştir
                  </span>
                  <span className="text-[10px] text-[#7c6e98]">Ctrl+H</span>
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </header>
  );
};
