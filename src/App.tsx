import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Film, Sparkles, Upload } from 'lucide-react';
import type { MediaProbeInfo, SubtitleStreamInfo } from '../electron/preload';
import { parseAss, parseLinesFromClipboard, serializeAss, serializeLinesForClipboard } from './core/assParser';
import { parseSrtToAss, serializeAssToSrt } from './core/srtConverter';
import { EditPanel } from './components/EditPanel';
import { StatusBar } from './components/StatusBar';
import { SubtitleGrid } from './components/SubtitleGrid';
import { TopBar } from './components/TopBar';
import { VideoStage } from './components/VideoStage';
import { AssTagsModal } from './components/modals/AssTagsModal';
import { FindReplaceModal } from './components/modals/FindReplaceModal';
import { DiscordRpcModal } from './components/modals/DiscordRpcModal';
import { MkvTrackModal } from './components/modals/MkvTrackModal';
import { RichPanelModal } from './components/modals/RichPanelModal';
import { ShiftTimesModal } from './components/modals/ShiftTimesModal';
import { StyleManagerModal } from './components/modals/StyleManagerModal';
import { TurengModal } from './components/modals/TurengModal';
import { useSubtitleStore } from './store/useSubtitleStore';

export const App: React.FC = () => {
  const loadDocument = useSubtitleStore((s) => s.loadDocument);
  const newDocument = useSubtitleStore((s) => s.newDocument);
  const markSaved = useSubtitleStore((s) => s.markSaved);
  const markAutosaved = useSubtitleStore((s) => s.markAutosaved);
  const loadReferenceLines = useSubtitleStore((s) => s.loadReferenceLines);
  const setVideoLoading = useSubtitleStore((s) => s.setVideoLoading);
  const setVideoLoaded = useSubtitleStore((s) => s.setVideoLoaded);
  const setKeyframes = useSubtitleStore((s) => s.setKeyframes);
  const setAudioLoading = useSubtitleStore((s) => s.setAudioLoading);
  const setAudioPcm = useSubtitleStore((s) => s.setAudioPcm);
  const setToast = useSubtitleStore((s) => s.setToast);
  const toast = useSubtitleStore((s) => s.toast);
  const dirty = useSubtitleStore((s) => s.dirty);
  const fileName = useSubtitleStore((s) => s.fileName);

  const [recentFiles, setRecentFiles] = useState<string[]>([]);
  const [mkvModal, setMkvModal] = useState<{ probe: MediaProbeInfo; mode: 'subtitle' | 'reference' } | null>(null);
  const [linkedVideoBanner, setLinkedVideoBanner] = useState<string | null>(null);
  const [shiftOpen, setShiftOpen] = useState(false);
  const [styleOpen, setStyleOpen] = useState(false);
  const [findOpen, setFindOpen] = useState(false);
  const [assTagsOpen, setAssTagsOpen] = useState(false);
  const [turengModal, setTurengModal] = useState<{ open: boolean; query: string }>({ open: false, query: '' });
  const [richPanelOpen, setRichPanelOpen] = useState(false);
  const [missingPanelPrompt, setMissingPanelPrompt] = useState<{
    forceSaveAs: boolean;
    preferredFormat: 'ass' | 'srt';
  } | null>(null);
  const richPanelReminderDismissedRef = useRef(false);
  const [discordRpcOpen, setDiscordRpcOpen] = useState(false);
  const [rpcState, setRpcState] = useState<{ enabled: boolean; connected: boolean }>({
    enabled: false,
    connected: false,
  });
  const [dragActive, setDragActive] = useState(false);

  // Resizable layout proportions
  const [topHeightPct, setTopHeightPct] = useState(48);
  const [videoWidthPct, setVideoWidthPct] = useState(46);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const refreshRecent = useCallback(async () => {
    if (!window.richsub) return;
    try {
      const list = await window.richsub.getRecentFiles();
      setRecentFiles(list);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    refreshRecent();
  }, [refreshRecent]);

  // Auto-dismiss toast
  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 3500);
    return () => window.clearTimeout(t);
  }, [toast, setToast]);

  // Sync dirty state & window title + Discord RPC file name
  useEffect(() => {
    window.richsub?.setDirtyState?.(dirty, fileName);
    window.richsub?.rpcSetFile?.(fileName);
  }, [dirty, fileName]);

  // Subscribe to Discord RPC live status
  useEffect(() => {
    window.richsub?.rpcGet?.().then((res) => {
      if (res?.status) {
        setRpcState({ enabled: res.status.enabled, connected: res.status.connected });
      }
    }).catch(() => {});
    return window.richsub?.onRpcStatus?.((st) => {
      setRpcState({ enabled: st.enabled, connected: st.connected });
    });
  }, []);

  // Listen to FFmpeg video preparation progress
  useEffect(() => {
    if (!window.richsub) return;
    return window.richsub.onMediaProgress(({ percent, stage }) => {
      setVideoLoading(true, percent, stage);
    });
  }, [setVideoLoading]);

  // Autosave every 60s if dirty
  useEffect(() => {
    const interval = window.setInterval(async () => {
      const state = useSubtitleStore.getState();
      if (!state.dirty || !window.richsub) return;
      const content = serializeAss(state.doc);
      const res = await window.richsub.autosave(state.fileName, content);
      if (res.ok) markAutosaved();
    }, 60_000);
    return () => window.clearInterval(interval);
  }, [markAutosaved]);

  const loadVideoFile = useCallback(
    async (filePath: string, preferredAudioIndex?: number, keepTimeMs?: number) => {
      if (!window.richsub) return;
      setLinkedVideoBanner(null);
      setVideoLoading(true, 1, preferredAudioIndex !== undefined ? 'Ses izi değiştiriliyor...' : 'Video inceleniyor...');
      try {
        const res = await window.richsub.prepareVideo(filePath, preferredAudioIndex);
        const chosenTrack = res.probe.audioStreams?.[res.activeAudioIndex];
        setVideoLoaded({
          videoPath: filePath,
          streamUrl: res.streamUrl,
          width: res.probe.width,
          height: res.probe.height,
          fps: res.probe.fps,
          fpsString: res.probe.fpsString,
          durationMs: res.probe.durationMs,
          audioStreams: res.probe.audioStreams || [],
          activeAudioIndex: res.activeAudioIndex,
          keepTimeMs,
        });
        const audioTag = chosenTrack ? ` · Ses: ${chosenTrack.language.toUpperCase()}` : '';
        const currentSubPath = useSubtitleStore.getState().filePath;
        if (currentSubPath) {
          window.richsub.rememberVideoLink?.(currentSubPath, filePath).catch(() => {});
        }
        setToast(
          preferredAudioIndex !== undefined
            ? `Ses izi değiştirildi (${chosenTrack?.language.toUpperCase() || `#${res.activeAudioIndex + 1}`})`
            : `Video yüklendi (${res.probe.width}×${res.probe.height}, ${res.probe.fpsString} fps${audioTag}${
                res.probe.fontAttachments.length ? `, ${res.probe.fontAttachments.length} font` : ''
              })`
        );

        // Extract keyframes only on initial load (not audio switch)
        if (preferredAudioIndex === undefined) {
          window.richsub
            .extractKeyframes(filePath)
            .then((kfs) => {
              if (useSubtitleStore.getState().videoPath === filePath) {
                setKeyframes(kfs);
              }
            })
            .catch(() => {});
        }

        if (res.probe.hasAudio && window.richsub.extractAudioPcm) {
          setAudioLoading(true);
          window.richsub
            .extractAudioPcm(filePath, res.activeAudioIndex)
            .then((audioInfo) => {
              if (useSubtitleStore.getState().videoPath === filePath) {
                setAudioPcm(audioInfo.pcmPath, audioInfo.sampleRate);
              }
            })
            .catch(() => {
              setAudioLoading(false);
            });
        } else {
          setAudioLoading(false);
        }
      } catch (err) {
        setVideoLoading(false);
        setToast(`Video açılamadı: ${(err as Error).message}`);
      }
    },
    [setVideoLoading, setVideoLoaded, setKeyframes, setAudioLoading, setAudioPcm, setToast]
  );

  const openSubtitleFromPath = useCallback(
    async (filePath: string, asReference = false) => {
      if (!window.richsub) return;
      const lower = filePath.toLowerCase();

      if (lower.endsWith('.mkv')) {
        try {
          setToast('MKV altyazı izleri taranıyor...');
          const probe = await window.richsub.probeMedia(filePath);
          if (probe.subtitleStreams.length > 0) {
            setMkvModal({ probe, mode: asReference ? 'reference' : 'subtitle' });
          } else if (!asReference) {
            await loadVideoFile(filePath);
          } else {
            setToast('Bu MKV dosyasında gömülü altyazı izi yok.');
          }
        } catch (err) {
          setToast(`MKV okunamadı: ${(err as Error).message}`);
        }
        return;
      }

      if (!asReference && /\.(mp4|webm|mov|avi|m4v)$/i.test(lower)) {
        await loadVideoFile(filePath);
        return;
      }

      try {
        const file = await window.richsub.readTextFile(filePath);
        const doc = lower.endsWith('.srt') ? parseSrtToAss(file.content) : parseAss(file.content);

        if (asReference) {
          loadReferenceLines(doc.events, file.fileName);
          setToast(`Referans yüklendi: ${file.fileName} (${doc.events.length} satır)`);
        } else {
          richPanelReminderDismissedRef.current = false;
          loadDocument(doc, file.filePath, file.fileName);
          setToast(`Açıldı: ${file.fileName} (${doc.events.length} satır)`);
          refreshRecent();

          // Check remembered RichSub subtitle->video link first, then Aegisub Project Garbage
          let suggestedVideo = await window.richsub.getRememberedVideoLink?.(file.filePath);
          if (!suggestedVideo) {
            const linkedRaw = doc.projectGarbage['Video File'];
            if (linkedRaw && !linkedRaw.startsWith('?')) {
              suggestedVideo = await window.richsub.resolveRelative(file.filePath, linkedRaw);
            }
          }
          const curVideoPath = useSubtitleStore.getState().videoPath;
          if (suggestedVideo && suggestedVideo !== curVideoPath) {
            setLinkedVideoBanner(suggestedVideo);
          } else {
            setLinkedVideoBanner(null);
            if (curVideoPath) {
              window.richsub.rememberVideoLink?.(file.filePath, curVideoPath).catch(() => {});
            }
          }
        }
      } catch (err) {
        setToast(`Dosya okunamadı: ${(err as Error).message}`);
      }
    },
    [loadDocument, loadReferenceLines, loadVideoFile, refreshRecent, setToast]
  );

  const handleSave = useCallback(
    async (
      forceSaveAs = false,
      preferredFormat: 'ass' | 'srt' = 'ass',
      skipRichPanelCheck = false
    ): Promise<boolean> => {
      if (!window.richsub) return false;
      const state = useSubtitleStore.getState();

      // Remind the user if they forgot to add RichPanel when saving an .ass episode script
      const hasRichPanel = state.doc.events.some(
        (e) => !e.isComment && (/^richpanel/i.test(e.actor) || e.style.toLowerCase() === 'richpanel')
      );
      const dialogueCount = state.doc.events.filter((e) => !e.isComment).length;
      if (
        !skipRichPanelCheck &&
        preferredFormat === 'ass' &&
        !richPanelReminderDismissedRef.current &&
        dialogueCount >= 3 &&
        !hasRichPanel
      ) {
        setMissingPanelPrompt({ forceSaveAs, preferredFormat });
        return false;
      }

      let targetPath = forceSaveAs ? null : state.filePath;

      if (!targetPath || !/\.(ass|ssa|srt)$/i.test(targetPath)) {
        const baseName = state.fileName.replace(/\.(mkv|srt|ass|ssa)$/i, '');
        const defaultName = `${baseName}.${preferredFormat}`;
        targetPath = await window.richsub.saveSubtitleDialog(defaultName, preferredFormat);
        if (!targetPath) return false;
      }

      const isSrt = targetPath.toLowerCase().endsWith('.srt');
      const content = isSrt ? serializeAssToSrt(state.doc) : serializeAss(state.doc);
      try {
        await window.richsub.writeTextFile(targetPath, content, !isSrt);
        const savedName = targetPath.split(/[\\/]/).pop() || state.fileName;
        if (!isSrt || !state.filePath) {
          markSaved(targetPath, savedName);
        }
        if (state.videoPath) {
          window.richsub.rememberVideoLink?.(targetPath, state.videoPath).catch(() => {});
        }
        setToast(isSrt ? `SRT dışa aktarıldı: ${savedName}` : `Kaydedildi: ${savedName}`);
        refreshRecent();
        return true;
      } catch (err) {
        setToast(`Kaydetme hatası: ${(err as Error).message}`);
        return false;
      }
    },
    [markSaved, refreshRecent, setToast]
  );

  // Handle "Kaydet ve Çık" from native close confirmation dialog
  useEffect(() => {
    if (!window.richsub?.onRequestSaveAndClose) return;
    return window.richsub.onRequestSaveAndClose(async () => {
      const saved = await handleSave(false, 'ass', true);
      if (saved) {
        window.richsub.confirmClose();
      }
    });
  }, [handleSave]);

  const confirmDiscardIfDirty = useCallback(
    async (actionLabel: string): Promise<boolean> => {
      if (!useSubtitleStore.getState().dirty || !window.richsub?.confirmUnsaved) return true;
      const choice = await window.richsub.confirmUnsaved(actionLabel);
      if (choice === 0) {
        return handleSave(false, 'ass');
      }
      return choice === 1;
    },
    [handleSave]
  );

  const handleNewDocument = useCallback(async () => {
    if (!(await confirmDiscardIfDirty('Yeni dosya oluşturarak'))) return;
    richPanelReminderDismissedRef.current = false;
    newDocument();
  }, [confirmDiscardIfDirty, newDocument]);

  const handleOpenSubtitleDialog = useCallback(async () => {
    const picked = await window.richsub?.openSubtitleDialog();
    if (!picked) return;
    if (!/\.(mp4|webm|mov|avi|m4v)$/i.test(picked)) {
      if (!(await confirmDiscardIfDirty('Başka dosya açarak'))) return;
    }
    await openSubtitleFromPath(picked, false);
  }, [confirmDiscardIfDirty, openSubtitleFromPath]);

  const handleOpenReferenceDialog = useCallback(async () => {
    const picked = await window.richsub?.openReferenceDialog();
    if (picked) await openSubtitleFromPath(picked, true);
  }, [openSubtitleFromPath]);

  const handleOpenVideoDialog = useCallback(async () => {
    const picked = await window.richsub?.openVideoDialog();
    if (picked) await loadVideoFile(picked);
  }, [loadVideoFile]);

  const handleMkvTrackSelected = useCallback(
    async (stream: SubtitleStreamInfo, alsoLoadVideo: boolean) => {
      if (!mkvModal || !window.richsub) return;
      const { probe, mode } = mkvModal;
      setMkvModal(null);

      try {
        setToast(`Altyazı izi #${stream.subIndex + 1} çıkarılıyor...`);
        const extracted = await window.richsub.extractSubtitleTrack(
          probe.filePath,
          stream.streamIndex,
          stream.codec
        );
        const doc =
          extracted.format === 'srt' ? parseSrtToAss(extracted.content) : parseAss(extracted.content);
        const baseName = (probe.filePath.split(/[\\/]/).pop() || 'mkv').replace(/\.mkv$/i, '');
        const suggestedName = `${baseName}.${stream.language || 'sub'}.ass`;

        if (mode === 'reference') {
          loadReferenceLines(doc.events, suggestedName);
          setToast(`MKV referans yüklendi (${doc.events.length} satır)`);
        } else {
          richPanelReminderDismissedRef.current = false;
          loadDocument(doc, null, suggestedName);
          setToast(`MKV altyazısı açıldı (${doc.events.length} satır)`);
          if (alsoLoadVideo) {
            await loadVideoFile(probe.filePath);
          }
        }
      } catch (err) {
        const msg = (err as Error).message.replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/i, '');
        setToast(`Altyazı çıkarılamadı: ${msg}`);
      }
    },
    [mkvModal, loadDocument, loadReferenceLines, loadVideoFile, setToast]
  );

  // Global Aegisub-compatible keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA' || target?.tagName === 'SELECT';
      const ctrl = e.ctrlKey || e.metaKey;

      if (ctrl && e.key.toLowerCase() === 's') {
        e.preventDefault();
        handleSave(e.shiftKey);
        return;
      }
      if (ctrl && e.key.toLowerCase() === 'o') {
        e.preventDefault();
        handleOpenSubtitleDialog();
        return;
      }
      if (ctrl && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        if (e.shiftKey) {
          window.richsub?.openNewWindow?.();
        } else {
          handleNewDocument();
        }
        return;
      }
      if (ctrl && e.code === 'Space') {
        e.preventDefault();
        const st = useSubtitleStore.getState();
        const active = st.doc.events[st.activeIndex];
        if (active) st.requestPlayRange(active.startMs, active.endMs, true);
        return;
      }
      if (ctrl && !inInput && e.key.toLowerCase() === 'c') {
        e.preventDefault();
        const st = useSubtitleStore.getState();
        const selected = st.doc.events.filter((ev) => st.selectedIds.has(ev.id));
        if (selected.length > 0) {
          const text = serializeLinesForClipboard(selected);
          (window.richsub?.writeClipboardText
            ? window.richsub.writeClipboardText(text)
            : navigator.clipboard.writeText(text)
          ).then(() => st.setToast(`${selected.length} satır kopyalandı`));
        }
        return;
      }
      if (ctrl && !inInput && e.key.toLowerCase() === 'x') {
        e.preventDefault();
        const st = useSubtitleStore.getState();
        const selected = st.doc.events.filter((ev) => st.selectedIds.has(ev.id));
        if (selected.length > 0) {
          const text = serializeLinesForClipboard(selected);
          (window.richsub?.writeClipboardText
            ? window.richsub.writeClipboardText(text)
            : navigator.clipboard.writeText(text)
          ).then(() => {
            st.deleteSelected();
            st.setToast(`${selected.length} satır kesildi`);
          });
        }
        return;
      }
      if (ctrl && !inInput && e.key.toLowerCase() === 'v') {
        e.preventDefault();
        const st = useSubtitleStore.getState();
        (window.richsub?.readClipboardText
          ? window.richsub.readClipboardText()
          : navigator.clipboard.readText()
        ).then((raw) => {
          const parsed = parseLinesFromClipboard(raw, st.doc.styles[0]?.name || 'Default');
          if (parsed.length > 0) {
            st.pasteLinesAfter(st.activeIndex, parsed);
            st.setToast(`${parsed.length} satır yapıştırıldı`);
          }
        });
        return;
      }
      if (ctrl && e.key.toLowerCase() === 'q') {
        e.preventDefault();
        window.close();
        return;
      }
      if (ctrl && e.key.toLowerCase() === 'i') {
        e.preventDefault();
        setShiftOpen(true);
        return;
      }
      if (ctrl && (e.key.toLowerCase() === 'h' || e.key.toLowerCase() === 'f')) {
        e.preventDefault();
        setFindOpen(true);
        return;
      }
      if (ctrl && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        window.dispatchEvent(new CustomEvent('richsub:video-cmd', { detail: 'toggle-play' }));
        return;
      }
      if (ctrl && !inInput && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) useSubtitleStore.getState().redo();
        else useSubtitleStore.getState().undo();
        return;
      }
      if (ctrl && !inInput && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        useSubtitleStore.getState().redo();
        return;
      }
      if (ctrl && !inInput && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        useSubtitleStore.getState().selectAll();
        return;
      }
      if (ctrl && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        useSubtitleStore.getState().duplicateSelected();
        return;
      }
      if (ctrl && e.key === 'Delete') {
        e.preventDefault();
        useSubtitleStore.getState().deleteSelected();
        return;
      }

      // Video timing shortcuts (Ctrl+1/2/3/4)
      if (ctrl && ['1', '2', '3', '4'].includes(e.key)) {
        e.preventDefault();
        const st = useSubtitleStore.getState();
        const active = st.doc.events[st.activeIndex];
        if (!active) return;
        if (e.key === '1') st.requestSeek(active.startMs);
        else if (e.key === '2') st.requestSeek(active.endMs);
        else if (e.key === '3') {
          st.updateLine(
            st.activeIndex,
            { startMs: Math.round(st.currentTimeMs), endMs: Math.max(active.endMs, Math.round(st.currentTimeMs)) },
            true
          );
        } else if (e.key === '4') {
          st.updateLine(
            st.activeIndex,
            { endMs: Math.max(active.startMs, Math.round(st.currentTimeMs)) },
            true
          );
        }
        return;
      }

      // Alt+Left / Alt+Right: always step video frames
      if (e.altKey && e.key === 'ArrowLeft') {
        e.preventDefault();
        window.dispatchEvent(new CustomEvent('richsub:video-cmd', { detail: 'frame-prev' }));
        return;
      }
      if (e.altKey && e.key === 'ArrowRight') {
        e.preventDefault();
        window.dispatchEvent(new CustomEvent('richsub:video-cmd', { detail: 'frame-next' }));
        return;
      }
      if (e.altKey && e.key === 'ArrowUp') {
        e.preventDefault();
        useSubtitleStore.getState().moveSelectedLines(-1);
        return;
      }
      if (e.altKey && e.key === 'ArrowDown') {
        e.preventDefault();
        useSubtitleStore.getState().moveSelectedLines(1);
        return;
      }

      // Non-input navigation
      if (!inInput) {
        if (e.key === ' ') {
          e.preventDefault();
          window.dispatchEvent(new CustomEvent('richsub:video-cmd', { detail: 'toggle-play' }));
        } else if (e.shiftKey && e.key === 'ArrowLeft') {
          e.preventDefault();
          window.dispatchEvent(new CustomEvent('richsub:video-cmd', { detail: 'kf-prev' }));
        } else if (e.shiftKey && e.key === 'ArrowRight') {
          e.preventDefault();
          window.dispatchEvent(new CustomEvent('richsub:video-cmd', { detail: 'kf-next' }));
        } else if (e.key === 'ArrowLeft') {
          e.preventDefault();
          window.dispatchEvent(new CustomEvent('richsub:video-cmd', { detail: 'frame-prev' }));
        } else if (e.key === 'ArrowRight') {
          e.preventDefault();
          window.dispatchEvent(new CustomEvent('richsub:video-cmd', { detail: 'frame-next' }));
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          useSubtitleStore.getState().stepActiveLine(-1);
        } else if (e.key === 'ArrowDown') {
          e.preventDefault();
          useSubtitleStore.getState().stepActiveLine(1);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleSave, handleOpenSubtitleDialog, handleNewDocument]);

  // Splitters drag handlers
  const startVerticalResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const onMove = (ev: MouseEvent) => {
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const pct = ((ev.clientY - rect.top) / rect.height) * 100;
      setTopHeightPct(Math.max(26, Math.min(72, pct)));
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const startHorizontalResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const onMove = (ev: MouseEvent) => {
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const pct = ((ev.clientX - rect.left) / rect.width) * 100;
      setVideoWidthPct(Math.max(28, Math.min(68, pct)));
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  // Drag & Drop MKV / ASS / SRT / Video
  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setDragActive(false);
    const files = Array.from(e.dataTransfer.files);
    if (files.length === 0) return;
    const first = files[0] as File & { path?: string };
    const droppedPath = window.richsub?.getPathForFile
      ? window.richsub.getPathForFile(first)
      : first.path;
    if (droppedPath) {
      await openSubtitleFromPath(droppedPath, false);
    }
  };

  return (
    <div
      className="h-screen w-screen flex flex-col bg-[#0d0914] text-[#f4effa] overflow-hidden relative"
      onDragOver={(e) => {
        e.preventDefault();
        if (!dragActive) setDragActive(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragActive(false);
      }}
      onDrop={handleDrop}
    >
      <TopBar
        recentFiles={recentFiles}
        rpcConnected={rpcState.connected}
        rpcEnabled={rpcState.enabled}
        onNew={handleNewDocument}
        onOpenSubtitle={handleOpenSubtitleDialog}
        onOpenRecent={async (fp) => {
          if (!(await confirmDiscardIfDirty('Başka dosya açarak'))) return;
          openSubtitleFromPath(fp, false);
        }}
        onOpenVideo={handleOpenVideoDialog}
        onNewWindow={() => window.richsub?.openNewWindow?.()}
        onSave={() => handleSave(false, 'ass')}
        onSaveAsAss={() => handleSave(true, 'ass')}
        onExportSrt={() => handleSave(true, 'srt')}
        onOpenShiftTimes={() => setShiftOpen(true)}
        onOpenStyles={() => setStyleOpen(true)}
        onOpenFindReplace={() => setFindOpen(true)}
        onOpenAssTags={() => setAssTagsOpen(true)}
        onOpenTureng={() => setTurengModal({ open: true, query: '' })}
        onOpenRichPanel={() => setRichPanelOpen(true)}
        onOpenDiscordRpc={() => setDiscordRpcOpen(true)}
      />

      {/* Auto-detected Linked Video Banner (remembered per-subtitle link or Aegisub Project Garbage) */}
      {linkedVideoBanner && (
        <div className="bg-[#211538] border-b border-[#8b5cf6]/40 px-3 py-1.5 flex items-center justify-between gap-2 text-xs shrink-0">
          <div className="flex items-center gap-2 truncate">
            <Film className="w-3.5 h-3.5 text-[#f472b6] shrink-0" />
            <span className="text-[#d7cce8]">Bu altyazıyla daha önce kullanılan video bulundu:</span>
            <span className="font-mono-code text-white truncate">{linkedVideoBanner.split(/[\\/]/).pop()}</span>
            <span className="text-[#b5a7cf] hidden sm:inline">— Yanında bunu da açayım mı?</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => loadVideoFile(linkedVideoBanner)}
              className="px-2.5 py-0.5 rounded bg-[#8b5cf6] hover:bg-[#7c3aed] text-white font-medium cursor-pointer"
            >
              Evet, Videoyu Aç
            </button>
            <button
              onClick={() => setLinkedVideoBanner(null)}
              className="px-2 py-0.5 rounded bg-[#1a122b] hover:bg-[#2a1d45] text-[#b5a7cf] hover:text-white cursor-pointer"
            >
              Hayır
            </button>
          </div>
        </div>
      )}

      {/* Main Split Workspace */}
      <div ref={containerRef} className="flex-1 min-h-0 flex flex-col">
        {/* Top Row: Video Stage + Edit Panel */}
        <div style={{ height: `${topHeightPct}%` }} className="min-h-0 flex w-full">
          <div style={{ width: `${videoWidthPct}%` }} className="h-full min-w-0">
            <VideoStage
              onOpenVideo={handleOpenVideoDialog}
              onSwitchAudioTrack={(audioIdx) => {
                const st = useSubtitleStore.getState();
                if (st.videoPath) {
                  loadVideoFile(st.videoPath, audioIdx, st.currentTimeMs);
                }
              }}
            />
          </div>

          <div
            onMouseDown={startHorizontalResize}
            className="w-1 bg-[#1e1630] hover:bg-[#8b5cf6] cursor-col-resize transition-colors shrink-0"
          />

          <div style={{ width: `${100 - videoWidthPct}%` }} className="h-full min-w-0">
            <EditPanel
              onOpenStyleManager={() => setStyleOpen(true)}
              onOpenReference={handleOpenReferenceDialog}
              onOpenAssTags={() => setAssTagsOpen(true)}
              onOpenTureng={(q) => setTurengModal({ open: true, query: q || '' })}
            />
          </div>
        </div>

        {/* Horizontal Resize Divider */}
        <div
          onMouseDown={startVerticalResize}
          className="h-1 bg-[#1e1630] hover:bg-[#8b5cf6] cursor-row-resize transition-colors shrink-0"
        />

        {/* Bottom Row: Virtualized Subtitle Grid */}
        <div style={{ height: `${100 - topHeightPct}%` }} className="min-h-0 w-full">
          <SubtitleGrid />
        </div>
      </div>

      <StatusBar />

      {/* Drag & Drop Overlay */}
      {dragActive && (
        <div
          onDragLeave={() => setDragActive(false)}
          className="fixed inset-0 z-50 bg-[#0d0914]/85 backdrop-blur-sm border-2 border-dashed border-[#8b5cf6] flex flex-col items-center justify-center gap-3 pointer-events-none"
        >
          <Upload className="w-10 h-10 text-[#f472b6]" />
          <div className="text-base font-semibold text-white">ASS, SRT veya MKV dosyasını buraya bırak</div>
          <div className="text-xs text-[#a78bfa]">MKV bırakırsan gömülü altyazıyı, videoyu ve fontları tek seferde açabilirsin</div>
        </div>
      )}

      {/* Modals */}
      {mkvModal && (
        <MkvTrackModal
          probe={mkvModal.probe}
          mode={mkvModal.mode}
          onClose={() => setMkvModal(null)}
          onSelect={handleMkvTrackSelected}
          onLoadVideoOnly={
            mkvModal.mode === 'subtitle'
              ? () => {
                  const filePath = mkvModal.probe.filePath;
                  setMkvModal(null);
                  loadVideoFile(filePath);
                }
              : undefined
          }
        />
      )}
      {shiftOpen && <ShiftTimesModal onClose={() => setShiftOpen(false)} />}
      {styleOpen && <StyleManagerModal onClose={() => setStyleOpen(false)} />}
      {findOpen && <FindReplaceModal onClose={() => setFindOpen(false)} />}
      {assTagsOpen && <AssTagsModal onClose={() => setAssTagsOpen(false)} />}
      {turengModal.open && (
        <TurengModal
          initialQuery={turengModal.query}
          onClose={() => setTurengModal({ open: false, query: '' })}
        />
      )}
      {richPanelOpen && <RichPanelModal onClose={() => setRichPanelOpen(false)} />}
      {missingPanelPrompt && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-xl bg-[#161024] border border-[#4a3275] shadow-2xl overflow-hidden">
            <div className="px-4 py-3 bg-gradient-to-r from-[#24163d] to-[#31173b] border-b border-[#3a2658] flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#f472b6]" />
              <h2 className="text-sm font-semibold text-white">RichPanel Eklemeyi Unuttun mu?</h2>
            </div>
            <div className="p-4 text-xs text-[#d7cce8] leading-relaxed space-y-2">
              <p>
                Bu altyazı dosyasında henüz <strong className="text-white">RichPanel</strong> kredi paneli bulunmuyor.
              </p>
              <p className="text-[#9b8eb3]">
                Kaydetmeden önce paneli eklemek ister misin, yoksa panel olmadan mı kaydedelim?
              </p>
            </div>
            <div className="px-4 py-3 bg-[#120d1d] border-t border-[#261d38] flex items-center justify-end gap-2">
              <button
                onClick={() => setMissingPanelPrompt(null)}
                className="px-3 py-1.5 rounded-md bg-[#1e172f] hover:bg-[#2a2042] text-[#c7bce0] text-xs cursor-pointer"
              >
                İptal
              </button>
              <button
                onClick={() => {
                  const pending = missingPanelPrompt;
                  richPanelReminderDismissedRef.current = true;
                  setMissingPanelPrompt(null);
                  handleSave(pending.forceSaveAs, pending.preferredFormat, true);
                }}
                className="px-3 py-1.5 rounded-md bg-[#261c3d] hover:bg-[#342654] text-[#e9e0f8] text-xs cursor-pointer"
              >
                Panel Olmadan Kaydet
              </button>
              <button
                onClick={() => {
                  setMissingPanelPrompt(null);
                  setRichPanelOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-gradient-to-r from-[#8b5cf6] to-[#ec4899] hover:opacity-95 text-white text-xs font-semibold cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                RichPanel Ekle
              </button>
            </div>
          </div>
        </div>
      )}
      {discordRpcOpen && (
        <DiscordRpcModal
          onClose={() => setDiscordRpcOpen(false)}
          onStatusSync={(st) => setRpcState({ enabled: st.enabled, connected: st.connected })}
        />
      )}
    </div>
  );
};
