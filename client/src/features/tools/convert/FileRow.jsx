'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Check, FileVideo, FolderInput, ImageIcon, Loader2, Music, RotateCw, Scissors, X, Zap } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { askForStorage } from '@/features/billing/UpgradeDialog';
import { cn } from '@/lib/cn';
import { clock, length, parseTime } from '../parts';
import { codecName, formatOf } from './formats';
import { copiesPicture, copiesSound, guessBytes, lengthOf, outSize, pictureRate, videoCodec } from './plan';
import { again, cancel, cancelSend, remove, send, setTrim, settingsFor } from './store';
import { placeName } from './SaveTo';

export const bytes = (n) => (n < 1e6 ? `${Math.max(1, Math.round(n / 1000))}\u00a0KB` : n < 1e9 ? `${(n / 1e6).toFixed(n < 1e8 ? 1 : 0)}\u00a0MB` : `${(n / 1e9).toFixed(2)}\u00a0GB`);

function about({ info, file }) {
  if (!info) return bytes(file.size);
  return [
    info.video ? codecName(info.video) : info.audio ? codecName(info.audio) : null, info.width && `${info.width}\u00a0×\u00a0${info.height}`, info.kind === 'video' && `${Math.round(info.fps * 100) / 100}\u00a0fps`,
    info.hdr && 'HDR', info.duration && length(info.duration), bytes(file.size),
  ].filter(Boolean).join(' · ');
}

/** What will come out: { name, detail, size, fast }. */
function plan(item, s) {
  const { info, trim } = item;
  const f = formatOf(s.format);
  if (f.kind === 'image') return { name: f.name };
  if (f.kind === 'gif') {
    const { width, height } = outSize(info, { ...s, side: s.gifSide });
    return { name: 'GIF', detail: `${width}\u00a0×\u00a0${height} · ${s.gifFps} fps` };
  }
  const size = guessBytes(info, s, trim);
  if (f.kind === 'audio') return { name: f.name, detail: copiesSound(info, s, trim) ? 'No quality loss' : null, fast: copiesSound(info, s, trim), size };
  if (copiesPicture(info, s, trim)) return { name: f.name, detail: 'Fast copy, no quality loss', fast: true, size };
  const { width, height } = pictureRate(info, s, trim);
  return { name: f.name, detail: `${codecName(videoCodec(info, s))} · ${width}\u00a0×\u00a0${height}${info.hdr ? ' · HDR to standard colour' : ''}`, size };
}

const small = 'text-[12px] leading-snug';
const quiet = 'inline-flex items-center gap-1.5 text-[12px] text-white/50 hover:text-white transition-colors focus-visible:outline-none focus-visible:text-white focus-visible:underline';

