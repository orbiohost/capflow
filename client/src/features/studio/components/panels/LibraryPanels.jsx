'use client';

import { useEffect, useRef, useState } from 'react';
import { Ban, ChevronRight, Clock, Flag, Flame, Heart, Info, Sparkles, Trash2, Hash, Layers, LayoutTemplate, Lightbulb, Loader2, PawPrint, Pizza, Plane, Plus, Search, Smile, Star, Trophy, Upload, Users, X } from 'lucide-react';
import { useOpenStudio as useStudio } from '../../store';
import { clipEnd, formatTime, makeClip } from '../../model';
import * as ops from '../../ops';
import { addClip, addClips, addMedia, addSounds, importFiles } from '../../actions';
import { EMOJIS, SOCIAL, SOUND_EFFECTS, STICKER_ANIMS, TEXT_ANIMS, TRANSITIONS, TRANSITION_CATEGORIES, transitionSound, transitionWindow } from '../../engine/catalog';
import { isGpuTransition, onTransitionReady } from '../../engine/gpuTransitions';
import { TemplateStage, TextSample } from '../TextPreview';
import { TextStyleGrid } from '../TextStyles';
import { STYLE_CATEGORIES, TEXT_STYLES } from '../../textStyles';
import { EffectsLibrary } from '../effects/EffectsLibrary';
import { EMOJI_GROUPS, SKIN_TONES, loadEmojiData, recentEmoji, rememberEmoji, twemojiFallbackUrl, twemojiUrl, withSkin } from '../../emoji';
import { TITLE_TEMPLATES } from '../../templates';
import { useT } from '../../i18n';
import { makeSound } from '../../audio/makeSound';
import { LibrarySearch } from './LibraryHeader';
import { TRANSITION_MIME } from '../Timeline';
import { Btn, Section, Toggle, pickFiles } from '../ui';

const S = () => useStudio.getState();

// ---- text ----------------------------------------------------------------------------------

const ANIM_GROUPS = [
  ['in', 'In', TEXT_ANIMS.in],
  ['loop', 'Loop', TEXT_ANIMS.loop],
  ['out', 'Out', TEXT_ANIMS.out],
];

function newTextFields(text = {}) {
  const base = makeClip('text').text;
  // no animation unless the preset (or the picked animation) asks for one
  return { text: { ...base, ...text, anim: { ...base.anim, ...(text.anim || {}) } } };
}

/** A folding library section with a count (Text styles, transitions). `pinned`: open while searching. */
function AccSection({ title, icon, count, open, pinned, onToggle, children }) {
  return (
    <div className="st-acc" data-open={open || undefined}>
      <button type="button" className="st-acc-head" aria-expanded={open} onClick={() => !pinned && onToggle()}>
        <ChevronRight className="st-acc-chev w-3.5 h-3.5" />
        {icon}
        <span className="flex-1 text-left">{title}</span>
        <span className="st-acc-count">{count}</span>
      </button>
      {open && <div className="st-acc-body">{children}</div>}
    </div>
  );
}

const TEXT_OPEN_KEY = 'capflow:studio:textOpen';

/**
 * Text: search and a plain "Add text" on top, then folding sections: one per style category,
 * the title templates and the animations. A click adds text, or restyles the selected text.
 */
