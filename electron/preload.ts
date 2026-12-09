import { contextBridge, ipcRenderer, webUtils } from 'electron';

export interface RenderFramePayload {
  status: 'unchanged' | 'empty' | 'frame';
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  rgba?: Uint8Array;
}

export interface AudioStreamInfo {
  streamIndex: number;
  audioIndex: number;
  codec: string;
  language: string;
  title: string;
  channels: number;
  isDefault: boolean;
}

export interface SubtitleStreamInfo {
  streamIndex: number;
  subIndex: number;
  codec: string;
  language: string;
  title: string;
  isDefault: boolean;
  isBitmap: boolean;
}

export interface DiscordRpcSettings {
  enabled: boolean;
  autoStart: boolean;
  clientId: string;
  activityType: string;
  customDetails: string;
  showFilename: boolean;
  cleanFilename: boolean;
  customState: string;
  showElapsedTime: boolean;
  resetTimerOnFileChange: boolean;
  largeImageKey: string;
  largeImageText: string;
}

export interface DiscordRpcStatus {
  enabled: boolean;
  connected: boolean;
  startTimestamp: number | null;
  effectiveDetails: string;
  effectiveState: string;
  currentFileName: string;
  lastError: string | null;
}

export interface SpellCheckHit {
  word: string;
  suggestions: string[];
}

export interface TdkLookupResult {
  word: string;
  inOfflineTdk: boolean;
  suggestions: string[];
  onlineAvailable: boolean;
  meanings: Array<{ order: string; meaning: string; example?: string }>;
}

export interface TurengEntry {
  category: string;
  term: string;
  pos: string;
  translation: string;
}

export interface TurengLookupResult {
  query: string;
  summary?: string;
  entries: TurengEntry[];
  suggestions: string[];
  error?: string;
}

export interface MediaProbeInfo {
  filePath: string;
  durationMs: number;
  width: number;
  height: number;
  fps: number;
  fpsString: string;
  videoCodec: string;
  videoProfile?: string;
  videoLevel?: number;
  pixFmt: string;
  audioCodec: string;
  hasAudio: boolean;
  audioStreams: AudioStreamInfo[];
  defaultAudioIndex: number;
  subtitleStreams: SubtitleStreamInfo[];
  fontAttachments: Array<{ streamIndex: number; filename: string; mimetype: string }>;
}

