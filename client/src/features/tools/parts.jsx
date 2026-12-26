'use client';

import { useEffect, useState } from 'react';
import { Film, Link2, Loader2, X } from 'lucide-react';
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

export const PANEL = 'rounded-xl border border-white/[0.08] bg-[#131111]';
export const FIELD = 'h-9 w-full min-w-0 px-2.5 rounded-lg bg-[#1d1a1a] border border-white/[0.1] text-[13px] text-white focus:outline-none focus-visible:border-white/40';

/** The one field at the top. A pasted link is looked at right away; Enter does it for typed ones. */
export function LinkField({ id, value, onChange, onCheck, busy, note }) {
  const submit = (e) => {
    e?.preventDefault();
    onCheck(value);
  };
  const paste = (e) => {
    const text = e.clipboardData?.getData('text') || '';
    if (value.trim() || !linksIn(text).length) return; // adding to what is there: Enter when it is all in
    e.preventDefault();
    onChange(text);
    onCheck(text);
  };
  return (
    <form onSubmit={submit}>
      <div className="flex items-center h-14 pl-4 pr-2 rounded-xl border border-white/[0.12] bg-[#131111] focus-within:border-white/35 transition-colors">
        <Link2 className="w-[18px] h-[18px] text-white/40 shrink-0" />
        <input
          id={id}
          type="text"
          inputMode="url"
          autoComplete="off"
          spellCheck={false}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onPaste={paste}
          placeholder="Paste a link"
          aria-label="Video link"
          className="flex-1 min-w-0 h-full px-3 bg-transparent text-[16px] sm:text-[15px] text-white placeholder:text-white/35 focus:outline-none"
        />
        <button
          type="submit"
          disabled={busy || !value.trim()}
          className="shrink-0 h-10 min-w-[92px] px-4 inline-flex items-center justify-center gap-2 rounded-lg bg-white text-[13.5px] font-medium text-black hover:bg-white/90 disabled:bg-white/[0.08] disabled:text-white/40 transition-colors"
        >
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Find video'}
        </button>
      </div>
      {note && <p className="mt-2 text-[12.5px] text-white/45">{note}</p>}
    </form>
  );
}

function Picture({ job, className }) {
  const [broken, setBroken] = useState(false);
  if (job.thumbnail && !broken) return <img src={job.thumbnail} alt="" referrerPolicy="no-referrer" onError={() => setBroken(true)} className={className} />;
  return job.status === 'checking' ? <Loader2 className="w-4 h-4 text-white/40 animate-spin" /> : <Film className="w-5 h-5 text-white/25" />;
}

/** The video that was found: its picture, and next to it what to do with it. */
export function FoundVideo({ job, meta, onRemove, children }) {
  return (
    <section aria-label="Video found" className={`${PANEL} sm:grid sm:grid-cols-[220px_minmax(0,1fr)] lg:grid-cols-[280px_minmax(0,1fr)]`}>
      <div className="relative h-52 sm:h-auto sm:min-h-[340px] bg-black flex items-center justify-center overflow-hidden rounded-t-xl sm:rounded-tr-none sm:rounded-l-xl">
        <Picture job={job} className="absolute inset-0 w-full h-full object-contain" />
      </div>
      <div className="min-w-0 p-4 sm:p-5 flex flex-col">
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <h2 className="text-[16px] font-semibold leading-snug text-white line-clamp-2 break-words">{job.title || job.url}</h2>
            <p className="mt-1 text-[12.5px] text-white/50 truncate">{meta}</p>
          </div>
          <RowButton label="Remove" onClick={onRemove}><X className="w-4 h-4" /></RowButton>
        </div>
        {children}
      </div>
    </section>
  );
}

