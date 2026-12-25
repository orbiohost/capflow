'use client';
/*
 * Sound: everything that puts a sound in the project. Voice (text to voice, or the microphone),
 * Music (made here, or your own file), Effects, and in the Advanced workspace Code.
 * What is filled in lives in audio/soundStore.js. A clip that was made here can be changed: "Change and
 * make again" in its properties opens this panel with everything filled in, and the clip gets the new sound.
 */
import { useEffect, useRef, useState } from 'react';
import { AudioLines, Check, ChevronDown, ChevronRight, Code, Loader2, Mic, Music2, Pencil, Play, Plus, RefreshCw, Square, Star, Upload, Volume2, X, Zap } from 'lucide-react';
import { KIT_HELP, MAX_CODE_SOUND, MAX_SOUND_CODE } from '@framity/shared/studio/soundKit';
import {
  MAX_VOICE_HINT, MAX_VOICE_SEED, VOICES, VOICE_EMOTIONS, VOICE_PITCH, VOICE_SPEED, VOICE_STRENGTH, VOICE_STYLES, spokenWords, voiceMinutes, voiceTags,
} from '@framity/shared/studio/voices';
import { useOpenStudio as useStudio } from '../../store';
import { projectDuration } from '../../model';
import { addMedia, addSounds, importFiles, remakeSound, runTask } from '../../actions';
import { MUSIC, MUSIC_ABOUT, POPULAR_SOUNDS, PRODUCT_SOUNDS, SOUND_CATEGORIES, SOUND_EFFECTS } from '../../engine/catalog';
import { timelineSegments } from '../../captions';
import { findClip } from '../../scope';
import { useT } from '../../i18n';
import { makeSound, roleOf } from '../../audio/makeSound';
import { stopPreview, togglePreview, usePreviewKey } from '../../audio/previewSound';
import { setSound, useSound } from '../../audio/soundStore';
import { sayLines, voiceInfo } from '../../audio/voice';
import { SegmentedControl } from '../../ui-kit';
import { Btn, Section, Select, Slider, Toggle, pickFiles } from '../ui';
import { LibrarySearch } from '../panels/LibraryHeader';
import { VoiceoverRecorder } from './Recorder';
import '../effects/effectsLibrary.css';
import './sound.css';

const S = () => useStudio.getState();
const plainLength = (s) => (s < 60 ? `${Math.round(s)} s` : `${Math.floor(s / 60)} min ${Math.round(s % 60)} s`);

// what was made last, so hearing a sound and then adding it makes it once
const recent = new Map();
async function made(recipe) {
  const key = JSON.stringify(recipe);
  if (!recent.has(key)) {
    recent.set(key, makeSound(recipe));
    if (recent.size > 24) recent.delete(recent.keys().next().value);
  }
  try {
    return await recent.get(key);
  } catch (e) {
    recent.delete(key);
    throw e;
  }
}

/** Add a sound at the playhead, or give it to the clip that is being changed. */
async function deliver(sound) {
  const { editing } = useSound.getState();
  if (editing && editing.projectId === S().doc.id) {
    const ok = await remakeSound(editing.clipId, sound);
    useSound.setState({ editing: null });
    if (ok) return S().notify('The clip has its new sound');
  }
  await addSounds([sound]);
}

export function SoundPanel() {
  const t = useT();
  const advanced = useStudio((s) => s.prefs.editorMode === 'advanced');
  const saved = useSound((s) => s.tab);
  const codeOpen = advanced || saved === 'code'; // a clip made with code can be changed in Basic too
  const tabs = [
    { value: 'voice', label: t('Voice'), icon: Mic }, { value: 'music', label: t('Music'), icon: Music2 },
    { value: 'effects', label: t('Effects'), icon: Zap }, ...(codeOpen ? [{ value: 'code', label: t('Code'), icon: Code, title: t('Sound from code') }] : []),
  ];
  const tab = tabs.some((x) => x.value === saved) ? saved : 'voice';
  useEffect(() => stopPreview, []);
  const pick = (id) => {
    stopPreview();
    useSound.setState({ tab: id });
  };
  const Page = { voice: VoicePage, music: MusicPage, effects: EffectsPage, code: CodePage }[tab];
  return (
    <div className="sp" data-tour="sound">
      <div className="sp-tabs"><SegmentedControl size="sm" ariaLabel={t('Sound')} value={tab} onChange={pick} options={tabs} /></div>
      <Editing />
      <Page />
    </div>
  );
}

