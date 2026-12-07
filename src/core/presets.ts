import { AssStyle, createDefaultStyle, nextLineId, SubtitleLine } from './assParser';

export interface RichPanelConfig {
  brandLeft: string;
  brandRight: string;
  translator: string;
  editor: string;
  encoder: string;
  note: string;
  startMs: number;
  endMs: number;
  scalePercent: number;
}

export const DEFAULT_RICHPANEL_CONFIG: RichPanelConfig = {
  brandLeft: 'Rich',
  brandRight: 'Sub',
  translator: 'Mitos',
  editor: 'KaranlıkPaşa',
  encoder: 'KaranlıkPaşa',
  note: "Nolur Discord'a gelin, please!!",
  startMs: 0,
  endMs: 7000,
  scalePercent: 100,
};

export const RECOMMENDED_SUBTITLE_FONTS: string[] = [
  'Open Sans SemiBold',
  'Open Sans',
  'Google Sans Flex',
  'Readex Pro',
  'Space Grotesk',
  'Roboto Medium',
  'Roboto',
  'Adwaita Sans',
  'Noto Sans',
  'Noto Serif',
  'Cantarell',
  'Rubik',
  'Liberation Sans',
];

export const RICHPANEL_STYLE: AssStyle = {
  name: 'richpanel',
  fontname: 'Space Grotesk',
  fontsize: 30,
  primaryColour: '&H00FFFFFF',
  secondaryColour: '&H000000FF',
  outlineColour: '&H20181024',
  backColour: '&H78000000',
  bold: true,
  italic: false,
  underline: false,
  strikeOut: false,
  scaleX: 100,
  scaleY: 100,
  spacing: 0,
  angle: 0,
  borderStyle: 1,
  outline: 2,
  shadow: 1.5,
  alignment: 7,
  marginL: 0,
  marginR: 0,
  marginV: 0,
  encoding: 162,
};

export interface StylePresetEntry {
  id: string;
  label: string;
  description: string;
  badge?: string;
  style: AssStyle;
}

export const RICHSUB_STYLE_PRESETS: StylePresetEntry[] = [
  {
    id: 'richsub-default',
    label: 'RichSub (Varsayılan)',
    description: 'Open Sans SemiBold · Yüksek okunabilirlik, temiz sinema gölgesi',
    badge: 'Varsayılan',
    style: createDefaultStyle('RichSub'),
  },
  {
    id: 'richsub-modern',
    label: 'RichSub Modern',
    description: 'Google Sans Flex · Ferah, yuvarlak hatlı modern anime stili',
    style: {
      ...createDefaultStyle('RichSub Modern'),
      fontname: 'Google Sans Flex',
      fontsize: 66,
      bold: true,
      spacing: 0.4,
      outline: 3.2,
      shadow: 1.6,
    },
  },
  {
    id: 'richsub-soft',
    label: 'RichSub Yumuşak',
    description: 'Readex Pro · Romantik ve slice-of-life seriler için yumuşak tipografi',
    style: {
      ...createDefaultStyle('RichSub Yumuşak'),
      fontname: 'Readex Pro',
      fontsize: 62,
      bold: true,
      primaryColour: '&H00FAF7FF',
      outlineColour: '&H00221628',
      outline: 3.1,
      shadow: 1.5,
    },
  },
  {
    id: 'richsub-top',
    label: 'Üst Diyalog (top)',
    description: 'Ekran üstü (\\an8) · Çakışan konuşmalar ve üst notlar için',
    style: {
      ...createDefaultStyle('top'),
      fontsize: 64,
      alignment: 8,
      marginV: 52,
    },
  },
  {
    id: 'richsub-italics',
    label: 'İç Ses / İtalik (italics)',
    description: 'Open Sans İtalik · Düşünce, anlatıcı ve flashback sahneleri',
    style: {
      ...createDefaultStyle('italics'),
      fontname: 'Open Sans',
      fontsize: 68,
      bold: true,
      italic: true,
      primaryColour: '&H00F4F7FF',
    },
  },
  {
    id: 'richsub-overlap',
    label: 'İkinci Konuşmacı (overlap)',
    description: 'Buz mavisi vurgu · Aynı anda konuşan ikinci karakteri ayırır',
    style: {
      ...createDefaultStyle('overlap'),
      fontsize: 66,
      primaryColour: '&H00F2D37F', // #7FD3F2 in ASS BBGGRR
    },
  },
  {
    id: 'richsub-sign',
    label: 'Tabela / Çevirmen Notu (sign)',
    description: 'Space Grotesk Kalın · Ekran yazıları ve çevirmen notları',
    style: {
      ...createDefaultStyle('sign'),
      fontname: 'Space Grotesk',
      fontsize: 58,
      bold: true,
      alignment: 8,
      outline: 3.0,
      shadow: 1.4,
      marginV: 44,
    },
  },
  {
    id: 'richsub-serif',
    label: 'Klasik / Fantastik (serif)',
    description: 'Noto Serif Kalın · Mektup, efsane, tarihi ve fantastik sahneler',
    style: {
      ...createDefaultStyle('serif'),
      fontname: 'Noto Serif',
      fontsize: 66,
      bold: true,
      primaryColour: '&H00E8F6FF', // hafif sıcak krem
      outlineColour: '&H0014121A',
      outline: 3.2,
      shadow: 2.0,
    },
  },
  {
    id: 'richsub-song',
    label: 'OP / ED Şarkı (song)',
    description: 'Space Grotesk · Lila-mor konturlu zarif şarkı sözleri',
    style: {
      ...createDefaultStyle('song'),
      fontname: 'Space Grotesk',
      fontsize: 54,
      bold: true,
      italic: true,
      alignment: 8,
      primaryColour: '&H00FFFFFF',
      outlineColour: '&H00481D38',
      backColour: '&H80000000',
      outline: 2.8,
      shadow: 1.4,
      marginV: 36,
    },
  },
  {
    id: 'richsub-box',
    label: 'Kutu Arka Plan (box)',
    description: 'Yarı saydam koyu kutu · Çok karmaşık/parlak sahnelerde net okuma',
    style: {
      ...createDefaultStyle('box'),
      fontsize: 62,
      borderStyle: 3,
      outlineColour: '&H90100B1A',
      backColour: '&H90100B1A',
      outline: 10,
      shadow: 0,
    },
  },
  {
    id: 'richsub-panel',
    label: 'RichPanel Kredi',
    description: 'Space Grotesk · RichSub intro/kredi paneli stili',
    style: RICHPANEL_STYLE,
  },
];

