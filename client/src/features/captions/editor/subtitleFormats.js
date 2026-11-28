/**
 * Caption-only exports, built in the browser from the editor's current captions (including
 * unsaved edits): no video render, no server round trip.
 *
 * Cue modes:
 *   'screen'    one cue per caption exactly as it appears on the video: same grouping, line breaks
 *               and text rules (uppercase, hidden punctuation, profanity mask) as the burn-in
 *   'sentences' the transcript's own lines, text as transcribed
 *   'words'     one cue per word (word-by-word / karaoke subtitles)
 */
import { groupingOptions, regroupSegments, splitWordsIntoLines } from '@capflow/shared';

export const CUE_MODES = [
  { value: 'screen', label: 'As on screen', hint: 'Same grouping and text rules as your styled captions' },
  { value: 'sentences', label: 'Full lines', hint: 'The transcript lines, as transcribed' },
  { value: 'words', label: 'Word by word', hint: 'One cue per word, for karaoke-style subtitles' },
];

/** [{ start, end, lines: [string], words: [{ word, start, end }] }] */
export function buildCues(segments, style, mode) {
  if (mode === 'words') {
    return segments
      .flatMap((segment) => segment.words ?? [])
      .filter((w) => w.word?.trim())
      .map((w) => ({ start: w.start, end: Math.max(w.end, w.start + 0.05), lines: [w.word.trim()], words: [w] }));
  }

  if (mode === 'sentences') {
    return segments
      .filter((s) => (s.text ?? '').trim())
      .map((s) => ({ start: s.start, end: s.end, lines: [s.text.trim()], words: s.words ?? [] }));
  }

  const captions = regroupSegments(segments, groupingOptions(style, { autoEmoji: false }));
  return captions.map((c) => ({
    start: c.start,
    end: c.end,
    lines: splitWordsIntoLines(c.words, style.maxWordsPerLine, style.maxCharsPerLine).map((line) =>
      line.map((i) => c.words[i].word).join(' '),
    ),
    words: c.words,
  }));
}

// ── Time formats ───────────────────────────────────────────────────────────────────────
function parts(seconds) {
  const ms = Math.max(0, Math.round(seconds * 1000));
  return { h: Math.floor(ms / 3_600_000), m: Math.floor(ms / 60_000) % 60, s: Math.floor(ms / 1000) % 60, ms: ms % 1000 };
}
const pad = (n, width = 2) => String(n).padStart(width, '0');
const srtTime = (t) => { const p = parts(t); return `${pad(p.h)}:${pad(p.m)}:${pad(p.s)},${pad(p.ms, 3)}`; };
const vttTime = (t) => { const p = parts(t); return `${pad(p.h)}:${pad(p.m)}:${pad(p.s)}.${pad(p.ms, 3)}`; };
const sbvTime = (t) => { const p = parts(t); return `${p.h}:${pad(p.m)}:${pad(p.s)}.${pad(p.ms, 3)}`; };
/** LRC uses [mm:ss.xx] with minutes allowed past 59 */
const lrcTime = (t) => {
  const cs = Math.max(0, Math.round(t * 100));
  return `${pad(Math.floor(cs / 6000))}:${pad(Math.floor(cs / 100) % 60)}.${pad(cs % 100)}`;
};

const xmlEscape = (text) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const csvCell = (value) => {
  const text = String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};
/** WebVTT/SRT: an empty line ends a cue, and "-->" inside text confuses parsers */
const cueText = (lines) => lines.map((l) => l.replace(/-->/g, '→')).filter(Boolean).join('\n');

