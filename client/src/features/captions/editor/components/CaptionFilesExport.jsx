import { useMemo, useState } from 'react';
import { Check, Copy, Download } from 'lucide-react';
import {
  buildCues,
  buildSubtitleFile,
  CUE_MODES,
  downloadTextFile,
  safeFileName,
  SUBTITLE_FORMATS,
} from '../subtitleFormats';
import { FieldLabel } from './fields';

const PREVIEW_LINES = 14;

/**
 * Subtitle files (SRT, VTT, ASS, ...) made instantly from the captions, in timeline time.
 * `segments` are transcript segments, `style` the caption style (for "as on screen" cues).
 */
export function CaptionFilesExport({ segments, style, title, language, duration }) {
  const [mode, setMode] = useState('screen');
  const [formatId, setFormatId] = useState('srt');
  const [copied, setCopied] = useState(false);

  const cues = useMemo(() => buildCues(segments, style, mode), [segments, style, mode]);
  const file = useMemo(
    () =>
      buildSubtitleFile(formatId, cues, {
        title: title || 'Captions',
        language: language && language !== 'auto' ? (language === 'hinglish' ? 'hi-Latn' : language) : 'und',
        duration,
      }),
    [formatId, cues, title, language, duration],
  );
  const fileName = `${safeFileName(title)}${file.format.suffix ?? ''}.${file.format.ext}`;
  const previewLines = file.text.replace(/^\uFEFF/, '').split('\n');

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(file.text.replace(/^\uFEFF/, ''));
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {}
  };

  if (!cues.length) {
    return <p className="text-sm text-zinc-400 text-center py-8">There are no captions to export yet.</p>;
  }

  return (
    <div className="space-y-4">
      <div>
        <FieldLabel>Caption lines</FieldLabel>
        <div className="grid grid-cols-3 gap-1.5">
          {CUE_MODES.map((m) => (
            <button
              key={m.value}
              type="button"
              title={m.hint}
              onClick={() => setMode(m.value)}
              className={`py-2 px-2 rounded-xl text-[11px] font-bold border transition-colors ${
                mode === m.value ? 'bg-indigo-600 border-indigo-400 text-white' : 'glass-card border-zinc-800 text-zinc-300 hover:bg-zinc-800'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>
        <p className="text-[11px] text-zinc-500 mt-1.5">
          {CUE_MODES.find((m) => m.value === mode).hint} · {cues.length} cues
        </p>
      </div>

      <div>
        <FieldLabel>Format</FieldLabel>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 max-h-56 overflow-y-auto custom-scrollbar pr-0.5">
          {SUBTITLE_FORMATS.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFormatId(f.id)}
              title={f.description}
              className={`p-2 rounded-xl text-left border transition-colors ${
                formatId === f.id ? 'bg-indigo-600/20 border-indigo-400 ring-1 ring-indigo-500' : 'glass-card border-zinc-800 hover:bg-zinc-800'
              }`}
            >
              <div className="text-xs font-bold text-white flex items-center justify-between gap-1">
                {f.name}
                <span className="font-mono text-[9px] text-zinc-500">.{f.ext}</span>
              </div>
              <div className="text-[10px] text-zinc-400 leading-snug mt-0.5 line-clamp-2">{f.description}</div>
            </button>
          ))}
        </div>
      </div>

      <div>
        <div className="flex items-center justify-between mb-1.5">
          <FieldLabel>Preview</FieldLabel>
          <span className="text-[10px] font-mono text-zinc-500 truncate max-w-[60%]">{fileName}</span>
        </div>
        <pre className="max-h-40 overflow-auto custom-scrollbar p-3 rounded-xl bg-zinc-950 border border-zinc-800 text-[11px] leading-relaxed text-zinc-300 font-mono whitespace-pre-wrap break-words select-text">
          {previewLines.slice(0, PREVIEW_LINES).join('\n')}
          {previewLines.length > PREVIEW_LINES && `\n… ${previewLines.length - PREVIEW_LINES} more lines`}
        </pre>
      </div>

      <div className="grid grid-cols-[1fr_auto] gap-2">
        <button
          type="button"
          onClick={() => downloadTextFile(file.text, fileName, file.format.mime)}
          className="py-3 rounded-xl font-bold text-sm bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 text-white shadow-lg shadow-indigo-600/30 flex items-center justify-center gap-2"
        >
          <Download className="w-4 h-4" /> Download {file.format.name}
        </button>
        <button
          type="button"
          onClick={copy}
          title="Copy to clipboard"
          className="px-4 rounded-xl border border-zinc-700 bg-zinc-900 hover:bg-zinc-800 text-zinc-200 flex items-center gap-1.5 text-xs font-semibold"
        >
          {copied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <p className="text-[10px] text-zinc-500 text-center">
        Made instantly from your current captions, timed to the edited timeline.
      </p>
    </div>
  );
}
