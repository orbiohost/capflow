'use client';

import { useEffect, useRef, useState } from 'react';
import { AlertCircle, Check, ChevronDown, Download, FileVideo, ImageIcon, Loader2, Lock, Music, Plus, RotateCw, Scissors, SlidersHorizontal, Upload, X, Zap } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/dialogs';
import { pickFiles } from '@/features/platform';
import { STORAGE_ACCEPT_ALL } from '@/features/studio/formats';
import { cn } from '@/lib/cn';
import { clock, length, parseTime } from '../parts';
import { DEFAULTS, FORMATS, PRESETS, QUALITIES, SHAPES, TARGETS, codecName, formatOf } from './formats';
import { copiesPicture, copiesSound, guessBytes, lengthOf, outSize, pictureRate, videoCodec } from './plan';
import { addFiles, again, cancel, cancelAll, change, loadSettings, remove, removeDone, save, saveAll, setTrim, settingsFor, start, useConverter } from './store';

const KINDS = [['video', 'Videos', FileVideo], ['audio', 'Sounds', Music], ['image', 'Pictures', ImageIcon]];
const bytes = (n) => (n < 1e6 ? `${Math.max(1, Math.round(n / 1000))} KB` : n < 1e9 ? `${(n / 1e6).toFixed(n < 1e8 ? 1 : 0)} MB` : `${(n / 1e9).toFixed(2)} GB`);
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

export function Converter() {
  const items = useConverter((s) => s.items);
  const settings = useConverter((s) => s.settings);
  const [tab, setTab] = useState('video');
  const [over, setOver] = useState(false);
  const [zipping, setZipping] = useState(false);
  useEffect(() => { loadSettings(); }, []);

  const kinds = KINDS.filter(([k]) => items.some((i) => i.info?.kind === k));
  const shown = kinds.some(([k]) => k === tab) ? tab : kinds[0]?.[0] || tab;
  const ready = items.filter((i) => i.status === 'ready' || i.status === 'failed');
  const done = items.filter((i) => i.status === 'done');
  const running = items.some((i) => i.status === 'working' || i.status === 'waiting');

  const choose = async () => {
    const files = await pickFiles({ accept: STORAGE_ACCEPT_ALL });
    if (files.length) addFiles(files);
  };
  const downloadAll = async () => {
    setZipping(true);
    try {
      await saveAll();
    } catch (e) {
      toast.error(e.message || 'The files could not be saved.');
    } finally {
      setZipping(false);
    }
  };

  return (
    <div
      className="max-w-4xl"
      onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true); } }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget) && setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); const files = [...e.dataTransfer.files]; if (files.length) addFiles(files); }}
    >
      <div className="mb-6">
        <h1 className="text-[30px] sm:text-[34px] leading-tight font-bold tracking-[-0.025em] text-white">Media converter</h1>
        <p className="text-white/50 text-[15px] mt-1">Turn MOV into MP4, video into GIF or MP3, HEIC photos into JPG, and more. Several files at once.</p>
      </div>

      <button
        type="button"
        onClick={choose}
        className={cn('w-full rounded-[18px] border border-dashed px-4 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/60', items.length ? 'py-5' : 'py-12 sm:py-16', over ? 'border-brand bg-brand/10' : 'border-white/[0.16] bg-white/[0.02] hover:border-white/30 hover:bg-white/[0.04]')}
      >
        {items.length ? (
          <span className="inline-flex items-center gap-2 text-[14px] font-medium text-white/80"><Plus className="w-4 h-4" /> Add more files</span>
        ) : (
          <>
            <Upload className="w-7 h-7 mx-auto text-white/45" />
            <span className="mt-3 block text-[16px] font-semibold text-white">Drop files here, or choose them</span>
            <span className="mt-1 block text-[13px] text-white/45">MP4, MOV, MKV, WebM, MTS, MP3, WAV, M4A, FLAC, HEIC, JPG, PNG and more</span>
          </>
        )}
      </button>
      <p className="mt-2.5 px-1 flex items-start gap-1.5 text-[12px] text-white/40"><Lock className="w-3.5 h-3.5 shrink-0 mt-px" /> Your files stay on this device. Nothing is uploaded, and it uses none of your storage or AI minutes.</p>

      {kinds.length > 0 && (
        <section className="mt-6 rounded-[18px] border border-white/[0.08] bg-white/[0.02] p-4 sm:p-5" aria-label="Settings">
          {kinds.length > 1 && (
            <div role="tablist" aria-label="Settings for" className="mb-4 inline-flex p-1 rounded-[12px] bg-white/[0.04] border border-white/[0.08]">
              {kinds.map(([k, name, Icon]) => (
                <button key={k} type="button" role="tab" aria-selected={shown === k} onClick={() => setTab(k)} className={cn('inline-flex items-center gap-1.5 px-3.5 h-8 rounded-[9px] text-[13px] font-semibold transition-colors', shown === k ? 'bg-white text-black' : 'text-white/60 hover:text-white')}>
                  <Icon className="w-3.5 h-3.5" /> {name}
                </button>
              ))}
            </div>
          )}
          <Settings kind={shown} s={settings[shown]} set={(fields) => change(shown, fields)} />
        </section>
      )}

      {items.length > 0 && (
        <>
          <div className="mt-6 space-y-3">{items.map((item) => <FileCard key={item.id} item={item} settings={settings} />)}</div>
          <div className="sticky bottom-3 z-10 mt-4 p-2.5 flex flex-wrap items-center gap-2 rounded-[16px] border border-white/[0.1] bg-neutral-950/90 backdrop-blur-md">
            {running ? (
              <Button size="lg" onClick={cancelAll}><X /> Stop all</Button>
            ) : (ready.length > 0 || !done.length) && (
              <Button size="lg" variant="primary" disabled={!ready.length} onClick={() => start(ready.map((i) => i.id))}><Zap /> Convert {ready.length ? plural(ready.length, 'file') : ''}</Button>
            )}
            {done.length > 0 && <Button size="lg" disabled={zipping} onClick={downloadAll}>{zipping ? <Loader2 className="animate-spin" /> : <Download />} {done.length > 1 ? `Download all (${done.length})` : 'Download'}</Button>}
            {done.length > 0 && !running && <Button size="lg" variant="ghost" title="Take the finished files off the list" onClick={removeDone}>Clear</Button>}
          </div>
        </>
      )}
    </div>
  );
}

