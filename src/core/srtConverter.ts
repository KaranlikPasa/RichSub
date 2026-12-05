import { AssDocument, createDefaultStyle, nextLineId, SubtitleLine } from './assParser';
import { formatSrtTime, parseSrtTime } from './timeUtils';

export function parseSrtToAss(rawSrt: string): AssDocument {
  const cleaned = rawSrt.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  const blocks = cleaned.split(/\n{2,}/);
  const events: SubtitleLine[] = [];

  for (const block of blocks) {
    const lines = block.trim().split('\n');
    if (lines.length < 2) continue;

    let timeIdx = 0;
    if (/^\d+$/.test(lines[0].trim())) {
      timeIdx = 1;
    }
    const timeLine = lines[timeIdx];
    if (!timeLine || !timeLine.includes('-->')) continue;

    const [startStr, endPart] = timeLine.split('-->');
    const endStr = endPart.trim().split(/\s+/)[0];
    const startMs = parseSrtTime(startStr);
    const endMs = parseSrtTime(endStr);

    const rawText = lines.slice(timeIdx + 1).join('\\N');
    const text = rawText
      .replace(/<i>/gi, '{\\i1}')
      .replace(/<\/i>/gi, '{\\i0}')
      .replace(/<b>/gi, '{\\b1}')
      .replace(/<\/b>/gi, '{\\b0}')
      .replace(/<u>/gi, '{\\u1}')
      .replace(/<\/u>/gi, '{\\u0}')
      .replace(/<[^>]+>/g, '');

    events.push({
      id: nextLineId(),
      isComment: false,
      layer: 0,
      startMs,
      endMs,
      style: 'Default',
      actor: '',
      marginL: 0,
      marginR: 0,
      marginV: 0,
      effect: '',
      text,
    });
  }

  return {
    scriptInfo: {
      Title: 'Imported SRT',
      ScriptType: 'v4.00+',
      WrapStyle: '0',
      ScaledBorderAndShadow: 'yes',
      PlayResX: '1920',
      PlayResY: '1080',
    },
    scriptInfoComments: ['; Converted from SRT by RichSub'],
    projectGarbage: {},
    styles: [createDefaultStyle('Default')],
    events,
    extraSections: [],
  };
}

export function serializeAssToSrt(doc: AssDocument): string {
  const dialogue = doc.events.filter((e) => !e.isComment);
  const blocks: string[] = [];

  dialogue.forEach((ev, idx) => {
    const text = ev.text
      .replace(/\{\\i1\}/gi, '<i>')
      .replace(/\{\\i0\}/gi, '</i>')
      .replace(/\{\\b1\}/gi, '<b>')
      .replace(/\{\\b0\}/gi, '</b>')
      .replace(/\{[^}]*\}/g, '')
      .replace(/\\N/g, '\n')
      .replace(/\\n/g, '\n')
      .replace(/\\h/g, ' ');

    blocks.push(
      `${idx + 1}\n${formatSrtTime(ev.startMs)} --> ${formatSrtTime(ev.endMs)}\n${text}`
    );
  });

  return blocks.join('\n\n') + '\n';
}
