import { create } from 'zustand';
import type { AudioStreamInfo } from '../../electron/preload';
import { AssDocument, AssStyle, createEmptyDocument, nextLineId, SubtitleLine } from '../core/assParser';
import { ANIMERICH_STYLE_PRESETS, buildRichPanelLines, RichPanelConfig, RICHPANEL_STYLE } from '../core/presets';
import { frameToMs } from '../core/timeUtils';

export interface ShiftTimesOptions {
  mode: 'time' | 'frames';
  amountMs: number;
  amountFrames: number;
  direction: 1 | -1;
  scope: 'all' | 'selected' | 'onward';
  target: 'both' | 'start' | 'end';
}

interface HistorySnapshot {
  doc: AssDocument;
  activeIndex: number;
}

interface SubtitleStoreState {
  doc: AssDocument;
  docVersion: number;
  filePath: string | null;
  fileName: string;
  dirty: boolean;
  lastAutosaveAt: number | null;

  // Selection
  activeIndex: number;
  selectedIds: Set<string>;
  anchorIndex: number;

  // Undo / Redo
  past: HistorySnapshot[];
  future: HistorySnapshot[];

  // Translation & Redakte Reference Track
  referenceLines: SubtitleLine[];
  referenceFileName: string | null;
  redakteMode: boolean;
  showDiffInRedakte: boolean;
  reviewedIds: Set<string>;
  tdkHitsByLineId: Record<string, Array<{ word: string; suggestions: string[] }>>;
  tdkScanning: boolean;

  // UI Prefs
  hideTagsInGrid: boolean;
  syncVideoOnSelect: boolean;
  showAudioPanel: boolean;
  posToolActive: boolean;
  searchFilter: string;

  // Video & Audio State
  videoPath: string | null;
  videoStreamUrl: string | null;
  videoWidth: number;
  videoHeight: number;
  fps: number;
  fpsString: string;
  durationMs: number;
  keyframes: number[];
  audioPcmPath: string | null;
  audioSampleRate: number;
  audioLoading: boolean;
  audioStreams: AudioStreamInfo[];
  activeAudioIndex: number;
  currentTimeMs: number;
  isPlaying: boolean;
  videoLoading: { active: boolean; percent: number; stage: string };
  seekRequest: { timeMs: number; seq: number } | null;
  playRangeRequest: { startMs: number; endMs: number; keepVisible?: boolean; seq: number } | null;
  renderPreviewOverride: { lineIndex: number; styleName?: string; text?: string } | null;

  // Toast / Status message
  toast: string | null;

  // Actions
  setToast: (msg: string | null) => void;
  loadDocument: (doc: AssDocument, filePath: string | null, fileName: string) => void;
  newDocument: () => void;
  markSaved: (filePath: string, fileName: string) => void;
  markAutosaved: () => void;

  selectIndex: (index: number, opts?: { multi?: boolean; range?: boolean; seekVideo?: boolean }) => void;
  selectAll: () => void;
  stepActiveLine: (delta: number) => void;

  updateLine: (index: number, patch: Partial<SubtitleLine>, pushUndo?: boolean) => void;
  insertLine: (atIndex: number, template?: Partial<SubtitleLine>) => void;
  pasteLinesAfter: (atIndex: number, lines: SubtitleLine[]) => void;
  duplicateSelected: () => void;
  splitLineAtTime: (index: number, splitMs: number) => void;
  deleteSelected: () => void;
  moveSelectedLines: (direction: -1 | 1) => void;

  shiftTimes: (opts: ShiftTimesOptions) => void;
  previewStyles: (styles: AssStyle[]) => void;
  updateStyles: (styles: AssStyle[], baseStylesForUndo?: AssStyle[]) => void;
  addAnimeRichPresets: () => void;
  injectRichPanel: (cfg: RichPanelConfig) => void;
  syncRichPanelTimings: () => void;
  batchUpdateEvents: (updater: (events: SubtitleLine[]) => SubtitleLine[]) => void;

  undo: () => void;
  redo: () => void;