// ---- settings ------------------------------------------------------------------------------------

function Field({ label, hint, children }) {
  return (
    <label className="block min-w-0">
      <span className="block text-[12px] font-medium text-white/55 mb-1.5">{label}</span>
      {children}
      {hint && <span className="block mt-1 text-[11.5px] text-white/35">{hint}</span>}
    </label>
  );
}

/** options: [value, name, disabled?]. Numbers stay numbers. */
function Pick({ label, value, onChange, options, hint }) {
  return (
    <Field label={label} hint={hint}>
      <span className="relative block">
        <select value={String(value)} onChange={(e) => onChange(options.find(([v]) => String(v) === e.target.value)[0])} className="w-full h-10 appearance-none rounded-[10px] bg-black/30 border border-white/[0.1] pl-3 pr-8 text-[13.5px] text-white focus:outline-none focus:border-white/30">
          {options.map(([v, name, off]) => <option key={v} value={String(v)} disabled={off} className="bg-neutral-900">{name}</option>)}
        </select>
        <ChevronDown className="w-4 h-4 text-white/40 absolute right-2.5 top-3 pointer-events-none" />
      </span>
    </Field>
  );
}

function Tick({ label, hint, value, onChange }) {
  return (
    <label className="flex items-start gap-2.5 cursor-pointer text-[13.5px] text-white/80">
      <input type="checkbox" checked={value} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 w-4 h-4 accent-[#ff3377]" />
      <span>{label}{hint && <span className="block text-[11.5px] text-white/35">{hint}</span>}</span>
    </label>
  );
}

const SOUND_RATES = [[0, 'Automatic'], [64, '64 kb/s, speech'], [96, '96 kb/s'], [128, '128 kb/s, normal'], [192, '192 kb/s, good'], [256, '256 kb/s'], [320, '320 kb/s, best']];
const SAMPLE_RATES = [[0, 'As it is'], [44100, '44.1 kHz'], [48000, '48 kHz'], [22050, '22 kHz, speech']];
const CHANNELS = [[0, 'As it is'], [2, 'Stereo'], [1, 'Mono']];
const same = (a, b) => Object.keys(b).every((k) => a[k] === b[k]);

function Settings({ kind, s, set }) {
  const [more, setMore] = useState(false);
  const [can, setCan] = useState(null); // which picture codecs this device makes
  const f = formatOf(s.format);
  useEffect(() => {
    if (more && f.kind === 'video' && !can) import('./convert').then((m) => m.videoEncoders()).then(setCan, () => {});
  }, [more, f.kind, can]);
  // a ready-made choice starts from the normal settings, so nothing from before is left in it
  const preset = ([, , , fields]) => ({ ...DEFAULTS.video, ...fields });
  const targets = FORMATS.filter((x) => TARGETS[kind].includes(x.id));

  return (
    <>
      {kind === 'video' && (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 mb-5" role="group" aria-label="Ready-made settings">
          {PRESETS.map((p) => {
            const on = same(s, preset(p));
            return (
              <button key={p[0]} type="button" aria-pressed={on} onClick={() => set(preset(p))} className={cn('text-left rounded-[12px] border p-3 transition-colors', on ? 'border-brand bg-brand/10' : 'border-white/[0.08] bg-white/[0.02] hover:border-white/25')}>
                <span className="block text-[13.5px] font-semibold text-white">{p[1]}</span>
                <span className="block mt-0.5 text-[11.5px] leading-snug text-white/45">{p[2]}</span>
              </button>
            );
          })}
        </div>
      )}
      <p className="text-[12px] font-medium text-white/55 mb-1.5">Convert to</p>
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Convert to">
        {targets.map((x) => (
          <button key={x.id} type="button" role="radio" aria-checked={s.format === x.id} title={x.about} onClick={() => set({ format: x.id, ...(kind === 'video' ? { codec: 'auto' } : {}) })} className={cn('h-9 px-3.5 rounded-[10px] text-[13px] font-semibold border transition-colors', s.format === x.id ? 'bg-white text-black border-white' : 'text-white/70 border-white/[0.1] hover:text-white hover:border-white/30')}>{x.name}</button>
        ))}
      </div>
      <p className="mt-2 text-[12.5px] text-white/45">{f.about}.</p>

      {kind === 'image' ? (
        <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <Pick label="Largest side" value={s.longSide} onChange={(longSide) => set({ longSide })} options={[[0, 'As it is'], [3840, '3840 pixels'], [2048, '2048 pixels'], [1920, '1920 pixels'], [1080, '1080 pixels'], [512, '512 pixels']]} />
          {f.id !== 'png' && <Pick label="Quality" value={s.imageQuality} onChange={(imageQuality) => set({ imageQuality })} options={[[0.95, 'Best'], [0.9, 'High'], [0.8, 'Normal'], [0.6, 'Small file']]} />}
        </div>
      ) : (
        <>
          <button type="button" aria-expanded={more} onClick={() => setMore(!more)} className="mt-4 inline-flex items-center gap-1.5 text-[13px] font-medium text-white/65 hover:text-white">
            <SlidersHorizontal className="w-3.5 h-3.5" /> More options <ChevronDown className={cn('w-4 h-4 transition-transform', more && 'rotate-180')} />
          </button>
          {more && (
            <div className="mt-4 space-y-5">
              {f.kind === 'video' && <PictureOptions s={s} set={set} f={f} can={can} />}
              {f.kind === 'gif' && (
                <Group title="Picture">
                  <Pick label="Size (short side)" value={s.gifSide} onChange={(gifSide) => set({ gifSide })} options={[[240, '240p, small'], [360, '360p'], [480, '480p'], [720, '720p, very large file']]} />
                  <Pick label="Frames per second" value={s.gifFps} onChange={(gifFps) => set({ gifFps })} options={[[8, '8, small'], [12, '12'], [15, '15'], [20, '20, smooth'], [25, '25']]} />
                  <ShapeOptions s={s} set={set} />
                </Group>
              )}
              {f.kind !== 'gif' && (
                <Group title="Sound">
                  {f.kind === 'video' && <Pick label="Sound" value={s.sound} onChange={(sound) => set({ sound })} options={[[true, 'Keep it'], [false, 'Take it out']]} />}
                  {(f.kind === 'audio' || s.sound) && (
                    <>
                      {!f.lossless && <Pick label="Sound quality" value={s.soundRate} onChange={(soundRate) => set({ soundRate })} options={SOUND_RATES} />}
                      <Pick label="Channels" value={s.channels} onChange={(channels) => set({ channels })} options={CHANNELS} />
                      {f.audio[0] !== 'opus' && <Pick label="Sample rate" value={s.sampleRate} onChange={(sampleRate) => set({ sampleRate })} options={SAMPLE_RATES} />}
                    </>
                  )}
                </Group>
              )}
              {f.kind !== 'gif' && <Tick label="Leave out title, artist and other details" hint="Where and with what a video was filmed is never copied." value={s.strip} onChange={(strip) => set({ strip })} />}
            </div>
          )}
        </>
      )}
    </>
  );
}

const Group = ({ title, children }) => (
  <fieldset>
    <legend className="text-[13px] font-semibold text-white mb-2.5">{title}</legend>
    <div className="grid grid-cols-1 min-[420px]:grid-cols-2 sm:grid-cols-3 gap-3.5">{children}</div>
  </fieldset>
);

function ShapeOptions({ s, set }) {
  return (
    <>
      <Pick label="Shape" value={s.shape} onChange={(shape) => set({ shape })} options={SHAPES} />
      {s.shape !== 'keep' && <Pick label="To get that shape" value={s.fit} onChange={(fit) => set({ fit })} options={[['cover', 'Cut off the sides'], ['contain', 'Add black bars']]} />}
      <Pick label="Turn" value={s.rotate} onChange={(rotate) => set({ rotate })} options={[[0, 'No'], [90, '90° right'], [180, 'Upside down'], [270, '90° left']]} />
      <Pick label="Mirror" value={s.flip} onChange={(flip) => set({ flip })} options={[[false, 'No'], [true, 'Left to right']]} />
    </>
  );
}

function PictureOptions({ s, set, f, can }) {
  return (
    <Group title="Picture">
      <Pick label="Quality" value={s.quality} onChange={(quality) => set({ quality })} options={QUALITIES} hint={s.quality === 'same' ? 'Copied without loss when nothing about it changes' : undefined} />
      {s.quality === 'size' && <Megabytes value={s.targetMb} onChange={(targetMb) => set({ targetMb })} />}
      <Pick label="Size (short side)" value={s.side} onChange={(side) => set({ side })} options={[[0, 'As it is'], [2160, '4K, 2160p'], [1440, '1440p'], [1080, '1080p'], [720, '720p'], [480, '480p'], [360, '360p']]} hint="Never made larger than the original" />
      <Pick label="Frames per second" value={s.fps} onChange={(fps) => set({ fps })} options={[[0, 'As it is'], [24, '24, cinema'], [25, '25'], [30, '30'], [50, '50'], [60, '60, smooth']]} />
      <Pick label="Codec" value={s.codec} onChange={(codec) => set({ codec })} options={[['auto', `Automatic (${codecName(f.video[0])})`], ['keep', 'Same as the original'], ...f.video.map((c) => [c, `${codecName(c)}${can && !can[c] ? ', not on this device' : ''}`, !!can && !can[c]])]} />
      <ShapeOptions s={s} set={set} />
    </Group>
  );
}

function Megabytes({ value, onChange }) {
  const [text, setText] = useState(null);
  const finish = () => {
    const n = Number(text);
    if (text !== null && n > 0) onChange(Math.min(10_000, Math.max(1, Math.round(n * 10) / 10)));
    setText(null);
  };
  return (
    <Field label="At most, in MB">
      <input inputMode="decimal" value={text ?? value} onFocus={() => setText(String(value))} onChange={(e) => setText(e.target.value.replace(',', '.'))} onBlur={finish} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} className="w-full h-10 rounded-[10px] bg-black/30 border border-white/[0.1] px-3 text-[13.5px] text-white focus:outline-none focus:border-white/30" />
    </Field>
  );
}