/** Which clip gets the new sound. */
function Editing() {
  const t = useT();
  const editing = useSound((s) => s.editing);
  const there = useStudio((s) => !!editing && s.doc?.id === editing.projectId && !!findClip(s.doc, editing.clipId));
  useEffect(() => {
    if (editing && !there) useSound.setState({ editing: null });
  }, [editing, there]);
  if (!editing || !there) return null;
  return (
    <div className="sp-editing">
      <Pencil className="w-3.5 h-3.5 shrink-0" />
      <span className="flex-1 min-w-0 truncate">{t('Changing')} “{editing.name}”</span>
      <Btn size="sm" variant="ghost" onClick={() => useSound.setState({ editing: null })}>{t('Cancel')}</Btn>
    </div>
  );
}

function AddLabel({ busy }) {
  const t = useT();
  const editing = useSound((s) => !!s.editing);
  return (
    <>
      {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : editing ? <RefreshCw className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
      {editing ? t('Replace sound') : t('Add to timeline')}
    </>
  );
}

function PlayButton({ playing, loading, onClick, label, className = '' }) {
  const t = useT();
  return (
    <button type="button" className={`sp-play ${className}`} aria-label={playing ? t('Stop') : label || t('Listen')} title={playing ? t('Stop') : label || t('Listen')} aria-pressed={playing} onClick={(e) => { e.stopPropagation(); onClick(); }}>
      {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : playing ? <Square className="w-3 h-3" fill="currentColor" /> : <Play className="w-3.5 h-3.5 ml-0.5" fill="currentColor" />}
    </button>
  );
}

function Chips({ options, value, onChange, label }) {
  return (
    <div className="sp-chips" role="radiogroup" aria-label={label}>
      {options.map(([id, name]) => <button key={id} type="button" role="radio" aria-checked={value === id} className="sp-chip" onClick={() => onChange(id)}>{name}</button>)}
    </div>
  );
}

/** Run something slow with its own busy mark; what goes wrong is told in words. */
function useBusy() {
  const [busy, setBusy] = useState(null);
  const run = async (what, fn) => {
    if (busy) return;
    setBusy(what);
    try {
      await fn();
    } catch (e) {
      if (e.name !== 'AbortError') S().notify(e.message || String(e), 'error');
    } finally {
      setBusy(null);
    }
  };
  return [busy, run];
}

// ---- voice ---------------------------------------------------------------------------------

const within = (n, { min, max }) => Math.round(Math.max(min, Math.min(max, n)) * 100) / 100;
const SHOW = [['all', 'All'], ['w', 'Women'], ['m', 'Men'], ['indian', 'Indian']];
const samples = new Map(); // voice -> AudioBuffer of its ready-made sample

async function sample(id) {
  if (!samples.has(id)) {
    const res = await fetch(`/voices/${id}.mp3`);
    if (!res.ok) throw new Error('The sample could not be loaded');
    samples.set(id, await new OfflineAudioContext(1, 1, 48000).decodeAudioData(await res.arrayBuffer()));
  }
  return samples.get(id);
}

/** The words of the selected text layers. */
const selectedText = (s) => s.selection.map((id) => findClip(s.doc, id)).filter((c) => c?.kind === 'text').map((c) => String(c.text?.content || '').trim()).filter(Boolean).join('\n');

function VoicePage() {
  const t = useT();
  const v = useSound((s) => s.voice);
  const set = (change) => setSound('voice', change);
  return (
    <div className="st-scroll sp-page">
      <div className="px-3 pt-3"><Chips label={t('Voice')} value={v.how} onChange={(how) => set({ how })} options={[['write', t('Write')], ['record', t('Record')]]} /></div>
      {v.how === 'record' ? <Section title={t('Voiceover')}><VoiceoverRecorder /></Section> : <WriteVoice v={v} set={set} />}
    </div>
  );
}

function WriteVoice({ v, set }) {
  const t = useT();
  const [info, setInfo] = useState(null); // { available, minutes } from the server, or { error }
  const [busy, run] = useBusy();
  const [step, setStep] = useState('');
  const [late, setLate] = useState([]); // captions whose voice is longer than the time they have
  const stop = useRef(null);
  const list = useRef(null);
  const playing = usePreviewKey();
  const words = useStudio(selectedText);
  const hasCaptions = useStudio((s) => !!s.doc && timelineSegments(s.doc).length > 0);
  const load = () => voiceInfo().then(setInfo, (e) => setInfo({ error: e.message }));
  useEffect(() => {
    load();
    return () => stop.current?.abort();
  }, []);
  useEffect(() => { // the chosen voice in sight, also when a clip fills the panel in
    const box = list.current, row = box?.querySelector('[data-on]');
    if (!row) return;
    const from = box.getBoundingClientRect(), at = row.getBoundingClientRect();
    if (at.top < from.top) box.scrollTop -= from.top - at.top;
    else if (at.bottom > from.bottom) box.scrollTop += at.bottom - from.bottom;
  }, [v.id, v.show]);

  const lines = v.lines ? v.lines.map((l) => l.text) : v.text.trim() ? [v.text.trim()] : [];
  const minutes = lines.reduce((sum, l) => sum + voiceMinutes(l), 0);
  const count = lines.reduce((sum, l) => sum + [...l].length, 0);
  const said = lines.reduce((sum, l) => sum + [...spokenWords(l)].length, 0); // [happy] is not read out
  const instructions = v.hint.trim();
  const directed = !!(v.emotion || v.style || instructions || lines.some((l) => voiceTags(l).length));
  // only what differs from the voice's own way, as the server keeps it
  const how = {
    voice: v.id, instructions, ...(v.emotion && { emotion: v.emotion }), ...(v.style && { style: v.style }),
    ...(directed && v.strength !== VOICE_STRENGTH.rest && { strength: v.strength }),
    ...(v.speed !== VOICE_SPEED.rest && { speed: v.speed }), ...(v.pitch !== VOICE_PITCH.rest && { pitch: v.pitch }), ...(v.seed !== null && { seed: v.seed }),
  };
  const key = `voice:${JSON.stringify([lines, how])}`;
  const kept = useRef(null); // { key, buffers }: heard already, so adding uses the same sound
  const off = info && !info.available;

  const make = async () => {
    if (kept.current?.key === key) return kept.current.buffers;
    stop.current = new AbortController();
    setStep(t('Making the voice'));
    try {
      const r = await sayLines(lines, { ...how, title: S().doc.name, signal: stop.current.signal, onProgress: (_p, words) => setStep(words ? t(words) : t('Making the voice')) });
      kept.current = { key, buffers: r.buffers };
      load();
      return r.buffers;
    } finally {
      setStep('');
    }
  };
  const listen = () => (playing === key ? stopPreview() : run('listen', async () => togglePreview(key, (await make())[0])));
  const add = () => run('add', async () => {
    stopPreview();
    const buffers = await make();
    const one = (buffer, text, start) => ({ buffer, start, role: 'voice', name: `Voice: ${spokenWords(text).replace(/\s+/g, ' ').slice(0, 40)}`, made: { tool: 'voice', text, ...how } });
    if (!v.lines) return deliver(one(buffers[0], lines[0]));
    await addSounds(v.lines.map((l, i) => one(buffers[i], l.text, l.start)));
    // never sped up in secret: the lines that need more room are listed
    setLate(v.lines.flatMap((l, i) => {
      const room = (v.lines[i + 1]?.start ?? Infinity) - l.start;
      return buffers[i].duration > room + 0.05 ? [{ ...l, over: buffers[i].duration - room }] : [];
    }));
    S().notify(`${lines.length} ${t('caption lines are spoken now')}`);
  });
  const useCaptions = () => {
    const list = timelineSegments(S().doc).filter((s) => /[\p{L}\p{N}]/u.test(s.text || '')).map((s) => ({ text: s.text.trim(), start: s.start }));
    setLate([]);
    if (list.length) set({ lines: list });
    else S().notify(t('The captions have no words yet'));
  };
  const shown = VOICES.filter(([, , , sex, tags]) => v.show === 'all' || v.show === sex || tags.includes(v.show));
  const tooFew = info?.minutes != null && minutes > info.minutes + 1e-9 && kept.current?.key !== key;

  return (
    <>
      <Section>
        {v.lines ? (
          <div className="sp-lines">
            <div className="flex items-center gap-2">
              <span className="flex-1 font-medium">{v.lines.length} {t('caption lines, each at its own time')}</span>
              <Btn size="sm" variant="ghost" icon title={t('Write instead')} onClick={() => set({ lines: null })}><X className="w-3.5 h-3.5" /></Btn>
            </div>
            <p className="line-clamp-3" style={{ color: 'var(--s-dim)' }}>{lines.join(' ')}</p>
          </div>
        ) : (
          <textarea className="st-textarea sp-text" rows={5} maxLength={5000} value={v.text} onChange={(e) => set({ text: e.target.value })} placeholder={t('Type or paste what to say, in any language…')} aria-label={t('What to say')} />
        )}
        <p className="sp-count" data-bad={tooFew || undefined}>
          {count > 0 && <>{count.toLocaleString()} {t('characters')} · {t('about')} {plainLength(said / 15 / v.speed)} · {minutes.toFixed(2)} {t('AI minutes')}</>}
          {count > 0 && info?.minutes != null && ' · '}
          {info?.minutes != null && <>{info.minutes.toFixed(1)} {t('AI minutes left')}</>}
        </p>
        <div className="flex flex-wrap gap-1.5">
          <Btn size="sm" disabled={!words} title={words ? '' : t('Select a text layer first')} onClick={() => set({ text: words, lines: null })}>{t('Use selected text')}</Btn>
          <Btn size="sm" disabled={!hasCaptions} title={hasCaptions ? '' : t('This project has no captions yet')} onClick={useCaptions}>{t('Use all captions')}</Btn>
        </div>
        {late.length > 0 && (
          <div className="sp-late">
            <b>{t('Longer than their caption')}</b>
            {late.map((l) => <button key={`${l.start}`} type="button" onClick={() => S().scrubTo(l.start)}><span className="truncate">{l.text}</span><span>+{l.over.toFixed(1)} s</span></button>)}
          </div>
        )}
      </Section>
      <Section title={t('Voice')} right={<span className="sp-ai">{t('AI voice')}</span>}>
        <Chips label={t('Show voices')} value={v.show} onChange={(show) => set({ show })} options={SHOW.map(([id, name]) => [id, t(name)])} />
        <div ref={list} className="sp-voices st-scroll" data-long role="radiogroup" aria-label={t('Voice')}>
          {shown.map(([id, name, about]) => (
            <div key={id} className="sp-voice" data-on={v.id === id || undefined}>
              <PlayButton playing={playing === `sample:${id}`} label={`${t('Listen')}: ${name}`} onClick={() => run(`sample:${id}`, async () => togglePreview(`sample:${id}`, await sample(id)))} loading={busy === `sample:${id}`} />
              <button type="button" role="radio" aria-checked={v.id === id} className="sp-voice-pick" onClick={() => set({ id })}>
                <span className="font-medium">{name}</span>
                <span className="truncate" style={{ color: 'var(--s-dim)' }}>{t(about)}</span>
              </button>
              {v.id === id && <Check className="w-4 h-4 shrink-0" style={{ color: 'var(--s-accent-text)' }} />}
            </div>
          ))}
        </div>
      </Section>
      <Section title={t('How to say it')}>
        <Select label={t('Emotion')} value={v.emotion} onChange={(emotion) => set({ emotion })} options={[['', t('Normal')], ...VOICE_EMOTIONS.map(([id, name]) => [id, t(name)])]} />
        <Select label={t('Style')} value={v.style} onChange={(style) => set({ style })} options={[['', t('Normal')], ...VOICE_STYLES.map(([id, name]) => [id, t(name)])]} />
        <input className="st-input mt-2" maxLength={MAX_VOICE_HINT} value={v.hint} onChange={(e) => set({ hint: e.target.value })} placeholder={t('In your own words, like: telling a secret')} aria-label={t('How to say it, in your own words')} />
        {!v.lines && <p className="st-hint mt-1.5">{t('To change it in the middle, write it in the text:')} [happy] … [whisper] …</p>}
        <div className="mt-2">
          {directed && <Slider label={t('Strength')} value={v.strength} min={VOICE_STRENGTH.min} max={VOICE_STRENGTH.max} step={0.05} rest={VOICE_STRENGTH.rest} onChange={(n) => set({ strength: within(n, VOICE_STRENGTH) })} />}
          <Slider label={t('Speed')} value={v.speed} min={VOICE_SPEED.min} max={VOICE_SPEED.max} step={0.05} rest={VOICE_SPEED.rest} suffix="×" onChange={(n) => set({ speed: within(n, VOICE_SPEED) })} />
          <Slider label={t('Pitch')} value={v.pitch} min={VOICE_PITCH.min} max={VOICE_PITCH.max} step={0.5} rest={VOICE_PITCH.rest} suffix=" st" onChange={(n) => set({ pitch: within(n, VOICE_PITCH) })} />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {(v.speed !== VOICE_SPEED.rest || v.pitch !== VOICE_PITCH.rest) && <Btn size="sm" variant="ghost" onClick={() => set({ speed: VOICE_SPEED.rest, pitch: VOICE_PITCH.rest })}>{t('Normal speed and pitch')}</Btn>}
          <Btn size="sm" variant="ghost" title={t('Reads the same text in another way. Uses minutes like a new voice.')} onClick={() => set({ seed: Math.floor(Math.random() * MAX_VOICE_SEED) })}><RefreshCw className="w-3.5 h-3.5" />{t('Another take')}</Btn>
        </div>
      </Section>
      <p className="sp-note px-3 py-2.5">{t('Listen and Add use your minutes once for the same text. Tell your viewers when a voice is made by AI.')}</p>
      <div className="sp-actions">
        {off && <p className="st-hint">{info.error || t('Text to voice is not available right now.')}</p>}
        {tooFew && <p className="st-hint">{t('Not enough AI minutes for this text.')} <a href="/billing" target="_blank" rel="noreferrer">{t('Get more minutes')}</a></p>}
        {step && <p className="st-hint flex items-center gap-1.5"><Loader2 className="w-3.5 h-3.5 animate-spin" />{step}…</p>}
        <div className="flex gap-2">
          {!v.lines && <Btn disabled={!lines.length || off || tooFew || (!!busy && busy !== 'listen')} onClick={busy === 'listen' ? () => stop.current?.abort() : listen}>
            {busy === 'listen' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : playing === key ? <Square className="w-3 h-3" fill="currentColor" /> : <Volume2 className="w-3.5 h-3.5" />}{busy === 'listen' ? t('Cancel') : playing === key ? t('Stop') : t('Listen')}
          </Btn>}
          <Btn variant="primary" className="flex-1" disabled={!lines.length || off || tooFew || !!busy} onClick={add}><AddLabel busy={busy === 'add'} /></Btn>
        </div>
      </div>
    </>
  );
}

// ---- music ---------------------------------------------------------------------------------

const LENGTHS = [['end', 'To the end of the video'], ['15', '15 s'], ['30', '30 s'], ['60', '1 min'], ['120', '2 min'], ['180', '3 min']];
const lengthOf = (length) => (length === 'end' ? Math.max(5, Math.min(180, projectDuration(S().doc) - S().time)) : Number(length));

function MusicPage() {
  const t = useT();
  const m = useSound((s) => s.music);
  const set = (change) => setSound('music', change);
  const [busy, run] = useBusy();
  const playing = usePreviewKey();
  const name = MUSIC.find(([id]) => id === m.style)?.[1];
  const recipe = (style, bpm, seconds) => ({ tool: 'music', style, bpm, seconds: Math.round(seconds * 100) / 100 });
  const hear = (style, bpm) => run(`play:${style}`, async () => togglePreview(`music:${style}`, (await made(recipe(style, bpm, 24))).buffer, 16));
  const importAudio = () => run('import', async () => {
    const files = await pickFiles({ accept: 'audio/*' });
    if (!files.length) return;
    let at = S().time;
    for (const media of await importFiles(files, 'Audio')) {
      addMedia(media, { start: at });
      at += media.duration || 0;
    }
  });
  const custom = m.length !== 'end' && !LENGTHS.some(([id]) => Number(id) === Number(m.length));
  return (
    <div className="st-scroll sp-page">
      <Section title={t('Your audio')} info="MP3, WAV, M4A… placed at the playhead.">
        <Btn className="w-full" onClick={importAudio}><Upload className="w-3.5 h-3.5" />{t('Import music or audio')}</Btn>
      </Section>
      <Section title={t('Music')} info="Made by the app, so you can use it anywhere without a licence.">
        <div className="sp-voices" role="radiogroup" aria-label={t('Music')}>
          {MUSIC.map(([id, label, bpm]) => (
            <div key={id} className="sp-voice" data-on={m.style === id || undefined}>
              <PlayButton playing={playing === `music:${id}`} loading={busy === `play:${id}`} label={`${t('Listen')}: ${label}`} onClick={() => hear(id, m.style === id ? m.bpm : bpm)} />
              <button type="button" role="radio" aria-checked={m.style === id} className="sp-voice-pick" onClick={() => set({ style: id, bpm })}>
                <span className="font-medium">{label}</span>
                <span className="truncate" style={{ color: 'var(--s-dim)' }} title={MUSIC_ABOUT[id]}>{MUSIC_ABOUT[id]}</span>
              </button>
              {m.style === id && <Check className="w-4 h-4 shrink-0" style={{ color: 'var(--s-accent-text)' }} />}
            </div>
          ))}
        </div>
      </Section>
      <Section>
        <Slider label={t('Speed')} value={m.bpm} min={60} max={180} step={1} suffix=" bpm" onChange={(bpm) => set({ bpm: Math.round(bpm) })} />
        <Select label={t('Length')} value={String(m.length)} onChange={(length) => set({ length })} options={[...(custom ? [[String(m.length), plainLength(Number(m.length))]] : []), ...LENGTHS].map(([id, label]) => [id, t(label)])} />
        <Toggle label={t('Lower the music when someone speaks')} checked={m.duck} onChange={(duck) => set({ duck })} />
        <Btn size="sm" onClick={duckAll}><AudioLines className="w-3.5 h-3.5" />{t('Do this for all music in the video')}</Btn>
      </Section>
      <div className="sp-actions">
        <Btn variant="primary" className="w-full" disabled={!!busy} onClick={() => run('add', async () => {
          stopPreview();
          const r = recipe(m.style, m.bpm, lengthOf(m.length));
          const { buffer } = await runTask('Making music', () => made(r), { rethrow: true });
          await deliver({ buffer, name, role: 'music', made: r, duck: m.duck, fadeIn: 0.5, fadeOut: Math.min(2, buffer.duration / 4) });
        })}><AddLabel busy={busy === 'add'} /></Btn>
      </div>
    </div>
  );
}

function duckAll() {
  const n = S().commit((d) => {
    let count = 0;
    for (const c of d.clips) {
      if (c.kind !== 'audio' || !(c.audio.role === 'music' || /music|lo-fi|beat|bed|pop|trap|ambient|cinematic|corporate/i.test(c.name))) continue;
      c.audio.role = 'music';
      c.audio.duck = true;
      count++;
    }
    return count;
  });
  S().notify(n ? `${n} music clip${n > 1 ? 's get' : ' gets'} quieter when someone speaks` : 'No music clips found: set a clip’s Type to Music in its Audio tab');
}

// ---- effects ---------------------------------------------------------------------------------

const byId = new Map(SOUND_EFFECTS.map((s) => [s.id, s]));
const pickSounds = (ids) => ids.map((id) => byId.get(id)).filter(Boolean);

/** Groups that open and close; while searching, everything that fits is open. */
function EffectsPage() {
  const t = useT();
  const { peak } = useSound((s) => s.effects);
  const favs = useStudio((s) => s.prefs.sfxFavs);
  const opened = useStudio((s) => s.prefs.sfxOpen);
  const [query, setQuery] = useState('');
  const [busy, run] = useBusy();
  const playing = usePreviewKey();
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const searching = words.length > 0;

  const groups = [
    { id: 'favs', name: t('Favourites'), sounds: pickSounds(favs) },
    { id: 'popular', name: t('Popular'), sounds: pickSounds(POPULAR_SOUNDS) },
    { id: 'product', name: t('For app & product videos'), sounds: pickSounds(PRODUCT_SOUNDS) },
    ...SOUND_CATEGORIES.map(([id, name]) => ({ id, name: t(name), en: name, real: true, sounds: SOUND_EFFECTS.filter((s) => s.cat === id) })),
  ];
  // the own categories only: a sound is shown once
  const shown = searching
    ? groups.filter((g) => g.real).map((g) => ({ ...g, sounds: g.sounds.filter((s) => words.every((w) => `${s.name} ${s.about} ${g.en} ${g.name}`.toLowerCase().includes(w))) })).filter((g) => g.sounds.length)
    : groups.filter((g) => g.sounds.length);
  const toggle = (id, e) => {
    const on = !opened[id];
    S().setPref('sfxOpen', e.ctrlKey || e.metaKey ? Object.fromEntries(groups.map((g) => [g.id, on])) : { ...opened, [id]: on });
  };
  const star = (id) => S().setPref('sfxFavs', favs.includes(id) ? favs.filter((x) => x !== id) : [...favs, id]);
  const listen = ({ id }) => run(`play:${id}`, async () => togglePreview(`sfx:${id}`, (await made({ tool: 'sfx', sound: id })).buffer));
  const add = ({ id, name }) => run(`add:${id}`, async () => {
    const recipe = { tool: 'sfx', sound: id };
    const { buffer, peakAt } = await made(recipe);
    await deliver({ buffer, name, role: 'sfx', made: recipe, start: S().time - (peak ? peakAt : 0) });
  });

  return (
    <div className="st-scroll sp-page">
      <div className="sp-find">
        <LibrarySearch value={query} onChange={setQuery} placeholder={`${t('Search sounds')} (${SOUND_EFFECTS.length})`} label={t('Search sounds')} hint={t('Click a sound to add it at the playhead.')} />
        <Toggle label={t('Put the loudest moment on the playhead')} hint={t('So a hit lands exactly on a cut')} checked={peak} onChange={(on) => setSound('effects', { peak: on })} />
      </div>
      <div className="sp-groups">
        {shown.map((g) => {
          const on = searching || !!opened[g.id];
          return (
            <div key={g.id} className="fxl-group">
              <button type="button" className="fxl-head" aria-expanded={on} disabled={searching} onClick={(e) => toggle(g.id, e)} title={searching ? undefined : t('Ctrl + click: open or close every category')}>
                {on ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                <span className="truncate">{g.name}</span>
                <span className="fxl-count">{g.sounds.length}</span>
              </button>
              {on && (
                <div className="sp-effects">
                  {g.sounds.map((s) => {
                    const fav = favs.includes(s.id);
                    return (
                      <div key={s.id} className="sp-effect">
                        <PlayButton playing={playing === `sfx:${s.id}`} loading={busy === `play:${s.id}`} label={`${t('Listen')}: ${s.name}`} onClick={() => listen(s)} />
                        <button type="button" className="sp-effect-add" title={`${s.name}: ${s.about}`} onClick={() => add(s)}><span className="truncate">{s.name}</span></button>
                        {busy === `add:${s.id}`
                          ? <Loader2 className="w-3 h-3 animate-spin shrink-0" />
                          : (
                            <button type="button" className="sp-star" aria-pressed={fav} aria-label={`${fav ? t('Remove from Favourites') : t('Add to Favourites')}: ${s.name}`} title={fav ? t('Remove from Favourites') : t('Add to Favourites')} onClick={() => star(s.id)}>
                              <Star className="w-3 h-3" fill={fav ? 'currentColor' : 'none'} />
                            </button>
                          )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
        {searching && !shown.length && <p className="sp-none">{t('No sound found. Try a word like click, whoosh or bell.')}</p>}
      </div>
    </div>
  );
}

// ---- code ------------------------------------------------------------------------------------

const ROLES = [['sfx', 'Sound effect'], ['music', 'Music'], ['ambience', 'Ambience']];

function CodePage() {
  const t = useT();
  const c = useSound((s) => s.code);
  const set = (change) => setSound('code', change);
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState('');
  const playing = usePreviewKey();
  const recipe = { tool: 'code', code: c.code, duration: c.duration, seed: c.seed, role: c.role };
  const run = async (what, fn) => {
    setBusy(what);
    setError('');
    try {
      const sound = await made(recipe);
      await fn(sound);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="st-scroll sp-page">
      <Section title={t('Sound from code')} info="JavaScript that calculates a sound with the kit. It runs on its own, without internet, and stops after 20 seconds.">
        <textarea className="st-textarea sp-code" rows={12} spellCheck={false} maxLength={MAX_SOUND_CODE} value={c.code} onChange={(e) => set({ code: e.target.value })} aria-label={t('Code')}
          onKeyDown={(e) => {
            if (!(e.ctrlKey || e.metaKey) || e.key !== 'Enter') return;
            e.preventDefault();
            stopPreview();
            run('play', ({ buffer }) => togglePreview('code', buffer));
          }} />
        {error && <p className="sp-error" role="alert">{error}</p>}
        <details className="sp-help"><summary>{t('What the kit can do')}</summary><pre>{KIT_HELP}</pre></details>
      </Section>
      <Section>
        <Slider label={t('Length')} value={c.duration} min={0.1} max={Math.max(30, c.duration)} step={0.1} suffix=" s" onChange={(duration) => set({ duration: Math.round(Math.min(MAX_CODE_SOUND, Math.max(0.05, duration)) * 100) / 100 })} />
        <Select label={t('Type')} value={c.role} onChange={(role) => set({ role })} options={ROLES.map(([id, name]) => [id, t(name)])} />
        <div className="st-row">
          <span className="st-name">{t('Variation')}</span>
          <span className="flex-1">{c.seed}</span>
          <Btn size="sm" title={t('Another run of the same code: noise and kit.random() come out differently')} onClick={() => set({ seed: Math.floor(Math.random() * 9998) + 1 })}><RefreshCw className="w-3.5 h-3.5" />{t('New')}</Btn>
        </div>
      </Section>
      <div className="sp-actions">
        <div className="flex gap-2">
          <Btn disabled={busy === 'add'} onClick={() => (playing === 'code' ? stopPreview() : run('play', ({ buffer }) => togglePreview('code', buffer)))}>
            {busy === 'play' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : playing === 'code' ? <Square className="w-3 h-3" fill="currentColor" /> : <Play className="w-3.5 h-3.5" />}{playing === 'code' ? t('Stop') : t('Play')}
          </Btn>
          <Btn variant="primary" className="flex-1" disabled={!!busy} onClick={() => run('add', async ({ buffer }) => {
            stopPreview();
            await deliver({ buffer, name: t('Sound from code'), role: roleOf(recipe), made: recipe, duck: c.role === 'music' });
          })}><AddLabel busy={busy === 'add'} /></Btn>
        </div>
      </div>
    </div>
  );
}