const api = {
  getPathForFile: (file: File): string => webUtils.getPathForFile(file),
  openNewWindow: (): Promise<boolean> => ipcRenderer.invoke('window:new'),
  readClipboardText: (): Promise<string> => ipcRenderer.invoke('clipboard:readText'),
  writeClipboardText: (text: string): Promise<boolean> => ipcRenderer.invoke('clipboard:writeText', text),
  setDirtyState: (dirty: boolean, fileName: string): void => ipcRenderer.send('app:setDirty', dirty, fileName),
  confirmClose: (): void => ipcRenderer.send('app:confirmClose'),
  confirmUnsaved: (actionLabel: string): Promise<number> => ipcRenderer.invoke('dialog:confirmUnsaved', actionLabel),
  onRequestSaveAndClose: (cb: () => void) => {
    const listener = () => cb();
    ipcRenderer.on('app:requestSaveAndClose', listener);
    return () => {
      ipcRenderer.removeListener('app:requestSaveAndClose', listener);
    };
  },
  openSubtitleDialog: (): Promise<string | null> => ipcRenderer.invoke('dialog:openSubtitle'),
  openReferenceDialog: (): Promise<string | null> => ipcRenderer.invoke('dialog:openReference'),
  openVideoDialog: (): Promise<string | null> => ipcRenderer.invoke('dialog:openVideo'),
  saveSubtitleDialog: (defaultPath?: string, preferredFormat?: 'ass' | 'srt'): Promise<string | null> =>
    ipcRenderer.invoke('dialog:saveSubtitle', defaultPath, preferredFormat),
  listSystemFonts: (): Promise<string[]> => ipcRenderer.invoke('app:listFonts'),

  readTextFile: (filePath: string): Promise<{ filePath: string; fileName: string; content: string }> =>
    ipcRenderer.invoke('fs:readText', filePath),
  writeTextFile: (filePath: string, content: string, withBom = true): Promise<{ ok: boolean; filePath: string }> =>
    ipcRenderer.invoke('fs:writeText', filePath, content, withBom),
  autosave: (fileName: string, content: string): Promise<{ ok: boolean; target?: string }> =>
    ipcRenderer.invoke('fs:autosave', fileName, content),
  resolveRelative: (baseFilePath: string, relativePath: string): Promise<string | null> =>
    ipcRenderer.invoke('fs:resolveRelative', baseFilePath, relativePath),
  getRecentFiles: (): Promise<string[]> => ipcRenderer.invoke('app:getRecentFiles'),
  rememberVideoLink: (subtitlePath: string, videoPath: string): Promise<boolean> =>
    ipcRenderer.invoke('app:rememberVideoLink', subtitlePath, videoPath),
  getRememberedVideoLink: (subtitlePath: string): Promise<string | null> =>
    ipcRenderer.invoke('app:getRememberedVideoLink', subtitlePath),
  getSavedStyles: (): Promise<any[]> => ipcRenderer.invoke('app:getSavedStyles'),
  saveSavedStyles: (styles: any[]): Promise<boolean> => ipcRenderer.invoke('app:saveSavedStyles', styles),

  probeMedia: (filePath: string): Promise<MediaProbeInfo> => ipcRenderer.invoke('media:probe', filePath),
  extractSubtitleTrack: (
    mkvPath: string,
    streamIndex: number,
    codec: string
  ): Promise<{ content: string; format: 'ass' | 'srt' }> =>
    ipcRenderer.invoke('media:extractSubtitle', mkvPath, streamIndex, codec),
  prepareVideo: (
    filePath: string,
    preferredAudioIndex?: number
  ): Promise<{ probe: MediaProbeInfo; streamUrl: string; playablePath: string; activeAudioIndex: number }> =>
    ipcRenderer.invoke('media:prepareVideo', filePath, preferredAudioIndex),
  extractKeyframes: (filePath: string): Promise<number[]> =>
    ipcRenderer.invoke('media:extractKeyframes', filePath),
  extractAudioPcm: (
    filePath: string,
    audioIndex?: number
  ): Promise<{ pcmPath: string; sampleRate: number; durationMs: number; totalSamples: number }> =>
    ipcRenderer.invoke('media:extractAudio', filePath, audioIndex),
  readAudioSlice: (
    pcmPath: string,
    startMs: number,
    endMs: number,
    sampleRate?: number
  ): Promise<{ startMs: number; sampleRate: number; samples: Int16Array }> =>
    ipcRenderer.invoke('media:readAudioSlice', pcmPath, startMs, endMs, sampleRate),
  onMediaProgress: (cb: (data: { percent: number; stage: string }) => void) => {
    const listener = (_evt: Electron.IpcRendererEvent, data: { percent: number; stage: string }) => cb(data);
    ipcRenderer.on('media:progress', listener);
    return () => {
      ipcRenderer.removeListener('media:progress', listener);
    };
  },

  assAvailable: (): Promise<boolean> => ipcRenderer.invoke('ass:available'),
  assInit: (width: number, height: number): Promise<boolean> => ipcRenderer.invoke('ass:init', width, height),
  assLoadTrack: (assUtf8: string): Promise<boolean> => ipcRenderer.invoke('ass:loadTrack', assUtf8),
  assRenderFrame: (timeMs: number, force = false): Promise<RenderFramePayload> =>
    ipcRenderer.invoke('ass:renderFrame', timeMs, force),

  rpcGet: (): Promise<{ settings: DiscordRpcSettings; status: DiscordRpcStatus }> =>
    ipcRenderer.invoke('rpc:get'),
  rpcUpdate: (
    patch: Partial<DiscordRpcSettings>
  ): Promise<{ settings: DiscordRpcSettings; status: DiscordRpcStatus }> =>
    ipcRenderer.invoke('rpc:update', patch),
  rpcSetFile: (fileName: string): void => ipcRenderer.send('rpc:setFile', fileName),
  rpcReconnect: (): Promise<DiscordRpcStatus | null> => ipcRenderer.invoke('rpc:reconnect'),
  onRpcStatus: (cb: (status: DiscordRpcStatus) => void) => {
    const listener = (_evt: Electron.IpcRendererEvent, status: DiscordRpcStatus) => cb(status);
    ipcRenderer.on('rpc:status', listener);
    return () => {
      ipcRenderer.removeListener('rpc:status', listener);
    };
  },

  dictStatus: (): Promise<{ loaded: boolean; wordCount: number; userWordCount: number }> =>
    ipcRenderer.invoke('dict:status'),
  dictCheckLine: (text: string): Promise<SpellCheckHit[]> =>
    ipcRenderer.invoke('dict:checkLine', text),
  dictCheckBatch: (items: Array<{ id: string; text: string }>): Promise<Record<string, SpellCheckHit[]>> =>
    ipcRenderer.invoke('dict:checkBatch', items),
  dictAddWord: (word: string): Promise<{ ok: boolean; userWordCount: number }> =>
    ipcRenderer.invoke('dict:addWord', word),
  dictLookupTdk: (word: string): Promise<TdkLookupResult> =>
    ipcRenderer.invoke('dict:lookupTdk', word),
  dictLookupTureng: (query: string): Promise<TurengLookupResult> =>
    ipcRenderer.invoke('dict:lookupTureng', query),
};

contextBridge.exposeInMainWorld('richsub', api);

export type RichSubApi = typeof api;