export function TextPanel() {
  const t = useT();
  const [phase, setPhase] = useState('in');
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(() => {
    try { return JSON.parse(localStorage.getItem(TEXT_OPEN_KEY)) || { Basic: true }; } catch { return { Basic: true }; }
  });
  const toggle = (id) => {
    const next = { ...open, [id]: !open[id] };
    setOpen(next);
    try { localStorage.setItem(TEXT_OPEN_KEY, JSON.stringify(next)); } catch {}
  };
  // the selected text clip's animation for the current tab (a primitive, so the selector is stable)
  const current = useStudio((s) => {
    const c = s.doc?.clips.find((x) => x.id === s.selection[s.selection.length - 1]);
    return c?.kind === 'text' ? c.text.anim?.[phase] || 'none' : null;
  });
  const hasText = current !== null;
  const selected = useStudio((s) => s.selection.filter((id) => s.doc?.clips.find((c) => c.id === id)?.kind === 'text').length);

  const applyAnim = (id) => {
    if (!hasText) return addClip('text', newTextFields({ anim: { [phase]: id } }));
    const n = S().commit((d) => {
      let count = 0;
      for (const sid of S().selection) {
        const c = d.clips.find((x) => x.id === sid);
        if (c?.kind !== 'text') continue;
        c.text.anim = { ...c.text.anim, [phase]: id };
        count++;
      }
      return count;
    });
    S().notify(`${id === 'none' ? 'Removed' : 'Applied'} ${phase} animation${n > 1 ? ` on ${n} texts` : ''}`);
  };

  const q = query.trim().toLowerCase();
  const hit = (...words) => !q || words.some((w) => w && String(w).toLowerCase().includes(q));
  const styles = STYLE_CATEGORIES.map((c) => [c, TEXT_STYLES.filter((s) => s.category === c && hit(s.name, c, t(c), s.text, s.sampleEn, s.sampleHi))]).filter(([, list]) => list.length);
  const titles = TITLE_TEMPLATES.filter((tpl) => hit(tpl.name, 'Title templates', t('Title templates')));
  const anims = ANIM_GROUPS.find((g) => g[0] === phase)[2].filter(([id, label]) => (q ? id !== 'none' : true) && hit(label, 'Animations', t('Animations')));
  // while searching, a phase with no match still has to offer the others
  const animHits = ANIM_GROUPS.some((g) => g[2].some(([id, label]) => id !== 'none' && hit(label, 'Animations', t('Animations'))));
  const section = (id, title, count, body, icon) => (
    <AccSection key={id} title={title} icon={icon} count={count} open={!!q || !!open[id]} pinned={!!q} onToggle={() => toggle(id)}>{body}</AccSection>
  );

  return (
    <div className="st-scroll h-full">
      <div className="st-txt-bar">
        <LibrarySearch value={query} onChange={setQuery} placeholder={t('Search text styles')}
          right={<Btn variant="primary" className="shrink-0 !h-[30px]" onClick={() => addClip('text', newTextFields())} title={t('Add plain text at the playhead')}><Plus className="w-3.5 h-3.5" />{t('Add text')}</Btn>} />
        {selected > 0 && (
          <div className="lib-selected">
            <Layers className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{selected > 1 ? `${selected} ${t('texts selected: a style or animation changes them')}` : t('Text selected: a style or animation changes it')}</span>
          </div>
        )}
      </div>

      {styles.map(([cat, list]) => section(cat, t(cat), list.length, <TextStyleGrid list={list} />))}

      {titles.length > 0 && section('templates', t('Title templates'), titles.length, (
        <>
          <div className="st-tpv-grid lg">
            {titles.map((tpl) => <TemplateTile key={tpl.id} tpl={tpl} />)}
          </div>
          <p className="st-acc-note">{t('Each one adds a group that moves together. Ungroup with Ctrl+Shift+G to edit the parts.')}</p>
        </>
      ), <LayoutTemplate className="w-3.5 h-3.5" />)}

      {animHits && section('animations', t('Animations'), ANIM_GROUPS.reduce((n, g) => n + g[2].filter(([id, label]) => id !== 'none' && hit(label, 'Animations', t('Animations'))).length, 0), (
        <>
          <div className="st-seg w-full !flex mb-2" role="tablist">
            {ANIM_GROUPS.map(([id, label]) => (
              <button key={id} type="button" role="tab" aria-pressed={phase === id} className="flex-1 !h-7 !text-[12px]" onClick={() => setPhase(id)}>{label}</button>
            ))}
          </div>
          <div className="st-tpv-grid sm">
            {anims.map(([id, label]) => (
              <button key={id} type="button" className="st-tpv" aria-pressed={hasText && current === id} onClick={() => applyAnim(id)} title={hasText ? label : `${label}: add new text with it`}>
                <span className="st-tpv-frame">
                  {id === 'none' ? (
                    <Ban className="w-4 h-4" style={{ color: 'var(--s-faint)' }} />
                  ) : (
                    <TextSample content="Text" text={{ font: 'Montserrat', weight: 800, color: '#fff', shadow: true, shadowBlur: 6 }} anim={{ [phase]: id }} phase={phase} fontSize={15} />
                  )}
                </span>
                <span className="st-tpv-name text-center">{label}</span>
              </button>
            ))}
          </div>
          {!anims.length && <p className="st-acc-note">{t('No match here. Try the other tabs.')}</p>}
        </>
      ), <Sparkles className="w-3.5 h-3.5" />)}

      {!styles.length && !titles.length && !animHits && <p className="st-txt-none">{t('Nothing found for')} “{query.trim()}”</p>}
    </div>
  );
}

