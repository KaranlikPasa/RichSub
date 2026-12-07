import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AudioWaveform,
  Check,
  ChevronDown,
  ChevronUp,
  Play,
  SkipBack,
  SkipForward,
  Square,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { formatAssTime } from '../core/timeUtils';
import { useSubtitleStore } from '../store/useSubtitleStore';

const FFT_SIZE = 256;
const HALF_FFT = FFT_SIZE / 2;
const RULER_H = 18;

// Precomputed Hann window for clean spectrogram
const HANN = new Float32Array(FFT_SIZE);
for (let i = 0; i < FFT_SIZE; i++) {
  HANN[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (FFT_SIZE - 1)));
}

// Precomputed bit-reversal indices & twiddle tables for fast in-place Radix-2 FFT
const BIT_REV = new Uint16Array(FFT_SIZE);
{
  const bits = Math.log2(FFT_SIZE);
  for (let i = 0; i < FFT_SIZE; i++) {
    let r = 0;
    let x = i;
    for (let b = 0; b < bits; b++) {
      r = (r << 1) | (x & 1);
      x >>= 1;
    }
    BIT_REV[i] = r;
  }
}
const COS_TBL = new Float32Array(HALF_FFT);
const SIN_TBL = new Float32Array(HALF_FFT);
for (let i = 0; i < HALF_FFT; i++) {
  const angle = (-2 * Math.PI * i) / FFT_SIZE;
  COS_TBL[i] = Math.cos(angle);
  SIN_TBL[i] = Math.sin(angle);
}

// Icy Blue / RichSub Violet-Cyan Spectrogram LUT (256 entries x RGBA)
const SPEC_LUT = new Uint8Array(256 * 4);
{
  const stops: Array<[number, number, number, number]> = [
    [0, 16, 10, 32],       // deep RichSub dark plum
    [45, 36, 18, 78],      // indigo
    [100, 42, 46, 145],    // royal violet-blue
    [155, 32, 118, 212],   // vivid blue
    [205, 56, 198, 245],   // icy cyan
    [255, 232, 252, 255],  // bright ice white
  ];
  for (let v = 0; v < 256; v++) {
    let s0 = stops[0];
    let s1 = stops[stops.length - 1];
    for (let k = 0; k < stops.length - 1; k++) {
      if (v >= stops[k][0] && v <= stops[k + 1][0]) {
        s0 = stops[k];
        s1 = stops[k + 1];
        break;
      }
    }
    const t = s1[0] === s0[0] ? 0 : (v - s0[0]) / (s1[0] - s0[0]);
    SPEC_LUT[v * 4 + 0] = Math.round(s0[1] + (s1[1] - s0[1]) * t);
    SPEC_LUT[v * 4 + 1] = Math.round(s0[2] + (s1[2] - s0[2]) * t);
    SPEC_LUT[v * 4 + 2] = Math.round(s0[3] + (s1[3] - s0[3]) * t);
    SPEC_LUT[v * 4 + 3] = 255;
  }
}

function fftMagnitude(re: Float32Array, im: Float32Array): void {
  // Bit-reversal permutation
  for (let i = 0; i < FFT_SIZE; i++) {
    const j = BIT_REV[i];
    if (j > i) {
      const tr = re[i];
      re[i] = re[j];
      re[j] = tr;
      const ti = im[i];
      im[i] = im[j];
      im[j] = ti;
    }
  }
  for (let size = 2; size <= FFT_SIZE; size <<= 1) {
    const half = size >> 1;
    const step = FFT_SIZE / size;
    for (let i = 0; i < FFT_SIZE; i += size) {
      for (let j = 0; j < half; j++) {
        const k = j * step;
        const wr = COS_TBL[k];
        const wi = SIN_TBL[k];
        const idx1 = i + j;
        const idx2 = idx1 + half;
        const tr = wr * re[idx2] - wi * im[idx2];
        const ti = wr * im[idx2] + wi * re[idx2];
        re[idx2] = re[idx1] - tr;
        im[idx2] = im[idx1] - ti;
        re[idx1] += tr;
        im[idx1] += ti;
      }
    }
  }
}

