import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Crosshair,
  Film,
  KeyRound,
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { serializeAss } from '../core/assParser';
import { getLinePos, removeLinePos, setLinePos } from '../core/assTagEditor';
import { formatAssTime, msToFrame } from '../core/timeUtils';
import { useSubtitleStore } from '../store/useSubtitleStore';

interface VideoStageProps {
  onOpenVideo: () => void;
  onSwitchAudioTrack?: (audioIndex: number) => void;
}

export const VideoStage: React.FC<VideoStageProps> = ({ onOpenVideo, onSwitchAudioTrack }) => {
  const doc = useSubtitleStore((s) => s.doc);
  const docVersion = useSubtitleStore((s) => s.docVersion);
  const activeIndex = useSubtitleStore((s) => s.activeIndex);
  const videoStreamUrl = useSubtitleStore((s) => s.videoStreamUrl);
  const videoPath = useSubtitleStore((s) => s.videoPath);
  const videoWidth = useSubtitleStore((s) => s.videoWidth);
  const videoHeight = useSubtitleStore((s) => s.videoHeight);
  const fps = useSubtitleStore((s) => s.fps);
  const fpsString = useSubtitleStore((s) => s.fpsString);
  const durationMs = useSubtitleStore((s) => s.durationMs);
  const keyframes = useSubtitleStore((s) => s.keyframes);
  const currentTimeMs = useSubtitleStore((s) => s.currentTimeMs);
  const isPlaying = useSubtitleStore((s) => s.isPlaying);
  const videoLoading = useSubtitleStore((s) => s.videoLoading);
  const audioStreams = useSubtitleStore((s) => s.audioStreams);
  const activeAudioIndex = useSubtitleStore((s) => s.activeAudioIndex);
  const seekRequest = useSubtitleStore((s) => s.seekRequest);
  const playRangeRequest = useSubtitleStore((s) => s.playRangeRequest);
  const posToolActive = useSubtitleStore((s) => s.posToolActive);

  const setCurrentTimeMs = useSubtitleStore((s) => s.setCurrentTimeMs);
  const setIsPlaying = useSubtitleStore((s) => s.setIsPlaying);
  const setPosToolActive = useSubtitleStore((s) => s.setPosToolActive);
  const requestSeek = useSubtitleStore((s) => s.requestSeek);
  const requestPlayRange = useSubtitleStore((s) => s.requestPlayRange);
  const updateLine = useSubtitleStore((s) => s.updateLine);
  const clearVideo = useSubtitleStore((s) => s.clearVideo);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageBoxRef = useRef<HTMLDivElement | null>(null);
  const renderInFlightRef = useRef(false);
  const pendingRenderRef = useRef<{ timeMs: number; force: boolean } | null>(null);
  const assReadyRef = useRef(false);
  const playStopRef = useRef<{ stopMs: number; keepVisible: boolean } | null>(null);
  const draggingPosRef = useRef(false);

  const [assAvailable, setAssAvailable] = useState(true);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(0.8);
  const [playbackRate, setPlaybackRate] = useState(1);

  const activeLine = doc.events[activeIndex] ?? null;
  const scriptResX = Number(doc.scriptInfo['PlayResX']) || videoWidth || 1920;
  const scriptResY = Number(doc.scriptInfo['PlayResY']) || videoHeight || 1080;
  const activePos = useMemo(() => (activeLine ? getLinePos(activeLine.text) : null), [activeLine?.text]);

  // Target libass render resolution (capped nicely to 1280x720 for ultra-fast 1-2ms IPC compositing while keeping exact aspect ratio)
  const renderSize = useMemo(() => {
    const srcW = videoWidth || Number(doc.scriptInfo['PlayResX']) || 1920;
    const srcH = videoHeight || Number(doc.scriptInfo['PlayResY']) || 1080;
    const maxW = 1280;
    if (srcW <= maxW) return { w: Math.max(16, Math.round(srcW)), h: Math.max(16, Math.round(srcH)) };
    const scale = maxW / srcW;
    return { w: maxW, h: Math.max(16, Math.round(srcH * scale)) };
  }, [videoWidth, videoHeight, doc.scriptInfo]);

  const effectiveDurationMs = useMemo(() => {
    if (durationMs > 0) return durationMs;
    let maxEnd = 30000;
    for (const ev of doc.events) {
      if (ev.endMs > maxEnd) maxEnd = ev.endMs;
    }
    return maxEnd + 2000;
  }, [durationMs, doc.events]);

  const drawSubtitleAt = useCallback(async (timeMs: number, force = false) => {
    if (!assReadyRef.current || !window.richsub) return;
    if (renderInFlightRef.current) {
      pendingRenderRef.current = { timeMs, force: force || Boolean(pendingRenderRef.current?.force) };
      return;
    }

    renderInFlightRef.current = true;
    try {
      const res = await window.richsub.assRenderFrame(timeMs, force);
      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          if (res.status === 'empty') {
            ctx.clearRect(0, 0, canvas.width, canvas.height);
          } else if (res.status === 'frame' && res.rgba && res.w && res.h) {
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            const clamped = new Uint8ClampedArray(res.rgba);
            const imgData = new ImageData(clamped, res.w, res.h);
            ctx.putImageData(imgData, res.x ?? 0, res.y ?? 0);
          }
        }
      }
    } catch (err) {
      console.error('[VideoStage] libass render error:', err);
    } finally {
      renderInFlightRef.current = false;
      if (pendingRenderRef.current) {
        const next = pendingRenderRef.current;
        pendingRenderRef.current = null;
        drawSubtitleAt(next.timeMs, next.force);
      }
    }
  }, []);

  const serializeForLibass = useCallback(() => {
    const st = useSubtitleStore.getState();
    const ov = st.renderPreviewOverride;
    if (!ov || ov.lineIndex < 0 || ov.lineIndex >= st.doc.events.length) {
      return serializeAss(st.doc);
    }
    const events = st.doc.events.map((ev, idx) => {
      if (idx !== ov.lineIndex) return ev;
      return {
        ...ev,
        style: ov.styleName ?? ev.style,
        text: ov.text ?? ev.text,
      };
    });
    return serializeAss({ ...st.doc, events });
  }, []);

  // Init libass whenever render resolution changes
  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!window.richsub) return;
      const avail = await window.richsub.assAvailable();
      if (cancelled) return;
      setAssAvailable(avail);
      if (!avail) return;

      await window.richsub.assInit(renderSize.w, renderSize.h);
      const serialized = serializeForLibass();
      await window.richsub.assLoadTrack(serialized);
      assReadyRef.current = true;
      if (!cancelled) {
        drawSubtitleAt(useSubtitleStore.getState().currentTimeMs, true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [renderSize.w, renderSize.h, drawSubtitleAt, serializeForLibass]);

  // Reload ASS track into native libass on document changes (fast 45ms debounce during typing)
  useEffect(() => {
    if (!assReadyRef.current || !window.richsub) return;
    const timer = window.setTimeout(async () => {
      try {
        const assText = serializeForLibass();
        await window.richsub.assLoadTrack(assText);
        drawSubtitleAt(useSubtitleStore.getState().currentTimeMs, true);
      } catch (err) {
        console.error('[VideoStage] Track sync error:', err);
      }
    }, 45);
    return () => window.clearTimeout(timer);
  }, [docVersion, drawSubtitleAt, serializeForLibass]);

  // Handle external seek requests
  useEffect(() => {
    if (!seekRequest) return;
    playStopRef.current = null;
    const v = videoRef.current;
    if (v && videoStreamUrl) {
      v.currentTime = seekRequest.timeMs / 1000;
    }
    drawSubtitleAt(seekRequest.timeMs, true);
  }, [seekRequest, videoStreamUrl, drawSubtitleAt]);

  // Handle exact range playback requests (Play Active Line / AudioTimeline)
  useEffect(() => {
    if (!playRangeRequest) return;
    const { startMs, endMs, keepVisible } = playRangeRequest;
    const frameMarginMs = Math.max(48, Math.round(1000 / (fps || 23.976)) + 12);
    const dur = Math.max(0, endMs - startMs);
    const stopMs = keepVisible
      ? dur > frameMarginMs * 2
        ? endMs - frameMarginMs
        : Math.max(startMs, endMs - Math.max(15, Math.floor(dur / 4)))
      : endMs;

    playStopRef.current = { stopMs, keepVisible: Boolean(keepVisible) };
    const v = videoRef.current;
    if (v && videoStreamUrl) {
      v.currentTime = startMs / 1000;
      v.play().catch(() => {});
      setIsPlaying(true);
    } else {
      setCurrentTimeMs(startMs);
      setIsPlaying(true);
    }
    drawSubtitleAt(startMs, true);
  }, [playRangeRequest, fps, videoStreamUrl, setIsPlaying, setCurrentTimeMs, drawSubtitleAt]);

  const checkRangeStop = useCallback(
    (tMs: number): boolean => {
      const stop = playStopRef.current;
      if (!stop) return false;
      if (tMs < stop.stopMs) return false;

      playStopRef.current = null;
      const v = videoRef.current;
      if (v && !v.paused) v.pause();

      if (stop.keepVisible) {
        const parkMs = stop.stopMs;
        if (v && videoStreamUrl && Math.abs(v.currentTime * 1000 - parkMs) > 8) {
          v.currentTime = parkMs / 1000;
        }
        setCurrentTimeMs(parkMs);
        drawSubtitleAt(parkMs, true);
      }
      setIsPlaying(false);
      return true;
    },
    [videoStreamUrl, setCurrentTimeMs, setIsPlaying, drawSubtitleAt]
  );

  // Fallback check if currentTimeMs updated outside rVFC
  useEffect(() => {
    if (!isPlaying || !playStopRef.current) return;
    checkRangeStop(currentTimeMs);
  }, [currentTimeMs, isPlaying, checkRangeStop]);

  // Direct click / drag positioning on video stage (\pos(x,y))
  const applyPosFromPointer = useCallback(
    (clientX: number, clientY: number, pushUndo: boolean) => {
      const box = stageBoxRef.current;
      const curLine = useSubtitleStore.getState().doc.events[useSubtitleStore.getState().activeIndex];
      if (!box || !curLine) return;
      const rect = box.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const normX = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      const normY = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
      const x = Math.round(normX * scriptResX);
      const y = Math.round(normY * scriptResY);

      const nextText = setLinePos(curLine.text, x, y);
      updateLine(useSubtitleStore.getState().activeIndex, { text: nextText }, pushUndo);

      // Ensure preview time is inside this line so user sees the moved subtitle immediately
      const st = useSubtitleStore.getState();
      if (st.currentTimeMs < curLine.startMs || st.currentTimeMs > curLine.endMs) {
        const mid = Math.round((curLine.startMs + curLine.endMs) / 2);
        requestSeek(mid);
      }
    },
    [scriptResX, scriptResY, updateLine, requestSeek]
  );

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (!draggingPosRef.current) return;
      applyPosFromPointer(e.clientX, e.clientY, false);
    };
    const onUp = () => {
      draggingPosRef.current = false;
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [applyPosFromPointer]);

  // Frame-accurate subtitle loop synced to HTML5 <video> via requestVideoFrameCallback
  useEffect(() => {
    const v = videoRef.current;
    if (!v || !videoStreamUrl) return;

    let rafHandle: number | null = null;
    let active = true;

    const onVideoFrame = (_now: number, meta?: { mediaTime?: number }) => {
      if (!active) return;
      const tMs = Math.round(((meta?.mediaTime ?? v.currentTime) || 0) * 1000);
      if (!checkRangeStop(tMs)) {
        setCurrentTimeMs(tMs);
        drawSubtitleAt(tMs, false);
      }
      if ('requestVideoFrameCallback' in v) {
        rafHandle = (v as any).requestVideoFrameCallback(onVideoFrame);
      }
    };

    if ('requestVideoFrameCallback' in v) {
      rafHandle = (v as any).requestVideoFrameCallback(onVideoFrame);
    }

    return () => {
      active = false;
      if (rafHandle !== null && 'cancelVideoFrameCallback' in v) {
        (v as any).cancelVideoFrameCallback(rafHandle);
      }
    };
  }, [videoStreamUrl, setCurrentTimeMs, drawSubtitleAt, checkRangeStop]);

  // Dummy playback timer when no video is loaded
  useEffect(() => {
    if (videoStreamUrl || !isPlaying) return;
    let last = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const dt = (now - last) * playbackRate;
      last = now;
      const cur = useSubtitleStore.getState().currentTimeMs + dt;
      if (checkRangeStop(cur)) return;
      if (cur >= effectiveDurationMs) {
        setIsPlaying(false);
        setCurrentTimeMs(0);
        drawSubtitleAt(0, true);
        return;
      }
      setCurrentTimeMs(cur);
      drawSubtitleAt(cur, false);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [videoStreamUrl, isPlaying, playbackRate, effectiveDurationMs, setCurrentTimeMs, setIsPlaying, drawSubtitleAt, checkRangeStop]);

  // Sync volume & playback rate
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    v.muted = muted;
    v.volume = volume;
    v.playbackRate = playbackRate;
  }, [muted, volume, playbackRate, videoStreamUrl]);

  const togglePlay = useCallback(() => {
    const v = videoRef.current;
    if (v && videoStreamUrl) {
      if (v.paused) {
        v.play().catch(() => {});
        setIsPlaying(true);
      } else {
        v.pause();
        setIsPlaying(false);
      }
    } else {
      setIsPlaying(!isPlaying);
    }
  }, [videoStreamUrl, isPlaying, setIsPlaying]);

  const stepFrame = useCallback(
    (deltaFrames: number) => {
      const v = videoRef.current;
      if (v && !v.paused) {
        v.pause();
        setIsPlaying(false);
      }
      const frameDurMs = 1000 / (fps || 23.976);
      const target = Math.max(0, Math.min(effectiveDurationMs, currentTimeMs + deltaFrames * frameDurMs));
      requestSeek(target);
    },
    [fps, effectiveDurationMs, currentTimeMs, requestSeek, setIsPlaying]
  );

  const jumpKeyframe = useCallback(
    (dir: -1 | 1) => {
      if (keyframes.length === 0) {
        stepFrame(dir * 24);
        return;
      }
      const v = videoRef.current;
      if (v && !v.paused) {
        v.pause();
        setIsPlaying(false);
      }
      if (dir === 1) {
        const next = keyframes.find((k) => k > currentTimeMs + 45);
        if (next !== undefined) requestSeek(next);
      } else {
        for (let i = keyframes.length - 1; i >= 0; i--) {
          if (keyframes[i] < currentTimeMs - 45) {
            requestSeek(keyframes[i]);
            break;
          }
        }
      }
    },
    [keyframes, currentTimeMs, requestSeek, setIsPlaying, stepFrame]
  );

  // Listen to custom playback/navigation events dispatched from global keyboard handler
  useEffect(() => {
    const onCmd = (e: Event) => {
      const detail = (e as CustomEvent<string>).detail;
      if (detail === 'toggle-play') togglePlay();
      else if (detail === 'pause') {
        playStopRef.current = null;
        const v = videoRef.current;
        if (v && !v.paused) v.pause();
        setIsPlaying(false);
      } else if (detail === 'frame-prev') stepFrame(-1);
      else if (detail === 'frame-next') stepFrame(1);
      else if (detail === 'kf-prev') jumpKeyframe(-1);
      else if (detail === 'kf-next') jumpKeyframe(1);
    };
    window.addEventListener('richsub:video-cmd', onCmd);
    return () => window.removeEventListener('richsub:video-cmd', onCmd);
  }, [togglePlay, stepFrame, jumpKeyframe]);

  const handleSeekBarClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    requestSeek(Math.round(ratio * effectiveDurationMs));
  };

  const progressPct = effectiveDurationMs > 0 ? Math.min(100, (currentTimeMs / effectiveDurationMs) * 100) : 0;
  const activeStartPct = activeLine && effectiveDurationMs > 0 ? (activeLine.startMs / effectiveDurationMs) * 100 : 0;
  const activeWidthPct =
    activeLine && effectiveDurationMs > 0
      ? Math.max(0.35, ((activeLine.endMs - activeLine.startMs) / effectiveDurationMs) * 100)
      : 0;

  return (
    <div className="flex flex-col h-full bg-[#0b0711] border-r border-[#2b2140] select-none">
      {/* Video / Dummy Stage */}
      <div className="relative flex-1 min-h-0 flex items-center justify-center overflow-hidden p-2">
        <div
          ref={stageBoxRef}
          onMouseDown={(e) => {
            if (!posToolActive || e.button !== 0) return;
            // Don't trigger if clicking floating toolbar buttons inside stage
            if ((e.target as HTMLElement).closest('button')) return;
            e.preventDefault();
            draggingPosRef.current = true;
            applyPosFromPointer(e.clientX, e.clientY, true);
          }}
          className={`relative max-w-full max-h-full flex items-center justify-center rounded-md overflow-hidden border border-[#2b2140]/80 shadow-2xl ${
            videoStreamUrl ? 'bg-black' : 'rs-checkerboard'
          } ${posToolActive ? 'cursor-crosshair' : ''}`}
          style={{ aspectRatio: `${renderSize.w} / ${renderSize.h}`, height: '100%' }}
        >
          {videoStreamUrl ? (
            <video
              ref={videoRef}
              src={videoStreamUrl}
              className="w-full h-full object-contain block pointer-events-none"
              playsInline
              onPlay={() => setIsPlaying(true)}
              onPause={() => setIsPlaying(false)}
              onError={(e) => {
                const err = e.currentTarget.error;
                console.error('[VideoStage] HTMLVideoElement error:', err?.code, err?.message);
                setIsPlaying(false);
                useSubtitleStore
                  .getState()
                  .setToast(`Video oynatma hatası (kod ${err?.code ?? '?'}): Lütfen videoyu yeniden aç.`);
              }}
              onSeeked={(e) => {
                const tMs = Math.round(e.currentTarget.currentTime * 1000);
                setCurrentTimeMs(tMs);
                drawSubtitleAt(tMs, true);
              }}
              onTimeUpdate={(e) => {
                const vid = e.currentTarget;
                const tMs = Math.round(vid.currentTime * 1000);
                if (checkRangeStop(tMs)) return;
                if (typeof (vid as { requestVideoFrameCallback?: unknown }).requestVideoFrameCallback !== 'function') {
                  setCurrentTimeMs(tMs);
                  drawSubtitleAt(tMs, false);
                }
              }}
            />
          ) : (
            <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
              <div className="px-3 py-1.5 rounded-full bg-[#140f1f]/80 border border-[#2b2140] text-[11px] text-[#9b8eb3] flex items-center gap-2 backdrop-blur-sm">
                <Sparkles className="w-3.5 h-3.5 text-[#a78bfa]" />
                <span>Canlı libass Önizleme ({renderSize.w}×{renderSize.h})</span>
              </div>
            </div>
          )}

          {/* Native libass Canvas Overlay */}
          <canvas
            ref={canvasRef}
            width={renderSize.w}
            height={renderSize.h}
            className="absolute inset-0 w-full h-full pointer-events-none"
          />

          {/* Visual \pos(x,y) Crosshair Anchor */}
          {posToolActive && activePos && (
            <div
              className="absolute pointer-events-none z-10"
              style={{
                left: `${(activePos.x / scriptResX) * 100}%`,
                top: `${(activePos.y / scriptResY) * 100}%`,
              }}
            >
              <div className="relative -translate-x-1/2 -translate-y-1/2">
                <div className="w-6 h-[1.5px] bg-[#f472b6] absolute top-1/2 -left-3 -translate-y-1/2 shadow" />
                <div className="h-6 w-[1.5px] bg-[#f472b6] absolute left-1/2 -top-3 -translate-x-1/2 shadow" />
                <div className="w-3 h-3 rounded-full border-2 border-[#f472b6] bg-[#8b5cf6]/60 shadow" />
                <div className="absolute left-3.5 -top-4 px-1.5 py-0.5 rounded bg-[#0d0914]/90 border border-[#f472b6]/60 text-[10px] font-mono-code text-[#fbcfe8] whitespace-nowrap">
                  {activePos.x}, {activePos.y}
                </div>
              </div>
            </div>
          )}

          {/* Top-left Visual Position Tool Pill */}
          <div className="absolute top-2 left-2 flex items-center gap-1 z-10">
            <button
              onClick={() => setPosToolActive(!posToolActive)}
              title="Video üstüne tıklayarak veya sürükleyerek altyazının yerini (\pos) değiştir"
              className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-[11px] font-medium border transition cursor-pointer backdrop-blur-sm ${
                posToolActive
                  ? 'bg-[#8b5cf6]/85 border-[#c4b5fd]/60 text-white shadow'
                  : 'bg-black/60 hover:bg-[#1f1733]/90 border-white/15 text-white/75'
              }`}
            >
              <Crosshair className="w-3.5 h-3.5" />
              Konum (\pos)
            </button>
            {activeLine && activePos && (
              <button
                onClick={() => updateLine(activeIndex, { text: removeLinePos(activeLine.text) }, true)}
                title="Bu satırın \pos konumunu sıfırla"
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-black/65 hover:bg-rose-500/80 text-white/85 border border-white/15 text-[10px] transition cursor-pointer backdrop-blur-sm"
              >
                <RotateCcw className="w-3 h-3" />
                Sıfırla
              </button>
            )}
          </div>

          {/* Top-right Video Badge / Close */}
          <div className="absolute top-2 right-2 flex items-center gap-1.5">
            {!videoStreamUrl ? (
              <button
                onClick={onOpenVideo}
                className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#1a1329]/90 hover:bg-[#8b5cf6] text-[#e9e0f8] hover:text-white border border-[#3a2c58] text-xs font-medium transition cursor-pointer backdrop-blur-sm"
              >
                <Film className="w-3.5 h-3.5" />
                Video Aç
              </button>
            ) : (
              <button
                onClick={clearVideo}
                title="Videoyu Kapat"
                className="p-1 rounded bg-black/65 hover:bg-rose-500/80 text-white/80 hover:text-white border border-white/10 transition cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {!assAvailable && (
            <div className="absolute bottom-2 left-2 px-2 py-1 rounded bg-amber-950/90 border border-amber-500/40 text-amber-200 text-[11px]">
              libass motoru derlenmemiş (npm run build:native)
            </div>
          )}

          {/* MKV Remux / Load Progress Overlay */}
          {videoLoading.active && (
            <div className="absolute inset-0 bg-[#0d0914]/88 backdrop-blur-sm flex flex-col items-center justify-center gap-3 p-6 z-20">
              <div className="text-sm font-medium text-[#f4effa]">{videoLoading.stage || 'Video hazırlanıyor...'}</div>
              <div className="w-64 h-2 bg-[#231a35] rounded-full overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-[#8b5cf6] to-[#f472b6] transition-all duration-200"
                  style={{ width: `${Math.max(4, videoLoading.percent)}%` }}
                />
              </div>
              <div className="text-xs text-[#9b8eb3] font-mono-code">{videoLoading.percent}%</div>
            </div>
          )}
        </div>
      </div>

      {/* Seekbar with Active Line Range & Keyframe Ticks */}
      <div className="px-3 pt-1.5 pb-1 bg-[#120d1c] border-t border-[#261d38]">
        <div
          onClick={handleSeekBarClick}
          className="relative h-5 flex items-center cursor-pointer group"
          title="Zaman çubuğu (pembe çizgiler = keyframe, mor blok = aktif satır)"
        >
          <div className="w-full h-1.5 bg-[#241b36] rounded-full relative overflow-hidden">
            {/* Active subtitle highlight band */}
            {activeLine && (
              <div
                className="absolute top-0 bottom-0 bg-[#f472b6]/45"
                style={{ left: `${activeStartPct}%`, width: `${activeWidthPct}%` }}
              />
            )}
            {/* Keyframe ticks (sampled if huge) */}
            {keyframes.length > 0 &&
              keyframes
                .filter((_, idx) => keyframes.length <= 250 || idx % Math.ceil(keyframes.length / 250) === 0)
                .map((kf, idx) => (
                  <div
                    key={idx}
                    className="absolute top-0 bottom-0 w-[1px] bg-[#f472b6]/55"
                    style={{ left: `${(kf / effectiveDurationMs) * 100}%` }}
                  />
                ))}
            {/* Progress fill */}
            <div
              className="absolute top-0 bottom-0 left-0 bg-gradient-to-r from-[#8b5cf6] to-[#a78bfa]"
              style={{ width: `${progressPct}%` }}
            />
          </div>
          {/* Scrubber thumb */}
          <div
            className="absolute w-3 h-3 rounded-full bg-white border-2 border-[#8b5cf6] shadow -ml-1.5 group-hover:scale-125 transition-transform"
            style={{ left: `${progressPct}%` }}
          />
        </div>

        {/* Transport & Frame Controls */}
        <div className="flex items-center justify-between gap-2 mt-1 pb-1">
          <div className="flex items-center gap-1">
            <button
              onClick={togglePlay}
              title="Oynat / Duraklat (Ctrl+P)"
              className="w-7 h-7 flex items-center justify-center rounded-md bg-[#8b5cf6] hover:bg-[#7c3aed] text-white transition cursor-pointer"
            >
              {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 ml-0.5" />}
            </button>

            {activeLine && (
              <button
                onClick={() => requestPlayRange(activeLine.startMs, activeLine.endMs, true)}
                title="Sadece Seçili Satırı Oynat — Altyazı kaybolmadan hemen önce durur (Ctrl+Space)"
                className="h-7 px-2 flex items-center justify-center gap-0.5 rounded-md bg-rose-600/90 hover:bg-rose-500 text-white font-mono-code text-[11px] font-bold transition cursor-pointer shadow-sm shadow-rose-900/40"
              >
                <span className="opacity-80">[</span>
                <Play className="w-3 h-3 fill-current" />
                <span className="opacity-80">]</span>
              </button>
            )}

            <div className="flex items-center bg-[#1a1328] rounded-md border border-[#2b2140] ml-1">
              <button
                onClick={() => jumpKeyframe(-1)}
                title="Önceki Keyframe (Shift+Sol)"
                className="p-1.5 text-[#b5a7cf] hover:text-[#f472b6] hover:bg-[#251b38] rounded-l-md transition cursor-pointer"
              >
                <SkipBack className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => stepFrame(-1)}
                title="Önceki Kare (-1f)"
                className="p-1.5 text-[#b5a7cf] hover:text-white hover:bg-[#251b38] transition cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => stepFrame(1)}
                title="Sonraki Kare (+1f)"
                className="p-1.5 text-[#b5a7cf] hover:text-white hover:bg-[#251b38] transition cursor-pointer"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => jumpKeyframe(1)}
                title="Sonraki Keyframe (Shift+Sağ)"
                className="p-1.5 text-[#b5a7cf] hover:text-[#f472b6] hover:bg-[#251b38] rounded-r-md transition cursor-pointer"
              >
                <SkipForward className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Snap active line timing to video */}
            {activeLine && (
              <div className="flex items-center gap-1 ml-1">
                <button
                  onClick={() =>
                    updateLine(
                      activeIndex,
                      { startMs: Math.round(currentTimeMs), endMs: Math.max(activeLine.endMs, Math.round(currentTimeMs)) },
                      true
                    )
                  }
                  title="Başlangıcı Şu Anki Kareye Al (Ctrl+3)"
                  className="px-2 py-1 text-[10px] font-medium rounded bg-[#1a1328] hover:bg-[#8b5cf6]/30 text-[#c4b5fd] cursor-pointer"
                >
                  Baş Al
                </button>
                <button
                  onClick={() =>
                    updateLine(
                      activeIndex,
                      { endMs: Math.max(activeLine.startMs, Math.round(currentTimeMs)) },
                      true
                    )
                  }
                  title="Bitişi Şu Anki Kareye Al (Ctrl+4)"
                  className="px-2 py-1 text-[10px] font-medium rounded bg-[#1a1328] hover:bg-[#f472b6]/30 text-[#f9a8d4] cursor-pointer"
                >
                  Bit Al
                </button>
              </div>
            )}
          </div>

          {/* Timecode + Frame + KF count + Speed + Volume */}
          <div className="flex items-center gap-2.5 text-[11px]">
            <div className="font-mono-code text-[#f4effa] bg-[#1a1328] px-2 py-0.5 rounded border border-[#2b2140]">
              {formatAssTime(currentTimeMs)}
              <span className="text-[#7c6e98] ml-1.5">F:{msToFrame(currentTimeMs, fps)}</span>
            </div>

            {keyframes.length > 0 && (
              <span className="hidden xl:inline-flex items-center gap-1 text-[10px] text-[#f472b6]/80" title="Keyframe sayısı">
                <KeyRound className="w-3 h-3" />
                {keyframes.length}
              </span>
            )}

            {audioStreams.length > 1 && onSwitchAudioTrack && (
              <select
                value={activeAudioIndex}
                onChange={(e) => onSwitchAudioTrack(Number(e.target.value))}
                title="Seslendirme / Ses İzi Seç"
                className="bg-[#1a1328] text-[#f9a8d4] border border-[#3d295c] rounded px-1.5 py-0.5 text-[10px] font-medium outline-none cursor-pointer max-w-[115px]"
              >
                {audioStreams.map((a) => (
                  <option key={a.audioIndex} value={a.audioIndex} className="bg-[#1a1328] text-white">
                    Ses {a.audioIndex + 1}: {a.language.toUpperCase()}
                    {a.title ? ` (${a.title})` : ''}
                  </option>
                ))}
              </select>
            )}

            <select
              value={playbackRate}
              onChange={(e) => setPlaybackRate(Number(e.target.value))}
              title="Oynatma Hızı"
              className="bg-[#1a1328] text-[#c7bce0] border border-[#2b2140] rounded px-1 py-0.5 text-[10px] outline-none cursor-pointer"
            >
              <option value={0.5}>0.5x</option>
              <option value={0.75}>0.75x</option>
              <option value={1}>1x</option>
              <option value={1.25}>1.25x</option>
              <option value={1.5}>1.5x</option>
              <option value={2}>2x</option>
            </select>

            {videoStreamUrl && (
              <div className="flex items-center gap-1">
                <button
                  onClick={() => setMuted((m) => !m)}
                  className="text-[#9b8eb3] hover:text-white cursor-pointer"
                >
                  {muted || volume === 0 ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                </button>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={muted ? 0 : volume}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    setVolume(v);
                    if (v > 0) setMuted(false);
                  }}
                  className="w-14 accent-[#8b5cf6] cursor-pointer"
                />
              </div>
            )}
          </div>
        </div>

        {videoPath && (
          <div className="text-[10px] text-[#7c6e98] truncate pb-0.5 flex items-center justify-between">
            <span className="truncate">{videoPath.split(/[\\/]/).pop()}</span>
            <span className="font-mono-code shrink-0 ml-2">
              {videoWidth}×{videoHeight} · {fpsString} fps
            </span>
          </div>
        )}
      </div>
    </div>
  );
};