// ── Formats ────────────────────────────────────────────────────────────────────────────
export const SUBTITLE_FORMATS = [
  {
    id: 'srt',
    name: 'SRT',
    ext: 'srt',
    mime: 'application/x-subrip',
    description: 'Works everywhere: YouTube, Premiere, DaVinci, CapCut, VLC, Facebook',
    build: (cues) => cues.map((c, i) => `${i + 1}\n${srtTime(c.start)} --> ${srtTime(c.end)}\n${cueText(c.lines)}\n`).join('\n'),
  },
  {
    id: 'vtt',
    name: 'WebVTT',
    ext: 'vtt',
    mime: 'text/vtt',
    description: 'Web players and HTML5 video, Vimeo, LinkedIn, Final Cut',
    // in WebVTT, & and < start markup, so they must be escaped to show literally
    build: (cues) =>
      `WEBVTT\n\n${cues
        .map((c) => `${vttTime(c.start)} --> ${vttTime(c.end)}\n${cueText(c.lines).replace(/&/g, '&amp;').replace(/</g, '&lt;')}\n`)
        .join('\n')}`,
  },
  {
    id: 'lrc',
    name: 'LRC lyrics',
    ext: 'lrc',
    mime: 'text/plain',
    description: 'Synced lyrics for music players, Spotify-style lyric apps and karaoke',
    build: (cues, meta) =>
      [`[ti:${meta.title}]`, '[by:CapFlow]', `[length:${lrcTime(meta.duration).slice(0, 5)}]`, '']
        .concat(cues.map((c) => `[${lrcTime(c.start)}]${c.lines.join(' ')}`))
        .join('\n'),
  },
  {
    id: 'lrc-words',
    name: 'Enhanced LRC',
    ext: 'lrc',
    suffix: '.words',
    mime: 'text/plain',
    description: 'LRC with a timestamp on every word, for word-by-word lyric highlighting',
    build: (cues, meta) =>
      [`[ti:${meta.title}]`, '[by:CapFlow]', '']
        .concat(
          cues.map(
            (c) =>
              `[${lrcTime(c.start)}]` +
              (c.words.length ? c.words.map((w) => `<${lrcTime(w.start)}>${w.word.trim()}`).join(' ') : c.lines.join(' ')),
          ),
        )
        .join('\n'),
  },
  {
    id: 'sbv',
    name: 'YouTube SBV',
    ext: 'sbv',
    mime: 'text/plain',
    description: "YouTube's own caption upload format",
    build: (cues) => cues.map((c) => `${sbvTime(c.start)},${sbvTime(c.end)}\n${cueText(c.lines)}\n`).join('\n'),
  },
  {
    id: 'ttml',
    name: 'TTML / DFXP',
    ext: 'ttml',
    mime: 'application/ttml+xml',
    description: 'Broadcast and streaming: Netflix-style workflows, Avid, Adobe, Amazon',
    build: (cues, meta) =>
      `<?xml version="1.0" encoding="UTF-8"?>\n<tt xmlns="http://www.w3.org/ns/ttml" xml:lang="${xmlEscape(meta.language)}">\n` +
      `  <head><metadata xmlns:ttm="http://www.w3.org/ns/ttml#metadata"><ttm:title>${xmlEscape(meta.title)}</ttm:title></metadata></head>\n` +
      `  <body>\n    <div>\n` +
      cues
        .map((c) => `      <p begin="${vttTime(c.start)}" end="${vttTime(c.end)}">${c.lines.map(xmlEscape).join('<br/>')}</p>`)
        .join('\n') +
      `\n    </div>\n  </body>\n</tt>\n`,
  },
  {
    id: 'txt',
    name: 'Plain text',
    ext: 'txt',
    mime: 'text/plain',
    description: 'Just the words: lyrics sheet, blog post, video description',
    build: (cues) => cues.map((c) => c.lines.join(' ')).join('\n'),
  },
  {
    id: 'csv',
    name: 'CSV',
    ext: 'csv',
    mime: 'text/csv',
    description: 'Spreadsheet of start, end and text for Excel or Google Sheets',
    build: (cues) =>
      ['start,end,start_seconds,end_seconds,text']
        .concat(cues.map((c) => [srtTime(c.start), srtTime(c.end), c.start.toFixed(3), c.end.toFixed(3), c.lines.join(' ')].map(csvCell).join(',')))
        .join('\n'),
  },
  {
    id: 'json',
    name: 'JSON',
    ext: 'json',
    mime: 'application/json',
    description: 'Every cue with word-level timestamps, for developers and automations',
    build: (cues, meta) =>
      JSON.stringify(
        {
          title: meta.title,
          language: meta.language,
          cues: cues.map((c) => ({
            start: +c.start.toFixed(3),
            end: +c.end.toFixed(3),
            text: c.lines.join('\n'),
            words: c.words.map((w) => ({ word: w.word.trim(), start: +w.start.toFixed(3), end: +w.end.toFixed(3) })),
          })),
        },
        null,
        2,
      ),
  },
];

/** File contents for one format. */
export function buildSubtitleFile(formatId, cues, meta) {
  const format = SUBTITLE_FORMATS.find((f) => f.id === formatId);
  // a byte-order mark makes Excel read Hindi and other non-Latin text in CSVs correctly
  const bom = format.id === 'csv' ? '﻿' : '';
  return { format, text: bom + format.build(cues, meta) };
}

/** "My Video: Take #2" -> "My Video - Take 2" (safe on every OS) */
export function safeFileName(title) {
  return (title || 'captions').replace(/[\\/:*?"<>|#]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'captions';
}

export function downloadTextFile(text, fileName, mime) {
  const blob = new Blob([text], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