  // Reference / Redakte
  setRedakteMode: (on: boolean) => void;
  setShowDiffInRedakte: (on: boolean) => void;
  loadReferenceLines: (lines: SubtitleLine[], fileName: string) => void;
  snapshotCurrentAsReference: () => void;
  clearReference: () => void;
  toggleReviewed: (id: string) => void;
  approveAndNext: () => void;
  setTdkHitsByLineId: (hits: Record<string, Array<{ word: string; suggestions: string[] }>>) => void;
  setTdkHitsForLine: (lineId: string, hits: Array<{ word: string; suggestions: string[] }>) => void;
  setTdkScanning: (scanning: boolean) => void;

  // UI Prefs
  setHideTagsInGrid: (hide: boolean) => void;
  setSyncVideoOnSelect: (sync: boolean) => void;
  setShowAudioPanel: (show: boolean) => void;
  setPosToolActive: (active: boolean) => void;
  setSearchFilter: (q: string) => void;

  // Video & Audio Actions
  setVideoLoading: (active: boolean, percent?: number, stage?: string) => void;
  setVideoLoaded: (info: {
    videoPath: string;
    streamUrl: string;
    width: number;
    height: number;
    fps: number;
    fpsString: string;
    durationMs: number;
    audioStreams?: AudioStreamInfo[];
    activeAudioIndex?: number;
    keepTimeMs?: number;
  }) => void;
  clearVideo: () => void;
  setKeyframes: (kf: number[]) => void;
  setAudioLoading: (loading: boolean) => void;
  setAudioPcm: (pcmPath: string | null, sampleRate?: number) => void;
  setCurrentTimeMs: (ms: number) => void;
  setIsPlaying: (playing: boolean) => void;
  requestSeek: (timeMs: number) => void;
  requestPlayRange: (startMs: number, endMs: number, keepVisible?: boolean) => void;
  setRenderPreviewOverride: (override: { lineIndex: number; styleName?: string; text?: string } | null) => void;
}

const MAX_UNDO = 60;

function cloneDoc(doc: AssDocument): AssDocument {
  return {
    scriptInfo: { ...doc.scriptInfo },
    scriptInfoComments: [...doc.scriptInfoComments],
    projectGarbage: { ...doc.projectGarbage },
    styles: doc.styles.map((s) => ({ ...s })),
    events: doc.events.map((e) => ({ ...e })),
    extraSections: doc.extraSections.map((sec) => ({ header: sec.header, lines: [...sec.lines] })),
  };
}

let lastEditPushTime = 0;