// ---- a file --------------------------------------------------------------------------------------

function about({ info, file }) {
  if (!info) return bytes(file.size);
  return [
    info.width && `${info.width} × ${info.height}`, info.duration && length(info.duration), info.kind === 'video' && `${Math.round(info.fps * 100) / 100} fps`,
    info.video && codecName(info.video), info.audio && codecName(info.audio), info.hdr && 'HDR', bytes(file.size),
  ].filter(Boolean).join(' · ');
}

/** What will happen to it, in one line: { fast, text }. */
function plan(item, s) {
  const { info, trim } = item;
  const f = formatOf(s.format);
  if (f.kind === 'image') return { text: f.name };
  if (f.kind === 'gif') {
    const { width, height } = outSize(info, { ...s, side: s.gifSide });
    return { text: `GIF, ${width} × ${height}, ${s.gifFps} fps` };
  }
  const size = guessBytes(info, s, trim);
  const about2 = size ? `, about ${bytes(size)}` : '';
  if (f.kind === 'audio') return copiesSound(info, s, trim) ? { fast: true, text: `${f.name}, copied without loss${about2}` } : { text: `${f.name}${about2}` };
  if (copiesPicture(info, s, trim)) return { fast: true, text: `${f.name}, picture copied without loss, takes seconds${about2}` };
  const { width, height } = pictureRate(info, s, trim);
  return { text: `${f.name} ${codecName(videoCodec(info, s))}, ${width} × ${height}${info.hdr ? ', HDR becomes normal colour' : ''}${about2}` };
}