export function FileRow({ item, settings, saveTo, buttons, onSave, onAsk }) {
  const { info, status, result, saved } = item;
  const [cutting, setCutting] = useState(false);
  const s = settingsFor(item, settings);
  const p = info && plan(item, s);
  const Icon = info?.kind === 'audio' ? Music : info?.kind === 'image' ? ImageIcon : FileVideo;
  const open = ['ready', 'failed'].includes(status);
  const canCut = info?.duration > 1 && open;
  const pct = Math.round((status === 'saving' ? item.saveProgress : item.progress) * 100);
  const was = info && item.file.size * (item.trim && info.duration ? lengthOf(info, item.trim) / info.duration : 1);
  const size = result?.size || item.savedSize;
  const less = size && was ? Math.round((1 - size / was) * 100) : 0;

  return (
    <li className="relative">
      <div className={cn('p-3 sm:px-4 grid grid-cols-[64px_minmax(0,1fr)_auto] gap-x-3.5 gap-y-2.5 items-center', buttons ? 'md:grid-cols-[72px_minmax(0,1.3fr)_minmax(0,1fr)_152px]' : 'md:grid-cols-[72px_minmax(0,1.3fr)_minmax(0,1fr)_64px]')}>
        <div className="w-full aspect-video rounded-md overflow-hidden bg-white/[0.05] flex items-center justify-center self-start md:self-center">
          {info?.thumb ? <img src={info.thumb} alt="" className="w-full h-full object-contain" /> : status === 'reading' ? <Loader2 className="w-4 h-4 text-white/35 animate-spin" /> : <Icon className="w-4 h-4 text-white/35" />}
        </div>

        <div className={cn('min-w-0', status === 'done' && 'max-md:col-span-2')}>
          <h2 className="text-[13.5px] font-medium text-white truncate" title={item.name}>{item.name}</h2>
          <p className={cn(small, 'mt-0.5 text-white/45')}>{about(item)}</p>
          {canCut && (
            <button type="button" aria-expanded={cutting || !!item.trim} onClick={() => { if (cutting || item.trim) setTrim(item.id, null); setCutting(!(cutting || item.trim)); }} className={cn(quiet, 'mt-1')}>
              <Scissors className="w-3 h-3" /> {cutting || item.trim ? 'Use the whole file' : 'Trim'}
            </button>
          )}
        </div>

        <div className="min-w-0 max-md:col-start-2 max-md:col-span-2 max-md:row-start-2">
          {status === 'reading' && <p className={cn(small, 'text-white/45')}>Reading…</p>}
          {(status === 'unreadable' || status === 'failed') && <p className={cn(small, 'text-rose-300')}>{item.error}</p>}
          {['ready', 'waiting'].includes(status) && p && (
            <>
              <p className="text-[13px] text-white/85 flex items-center gap-1.5">{p.name}{p.fast && <Zap className="w-3 h-3 text-white/60" aria-hidden="true" />}{p.size ? <span className="text-white/45 whitespace-nowrap">about {bytes(p.size)}</span> : null}</p>
              <p className={cn(small, 'text-white/45')}>{status === 'waiting' ? 'Waiting' : p.detail}{item.trim && ` · ${clock(item.trim.start)} to ${clock(item.trim.end)}`}</p>
            </>
          )}
          {(status === 'working' || status === 'saving') && (
            <div aria-live="off">
              <p className="flex justify-between gap-3 text-[12.5px] text-white/85"><span className="truncate">{status === 'working' ? `Converting to ${p.name}` : item.saveProgress ? `Uploading to ${placeName(item.savingTo)}` : 'Waiting to upload'}</span><span className="tabular-nums text-white/55">{pct}%</span></p>
              <div className="mt-1.5 h-1 rounded-full bg-white/[0.1] overflow-hidden" role="progressbar" aria-label={`${status === 'working' ? 'Converting' : 'Uploading'} ${item.name}`} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}><div className="h-full bg-white/80 rounded-full transition-[width] duration-300" style={{ width: `${pct}%` }} /></div>
              {item.left > 1 && status === 'working' && <p className="mt-1 text-[11.5px] text-white/45 tabular-nums">{length(item.left)} left</p>}
            </div>
          )}
          {status === 'done' && (
            <>
              <p className="text-[13px] text-white/85 flex items-center gap-1.5"><Check className="w-3.5 h-3.5 shrink-0 text-emerald-400" /><span className="truncate">{formatOf(s.format).name} <span className="text-white/45">{bytes(size)}{less >= 3 && `, ${less}% smaller`}</span></span></p>
              {item.saveError
                ? <p className={cn(small, 'text-rose-300')}>{item.saveError.text}</p>
                : saved && <p className={cn(small, 'text-white/45 truncate')}>{saved.place === 'device' && saved.unsure ? 'Downloaded' : 'Saved to '}{saved.place === 'device' ? !saved.unsure && saved.name : <Link href={saved.href} className="text-white/75 underline underline-offset-2 decoration-white/25 hover:text-white">{saved.name}</Link>}</p>}
            </>
          )}
        </div>

        <div className={cn('flex items-center md:justify-end gap-1', status === 'done' ? 'max-md:col-start-2 max-md:col-span-2 max-md:row-start-3' : 'max-md:col-start-3 max-md:row-start-1 max-md:self-start')}>
          {status === 'done' && result && (item.saveError?.full
            ? <Button size="sm" onClick={async () => { if (await askForStorage({ details: item.saveError.details })) send([item.id], item.saveError.place); }}>Get storage</Button>
            : <Button size="sm" onClick={() => onSave(item.saveError?.place || saveTo)}>{item.saveError ? 'Try again' : saved ? 'Save again' : 'Save'}</Button>)}
          {status === 'done' && result && <IconButton label="Save to another place" onClick={onAsk}><FolderInput /></IconButton>}
          {status === 'done' && <IconButton label="Convert again with other settings" onClick={() => again(item.id)}><RotateCw /></IconButton>}
          {['working', 'waiting', 'saving'].includes(status)
            ? <Button size="sm" variant="ghost" onClick={() => (status === 'saving' ? cancelSend(item.id) : cancel(item.id))}>Cancel</Button>
            : <IconButton label={`Remove ${item.name} from the list`} onClick={() => remove(item.id)}><X /></IconButton>}
        </div>
      </div>
      {canCut && (cutting || item.trim) && <Cut item={item} />}
    </li>
  );
}