/** A setting of the found video: its name on the left, the choice on the right. */
export function Setting({ label, children }) {
  return (
    <div className="grid gap-1.5 sm:grid-cols-[84px_minmax(0,1fr)] sm:gap-4">
      <span className="text-[13px] text-white/60 sm:leading-9">{label}</span>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/** A few choices next to each other: options [[id, label]]. */
export function Choices({ label, value, onChange, options }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex h-9 p-0.5 rounded-lg border border-white/[0.1] bg-[#1d1a1a]">
      {options.map(([id, name]) => (
        <button
          key={id}
          type="button"
          role="radio"
          aria-checked={value === id}
          onClick={() => onChange(id)}
          className={`flex-1 min-w-0 px-2 rounded-md text-[13px] truncate transition-colors ${value === id ? 'bg-white/[0.16] text-white font-medium' : 'text-white/60 hover:text-white'}`}
        >
          {name}
        </button>
      ))}
    </div>
  );
}

export const RowButton = ({ label, onClick, disabled, children }) => (
  <button type="button" onClick={onClick} disabled={disabled} title={label} aria-label={label} className="shrink-0 w-9 h-9 [@media(pointer:coarse)]:w-11 [@media(pointer:coarse)]:h-11 -my-1 -mr-1.5 grid place-items-center rounded-lg text-white/45 hover:text-white hover:bg-white/[0.07] disabled:opacity-40">
    {children}
  </button>
);

/** One download in the list: picture, name, how it stands, one thing to do. progress: 0..1 while it moves. */
export function DownloadRow({ job, meta, state, bad, progress, action, onRemove, children }) {
  return (
    <li className="px-3 sm:px-4 py-3">
      <div className="flex items-center gap-3">
        <div className="relative w-12 h-12 shrink-0 rounded-md overflow-hidden bg-black/60 flex items-center justify-center">
          <Picture job={job} className="w-full h-full object-cover" />
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="text-[13.5px] font-medium text-white truncate">{job.title || job.url}</h3>
          {meta && <p className="text-[12px] text-white/45 truncate">{meta}</p>}
          <p className={`text-[12px] leading-snug ${bad ? 'text-rose-300' : 'text-white/65'}`} role="status">{state}</p>
        </div>
        <div className="max-sm:hidden shrink-0">{action}</div>
        {onRemove && <RowButton label="Remove from the list" onClick={onRemove}><X className="w-4 h-4" /></RowButton>}
      </div>
      {progress != null && (
        <div className="mt-2.5 h-1 rounded-full bg-white/[0.08] overflow-hidden">
          <div className="h-full rounded-full bg-white/80 transition-[width] duration-500" style={{ width: `${Math.max(2, Math.round(progress * 100))}%` }} />
        </div>
      )}
      {action && <div className="sm:hidden mt-2.5 [&>*]:w-full">{action}</div>}
      {children}
    </li>
  );
}

export const List = ({ title, children }) => (
  <section className="mt-8">
    <h2 className="mb-2.5 text-[14px] font-medium text-white">{title}</h2>
    <ul className={`${PANEL} divide-y divide-white/[0.06]`}>{children}</ul>
  </section>
);

/** Without it nothing starts: the videos of others are not ours to copy. */
export const Mine = ({ checked, onChange }) => (
  <label className="flex items-start gap-2.5 text-[13px] leading-snug text-white/70 cursor-pointer">
    <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-px w-4 h-4 accent-[#ff6b35]" />
    This is my video, or I have permission to use it.
  </label>
);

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
      <div role="radiogroup" aria-label="Whole video or a part" className="inline-flex h-9 p-0.5 rounded-lg border text-[13px]" style={{ borderColor: 'rgba(255,255,255,0.1)' }}>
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
            className="px-3.5 rounded-md transition-colors"
            style={!!part === isPart ? { background: 'rgba(255,255,255,0.16)', fontWeight: 500 } : { opacity: 0.6 }}
          >
            {label}
          </button>
        ))}
      </div>

      {part && (
        <div className="mt-3">
          <div className="relative h-5">
            <div className="absolute left-0 right-0 top-1/2 -translate-y-1/2 h-1.5 rounded-full" style={{ background: 'rgba(255,255,255,0.36)' }} />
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