function FileCard({ item, settings }) {
  const { info, status, result } = item;
  const [cutting, setCutting] = useState(false);
  const s = settingsFor(item, settings);
  const p = info && plan(item, s);
  const Icon = info?.kind === 'audio' ? Music : info?.kind === 'image' ? ImageIcon : FileVideo;
  const canCut = info?.duration > 1 && ['ready', 'failed'].includes(status);
  return (
    <article className="rounded-[16px] border border-white/[0.08] bg-white/[0.015] p-3.5 sm:p-4">
      <div className="flex gap-3.5">
        <div className="w-[84px] sm:w-[112px] aspect-video shrink-0 self-start rounded-[10px] overflow-hidden bg-white/[0.05] flex items-center justify-center">
          {info?.thumb ? <img src={info.thumb} alt="" className="w-full h-full object-contain" /> : status === 'reading' ? <Loader2 className="w-4 h-4 text-white/35 animate-spin" /> : <Icon className="w-5 h-5 text-white/30" />}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <h2 className="text-[14.5px] font-semibold text-white leading-snug truncate" title={item.name}>{item.name}</h2>
              <p className="mt-0.5 text-[12px] text-white/45">{about(item)}</p>
            </div>
            <button type="button" onClick={() => remove(item.id)} title="Remove from the list" aria-label={`Remove ${item.name} from the list`} className="p-1.5 -m-1 rounded-lg text-white/35 hover:text-white hover:bg-white/[0.07]"><X className="w-4 h-4" /></button>
          </div>

          {['ready', 'waiting'].includes(status) && p && (
            <p className="mt-2 text-[12.5px] text-white/65 flex items-start gap-1.5">{p.fast && <Zap className="w-3.5 h-3.5 mt-[2px] shrink-0 text-emerald-300" />}<span>{p.text}{item.trim && ` · part ${clock(item.trim.start)}–${clock(item.trim.end)}`}</span></p>
          )}
          {status === 'waiting' && <p className="mt-1.5 text-[12px] text-white/40">Waiting for its turn <button type="button" onClick={() => cancel(item.id)} className="ml-2 underline underline-offset-2 hover:text-white">Take out</button></p>}
          {status === 'working' && <Working item={item} />}
          {(status === 'failed' || status === 'unreadable') && <p className="mt-2 text-[12.5px] text-rose-300 flex items-start gap-1.5"><AlertCircle className="w-3.5 h-3.5 mt-[2px] shrink-0" /> {item.error}</p>}
          {status === 'done' && (
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <p className="text-[12.5px] text-emerald-300 flex items-center gap-1.5 basis-full sm:basis-0 sm:flex-1"><Check className="w-3.5 h-3.5 shrink-0" /><span className="min-w-0 break-words">{result.name} · {bytes(result.size)}<Saved from={item.file.size * (item.trim ? lengthOf(info, item.trim) / info.duration : 1)} to={result.size} /></span></p>
              <Button size="sm" variant="primary" onClick={() => save(item).catch((e) => toast.error(e.message || 'The file could not be saved.'))}><Download /> Download</Button>
              <Button size="sm" variant="ghost" title="Make it again with other settings" onClick={() => again(item.id)}><RotateCw /> Redo</Button>
            </div>
          )}
          {canCut && <button type="button" aria-expanded={cutting} onClick={() => { if (cutting) setTrim(item.id, null); setCutting(!cutting); }} className="mt-2 inline-flex items-center gap-1.5 text-[12.5px] text-white/50 hover:text-white"><Scissors className="w-3.5 h-3.5" /> {cutting || item.trim ? 'Use all of it' : 'Only a part'}</button>}
        </div>
      </div>
      {canCut && (cutting || item.trim) && <Cut item={item} />}
    </article>
  );
}