const IconButton = ({ label, ...props }) => <button type="button" title={label} aria-label={label} className="w-8 h-8 shrink-0 rounded-md inline-flex items-center justify-center text-white/45 hover:text-white hover:bg-white/[0.07] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/60 [&_svg]:w-4 [&_svg]:h-4" {...props} />;

/** From and to, with the file playing so the right moment is easy to find. */
function Cut({ item }) {
  const { duration, kind, videoOpens } = item.info;
  const player = useRef(null);
  const [url, setUrl] = useState(null);
  const trim = item.trim || { start: 0, end: duration };
  useEffect(() => {
    const u = URL.createObjectURL(item.file);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [item.file]);
  const put = (start0, end0) => {
    const start = Math.max(0, Math.min(start0, duration - 0.2)), end = Math.min(duration, Math.max(end0, start + 0.2));
    setTrim(item.id, start < 0.01 && end > duration - 0.01 ? null : { start, end });
  };
  const Player = kind === 'video' && videoOpens ? 'video' : 'audio';
  const now = () => player.current?.currentTime || 0;
  return (
    <div className="px-3 sm:px-4 pb-4 flex flex-col sm:flex-row gap-4">
      {url && <Player ref={player} src={url} controls playsInline preload="metadata" className={cn('w-full sm:w-[280px] rounded-md', Player === 'video' && 'max-h-[220px] bg-black')} />}
      <div className="flex-1 grid grid-cols-2 gap-3 content-start">
        <Moment label="From" value={trim.start} onChange={(v) => put(v, trim.end)} onHere={() => put(now(), trim.end)} />
        <Moment label="To" value={trim.end} onChange={(v) => put(trim.start, v)} onHere={() => put(trim.start, now())} />
        <p className="col-span-2 text-[12px] text-white/40">{clock(lengthOf(item.info, trim))} long. Play the file and press Set, or type a time like 1:05.</p>
      </div>
    </div>
  );
}

function Moment({ label, value, onChange, onHere }) {
  const [text, setText] = useState(null);
  const finish = () => {
    const v = text === null ? null : parseTime(text);
    if (v !== null) onChange(v);
    setText(null);
  };
  return (
    <label className="block min-w-0">
      <span className="block mb-1 text-[12px] text-white/55">{label}</span>
      <span className="flex gap-1.5">
        <input value={text ?? clock(value)} aria-label={`${label}, time`} onFocus={() => setText(clock(value))} onChange={(e) => setText(e.target.value)} onBlur={finish} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} className="w-full min-w-0 h-8 rounded-md bg-white/[0.05] border border-white/[0.09] px-2.5 text-[13px] tabular-nums text-white focus:outline-none focus:border-brand/70" />
        <Button size="sm" onClick={(e) => { e.preventDefault(); onHere(); }}>Set</Button>
      </span>
    </label>
  );
}