export const useSubtitleStore = create<SubtitleStoreState>((set, get) => {
  const initialDoc = createEmptyDocument();
  const initialSelected = new Set<string>(initialDoc.events[0] ? [initialDoc.events[0].id] : []);

  const pushHistory = (state: SubtitleStoreState, force = true): HistorySnapshot[] => {
    const now = Date.now();
    if (!force && now - lastEditPushTime < 850 && state.past.length > 0) {
      return state.past;
    }
    lastEditPushTime = now;
    const nextPast = [...state.past, { doc: cloneDoc(state.doc), activeIndex: state.activeIndex }];
    if (nextPast.length > MAX_UNDO) nextPast.shift();
    return nextPast;
  };

  return {
    doc: initialDoc,
    docVersion: 1,
    filePath: null,
    fileName: 'Yeni Altyazı.ass',
    dirty: false,
    lastAutosaveAt: null,

    activeIndex: 0,
    selectedIds: initialSelected,
    anchorIndex: 0,

    past: [],
    future: [],

    referenceLines: [],
    referenceFileName: null,
    redakteMode: false,
    showDiffInRedakte: true,
    reviewedIds: new Set<string>(),
    tdkHitsByLineId: {},
    tdkScanning: false,

    hideTagsInGrid: true,
    syncVideoOnSelect: false,
    showAudioPanel: true,
    posToolActive: true,
    searchFilter: '',

    videoPath: null,
    videoStreamUrl: null,
    videoWidth: 1920,
    videoHeight: 1080,
    fps: 24000 / 1001,
    fpsString: '23.976',
    durationMs: 0,
    keyframes: [],
    audioPcmPath: null,
    audioSampleRate: 16000,
    audioLoading: false,
    audioStreams: [],
    activeAudioIndex: 0,
    currentTimeMs: 0,
    isPlaying: false,
    videoLoading: { active: false, percent: 0, stage: '' },
    seekRequest: null,
    playRangeRequest: null,
    renderPreviewOverride: null,

    toast: null,

    setToast: (msg) => set({ toast: msg }),

    loadDocument: (doc, filePath, fileName) => {
      const firstId = doc.events[0]?.id;
      const playResX = Number(doc.scriptInfo['PlayResX']) || 1920;
      const playResY = Number(doc.scriptInfo['PlayResY']) || 1080;
      set((s) => ({
        doc,
        docVersion: s.docVersion + 1,
        filePath,
        fileName,
        dirty: false,
        activeIndex: 0,
        anchorIndex: 0,
        selectedIds: firstId ? new Set([firstId]) : new Set(),
        past: [],
        future: [],
        reviewedIds: new Set<string>(),
        tdkHitsByLineId: {},
        ...(s.redakteMode
          ? {
              referenceLines: doc.events.map((l) => ({ ...l })),
              referenceFileName: `${fileName} (Eşitlendi)`,
            }
          : {}),
        videoWidth: s.videoStreamUrl ? s.videoWidth : playResX,
        videoHeight: s.videoStreamUrl ? s.videoHeight : playResY,
      }));
    },

    newDocument: () => {
      const doc = createEmptyDocument();
      const firstId = doc.events[0]?.id;
      set((s) => ({
        doc,
        docVersion: s.docVersion + 1,
        filePath: null,
        fileName: 'Yeni Altyazı.ass',
        dirty: false,
        activeIndex: 0,
        anchorIndex: 0,
        selectedIds: firstId ? new Set([firstId]) : new Set(),
        past: [],
        future: [],
        referenceLines: [],
        referenceFileName: null,
        reviewedIds: new Set<string>(),
      }));
    },

    markSaved: (filePath, fileName) => set({ filePath, fileName, dirty: false }),
    markAutosaved: () => set({ lastAutosaveAt: Date.now() }),

    selectIndex: (index, opts) => {
      const state = get();
      const events = state.doc.events;
      if (events.length === 0) return;
      const clamped = Math.max(0, Math.min(events.length - 1, index));
      const target = events[clamped];

      let nextSelected: Set<string>;
      let nextAnchor = state.anchorIndex;

      if (opts?.range) {
        nextSelected = new Set(state.selectedIds);
        const lo = Math.min(state.anchorIndex, clamped);
        const hi = Math.max(state.anchorIndex, clamped);
        for (let i = lo; i <= hi; i++) nextSelected.add(events[i].id);
      } else if (opts?.multi) {
        nextSelected = new Set(state.selectedIds);
        if (nextSelected.has(target.id) && nextSelected.size > 1) {
          nextSelected.delete(target.id);
        } else {
          nextSelected.add(target.id);
        }
        nextAnchor = clamped;
      } else {
        nextSelected = new Set([target.id]);
        nextAnchor = clamped;
      }

      const shouldSeek = opts?.seekVideo ?? state.syncVideoOnSelect;
      set((s) => ({
        activeIndex: clamped,
        anchorIndex: nextAnchor,
        selectedIds: nextSelected,
        ...(shouldSeek
          ? {
              seekRequest: {
                timeMs: target.startMs,
                seq: (s.seekRequest?.seq ?? 0) + 1,
              },
            }
          : {}),
      }));
    },

    selectAll: () => {
      const state = get();
      set({ selectedIds: new Set(state.doc.events.map((e) => e.id)) });
    },

    stepActiveLine: (delta) => {
      const state = get();
      if (state.doc.events.length === 0) return;
      const nextIdx = Math.max(0, Math.min(state.doc.events.length - 1, state.activeIndex + delta));
      state.selectIndex(nextIdx);
    },

    updateLine: (index, patch, pushUndo = false) => {
      set((state) => {
        if (index < 0 || index >= state.doc.events.length) return state;
        const past = pushHistory(state, pushUndo);
        const events = state.doc.events.slice();
        const prevLine = events[index];
        const nextLine = { ...prevLine, ...patch };
        events[index] = nextLine;

        // Keep all RichPanel sibling lines locked in sync whenever any RichPanel line's start/end timing changes
        const isPanel = /^richpanel/i.test(prevLine.actor) || prevLine.style.toLowerCase() === 'richpanel';
        if (isPanel && (patch.startMs !== undefined || patch.endMs !== undefined)) {
          for (let i = 0; i < events.length; i++) {
            if (i === index) continue;
            const ev = events[i];
            if (/^richpanel/i.test(ev.actor) || ev.style.toLowerCase() === 'richpanel') {
              events[i] = {
                ...ev,
                startMs: nextLine.startMs,
                endMs: nextLine.endMs,
              };
            }
          }
        }

        return {
          doc: { ...state.doc, events },
          docVersion: state.docVersion + 1,
          dirty: true,
          past,
          future: [],
        };
      });
    },

    insertLine: (atIndex, template) => {
      set((state) => {
        const past = pushHistory(state, true);
        const events = state.doc.events.slice();
        const ref = events[Math.max(0, Math.min(events.length - 1, atIndex - 1))] || events[0];
        const startMs = template?.startMs ?? (ref ? ref.endMs : 0);
        const endMs = template?.endMs ?? startMs + 3000;
        const newLine: SubtitleLine = {
          id: nextLineId(),
          isComment: false,
          layer: ref?.layer ?? 0,
          startMs,
          endMs,
          style: ref?.style ?? state.doc.styles[0]?.name ?? 'Default',
          actor: ref?.actor ?? '',
          marginL: 0,
          marginR: 0,
          marginV: 0,
          effect: '',
          text: '',
          ...template,
        };
        const idx = Math.max(0, Math.min(events.length, atIndex));
        events.splice(idx, 0, newLine);
        return {
          doc: { ...state.doc, events },
          docVersion: state.docVersion + 1,
          dirty: true,
          activeIndex: idx,
          anchorIndex: idx,
          selectedIds: new Set([newLine.id]),
          past,
          future: [],
        };
      });
    },

    pasteLinesAfter: (atIndex, lines) => {
      if (lines.length === 0) return;
      set((state) => {
        const past = pushHistory(state, true);
        const events = state.doc.events.slice();
        const insertAt = Math.max(0, Math.min(events.length, atIndex + 1));
        const cloned = lines.map((l) => ({ ...l, id: nextLineId() }));
        events.splice(insertAt, 0, ...cloned);
        return {
          doc: { ...state.doc, events },
          docVersion: state.docVersion + 1,
          dirty: true,
          activeIndex: insertAt,
          anchorIndex: insertAt,
          selectedIds: new Set(cloned.map((l) => l.id)),
          past,
          future: [],
        };
      });
    },

    duplicateSelected: () => {
      set((state) => {
        const past = pushHistory(state, true);
        const events = state.doc.events.slice();
        const newSelected = new Set<string>();
        let lastInserted = state.activeIndex;

        for (let i = events.length - 1; i >= 0; i--) {
          if (state.selectedIds.has(events[i].id)) {
            const copy: SubtitleLine = { ...events[i], id: nextLineId() };
            events.splice(i + 1, 0, copy);
            newSelected.add(copy.id);
            lastInserted = i + 1;
          }
        }
        return {
          doc: { ...state.doc, events },
          docVersion: state.docVersion + 1,
          dirty: true,
          activeIndex: lastInserted,
          selectedIds: newSelected.size > 0 ? newSelected : state.selectedIds,
          past,
          future: [],
        };
      });
    },

    splitLineAtTime: (index, splitMs) => {
      set((state) => {
        const line = state.doc.events[index];
        if (!line) return state;
        const mid =
          splitMs > line.startMs + 50 && splitMs < line.endMs - 50
            ? splitMs
            : Math.round((line.startMs + line.endMs) / 2);

        const past = pushHistory(state, true);
        const events = state.doc.events.slice();
        const first: SubtitleLine = { ...line, endMs: mid };
        const second: SubtitleLine = { ...line, id: nextLineId(), startMs: mid };
        events.splice(index, 1, first, second);

        return {
          doc: { ...state.doc, events },
          docVersion: state.docVersion + 1,
          dirty: true,
          activeIndex: index + 1,
          selectedIds: new Set([second.id]),
          past,
          future: [],
        };
      });
    },

    deleteSelected: () => {
      set((state) => {
        if (state.selectedIds.size === 0 || state.doc.events.length === 0) return state;
        const past = pushHistory(state, true);
        let events = state.doc.events.filter((e) => !state.selectedIds.has(e.id));
        if (events.length === 0) {
          events = [
            {
              id: nextLineId(),
              isComment: false,
              layer: 0,
              startMs: 0,
              endMs: 3000,
              style: state.doc.styles[0]?.name || 'Default',
              actor: '',
              marginL: 0,
              marginR: 0,
              marginV: 0,
              effect: '',
              text: '',
            },
          ];
        }
        const nextIdx = Math.max(0, Math.min(events.length - 1, state.activeIndex));
        return {
          doc: { ...state.doc, events },
          docVersion: state.docVersion + 1,
          dirty: true,
          activeIndex: nextIdx,
          anchorIndex: nextIdx,
          selectedIds: new Set([events[nextIdx].id]),
          past,
          future: [],
        };
      });
    },

    moveSelectedLines: (direction) => {
      set((state) => {
        const events = state.doc.events.slice();
        const sel = state.selectedIds;
        if (sel.size === 0) return state;
        const past = pushHistory(state, true);

        if (direction === -1) {
          for (let i = 1; i < events.length; i++) {
            if (sel.has(events[i].id) && !sel.has(events[i - 1].id)) {
              [events[i - 1], events[i]] = [events[i], events[i - 1]];
            }
          }
        } else {
          for (let i = events.length - 2; i >= 0; i--) {
            if (sel.has(events[i].id) && !sel.has(events[i + 1].id)) {
              [events[i + 1], events[i]] = [events[i], events[i + 1]];
            }
          }
        }
        const activeId = state.doc.events[state.activeIndex]?.id;
        const nextActive = Math.max(0, events.findIndex((e) => e.id === activeId));
        return {
          doc: { ...state.doc, events },
          docVersion: state.docVersion + 1,
          dirty: true,
          activeIndex: nextActive,
          past,
          future: [],
        };
      });
    },

    shiftTimes: (opts) => {
      set((state) => {
        const rawDelta =
          opts.mode === 'frames'
            ? frameToMs(opts.amountFrames, state.fps)
            : opts.amountMs;
        const deltaMs = rawDelta * opts.direction;
        if (deltaMs === 0) return state;

        const past = pushHistory(state, true);
        const events = state.doc.events.map((ev, idx) => {
          const match =
            opts.scope === 'all' ||
            (opts.scope === 'selected' && state.selectedIds.has(ev.id)) ||
            (opts.scope === 'onward' && idx >= state.activeIndex);
          if (!match) return ev;

          const startMs =
            opts.target === 'end' ? ev.startMs : Math.max(0, ev.startMs + deltaMs);
          const endMs =
            opts.target === 'start' ? ev.endMs : Math.max(startMs, ev.endMs + deltaMs);
          return { ...ev, startMs, endMs };
        });

        return {
          doc: { ...state.doc, events },
          docVersion: state.docVersion + 1,
          dirty: true,
          past,
          future: [],
        };
      });
    },

    previewStyles: (styles) => {
      set((state) => ({
        doc: { ...state.doc, styles: styles.map((s) => ({ ...s })) },
        docVersion: state.docVersion + 1,
      }));
    },

    updateStyles: (styles, baseStylesForUndo) => {
      set((state) => {
        const prevDoc = baseStylesForUndo
          ? { ...cloneDoc(state.doc), styles: baseStylesForUndo.map((s) => ({ ...s })) }
          : cloneDoc(state.doc);
        const nextPast = [...state.past, { doc: prevDoc, activeIndex: state.activeIndex }];
        if (nextPast.length > MAX_UNDO) nextPast.shift();
        return {
          doc: { ...state.doc, styles: styles.map((s) => ({ ...s })) },
          docVersion: state.docVersion + 1,
          dirty: true,
          past: nextPast,
          future: [],
        };
      });
    },

    addAnimeRichPresets: () => {
      set((state) => {
        const past = pushHistory(state, true);
        const existingNames = new Set(state.doc.styles.map((s) => s.name));
        const toAdd = ANIMERICH_STYLE_PRESETS.filter((p) => !existingNames.has(p.name));
        if (toAdd.length === 0) return state;
        return {
          doc: { ...state.doc, styles: [...state.doc.styles, ...toAdd] },
          docVersion: state.docVersion + 1,
          dirty: true,
          past,
          future: [],
        };
      });
    },

    injectRichPanel: (cfg) => {
      set((state) => {
        const past = pushHistory(state, true);
        const hasStyle = state.doc.styles.some((s) => s.name === 'richpanel');
        const styles = hasStyle ? state.doc.styles : [...state.doc.styles, { ...RICHPANEL_STYLE }];
        const playResY = Number(state.doc.scriptInfo['PlayResY']) || 1080;
        const panelLines = buildRichPanelLines(cfg, playResY);
        // Remove existing RichPanel* lines if re-injecting so there are no duplicates
        const filtered = state.doc.events.filter(
          (e) => !/^richpanel/i.test(e.actor) && e.style.toLowerCase() !== 'richpanel'
        );
        const events = [...panelLines, ...filtered];
        return {
          doc: { ...state.doc, styles, events },
          docVersion: state.docVersion + 1,
          dirty: true,
          activeIndex: 0,
          selectedIds: new Set([panelLines[0].id]),
          past,
          future: [],
          seekRequest: {
            timeMs: cfg.startMs + 600,
            seq: (state.seekRequest?.seq ?? 0) + 1,
          },
        };
      });
    },

    syncRichPanelTimings: () => {
      set((state) => {
        const panelLines = state.doc.events.filter(
          (e) => !e.isComment && (/^richpanel/i.test(e.actor) || e.style.toLowerCase() === 'richpanel')
        );
        if (panelLines.length < 2) return state;

        // Pick canonical startMs (most common, tie-break earliest) and endMs (most common, tie-break latest)
        const startCounts = new Map<number, number>();
        const endCounts = new Map<number, number>();
        const fadCounts = new Map<string, number>();
        for (const p of panelLines) {
          startCounts.set(p.startMs, (startCounts.get(p.startMs) ?? 0) + 1);
          endCounts.set(p.endMs, (endCounts.get(p.endMs) ?? 0) + 1);
          const fm = /\\fad\(\s*\d+\s*,\s*\d+\s*\)/.exec(p.text);
          if (fm) fadCounts.set(fm[0], (fadCounts.get(fm[0]) ?? 0) + 1);
        }

        const canonicalStart = Array.from(startCounts.entries()).sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0];
        const canonicalEnd = Array.from(endCounts.entries()).sort((a, b) => b[1] - a[1] || b[0] - a[0])[0][0];
        const canonicalFad =
          fadCounts.size > 0
            ? Array.from(fadCounts.entries()).sort((a, b) => b[1] - a[1])[0][0]
            : null;

        const past = pushHistory(state, true);
        const events = state.doc.events.map((ev) => {
          if (ev.isComment || (!/^richpanel/i.test(ev.actor) && ev.style.toLowerCase() !== 'richpanel')) {
            return ev;
          }
          let text = ev.text;
          if (canonicalFad && /\\fad\(\s*\d+\s*,\s*\d+\s*\)/.test(text)) {
            text = text.replace(/\\fad\(\s*\d+\s*,\s*\d+\s*\)/, canonicalFad);
          }
          return { ...ev, startMs: canonicalStart, endMs: Math.max(canonicalStart + 500, canonicalEnd), text };
        });

        return {
          doc: { ...state.doc, events },
          docVersion: state.docVersion + 1,
          dirty: true,
          past,
          future: [],
          toast: 'Tüm RichPanel satırlarının zamanları eşitlendi!',
        };
      });
    },

    batchUpdateEvents: (updater) => {
      set((state) => {
        const past = pushHistory(state, true);
        const events = updater(state.doc.events);
        return {
          doc: { ...state.doc, events },
          docVersion: state.docVersion + 1,
          dirty: true,
          past,
          future: [],
        };
      });
    },

    undo: () => {
      set((state) => {
        if (state.past.length === 0) return state;
        const prev = state.past[state.past.length - 1];
        const nextPast = state.past.slice(0, -1);
        const nextFuture = [{ doc: cloneDoc(state.doc), activeIndex: state.activeIndex }, ...state.future].slice(
          0,
          MAX_UNDO
        );
        const idx = Math.max(0, Math.min(prev.doc.events.length - 1, prev.activeIndex));
        return {
          doc: prev.doc,
          docVersion: state.docVersion + 1,
          dirty: true,
          activeIndex: idx,
          selectedIds: prev.doc.events[idx] ? new Set([prev.doc.events[idx].id]) : new Set(),
          past: nextPast,
          future: nextFuture,
        };
      });
    },

    redo: () => {
      set((state) => {
        if (state.future.length === 0) return state;
        const next = state.future[0];
        const nextFuture = state.future.slice(1);
        const nextPast = [...state.past, { doc: cloneDoc(state.doc), activeIndex: state.activeIndex }].slice(-MAX_UNDO);
        const idx = Math.max(0, Math.min(next.doc.events.length - 1, next.activeIndex));
        return {
          doc: next.doc,
          docVersion: state.docVersion + 1,
          dirty: true,
          activeIndex: idx,
          selectedIds: next.doc.events[idx] ? new Set([next.doc.events[idx].id]) : new Set(),
          past: nextPast,
          future: nextFuture,
        };
      });
    },

    setRedakteMode: (on) =>
      set((state) => {
        if (on && state.referenceLines.length === 0) {
          return {
            redakteMode: true,
            referenceLines: state.doc.events.map((l) => ({ ...l })),
            referenceFileName: `${state.fileName} (Eşitlendi)`,
          };
        }
        return { redakteMode: on };
      }),
    setShowDiffInRedakte: (on) => set({ showDiffInRedakte: on }),

    loadReferenceLines: (lines, fileName) =>
      set({
        referenceLines: lines.map((l) => ({ ...l })),
        referenceFileName: fileName,
        redakteMode: true,
      }),

    snapshotCurrentAsReference: () => {
      const state = get();
      set({
        referenceLines: state.doc.events.map((l) => ({ ...l })),
        referenceFileName: `${state.fileName} (Anlık Kopya)`,
        redakteMode: true,
      });
    },

    clearReference: () =>
      set({
        referenceLines: [],
        referenceFileName: null,
      }),

    toggleReviewed: (id) =>
      set((state) => {
        const next = new Set(state.reviewedIds);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return { reviewedIds: next };
      }),

    setTdkHitsByLineId: (hits) => set({ tdkHitsByLineId: hits }),
    setTdkHitsForLine: (lineId, hits) =>
      set((s) => {
        const next = { ...s.tdkHitsByLineId };
        if (hits.length === 0) delete next[lineId];
        else next[lineId] = hits;
        return { tdkHitsByLineId: next };
      }),
    setTdkScanning: (scanning) => set({ tdkScanning: scanning }),

    approveAndNext: () => {
      const state = get();
      const cur = state.doc.events[state.activeIndex];
      if (!cur) return;
      const nextReviewed = new Set(state.reviewedIds);
      nextReviewed.add(cur.id);
      const nextIdx = Math.min(state.doc.events.length - 1, state.activeIndex + 1);
      const nextLine = state.doc.events[nextIdx];
      set((s) => ({
        reviewedIds: nextReviewed,
        activeIndex: nextIdx,
        anchorIndex: nextIdx,
        selectedIds: nextLine ? new Set([nextLine.id]) : s.selectedIds,
        ...(s.syncVideoOnSelect && nextLine
          ? { seekRequest: { timeMs: nextLine.startMs, seq: (s.seekRequest?.seq ?? 0) + 1 } }
          : {}),
      }));
    },

    setHideTagsInGrid: (hide) => set({ hideTagsInGrid: hide }),
    setSyncVideoOnSelect: (sync) => set({ syncVideoOnSelect: sync }),
    setShowAudioPanel: (show) => set({ showAudioPanel: show }),
    setPosToolActive: (active) => set({ posToolActive: active }),
    setSearchFilter: (q) => set({ searchFilter: q }),

    setVideoLoading: (active, percent = 0, stage = '') =>
      set({ videoLoading: { active, percent, stage } }),

    setVideoLoaded: (info) =>
      set((s) => ({
        videoPath: info.videoPath,
        videoStreamUrl: info.streamUrl,
        videoWidth: info.width,
        videoHeight: info.height,
        fps: info.fps,
        fpsString: info.fpsString,
        durationMs: info.durationMs,
        keyframes: s.videoPath === info.videoPath ? s.keyframes : [],
        audioPcmPath: null,
        audioLoading: true,
        audioStreams: info.audioStreams ?? [],
        activeAudioIndex: info.activeAudioIndex ?? 0,
        currentTimeMs: info.keepTimeMs ?? 0,
        isPlaying: false,
        videoLoading: { active: false, percent: 100, stage: '' },
        ...(info.keepTimeMs !== undefined
          ? { seekRequest: { timeMs: info.keepTimeMs, seq: (s.seekRequest?.seq ?? 0) + 1 } }
          : {}),
      })),

    clearVideo: () =>
      set((s) => ({
        videoPath: null,
        videoStreamUrl: null,
        keyframes: [],
        audioPcmPath: null,
        audioLoading: false,
        audioStreams: [],
        activeAudioIndex: 0,
        durationMs: 0,
        currentTimeMs: 0,
        isPlaying: false,
        videoWidth: Number(s.doc.scriptInfo['PlayResX']) || 1920,
        videoHeight: Number(s.doc.scriptInfo['PlayResY']) || 1080,
      })),

    setKeyframes: (kf) => set({ keyframes: kf }),
    setAudioLoading: (loading) => set({ audioLoading: loading }),
    setAudioPcm: (pcmPath, sampleRate = 16000) =>
      set({ audioPcmPath: pcmPath, audioSampleRate: sampleRate, audioLoading: false }),
    setCurrentTimeMs: (ms) => set({ currentTimeMs: ms }),
    setIsPlaying: (playing) => set({ isPlaying: playing }),
    requestSeek: (timeMs) =>
      set((s) => ({
        currentTimeMs: Math.max(0, timeMs),
        seekRequest: { timeMs: Math.max(0, timeMs), seq: (s.seekRequest?.seq ?? 0) + 1 },
      })),
    requestPlayRange: (startMs, endMs, keepVisible = false) =>
      set((s) => ({
        currentTimeMs: Math.max(0, startMs),
        playRangeRequest: {
          startMs: Math.max(0, startMs),
          endMs: Math.max(startMs + 50, endMs),
          keepVisible,
          seq: (s.playRangeRequest?.seq ?? 0) + 1,
        },
      })),
    setRenderPreviewOverride: (override) =>
      set((s) => ({
        renderPreviewOverride: override,
        docVersion: s.docVersion + 1,
      })),
  };
});

/**
 * Helper to find matching reference line for a given line index/timing.
 */
export function findReferenceLine(
  refLines: SubtitleLine[],
  index: number,
  currentLine: SubtitleLine | undefined,
  totalCurrentLines: number
): SubtitleLine | null {
  if (refLines.length === 0 || !currentLine) return null;
  // Direct index match when line counts match or timing aligns closely
  if (index < refLines.length) {
    const direct = refLines[index];
    if (
      refLines.length === totalCurrentLines ||
      Math.abs(direct.startMs - currentLine.startMs) < 400
    ) {
      return direct;
    }
  }
  // Fallback: best overlapping timestamp match
  let best: SubtitleLine | null = null;
  let bestOverlap = 0;
  for (const r of refLines) {
    const overlap = Math.min(r.endMs, currentLine.endMs) - Math.max(r.startMs, currentLine.startMs);
    if (overlap > bestOverlap) {
      bestOverlap = overlap;
      best = r;
    }
  }
  return best;
}
