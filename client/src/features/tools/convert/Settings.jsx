'use client';

import { useEffect, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { cn } from '@/lib/cn';
import { DEFAULTS, FORMATS, PRESETS, QUALITIES, SHAPES, TARGETS, codecName, formatOf } from './formats';

// The converter's settings column: a name on the left, its value on the right, as in an editor's inspector

const control = 'h-8 w-full rounded-md bg-white/[0.05] border border-white/[0.09] text-[13px] text-white hover:border-white/20 focus:outline-none focus-visible:border-brand/70';

export function Section({ title, children }) {
  return (
    <section className="px-4 py-3.5 border-b border-white/[0.07]">
      {title && <h3 className="mb-2.5 text-[12px] font-semibold text-white/85">{title}</h3>}
      <div className="space-y-2">{children}</div>
    </section>
  );
}

function Row({ label, hint, children }) {
  return (
    <div>
      <label className="grid grid-cols-[104px_minmax(0,1fr)] items-center gap-3">
        <span className="text-[12.5px] text-white/60">{label}</span>
        {children}
      </label>
      {hint && <p className="mt-1 pl-[116px] text-[11.5px] leading-snug text-white/40">{hint}</p>}
    </div>
  );
}

/** options: [value, name, disabled?]. Numbers stay numbers. */
function Pick({ label, value, onChange, options, hint }) {
  return (
    <Row label={label} hint={hint}>
      <select value={String(value)} onChange={(e) => onChange(options.find(([v]) => String(v) === e.target.value)[0])} className={cn(control, 'px-2 cursor-pointer')}>
        {options.map(([v, name, off]) => <option key={v} value={String(v)} disabled={off} className="bg-neutral-900">{name}</option>)}
      </select>
    </Row>
  );
}

export function Tick({ label, hint, value, onChange }) {
  return (
    <label className="flex items-start gap-2.5 cursor-pointer text-[12.5px] leading-snug text-white/75">
      <input type="checkbox" checked={value} onChange={(e) => onChange(e.target.checked)} className="mt-px w-4 h-4 shrink-0 accent-[rgb(var(--brand))]" />
      <span>{label}{hint && <span className="block mt-0.5 text-[11.5px] text-white/40">{hint}</span>}</span>
    </label>
  );
}

function Formats({ name, ids, value, onChange }) {
  return (
    <div className="flex rounded-md border border-white/[0.09] bg-white/[0.03] p-0.5" role="radiogroup" aria-label={name}>
      {ids.map((id) => {
        const f = formatOf(id);
        return (
          <button key={id} type="button" role="radio" aria-checked={value === id} title={f.about} onClick={() => onChange(id)} className={cn('flex-1 h-7 rounded-[5px] text-[12.5px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/60', value === id ? 'bg-white/[0.16] text-white' : 'text-white/55 hover:text-white')}>{f.name}</button>
        );
      })}
    </div>
  );
}

const SOUND_RATES = [[0, 'Automatic'], [64, '64 kb/s, speech'], [96, '96 kb/s'], [128, '128 kb/s, normal'], [192, '192 kb/s, good'], [256, '256 kb/s'], [320, '320 kb/s, best']];
const SAMPLE_RATES = [[0, 'Same as original'], [44100, '44.1 kHz'], [48000, '48 kHz'], [22050, '22 kHz, speech']];
const CHANNELS = [[0, 'Same as original'], [2, 'Stereo'], [1, 'Mono']];
const same = (a, b) => Object.keys(b).every((k) => a[k] === b[k]);
// a ready-made choice starts from the normal settings, so nothing from before is left in it
const presetOf = ([, , , fields]) => ({ ...DEFAULTS.video, ...fields });

export function Settings({ kind, s, set }) {
  const [more, setMore] = useState(false);
  const [can, setCan] = useState(null); // which picture codecs this device makes
  const f = formatOf(s.format);
  useEffect(() => {
    if (more && f.kind === 'video' && !can) import('./convert').then((m) => m.videoEncoders()).then(setCan, () => {});
  }, [more, f.kind, can]);
  const targets = FORMATS.filter((x) => TARGETS[kind].includes(x.id));
  const pick = (format) => set({ format, ...(kind === 'video' ? { codec: 'auto' } : {}) });
  const preset = kind === 'video' ? PRESETS.find((p) => same(s, presetOf(p))) : null;

  return (
    <>
      <Section title="Format">
        {[['Video', targets.filter((x) => x.kind === 'video' || x.kind === 'gif')], ['Sound', targets.filter((x) => x.kind === 'audio')], ['Picture', targets.filter((x) => x.kind === 'image')]]
          .filter(([, list]) => list.length)
          .map(([name, list]) => <Formats key={name} name={name} ids={list.map((x) => x.id)} value={s.format} onChange={pick} />)}
        <p className="text-[12px] text-white/45">{f.about}</p>
        {kind === 'video' && (
          <div className="pt-1">
            <Pick label="Preset" value={preset?.[0] || ''} onChange={(id) => id && set(presetOf(PRESETS.find((p) => p[0] === id)))} options={[...(preset ? [] : [['', 'Custom']]), ...PRESETS.map((p) => [p[0], p[1]])]} hint={preset?.[2]} />
          </div>
        )}
      </Section>

      {f.kind === 'image' && (
        <Section title="Picture">
          <Pick label="Longest side" value={s.longSide} onChange={(longSide) => set({ longSide })} options={[[0, 'Same as original'], [3840, '3840 px'], [2048, '2048 px'], [1920, '1920 px'], [1080, '1080 px'], [512, '512 px']]} />
          {f.id !== 'png' && <Pick label="Quality" value={s.imageQuality} onChange={(imageQuality) => set({ imageQuality })} options={[[0.95, 'Best'], [0.9, 'High'], [0.8, 'Normal'], [0.6, 'Small file']]} />}
        </Section>
      )}
      {f.kind === 'video' && (
        <Section title="Picture">
          <Pick label="Quality" value={s.quality} onChange={(quality) => set({ quality })} options={QUALITIES} />
          {s.quality === 'size' && <Megabytes value={s.targetMb} onChange={(targetMb) => set({ targetMb })} />}
          <Pick label="Resolution" value={s.side} onChange={(side) => set({ side })} options={[[0, 'Same as original'], [2160, '4K (2160p)'], [1440, '1440p'], [1080, '1080p'], [720, '720p'], [480, '480p'], [360, '360p']]} hint={s.side ? 'Smaller files are not enlarged' : undefined} />
          <Shape s={s} set={set} />
        </Section>
      )}
      {f.kind === 'gif' && (
        <Section title="Picture">
          <Pick label="Resolution" value={s.gifSide} onChange={(gifSide) => set({ gifSide })} options={[[240, '240p, small'], [360, '360p'], [480, '480p'], [720, '720p, very large file']]} />
          <Pick label="Frame rate" value={s.gifFps} onChange={(gifFps) => set({ gifFps })} options={[[8, '8 fps, small'], [12, '12 fps'], [15, '15 fps'], [20, '20 fps, smooth'], [25, '25 fps']]} />
          <Shape s={s} set={set} />
        </Section>
      )}
      {f.kind === 'audio' && !f.lossless && (
        <Section title="Sound">
          <Pick label="Quality" value={s.soundRate} onChange={(soundRate) => set({ soundRate })} options={SOUND_RATES} />
        </Section>
      )}

      {f.kind !== 'image' && (
        <section className="border-b border-white/[0.07]">
          <button type="button" aria-expanded={more} onClick={() => setMore(!more)} className="w-full h-11 px-4 flex items-center gap-1.5 text-[12px] font-semibold text-white/85 hover:bg-white/[0.03] focus-visible:outline-none focus-visible:bg-white/[0.05]">
            <ChevronRight className={cn('w-3.5 h-3.5 text-white/45 transition-transform', more && 'rotate-90')} /> Advanced
          </button>
          {more && (
            <div className="px-4 pb-4 space-y-2">
              {f.kind === 'video' && (
                <>
                  <Pick label="Codec" value={s.codec} onChange={(codec) => set({ codec })} options={[['auto', `Automatic (${codecName(f.video[0])})`], ['keep', 'Same as original'], ...f.video.map((c) => [c, `${codecName(c)}${can && !can[c] ? ', not on this device' : ''}`, !!can && !can[c]])]} />
                  <Pick label="Frame rate" value={s.fps} onChange={(fps) => set({ fps })} options={[[0, 'Same as original'], [24, '24 fps, cinema'], [25, '25 fps'], [30, '30 fps'], [50, '50 fps'], [60, '60 fps, smooth']]} />
                </>
              )}
              {f.kind !== 'audio' && (
                <>
                  <Pick label="Rotate" value={s.rotate} onChange={(rotate) => set({ rotate })} options={[[0, 'None'], [90, '90° right'], [180, '180°'], [270, '90° left']]} />
                  <Pick label="Mirror" value={s.flip} onChange={(flip) => set({ flip })} options={[[false, 'None'], [true, 'Left to right']]} />
                </>
              )}
              {f.kind === 'video' && <Pick label="Sound" value={s.sound} onChange={(sound) => set({ sound })} options={[[true, 'Keep'], [false, 'Remove']]} />}
              {(f.kind === 'audio' || (f.kind === 'video' && s.sound)) && (
                <>
                  {f.kind === 'video' && <Pick label="Sound quality" value={s.soundRate} onChange={(soundRate) => set({ soundRate })} options={SOUND_RATES} />}
                  <Pick label="Channels" value={s.channels} onChange={(channels) => set({ channels })} options={CHANNELS} />
                  {f.audio[0] !== 'opus' && <Pick label="Sample rate" value={s.sampleRate} onChange={(sampleRate) => set({ sampleRate })} options={SAMPLE_RATES} />}
                </>
              )}
              {f.kind !== 'gif' && <div className="pt-1.5"><Tick label="Remove title, artist and other details" hint="Location and camera details are always removed." value={s.strip} onChange={(strip) => set({ strip })} /></div>}
            </div>
          )}
        </section>
      )}
    </>
  );
}

function Shape({ s, set }) {
  return (
    <>
      <Pick label="Aspect ratio" value={s.shape} onChange={(shape) => set({ shape })} options={SHAPES} />
      {s.shape !== 'keep' && <Pick label="Fit" value={s.fit} onChange={(fit) => set({ fit })} options={[['cover', 'Crop the sides'], ['contain', 'Add black bars']]} />}
    </>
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
    <Row label="At most (MB)">
      <input inputMode="decimal" value={text ?? value} onFocus={() => setText(String(value))} onChange={(e) => setText(e.target.value.replace(',', '.'))} onBlur={finish} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} className={cn(control, 'px-2.5 tabular-nums')} />
    </Row>
  );
}