function TemplateTile({ tpl }) {
  // build once for the thumbnail; adding builds fresh clips
  const [clips] = useState(() => tpl.build());
  const len = Math.max(...clips.map((c) => (c.start || 0) + c.duration));
  return (
    <button type="button" className="st-tpv" title={`Add “${tpl.name}” at the playhead`} onClick={() => addClips(tpl.build())}>
      <span className="st-tpv-frame">
        <TemplateStage clips={clips} />
        <span className="st-tpv-add"><Plus className="w-2.5 h-2.5" />Add</span>
        <span className="st-tpv-badge">{Math.round(len)}s</span>
      </span>
      <span className="st-tpv-name">{tpl.name}</span>
    </button>
  );
}

// ---- stickers ------------------------------------------------------------------------------

function overlayStart() {
  return { start: S().time };
}

const EMOJI_TABS = [
  ['popular', 'Popular', Star],
  ['recent', 'Recent', Clock],
  ...EMOJI_GROUPS.map(([g, label]) => [g, label, { 0: Smile, 1: Users, 3: PawPrint, 4: Pizza, 5: Plane, 6: Trophy, 7: Lightbulb, 8: Hash, 9: Flag }[g]]),
];

function EmojiTile({ unicode, label, onPick }) {
  // 0: normal file name, 1: the fallback name, 2: no artwork (newer than Twemoji), hidden
  const [attempt, setAttempt] = useState(0);
  const alt = twemojiFallbackUrl(unicode);
  if (attempt === 2) return null;
  return (
    <button type="button" className="st-emoji" title={label || unicode} onClick={() => onPick(unicode)}>
      <img src={attempt === 1 ? alt : twemojiUrl(unicode)} alt={unicode} loading="lazy" decoding="async" draggable={false} onError={() => setAttempt(attempt === 0 && alt ? 1 : 2)} />
    </button>
  );
}