function Saved({ from, to }) {
  const pct = Math.round((1 - to / from) * 100);
  return pct >= 3 ? `, ${pct}% smaller` : null;
}

function Working({ item }) {
  const pct = Math.round(item.progress * 100);
  return (
    <div className="mt-2.5">
      <div className="flex items-center justify-between gap-3 text-[12.5px]">
        <span className="text-white/75 flex items-center gap-1.5"><Loader2 className="w-3.5 h-3.5 animate-spin text-brand-soft" /> Converting…</span>
        <span className="flex items-center gap-3">
          <span className="tabular-nums text-white/50">{pct}%{item.left > 1 && ` · ${length(item.left)} left`}</span>
          <button type="button" onClick={() => cancel(item.id)} className="text-white/55 hover:text-white">Cancel</button>
        </span>
      </div>
      <div className="mt-1.5 h-1.5 rounded-full bg-white/[0.08] overflow-hidden" role="progressbar" aria-label={`Converting ${item.name}`} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}><div className="h-full bg-brand-gradient rounded-full transition-all duration-300" style={{ width: `${Math.max(pct, 2)}%` }} /></div>
      <p className="mt-1.5 text-[11.5px] text-white/35">You can open other pages here meanwhile. Keep this tab open.</p>
    </div>
  );
}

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
    <div className="mt-3.5 pt-3.5 border-t border-white/[0.07] flex flex-col sm:flex-row gap-3.5">
      {url && <Player ref={player} src={url} controls playsInline preload="metadata" className={cn('w-full sm:w-[300px] rounded-[10px]', Player === 'video' && 'max-h-[220px] bg-black')} />}
      <div className="flex-1 grid grid-cols-2 gap-3 content-start">
        <Moment label="From" value={trim.start} onChange={(v) => put(v, trim.end)} onHere={() => put(now(), trim.end)} />
        <Moment label="To" value={trim.end} onChange={(v) => put(trim.start, v)} onHere={() => put(trim.start, now())} />
        <p className="col-span-2 text-[12px] text-white/40">{clock(lengthOf(item.info, trim))} long. Play the file and press “Here”, or type a time like 1:05.</p>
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
    <Field label={label}>
      <span className="flex gap-1.5">
        <input value={text ?? clock(value)} aria-label={`${label}, time`} onFocus={() => setText(clock(value))} onChange={(e) => setText(e.target.value)} onBlur={finish} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} className="w-full min-w-0 h-9 rounded-[10px] bg-black/30 border border-white/[0.1] px-2.5 text-[13px] tabular-nums text-white focus:outline-none focus:border-white/30" />
        <Button size="sm" className="h-9" onClick={(e) => { e.preventDefault(); onHere(); }}>Here</Button>
      </span>
    </Field>
  );
}
