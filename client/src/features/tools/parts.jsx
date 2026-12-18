'use client';

import { useEffect, useState } from 'react';
import { Download, Loader2 } from 'lucide-react';
import { formatMb } from '@framity/shared';

// Pieces both downloader panels use: on our servers (Downloader.jsx) and on this PC (LocalDownloader.jsx)

export const bytes = (n) => (n ? formatMb(n / 1024 / 1024) : null);
export const length = (s) => {
  if (!s) return null;
  const t = Math.round(s);
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const sec = String(t % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
};

/**
 * The site blocks our server's address, not the video (server/importer/framity_importer/errors.py):
 * the same link usually works over the user's own internet.
 */
export const refusedServer = (job) => job.status === 'failed' && /refused the download from our server/i.test(job.error || '');

export const onWindows = () => typeof navigator !== 'undefined' && /Windows NT/.test(navigator.userAgent);

/** Links in pasted text: one per line, or separated by spaces */
export const linksIn = (text) => [
  ...new Set(
    String(text)
      .split(/\s+/)
      .map((s) => s.trim())
      .filter((s) => /\.[a-z]{2,}\//i.test(s) || /^https?:\/\//i.test(s)),
  ),
];

export function Thumb({ job }) {
  const [broken, setBroken] = useState(false);
  return (
    <div className="w-[104px] sm:w-[136px] aspect-video shrink-0 self-start rounded-[10px] overflow-hidden bg-white/[0.05] flex items-center justify-center">
      {job.thumbnail && !broken ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={job.thumbnail} alt="" referrerPolicy="no-referrer" onError={() => setBroken(true)} className="w-full h-full object-cover" />
      ) : job.status === 'checking' ? (
        <Loader2 className="w-4 h-4 text-white/35 animate-spin" />
      ) : (
        <Download className="w-5 h-5 text-white/25" />
      )}
    </div>
  );
}

// --- part of a video (clip) ------------------------------------------------------------------------

/** The shortest part that can be downloaded (the API refuses shorter: server/api/src/routes/imports.js) */
export const MIN_CLIP = 1;

/** "1:05", "1:02:05", "65", "1:05.5" -> seconds; null when it isn't a time */
export function parseTime(text) {
  const parts = String(text).trim().split(':');
  if (!parts.length || parts.length > 3 || parts.some((p) => !/^\d+(\.\d+)?$/.test(p.trim()))) return null;
  return parts.reduce((total, p) => total * 60 + Number(p), 0);
}

/** 65.5 -> "1:05.5" (tenths only when there are any) */
export function clock(s) {
  const tenths = Math.round(s * 10) % 10;
  return `${length(Math.floor(s)) || '0:00'}${tenths ? `.${tenths}` : ''}`;
}

/** The part's share of the whole video (for its size): 1 for the whole video */
export const clipShare = (clip, duration) => (clip && duration ? (clip.end - clip.start) / duration : 1);

/** "Part 1:00–1:10" for a job that downloads only part of its video */
export const clipLabel = (job) => (job.clipEnd != null && job.clipStart != null ? `Part ${clock(job.clipStart)}–${clock(job.clipEnd)}` : null);

const tenth = (v) => Math.round(v * 10) / 10;

/**
 * Whole video, or a part of it: value null (whole) or { start, end } in seconds. Works on the
 * dashboard and in Studio (colours come from currentColor and --clip-accent).
 */
export function ClipPicker({ duration, value, onChange, className = '', style }) {
  if (!duration) {
    return <p className={`text-[11.5px] opacity-50 ${className}`}>This site doesn’t say how long the video is, so it can only be downloaded whole.</p>;
  }
  const part = value || null;
  const pct = (s) => `${(s / duration) * 100}%`;
  const set = (start, end) => {
    start = tenth(Math.min(Math.max(0, start), duration - MIN_CLIP));
    end = tenth(Math.max(Math.min(duration, end), start + MIN_CLIP));
    onChange({ start, end });
  };
  const step = duration > 3600 ? 1 : 0.1;
  const thumb =
    'absolute inset-0 w-full h-5 appearance-none bg-transparent pointer-events-none focus:outline-none ' +
    '[&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:pointer-events-auto [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-white [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-[color:var(--clip-accent,#ff6b35)] [&::-webkit-slider-thumb]:cursor-grab ' +
    '[&::-moz-range-thumb]:pointer-events-auto [&::-moz-range-thumb]:w-3.5 [&::-moz-range-thumb]:h-3.5 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:bg-white [&::-moz-range-thumb]:border-2 [&::-moz-range-thumb]:border-[color:var(--clip-accent,#ff6b35)] ' +
    'focus-visible:[&::-webkit-slider-thumb]:ring-2 focus-visible:[&::-webkit-slider-thumb]:ring-white/60';

  return (
    <div className={className} style={style}>
      <div role="radiogroup" aria-label="Whole video or a part" className="inline-flex p-0.5 rounded-[9px] border text-[12px]" style={{ borderColor: 'rgba(255,255,255,0.12)' }}>
        {[
          [false, 'Whole video'],
          [true, 'Only a part'],
        ].map(([isPart, label]) => (
          <button
            key={label}
            type="button"
            role="radio"
            aria-checked={!!part === isPart}
            onClick={() => (isPart ? !part && set(0, Math.min(duration, 30)) : onChange(null))}
            className="px-2.5 h-7 rounded-[7px] font-semibold transition-colors"
            style={!!part === isPart ? { background: '#fff', color: '#000' } : { opacity: 0.65 }}
          >
            {label}
          </button>
        ))}
      </div>

      {part && (
        <div className="mt-3">
          <div className="relative h-5">
            <div className="absolute left-0 right-0 top-1/2 -translate-y-1/2 h-1.5 rounded-full" style={{ background: 'rgba(255,255,255,0.12)' }} />
            <div
              className="absolute top-1/2 -translate-y-1/2 h-1.5 rounded-full"
              style={{ left: pct(part.start), width: `calc(${pct(part.end)} - ${pct(part.start)})`, background: 'var(--clip-accent, #ff6b35)' }}
            />
            <input type="range" min={0} max={duration} step={step} value={part.start} aria-label="Start of the part" onChange={(e) => set(Number(e.target.value), part.end)} className={thumb} />
            <input type="range" min={0} max={duration} step={step} value={part.end} aria-label="End of the part" onChange={(e) => set(part.start, Number(e.target.value))} className={thumb} />
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2 text-[12px]">
            <TimeField label="Start" value={part.start} onCommit={(v) => set(v, Math.max(part.end, v + MIN_CLIP))} max={duration} />
            <TimeField label="End" value={part.end} onCommit={(v) => set(Math.min(part.start, v - MIN_CLIP), v)} max={duration} />
            <span className="opacity-55">
              Length {clock(part.end - part.start)} of {clock(duration)}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

function TimeField({ label, value, onCommit, max }) {
  const [draft, setDraft] = useState(clock(value));
  const [bad, setBad] = useState(false);
  useEffect(() => {
    setDraft(clock(value));
    setBad(false);
  }, [value]);
  const commit = () => {
    const v = parseTime(draft);
    if (v == null || v > max + 0.5) return setBad(true);
    onCommit(Math.min(v, max));
  };
  return (
    <label className="flex items-center gap-1.5">
      <span className="opacity-55">{label}</span>
      <input
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            commit();
          }
        }}
        inputMode="decimal"
        aria-invalid={bad || undefined}
        title="Minutes:seconds, e.g. 1:05 or 1:05.5"
        className="w-[78px] h-7 px-2 rounded-[7px] bg-black/30 border text-[12px] tabular-nums focus:outline-none"
        style={{ borderColor: bad ? '#f43f5e' : 'rgba(255,255,255,0.14)', color: 'inherit' }}
      />
    </label>
  );
}