export function StickersPanel() {
  const t = useT();
  const [anim, setAnim] = useState('none');
  const [tab, setTab] = useState('popular');
  const [query, setQuery] = useState('');
  const [tone, setTone] = useState(() => {
    try { return localStorage.getItem('capflow.studio.skinTone') || null; } catch { return null; }
  });
  const [recent, setRecent] = useState([]);
  const [all, setAll] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => setRecent(recentEmoji()), []);
  // the full list is only needed past the Popular tab, or for search
  const needData = tab !== 'popular' && tab !== 'recent' || query.trim();
  useEffect(() => {
    if (!needData || all) return;
    loadEmojiData().then(setAll, (e) => setError(e.message));
  }, [needData, all]);

  const pickTone = (v) => {
    setTone(v);
    try { v ? localStorage.setItem('capflow.studio.skinTone', v) : localStorage.removeItem('capflow.studio.skinTone'); } catch {}
  };
  const add = (unicode) => {
    addClip('sticker', { name: 'Sticker', sticker: { type: 'emoji', value: unicode, anim, size: 220 } }, overlayStart());
    setRecent(rememberEmoji(unicode));
  };

  const q = query.trim().toLowerCase();
  let items = null; // [unicode, label][]
  if (q) items = all && all.filter((e) => e.search.includes(q)).slice(0, 240).map((e) => [withSkin(e, tone), e.label]);
  else if (tab === 'popular') items = EMOJIS.map((e) => [e]);
  else if (tab === 'recent') items = recent.map((e) => [e]);
  else items = all && all.filter((e) => e.group === tab).map((e) => [withSkin(e, tone), e.label]);
  const tabLabel = q ? `Results for “${query.trim()}”` : EMOJI_TABS.find((x) => x[0] === tab)?.[1];

  return (
    <div className="st-scroll h-full">
      <div className="lib-head">
        <LibrarySearch value={query} onChange={setQuery} placeholder="Search 1,900+ emoji" label="Search emoji" />
        <div className="st-sticker-tabs" role="tablist" aria-label="Emoji categories">
          {EMOJI_TABS.map(([id, label, Icon]) => (
            <button key={id} type="button" role="tab" title={label} aria-selected={!q && tab === id} onClick={() => { setTab(id); setQuery(''); }}>
              <Icon className="w-4 h-4" />
            </button>
          ))}
        </div>
      </div>

      <Section title={tabLabel} right={
        <span className="flex items-center gap-1 normal-case tracking-normal">
          {SKIN_TONES.map(([v, c]) => (
            <button key={v || 'default'} type="button" className="st-skin" aria-pressed={tone === v} title={v ? 'Skin tone' : 'Default skin tone'} style={{ background: c }} onClick={() => pickTone(v)} />
          ))}
        </span>
      }>
        {error ? (
          <p className="st-label">Could not load the emoji list: {error}</p>
        ) : !items ? (
          <div className="flex items-center justify-center gap-2 py-8 st-label"><Loader2 className="w-4 h-4 animate-spin" />Loading emoji…</div>
        ) : !items.length ? (
          <p className="st-label py-6 text-center">{q ? 'No emoji match that search.' : 'Stickers you add show up here.'}</p>
        ) : (
          <div className="st-emoji-grid">
            {items.map(([u, label]) => <EmojiTile key={u} unicode={u} label={label} onPick={add} />)}
          </div>
        )}
      </Section>

      <Section title="Animation for new stickers">
        <div className="flex flex-wrap gap-1">
          {STICKER_ANIMS.map(([id, label]) => (
            <button key={id} type="button" className="st-chip" aria-pressed={anim === id} onClick={() => setAnim(id)}>{id === 'none' ? 'Static' : label}</button>
          ))}
        </div>
      </Section>
      <Section title={t('Social')}>
        <div className="st-grid grid-cols-2">
          {SOCIAL.map(([id, name]) => (
            <div key={id} className="st-tile text-[11px]" onClick={() => addClip('sticker', { duration: 3, sticker: { type: 'social', value: id } })}>{name}</div>
          ))}
        </div>
      </Section>
      <Section title={t('Import PNG / GIF / Lottie')} info="Transparent PNGs and animated GIFs work as stickers. Lottie: Bodymovin .json exports.">
        <Btn onClick={async () => {
          const files = await pickFiles({ accept: 'image/png,image/gif,image/webp,image/svg+xml,.json,.lottie' });
          const added = await importFiles(files, 'Stickers');
          for (const m of added) {
            const track = S().commit((d) => ops.trackWithRoom(d, 'video', S().time, S().time + (m.duration || 5)).id);
            addMedia(m, { trackId: track, fields: { transform: { x: 0, y: 0, scale: 0.4, rotation: 0, opacity: 1, flipH: false, flipV: false } } });
          }
        }}><Upload className="w-3.5 h-3.5" />Import</Btn>
      </Section>
    </div>
  );
}