export const AudioTimeline: React.FC = () => {
  const doc = useSubtitleStore((s) => s.doc);
  const activeIndex = useSubtitleStore((s) => s.activeIndex);
  const durationMs = useSubtitleStore((s) => s.durationMs);
  const keyframes = useSubtitleStore((s) => s.keyframes);
  const currentTimeMs = useSubtitleStore((s) => s.currentTimeMs);
  const audioPcmPath = useSubtitleStore((s) => s.audioPcmPath);
  const audioSampleRate = useSubtitleStore((s) => s.audioSampleRate);
  const audioLoading = useSubtitleStore((s) => s.audioLoading);
  const showAudioPanel = useSubtitleStore((s) => s.showAudioPanel);

  const setShowAudioPanel = useSubtitleStore((s) => s.setShowAudioPanel);
  const updateLine = useSubtitleStore((s) => s.updateLine);
  const stepActiveLine = useSubtitleStore((s) => s.stepActiveLine);
  const requestSeek = useSubtitleStore((s) => s.requestSeek);
  const requestPlayRange = useSubtitleStore((s) => s.requestPlayRange);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const bgCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragModeRef = useRef<'none' | 'start' | 'end' | 'pan'>('none');
  const panOriginRef = useRef<{ x: number; viewStartMs: number }>({ x: 0, viewStartMs: 0 });

  const [mode, setMode] = useState<'spectrum' | 'waveform'>('spectrum');
  const [viewStartMs, setViewStartMs] = useState(0);
  const [viewSpanMs, setViewSpanMs] = useState(7000); // 7 seconds visible by default
  const [gain, setGain] = useState(1.25);
  const [canvasWidth, setCanvasWidth] = useState(640);
  const [pcmSlice, setPcmSlice] = useState<{ startMs: number; sampleRate: number; samples: Int16Array } | null>(null);

  const activeLine = doc.events[activeIndex] ?? null;
  const effectiveDurationMs = useMemo(() => {
    if (durationMs > 0) return durationMs;
    let maxEnd = 30000;
    for (const ev of doc.events) if (ev.endMs > maxEnd) maxEnd = ev.endMs;
    return maxEnd + 3000;
  }, [durationMs, doc.events]);

  // Keep canvas width responsive
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(240, Math.floor(entry.contentRect.width));
        setCanvasWidth(w);
      }
    });
    ro.observe(el);
    setCanvasWidth(Math.max(240, el.clientWidth));
    return () => ro.disconnect();
  }, [showAudioPanel]);

  // Auto-center viewport when selecting a different subtitle line
  useEffect(() => {
    if (!activeLine) return;
    const margin = Math.min(1200, viewSpanMs * 0.22);
    if (activeLine.startMs < viewStartMs + 120 || activeLine.endMs > viewStartMs + viewSpanMs - 120) {
      const targetStart = Math.max(0, activeLine.startMs - margin);
      setViewStartMs(Math.min(Math.max(0, effectiveDurationMs - viewSpanMs), targetStart));
    }
  }, [activeLine?.id]);

  // Fetch PCM slice whenever viewport or pcm file changes (tiny <0.5ms read)
  useEffect(() => {
    if (!audioPcmPath || !showAudioPanel || !window.richsub?.readAudioSlice) {
      setPcmSlice(null);
      return;
    }
    let cancelled = false;
    const padMs = 250;
    const reqStart = Math.max(0, Math.floor(viewStartMs - padMs));
    const reqEnd = Math.ceil(viewStartMs + viewSpanMs + padMs);

    window.richsub
      .readAudioSlice(audioPcmPath, reqStart, reqEnd, audioSampleRate)
      .then((res) => {
        if (!cancelled) setPcmSlice(res);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [audioPcmPath, audioSampleRate, viewStartMs, viewSpanMs, showAudioPanel]);

  const CANVAS_H = 128;
  const SPEC_H = CANVAS_H - RULER_H;

  // Render spectrogram / waveform into offscreen bgCanvas whenever audio slice, zoom, mode, or gain changes
  useEffect(() => {
    if (!showAudioPanel) return;
    if (!bgCanvasRef.current) {
      bgCanvasRef.current = document.createElement('canvas');
    }
    const bg = bgCanvasRef.current;
    bg.width = canvasWidth;
    bg.height = SPEC_H;
    const ctx = bg.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#110a21';
    ctx.fillRect(0, 0, canvasWidth, SPEC_H);

    if (!pcmSlice || pcmSlice.samples.length === 0) return;

    const samples = pcmSlice.samples;
    const sr = pcmSlice.sampleRate;
    const sliceStartMs = pcmSlice.startMs;

    if (mode === 'waveform') {
      ctx.fillStyle = '#140c26';
      ctx.fillRect(0, 0, canvasWidth, SPEC_H);
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1;
      const midY = SPEC_H / 2;

      ctx.beginPath();
      for (let x = 0; x < canvasWidth; x++) {
        const t0 = viewStartMs + (x / canvasWidth) * viewSpanMs;
        const t1 = viewStartMs + ((x + 1) / canvasWidth) * viewSpanMs;
        const s0 = Math.max(0, Math.floor(((t0 - sliceStartMs) / 1000) * sr));
        const s1 = Math.min(samples.length - 1, Math.ceil(((t1 - sliceStartMs) / 1000) * sr));
        let minV = 0;
        let maxV = 0;
        const step = Math.max(1, Math.floor((s1 - s0) / 32));
        for (let i = s0; i <= s1; i += step) {
          const v = samples[i] / 32768;
          if (v < minV) minV = v;
          if (v > maxV) maxV = v;
        }
        const yTop = midY - Math.min(1, maxV * gain * 1.4) * (midY - 3);
        const yBot = midY - Math.max(-1, minV * gain * 1.4) * (midY - 3);
        ctx.moveTo(x + 0.5, yTop);
        ctx.lineTo(x + 0.5, Math.max(yTop + 1, yBot));
      }
      ctx.stroke();
      return;
    }

    // Spectrogram mode (Icy Blue / RichSub Violet-Cyan FFT)
    const img = ctx.createImageData(canvasWidth, SPEC_H);
    const data = img.data;
    const re = new Float32Array(FFT_SIZE);
    const im = new Float32Array(FFT_SIZE);
    // Use 2px column stride for ultra-crisp 2ms rendering
    const colStep = canvasWidth > 500 ? 2 : 1;

    for (let x = 0; x < canvasWidth; x += colStep) {
      const tMs = viewStartMs + (x / canvasWidth) * viewSpanMs;
      const centerSample = Math.floor(((tMs - sliceStartMs) / 1000) * sr);
      const start = centerSample - HALF_FFT;

      for (let i = 0; i < FFT_SIZE; i++) {
        const idx = start + i;
        const sample = idx >= 0 && idx < samples.length ? samples[idx] / 32768 : 0;
        re[i] = sample * HANN[i];
        im[i] = 0;
      }

      fftMagnitude(re, im);

      for (let y = 0; y < SPEC_H; y++) {
        // Map bottom (y = SPEC_H - 1) -> low freq (speech fundamentals), top -> high freq
        const normY = 1 - y / (SPEC_H - 1);
        const bin = Math.min(HALF_FFT - 1, Math.max(1, Math.floor(Math.pow(normY, 1.35) * (HALF_FFT - 1))));
        const mag = Math.sqrt(re[bin] * re[bin] + im[bin] * im[bin]) / (FFT_SIZE * 0.16);
        const db = Math.log10(1 + mag * 22 * gain) / Math.log10(23);
        const lutIdx = Math.max(0, Math.min(255, Math.floor(db * 255))) * 4;

        const r = SPEC_LUT[lutIdx];
        const g = SPEC_LUT[lutIdx + 1];
        const b = SPEC_LUT[lutIdx + 2];

        for (let dx = 0; dx < colStep && x + dx < canvasWidth; dx++) {
          const p = (y * canvasWidth + (x + dx)) * 4;
          data[p] = r;
          data[p + 1] = g;
          data[p + 2] = b;
          data[p + 3] = 255;
        }
      }
    }
    ctx.putImageData(img, 0, 0);
  }, [pcmSlice, canvasWidth, viewStartMs, viewSpanMs, mode, gain, showAudioPanel, SPEC_H]);

  // Composite interactive overlays (ruler, keyframes, inactive lines, active selection, playhead)
  useEffect(() => {
    if (!showAudioPanel) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, canvasWidth, CANVAS_H);

    // 1. Top time ruler
    ctx.fillStyle = '#0e0918';
    ctx.fillRect(0, 0, canvasWidth, RULER_H);
    ctx.strokeStyle = '#2b2140';
    ctx.beginPath();
    ctx.moveTo(0, RULER_H - 0.5);
    ctx.lineTo(canvasWidth, RULER_H - 0.5);
    ctx.stroke();

    const msToX = (ms: number) => ((ms - viewStartMs) / viewSpanMs) * canvasWidth;

    // 2. Spectrogram / Waveform background
    if (bgCanvasRef.current) {
      ctx.drawImage(bgCanvasRef.current, 0, RULER_H);
    }

    // 3. Seconds grid & ruler labels
    const secStep = viewSpanMs > 16000 ? 2000 : viewSpanMs < 2500 ? 500 : 1000;
    const firstSec = Math.ceil(viewStartMs / secStep) * secStep;
    ctx.font = '10px "JetBrains Mono", monospace';
    for (let t = firstSec; t <= viewStartMs + viewSpanMs; t += secStep) {
      const x = Math.round(msToX(t)) + 0.5;
      ctx.strokeStyle = 'rgba(139, 92, 246, 0.22)';
      ctx.beginPath();
      ctx.moveTo(x, RULER_H);
      ctx.lineTo(x, CANVAS_H);
      ctx.stroke();

      ctx.fillStyle = '#9b8eb3';
      const secTotal = Math.floor(t / 1000);
      const mins = Math.floor(secTotal / 60);
      const secs = secTotal % 60;
      const label = secTotal % 10 === 0 || t === firstSec ? `${mins}:${String(secs).padStart(2, '0')}` : String(secs).padStart(2, '0');
      ctx.fillText(label, x + 3, 12);
    }

    // 4. Keyframes (magenta lines, just like Aegisub!)
    ctx.strokeStyle = 'rgba(244, 114, 182, 0.72)';
    ctx.lineWidth = 1;
    for (const kf of keyframes) {
      if (kf < viewStartMs || kf > viewStartMs + viewSpanMs) continue;
      const x = Math.round(msToX(kf)) + 0.5;
      ctx.beginPath();
      ctx.moveTo(x, RULER_H);
      ctx.lineTo(x, CANVAS_H);
      ctx.stroke();
    }

    // 5. Inactive visible subtitle line boundaries
    for (let i = 0; i < doc.events.length; i++) {
      if (i === activeIndex) continue;
      const ev = doc.events[i];
      if (ev.isComment) continue;
      if (ev.endMs < viewStartMs || ev.startMs > viewStartMs + viewSpanMs) continue;
      const x0 = Math.max(0, msToX(ev.startMs));
      const x1 = Math.min(canvasWidth, msToX(ev.endMs));
      ctx.fillStyle = 'rgba(148, 163, 184, 0.09)';
      ctx.fillRect(x0, RULER_H, x1 - x0, SPEC_H);
      ctx.strokeStyle = 'rgba(203, 213, 225, 0.45)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(msToX(ev.startMs), RULER_H);
      ctx.lineTo(msToX(ev.startMs), CANVAS_H);
      ctx.moveTo(msToX(ev.endMs), RULER_H);
      ctx.lineTo(msToX(ev.endMs), CANVAS_H);
      ctx.stroke();
    }

    // 6. Active subtitle selection band & Start/End handles
    if (activeLine) {
      const sx = msToX(activeLine.startMs);
      const ex = msToX(activeLine.endMs);
      const bx0 = Math.max(0, sx);
      const bx1 = Math.min(canvasWidth, ex);
      if (bx1 > bx0) {
        ctx.fillStyle = 'rgba(139, 92, 246, 0.24)';
        ctx.fillRect(bx0, RULER_H, bx1 - bx0, SPEC_H);
      }

      // Start marker (vivid pink-red)
      if (sx >= -8 && sx <= canvasWidth + 8) {
        ctx.strokeStyle = '#fb7185';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(sx, RULER_H);
        ctx.lineTo(sx, CANVAS_H);
        ctx.stroke();

        ctx.fillStyle = '#fb7185';
        ctx.beginPath();
        ctx.moveTo(sx, RULER_H);
        ctx.lineTo(sx + 8, RULER_H);
        ctx.lineTo(sx, RULER_H + 8);
        ctx.closePath();
        ctx.fill();
      }

      // End marker (vivid cyan-blue)
      if (ex >= -8 && ex <= canvasWidth + 8) {
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(ex, RULER_H);
        ctx.lineTo(ex, CANVAS_H);
        ctx.stroke();

        ctx.fillStyle = '#38bdf8';
        ctx.beginPath();
        ctx.moveTo(ex, RULER_H);
        ctx.lineTo(ex - 8, RULER_H);
        ctx.lineTo(ex, RULER_H + 8);
        ctx.closePath();
        ctx.fill();
      }
    }

    // 7. Live Playhead cursor (bright white)
    if (currentTimeMs >= viewStartMs && currentTimeMs <= viewStartMs + viewSpanMs) {
      const px = Math.round(msToX(currentTimeMs)) + 0.5;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(px, RULER_H);
      ctx.lineTo(px, CANVAS_H);
      ctx.stroke();
    }
  }, [
    showAudioPanel,
    canvasWidth,
    viewStartMs,
    viewSpanMs,
    keyframes,
    doc.events,
    activeIndex,
    activeLine,
    currentTimeMs,
    pcmSlice,
    mode,
    gain,
    SPEC_H,
  ]);

  const xToMs = useCallback(
    (clientX: number): number => {
      const rect = canvasRef.current?.getBoundingClientRect();
      if (!rect || rect.width <= 0) return viewStartMs;
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      return Math.max(0, Math.round(viewStartMs + ratio * viewSpanMs));
    },
    [viewStartMs, viewSpanMs]
  );

  const snapToKeyframe = useCallback(
    (ms: number, disableSnap: boolean): number => {
      if (disableSnap || keyframes.length === 0) return ms;
      const snapThresholdMs = (8 / Math.max(1, canvasWidth)) * viewSpanMs;
      let best = ms;
      let bestDist = snapThresholdMs;
      for (const kf of keyframes) {
        const d = Math.abs(kf - ms);
        if (d < bestDist) {
          bestDist = d;
          best = kf;
        }
      }
      return best;
    },
    [keyframes, canvasWidth, viewSpanMs]
  );

  const applyTimeDrag = useCallback(
    (clientX: number, disableSnap: boolean) => {
      if (!activeLine) return;
      const ms = snapToKeyframe(xToMs(clientX), disableSnap);
      if (dragModeRef.current === 'start') {
        updateLine(activeIndex, { startMs: Math.min(ms, activeLine.endMs), endMs: Math.max(ms, activeLine.endMs) }, false);
      } else if (dragModeRef.current === 'end') {
        updateLine(activeIndex, { endMs: Math.max(activeLine.startMs, ms) }, false);
      }
    },
    [activeLine, activeIndex, snapToKeyframe, xToMs, updateLine]
  );

  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!activeLine) return;
    if (e.button === 1 || (e.button === 0 && e.altKey)) {
      e.preventDefault();
      dragModeRef.current = 'pan';
      panOriginRef.current = { x: e.clientX, viewStartMs };
      return;
    }

    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    const relX = e.clientX - rect.left;
    const sx = ((activeLine.startMs - viewStartMs) / viewSpanMs) * rect.width;
    const ex = ((activeLine.endMs - viewStartMs) / viewSpanMs) * rect.width;

    if (e.button === 2) {
      // Right click -> set End time (exact Aegisub muscle memory!)
      e.preventDefault();
      dragModeRef.current = 'end';
      const ms = snapToKeyframe(xToMs(e.clientX), e.shiftKey);
      updateLine(activeIndex, { endMs: Math.max(activeLine.startMs, ms) }, true);
      return;
    }

    if (e.button === 0) {
      // Click near End marker -> drag End; otherwise set/drag Start
      if (Math.abs(relX - ex) <= 10 && Math.abs(relX - ex) < Math.abs(relX - sx)) {
        dragModeRef.current = 'end';
      } else {
        dragModeRef.current = 'start';
      }
      const ms = snapToKeyframe(xToMs(e.clientX), e.shiftKey);
      if (dragModeRef.current === 'start') {
        updateLine(activeIndex, { startMs: Math.min(ms, activeLine.endMs), endMs: Math.max(ms, activeLine.endMs) }, true);
      } else {
        updateLine(activeIndex, { endMs: Math.max(activeLine.startMs, ms) }, true);
      }
    }
  };

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (dragModeRef.current === 'none') return;
      if (dragModeRef.current === 'pan') {
        const dx = e.clientX - panOriginRef.current.x;
        const deltaMs = -(dx / Math.max(1, canvasWidth)) * viewSpanMs;
        setViewStartMs(Math.max(0, Math.min(Math.max(0, effectiveDurationMs - viewSpanMs), panOriginRef.current.viewStartMs + deltaMs)));
        return;
      }
      applyTimeDrag(e.clientX, e.shiftKey);
    };
    const onUp = () => {
      dragModeRef.current = 'none';
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [applyTimeDrag, canvasWidth, viewSpanMs, effectiveDurationMs]);

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    if (e.ctrlKey) {
      const factor = e.deltaY > 0 ? 1.25 : 0.8;
      const nextSpan = Math.max(1200, Math.min(30000, Math.round(viewSpanMs * factor)));
      setViewSpanMs(nextSpan);
    } else {
      const scrollStep = Math.round(viewSpanMs * 0.18) * (e.deltaY > 0 ? 1 : -1);
      setViewStartMs((prev) => Math.max(0, Math.min(Math.max(0, effectiveDurationMs - viewSpanMs), prev + scrollStep)));
    }
  };

  const handleStop = () => {
    window.dispatchEvent(new CustomEvent('richsub:video-cmd', { detail: 'pause' }));
  };

  const scrollRatio = effectiveDurationMs > viewSpanMs ? viewStartMs / (effectiveDurationMs - viewSpanMs) : 0;

  if (!showAudioPanel) {
    return (
      <div className="px-3 py-1 bg-[#110c1c] border-b border-[#251c38] flex items-center justify-between text-[11px] text-[#8d7fa8] shrink-0">
        <span className="flex items-center gap-1.5">
          <Activity className="w-3.5 h-3.5 text-[#38bdf8]" />
          Ses Spektrum Paneli (Gizli)
        </span>
        <button
          onClick={() => setShowAudioPanel(true)}
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#1b142a] hover:bg-[#2a1f42] text-[#d7cce8] cursor-pointer"
        >
          <ChevronDown className="w-3 h-3" /> Aç
        </button>
      </div>
    );
  }

  return (
    <div className="bg-[#0f0a1a] border-b border-[#281e3d] shrink-0 select-none">
      {/* Main Spectrum / Waveform Canvas */}
      <div ref={containerRef} className="relative w-full" style={{ height: `${CANVAS_H}px` }}>
        <canvas
          ref={canvasRef}
          width={canvasWidth}
          height={CANVAS_H}
          onMouseDown={handleMouseDown}
          onContextMenu={(e) => e.preventDefault()}
          onWheel={handleWheel}
          className="block w-full h-full cursor-crosshair"
          title="Sol tık: Başlangıç · Sağ tık: Bitiş · Tekerlek: Kaydır · Ctrl+Tekerlek: Yakınlaştır"
        />

        {!audioPcmPath && (
          <div className="absolute inset-0 top-[18px] flex items-center justify-center pointer-events-none">
            <span className="px-3 py-1 rounded-full bg-[#150e24]/90 border border-[#2d2244] text-[11px] text-[#9b8eb3]">
              {audioLoading
                ? 'Ses spektrumu hazırlanıyor...'
                : 'Ses spektrumu ve dalga formu için bir video/MKV yükle (Sol tık: Başlangıç, Sağ tık: Bitiş)'}
            </span>
          </div>
        )}
      </div>

      {/* Horizontal Audio Scrollbar */}
      <div className="px-2 py-0.5 bg-[#0c0814]">
        <input
          type="range"
          min={0}
          max={1000}
          value={Math.round(scrollRatio * 1000)}
          onChange={(e) => {
            const r = Number(e.target.value) / 1000;
            setViewStartMs(Math.round(r * Math.max(0, effectiveDurationMs - viewSpanMs)));
          }}
          className="w-full h-1.5 accent-[#38bdf8] cursor-pointer block"
        />
      </div>

      {/* Audio Timing Controls Bar */}
      <div className="px-2.5 py-1.5 bg-[#130e20] flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="flex items-center gap-1">
          {activeLine && (
            <>
              <button
                onClick={() => requestPlayRange(activeLine.startMs, activeLine.endMs, true)}
                title="Seçili Satırı Dinle (altyazı kaybolmadan hemen önce durur)"
                className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#8b5cf6] hover:bg-[#7c3aed] text-white font-medium cursor-pointer"
              >
                <Play className="w-3 h-3" /> Çal
              </button>
              <button
                onClick={() => requestPlayRange(Math.max(0, activeLine.startMs - 500), activeLine.startMs)}
                title="Başlangıçtan 0.5 sn Öncesini Dinle"
                className="p-1.5 rounded bg-[#1c152e] hover:bg-[#2a1f42] text-[#c7bce0] cursor-pointer"
              >
                <SkipBack className="w-3 h-3" />
              </button>
              <button
                onClick={() => requestPlayRange(activeLine.endMs, activeLine.endMs + 500)}
                title="Bitişten 0.5 sn Sonrasını Dinle"
                className="p-1.5 rounded bg-[#1c152e] hover:bg-[#2a1f42] text-[#c7bce0] cursor-pointer"
              >
                <SkipForward className="w-3 h-3" />
              </button>
              <button
                onClick={handleStop}
                title="Durdur"
                className="p-1.5 rounded bg-[#1c152e] hover:bg-rose-500/30 text-[#c7bce0] hover:text-rose-200 cursor-pointer"
              >
                <Square className="w-3 h-3" />
              </button>

              <div className="h-4 w-[1px] bg-[#2a1f42] mx-1" />

              <button
                onClick={() =>
                  updateLine(activeIndex, { startMs: Math.max(0, activeLine.startMs - 100) }, true)
                }
                title="Lead-In Ekle (-100ms)"
                className="px-1.5 py-1 rounded bg-[#1c152e] hover:bg-[#2a1f42] text-[#fb7185] font-mono-code text-[10px] cursor-pointer"
              >
                -0.1s
              </button>
              <button
                onClick={() => updateLine(activeIndex, { endMs: activeLine.endMs + 350 }, true)}
                title="Lead-Out Ekle (+350ms)"
                className="px-1.5 py-1 rounded bg-[#1c152e] hover:bg-[#2a1f42] text-[#38bdf8] font-mono-code text-[10px] cursor-pointer"
              >
                +0.35s
              </button>
              <button
                onClick={() => {
                  requestSeek(activeLine.endMs);
                  stepActiveLine(1);
                }}
                title="Zamanlamayı Onayla ve Sonraki Satıra Geç"
                className="inline-flex items-center gap-1 px-2 py-1 rounded bg-emerald-500/20 hover:bg-emerald-500/35 text-emerald-300 font-medium cursor-pointer ml-0.5"
              >
                <Check className="w-3 h-3" /> Sonraki
              </button>
            </>
          )}
        </div>

        {/* Right: Mode, Zoom, Gain, Collapse */}
        <div className="flex items-center gap-2">
          <div className="flex items-center rounded bg-[#0e0a17] p-0.5 text-[10px]">
            <button
              onClick={() => setMode('spectrum')}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded cursor-pointer ${
                mode === 'spectrum' ? 'bg-[#2563eb] text-white font-medium' : 'text-[#9b8eb3]'
              }`}
            >
              <Activity className="w-3 h-3" /> Spektrum
            </button>
            <button
              onClick={() => setMode('waveform')}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded cursor-pointer ${
                mode === 'waveform' ? 'bg-[#0ea5e9] text-white font-medium' : 'text-[#9b8eb3]'
              }`}
            >
              <AudioWaveform className="w-3 h-3" /> Dalga
            </button>
          </div>

          <div className="flex items-center gap-1 text-[#9b8eb3]">
            <button
              onClick={() => setViewSpanMs((s) => Math.min(30000, Math.round(s * 1.3)))}
              title="Uzaklaştır"
              className="p-1 hover:text-white cursor-pointer"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="font-mono-code text-[10px] w-8 text-center">{(viewSpanMs / 1000).toFixed(0)}s</span>
            <button
              onClick={() => setViewSpanMs((s) => Math.max(1200, Math.round(s * 0.75)))}
              title="Yakınlaştır"
              className="p-1 hover:text-white cursor-pointer"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>

          <input
            type="range"
            min={0.5}
            max={3}
            step={0.1}
            value={gain}
            onChange={(e) => setGain(Number(e.target.value))}
            title="Spektrum / Ses Kazancı (Parlaklık)"
            className="w-12 accent-[#38bdf8] cursor-pointer"
          />

          <span className="hidden 2xl:inline text-[10px] font-mono-code text-[#6f618c]">
            {activeLine ? `${formatAssTime(activeLine.startMs)}–${formatAssTime(activeLine.endMs)}` : ''}
          </span>

          <button
            onClick={() => setShowAudioPanel(false)}
            title="Ses Panelini Gizle"
            className="p-1 text-[#8d7fa8] hover:text-white cursor-pointer"
          >
            <ChevronUp className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};