// Core bundle added by "RichSub Paketini Ekle"
export const ANIMERICH_STYLE_PRESETS: AssStyle[] = [
  createDefaultStyle('RichSub'),
  RICHSUB_STYLE_PRESETS.find((p) => p.id === 'richsub-top')!.style,
  RICHSUB_STYLE_PRESETS.find((p) => p.id === 'richsub-italics')!.style,
  RICHSUB_STYLE_PRESETS.find((p) => p.id === 'richsub-overlap')!.style,
  RICHSUB_STYLE_PRESETS.find((p) => p.id === 'richsub-sign')!.style,
  RICHSUB_STYLE_PRESETS.find((p) => p.id === 'richsub-song')!.style,
  RICHPANEL_STYLE,
];

export function buildRichPanelLines(cfg: RichPanelConfig, playResY = 1080): SubtitleLine[] {
  const resFactor = (playResY > 0 ? playResY : 1080) / 1080;
  const userFactor = Math.max(40, Math.min(200, cfg.scalePercent ?? 100)) / 100;
  const s = resFactor * userFactor;

  const px = (v: number) => Math.round(v * s);
  const f1 = (v: number) => Number((v * s).toFixed(2));

  const hasNote = Boolean(cfg.note.trim());
  const barW = Math.max(2, px(4));
  const barR = Math.max(1, Math.round(barW / 2));
  const barH = px(hasNote ? 232 : 194);
  const lineW = px(368);
  const lineH = Math.max(1, f1(1.5));

  const base = {
    isComment: false,
    startMs: cfg.startMs,
    endMs: cfg.endMs,
    style: 'richpanel',
    marginL: 0,
    marginR: 0,
    marginV: 0,
    effect: '',
  };

  const lines: SubtitleLine[] = [
    {
      ...base,
      id: nextLineId(),
      layer: 2,
      actor: 'RichPanelBar',
      text: `{\\an7\\move(${px(26)},${px(40)},${px(46)},${px(40)},0,320)\\fad(350,400)\\bord${f1(1.2)}\\shad${f1(1.5)}\\blur${f1(0.4)}\\1c&HF65C8B&\\1a&H18&\\3c&H241018&\\3a&H50&\\4c&H000000&\\4a&H85&\\p1}m ${barR} 0 l ${barR} 0 b ${barR + 1} 0 ${barW} 1 ${barW} ${barR} l ${barW} ${barH - barR} b ${barW} ${barH - 1} ${barR + 1} ${barH} ${barR} ${barH} l ${barR} ${barH} b ${barR - 1} ${barH} 0 ${barH - 1} 0 ${barH - barR} l 0 ${barR} b 0 1 ${barR - 1} 0 ${barR} 0{\\p0}`,
    },
    {
      ...base,
      id: nextLineId(),
      layer: 3,
      actor: 'RichPanelTitle',
      text: `{\\an7\\move(${px(44)},${px(36)},${px(64)},${px(36)},0,320)\\fad(350,400)\\fnSpace Grotesk\\fs${Math.max(10, px(40))}\\b1\\fsp${f1(1)}\\bord${f1(2.2)}\\shad${f1(1.6)}\\blur${f1(0.5)}\\3c&H241018&\\3a&H28&\\4c&H000000&\\4a&H78&}{\\1c&HFFFFFF&}${cfg.brandLeft}{\\1c&HFA8BA7&}${cfg.brandRight}`,
    },
    {
      ...base,
      id: nextLineId(),
      layer: 2,
      actor: 'RichPanelLine',
      text: `{\\an7\\move(${px(44)},${px(88)},${px(64)},${px(88)},0,320)\\fad(350,400)\\bord${f1(0.8)}\\shad0\\1c&HF65C8B&\\1a&H55&\\3c&H241018&\\3a&H80&\\p1}m 0 0 l ${lineW} 0 l ${lineW} ${lineH} l 0 ${lineH}{\\p0}`,
    },
    {
      ...base,
      id: nextLineId(),
      layer: 3,
      actor: 'RichPanelL1',
      text: `{\\an7\\move(${px(44)},${px(104)},${px(64)},${px(104)},0,320)\\fad(350,400)\\fnSpace Grotesk\\fs${Math.max(8, px(27))}\\b0\\bord${f1(2)}\\shad${f1(1.2)}\\blur${f1(0.4)}\\3c&H241018&\\3a&H30&\\4c&H000000&\\4a&H80&\\1c&HF5E8EE&}Çevirmen`,
    },
    {
      ...base,
      id: nextLineId(),
      layer: 3,
      actor: 'RichPanelL2',
      text: `{\\an7\\move(${px(44)},${px(146)},${px(64)},${px(146)},0,320)\\fad(350,400)\\fnSpace Grotesk\\fs${Math.max(8, px(27))}\\b0\\bord${f1(2)}\\shad${f1(1.2)}\\blur${f1(0.4)}\\3c&H241018&\\3a&H30&\\4c&H000000&\\4a&H80&\\1c&HF5E8EE&}Redaktör`,
    },
    {
      ...base,
      id: nextLineId(),
      layer: 3,
      actor: 'RichPanelL3',
      text: `{\\an7\\move(${px(44)},${px(188)},${px(64)},${px(188)},0,320)\\fad(350,400)\\fnSpace Grotesk\\fs${Math.max(8, px(27))}\\b0\\bord${f1(2)}\\shad${f1(1.2)}\\blur${f1(0.4)}\\3c&H241018&\\3a&H30&\\4c&H000000&\\4a&H80&\\1c&HF5E8EE&}Encode`,
    },
    {
      ...base,
      id: nextLineId(),
      layer: 3,
      actor: 'RichPanelV1',
      text: `{\\an7\\move(${px(208)},${px(104)},${px(228)},${px(104)},0,320)\\fad(350,400)\\fnSpace Grotesk\\fs${Math.max(8, px(28))}\\b1\\bord${f1(2)}\\shad${f1(1.4)}\\blur${f1(0.4)}\\3c&H241018&\\3a&H28&\\4c&H000000&\\4a&H78&\\1c&HFFFFFF&}${cfg.translator}`,
    },
    {
      ...base,
      id: nextLineId(),
      layer: 3,
      actor: 'RichPanelV2',
      text: `{\\an7\\move(${px(208)},${px(146)},${px(228)},${px(146)},0,320)\\fad(350,400)\\fnSpace Grotesk\\fs${Math.max(8, px(28))}\\b1\\bord${f1(2)}\\shad${f1(1.4)}\\blur${f1(0.4)}\\3c&H241018&\\3a&H28&\\4c&H000000&\\4a&H78&\\1c&HFFFFFF&}${cfg.editor}`,
    },
    {
      ...base,
      id: nextLineId(),
      layer: 3,
      actor: 'RichPanelV3',
      text: `{\\an7\\move(${px(208)},${px(188)},${px(228)},${px(188)},0,320)\\fad(350,400)\\fnSpace Grotesk\\fs${Math.max(8, px(28))}\\b1\\bord${f1(2)}\\shad${f1(1.4)}\\blur${f1(0.4)}\\3c&H241018&\\3a&H28&\\4c&H000000&\\4a&H78&\\1c&HFA8BA7&}${cfg.encoder}`,
    },
  ];

  if (hasNote) {
    lines.push({
      ...base,
      id: nextLineId(),
      layer: 3,
      actor: 'RichPanelNote',
      text: `{\\an7\\move(${px(44)},${px(240)},${px(64)},${px(240)},0,320)\\fad(350,400)\\fnSpace Grotesk\\fs${Math.max(7, px(23))}\\b0\\i1\\bord${f1(1.8)}\\shad${f1(1.2)}\\blur${f1(0.4)}\\3c&H241018&\\3a&H30&\\4c&H000000&\\4a&H80&\\1c&HFFE8F2&}${cfg.note}`,
    });
  }

  return lines;
}