// ---- effects / filters / overlays: the effects library (components/effects) ---------------

export function EffectsPanel() {
  return <EffectsLibrary />;
}

// ---- transitions ---------------------------------------------------------------------------

const OPEN_KEY = 'capflow.studio.transitionGroups';
const DURATIONS = [0.3, 0.5, 1, 1.5];

/** The clip after the cut a phone's + picked, while it still touches the one before it. */
function pickedCut(s) {
  if (!s.cutPick || s.selection.length) return null;
  const clip = s.doc?.clips.find((c) => c.id === s.cutPick);
  if (!clip) return null;
  return s.doc.clips.some((c) => c.trackId === clip.trackId && c.id !== clip.id && c.kind !== 'adjustment' && Math.abs(clipEnd(c) - clip.start) < 0.05) ? clip : null;
}

/** Plays just the transition on a cut, once. */
function playCut(id) {
  const clip = S().doc.clips.find((c) => c.id === id);
  if (!clip?.transitionIn) return;
  const { from } = transitionWindow(clip.start, clip.transitionIn);
  const end = from + clip.transitionIn.duration + 0.4;
  S().setPlaying(false);
  S().setTime(Math.max(0, from - 0.4));
  S().setPlaying(true);
  const stop = useStudio.subscribe((s) => {
    if (s.playing && s.time < end) return;
    stop();
    if (s.playing) s.setPlaying(false);
  });
}

// the sound put on each cut, so trying another transition replaces it; one after the other
const cutSounds = new Map();
let soundQueue = Promise.resolve();
const addTransitionSound = (type, at) => (soundQueue = soundQueue.then(() => putTransitionSound(type, at)).catch(() => {}));

/** The sound that suits a transition, its loudest moment on the cut. */
async function putTransitionSound(type, at) {
  const sound = transitionSound(type);
  const { selection, cutPick, doc } = S();
  const place = `${doc.id}:${at.toFixed(2)}`;
  const old = cutSounds.get(place);
  if (old && doc.clips.some((c) => c.id === old)) S().commit((d) => ops.deleteClips(d, [old]));
  cutSounds.delete(place);
  if (!sound) return;
  const recipe = { tool: 'sfx', sound };
  const { buffer, peakAt } = await makeSound(recipe);
  if (S().doc?.id !== doc.id) return;
  const [id] = await addSounds([{ buffer, name: SOUND_EFFECTS.find((s) => s.id === sound)?.name || sound, role: 'sfx', made: recipe, start: at - peakAt }]);
  if (id) cutSounds.set(place, id);
  // the cut stays picked, so the next click still works on it
  S().select(selection);
  useStudio.setState({ cutPick });
}

const NEW_PACK = 'trend27';
const packName = Object.fromEntries(TRANSITION_CATEGORIES);
const transitionById = new Map(TRANSITIONS.map((tr) => [tr.id, tr]));

export function TransitionsPanel() {
  const t = useT();
  const def = useStudio((s) => s.prefs.defaultTransition);
  // phones: opened from a cut's button, the panel works on that cut
  const cut = useStudio(pickedCut);
  const onCut = cut?.transitionIn?.type ? cut.transitionIn : null;
  const duration = onCut?.duration ?? def.duration;
  const setDef = (changes) => S().setPref('defaultTransition', { ...def, ...changes });
  const setLength = (d) => {
    if (!onCut) return setDef({ duration: d });
    S().commit((doc) => ops.setTransition(doc, cut.id, 'in', onCut.type, d));
    playCut(cut.id);
  };
  const [query, setQuery] = useState('');
  const [hovered, setHovered] = useState(null);
  const favs = useStudio((s) => s.prefs.trFavs);
  const recent = useStudio((s) => s.prefs.trRecent);
  const withSound = useStudio((s) => s.prefs.trSound);
  const [open, setOpen] = useState(() => {
    const first = { favs: true, [NEW_PACK]: true, basic: true };
    try {
      return { ...first, ...JSON.parse(localStorage.getItem(OPEN_KEY)) };
    } catch {
      return first;
    }
  });
  const toggle = (id) => setOpen((o) => {
    const next = { ...o, [id]: !o[id] };
    try { localStorage.setItem(OPEN_KEY, JSON.stringify(next)); } catch {}
    return next;
  });
  // transitions already on the cut, or on the selected clip (a string, so the selector stays stable)
  const onClip = useStudio((s) => {
    const at = pickedCut(s);
    if (at) return `${at.transitionIn?.type || ''}|`;
    const c = s.doc?.clips.find((x) => x.id === s.selection[s.selection.length - 1]);
    return c ? `${c.transitionIn?.type || ''}|${c.transitionOut?.type || ''}` : '|';
  }).split('|');

  const q = query.trim().toLowerCase();
  const words = q.split(/\s+/).filter(Boolean);
  const match = (tr) => {
    const text = `${tr.name} ${tr.about || ''} ${packName[tr.cat]} ${t(packName[tr.cat])}`.toLowerCase();
    return words.every((w) => text.includes(w));
  };
  // every transition is listed once, in its own pack; popular ones carry a flame badge instead of
  // being repeated in a separate "Trending" pack
  const own = (id, name, ids) => [id, name, ids.map((x) => transitionById.get(x)).filter(Boolean)];
  const groups = [
    ...(q ? [] : [own('favs', 'Favourites', favs), own('recent', 'Recent', recent)]),
    ...TRANSITION_CATEGORIES.map(([id, name]) => [id, name, TRANSITIONS.filter((tr) => tr.cat === id)]),
  ]
    .map(([id, name, list]) => [id, name, list.filter(match)])
    .filter((g) => g[2].length);

  /** Selected clip: the end nearest the playhead. Nothing selected: the clip edge nearest the playhead. */
  const apply = (type) => {
    const s = S();
    s.setPref('trRecent', [type, ...recent.filter((x) => x !== type)].slice(0, 8));
    // AI cutout pack: start downloading its models now, so the preview shows the cutout soon
    if (type.startsWith('cutout')) import('../../engine/ai').then((m) => m.loadSubjectModels()).catch(() => {});
    if (cut) {
      s.commit((d) => ops.setTransition(d, cut.id, 'in', type, duration));
      if (withSound) return addTransitionSound(type, cut.start).then(() => playCut(cut.id));
      return playCut(cut.id);
    }
    const visual = (c) => !['audio', 'adjustment', 'camera', 'light'].includes(c.kind);
    // s.doc is the open composition (a pre-comp in Advanced) and s.time is in its own time
    const sel = s.doc.clips.find((c) => c.id === s.selection[s.selection.length - 1]);
    const now = s.time;
    let target = null;
    if (sel && visual(sel)) target = { id: sel.id, side: now < sel.start + sel.duration / 2 ? 'in' : 'out' };
    else {
      let best = null;
      for (const c of s.doc.clips.filter(visual)) for (const [side, at] of [['in', c.start], ['out', clipEnd(c)]]) {
        const d = Math.abs(at - now);
        if (!best || d < best.d) best = { d, id: c.id, side };
      }
      target = best;
    }
    const what = s.prefs.editorMode === 'advanced' ? 'layer' : 'clip';
    if (!target) return s.notify(`Add a ${what} to the timeline first`);
    s.commit((d) => ops.setTransition(d, target.id, target.side, type, duration));
    s.select([target.id]);
    const clip = s.doc.clips.find((c) => c.id === target.id);
    if (withSound) addTransitionSound(type, target.side === 'in' ? clip.start : clipEnd(clip));
    s.notify(`${TRANSITIONS.find((x) => x.id === type)?.name || 'Transition'} added at the ${what} ${target.side === 'in' ? 'start' : 'end'}`);
  };
  const heart = (id) => S().setPref('trFavs', favs.includes(id) ? favs.filter((x) => x !== id) : [...favs, id]);
  const makeDefault = (tr) => {
    setDef({ type: tr.id });
    S().notify(`${tr.name} is now the default transition (T)`);
  };

  return (
    <div className="st-scroll h-full">
      <div className="st-fx-bar">
        {cut && (
          <div className="st-tr-cut">
            <span className="truncate">{t('Between two clips')} · {formatTime(cut.start)}</span>
            {onCut && <Btn size="sm" variant="ghost" onClick={() => S().commit((d) => ops.setTransition(d, cut.id, 'in', null))}><Trash2 className="w-3.5 h-3.5" />{t('Remove')}</Btn>}
          </div>
        )}
        <div className="st-sticker-search">
          <Search className="w-3.5 h-3.5 shrink-0" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={`${t('Search transitions')} (${TRANSITIONS.length})`} aria-label={t('Search transitions')} />
          {query && <button type="button" title="Clear" onClick={() => setQuery('')}><X className="w-3.5 h-3.5" /></button>}
        </div>
        <div className="st-tr-defaults">
          <span className="st-label shrink-0">{t('Duration')}</span>
          <div className="flex gap-1 flex-1 min-w-0">
            {DURATIONS.map((d) => (
              <button key={d} type="button" className="st-chip !h-6 !px-2 flex-1" aria-pressed={Math.abs(duration - d) < 0.01} onClick={() => setLength(d)}>{d}s</button>
            ))}
          </div>
          <span
            className="st-tr-help"
            title={'Click a transition to add it at the selected clip (the end nearest the playhead).\nDrag it onto a clip: left half = start, right half = end.\nBetween two clips it blends them; on its own it fades from / to nothing.\n★ sets the default used by T and "All cuts".'}
          >
            <Info className="w-3.5 h-3.5" />
          </span>
        </div>
        <Toggle label={t('Add a matching sound')} hint={t('Its loudest moment lands on the cut')} checked={withSound} onChange={(on) => S().setPref('trSound', on)} />
        <div className="flex gap-1 mt-2">
          <Btn size="sm" className="flex-1" onClick={() => S().commit((d) => ops.transitionAll(d, onCut?.type || def.type, duration))} title={`Put ${onCut ? 'this' : 'the default'} transition (${TRANSITIONS.find((x) => x.id === (onCut?.type || def.type))?.name}) on every cut`}>
            <Sparkles className="w-3.5 h-3.5" />{t('Apply to all cuts')}
          </Btn>
          {!cut && <Btn size="sm" variant="ghost" title="Remove every transition" onClick={() => S().commit((d) => d.clips.forEach((c) => ((c.transitionIn = null), (c.transitionOut = null))))}>
            <Trash2 className="w-3.5 h-3.5" />Clear
          </Btn>}
        </div>
      </div>

      {groups.map(([id, name, list]) => {
        const isOpen = q ? true : !!open[id];
        return (
          <AccSection key={id} title={t(name)} icon={id === NEW_PACK && <Flame className="w-3.5 h-3.5" style={{ color: '#ff9f0a' }} />} count={list.length} open={isOpen} pinned={!!q} onToggle={() => toggle(id)}>
            <div className="st-fx-grid st-tr-grid">
              {list.map((tr) => (
                <button
                  key={tr.id}
                  type="button"
                  className="st-fx"
                  aria-pressed={onClip.includes(tr.id)}
                  title={`${tr.name}${tr.about ? `: ${tr.about}` : ''}\n${t('Click to add, or drag it onto a clip')}`}
                  draggable
                  onDragStart={(e) => e.dataTransfer.setData(TRANSITION_MIME, tr.id)}
                  onClick={() => apply(tr.id)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    makeDefault(tr);
                  }}
                  onMouseEnter={() => setHovered(tr.id)}
                  onMouseLeave={() => setHovered((h) => (h === tr.id ? null : h))}
                >
                  <span className="st-fx-frame">
                    <TransitionThumb id={tr.id} playing={hovered === tr.id} />
                    {tr.hot && id !== NEW_PACK && (
                      <span className="st-tr-hot" title="Trending"><Flame className="w-2.5 h-2.5" /></span>
                    )}
                    <span
                      role="button"
                      tabIndex={-1}
                      className={`st-tr-star ${def.type === tr.id ? 'on' : ''}`}
                      title={def.type === tr.id ? 'Default transition (T)' : 'Make default (T)'}
                      onClick={(e) => {
                        e.stopPropagation();
                        makeDefault(tr);
                      }}
                    >
                      <Star className="w-3 h-3" fill={def.type === tr.id ? 'currentColor' : 'none'} />
                    </span>
                    <span
                      role="button"
                      tabIndex={-1}
                      className={`st-tr-star st-tr-heart ${favs.includes(tr.id) ? 'on' : ''}`}
                      title={favs.includes(tr.id) ? t('Remove from Favourites') : t('Add to Favourites')}
                      onClick={(e) => {
                        e.stopPropagation();
                        heart(tr.id);
                      }}
                    >
                      <Heart className="w-3 h-3" fill={favs.includes(tr.id) ? 'currentColor' : 'none'} />
                    </span>
                  </span>
                  <span className="st-fx-name"><span className="truncate">{tr.name}</span></span>
                </button>
              ))}
            </div>
          </AccSection>
        );
      })}
      {!groups.length && <p className="st-label px-4 py-8 text-center">{t('No transition found. Try a word like glass, particles or wipe.')}</p>}
    </div>
  );
}

// the two shots every transition preview blends between
let trFrames = null;
function transitionFrames() {
  if (trFrames) return trFrames;
  const make = (c1, c2, letter) => {
    const c = document.createElement('canvas');
    c.width = 160;
    c.height = 90;
    const g = c.getContext('2d');
    const grad = g.createLinearGradient(0, 0, 160, 90);
    grad.addColorStop(0, c1);
    grad.addColorStop(1, c2);
    g.fillStyle = grad;
    g.fillRect(0, 0, 160, 90);
    g.fillStyle = 'rgba(255,255,255,.12)';
    g.beginPath();
    g.arc(130, 18, 34, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#fff';
    g.font = '800 38px Montserrat, system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(letter, 80, 48);
    return c;
  };
  trFrames = [make('#3b82f6', '#1e3a8a', 'A'), make('#f472b6', '#9d174d', 'B')];
  return trFrames;
}

/** Halfway through the transition when still; plays A → B on a loop while hovered. Drawn once it is on screen. */
function TransitionThumb({ id, playing }) {
  const ref = useRef(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const watch = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      watch.disconnect();
      setSeen(true);
    }, { rootMargin: '120px' });
    watch.observe(ref.current);
    return () => watch.disconnect();
  }, []);
  useEffect(() => {
    if (!seen) return;
    let raf = 0;
    let alive = true;
    let off = null;
    const [A, B] = transitionFrames();
    import('../../engine/draw').then(({ drawTransition }) => {
      const ctx = ref.current?.getContext('2d');
      if (!alive || !ctx) return;
      const frame = (p) => {
        ctx.clearRect(0, 0, 160, 90);
        drawTransition(ctx, id, A, B, p, 160, 90);
      };
      if (!playing) {
        // its shader may still be on the way
        if (isGpuTransition(id)) off = onTransitionReady(() => frame(0.45));
        return frame(0.45);
      }
      const t0 = performance.now();
      const tick = (now) => {
        // 0.25s on A, 1s of transition, 0.45s on B
        const k = ((now - t0) / 1000) % 1.7;
        frame(Math.max(0, Math.min(1, k - 0.25)));
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    });
    return () => {
      alive = false;
      off?.();
      cancelAnimationFrame(raf);
    };
  }, [id, playing, seen]);
  return <canvas ref={ref} width={160} height={90} className="st-fx-canvas" />;
}
