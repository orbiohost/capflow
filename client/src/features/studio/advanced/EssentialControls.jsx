'use client';

/*
 * A pre-comp's controls (its Essential Graphics and media hooks), for one use of it: the Basic
 * inspector's Customize tab and the top of Effect Controls in Advanced mode. Values belong to this
 * use (clip.essentialValues); with `advanced`, hooks can also be made, renamed and removed here.
 *
 * Media hooks get a card: what plays now, Replace (or drop media on it), how it fits and what
 * happens when the new video is shorter.
 */
import { useState } from 'react';
import { Film, Image as ImageIcon, MoreHorizontal, Plus, Replace, RotateCcw, Unlink } from 'lucide-react';
import { useOpenStudio as useStudio } from '../store';
import { frameSize } from '../model';
import { MEDIA_FITS, MEDIA_TIMINGS, essentialDefault, essentialsOf, resolveEssential } from './essentials';
import { createHook, hookFor, hookTargets, removeHook, targetLabel } from './hooks';
import { Scrub, propsFor, units } from './layerProps';
import { pickMedia } from '../components/MediaPicker';
import { askText, openMenu } from '../components/ui';
import { MEDIA_MIME } from '../components/timeline/shared';
import { findClip } from '../scope';

const S = useStudio.getState;
const VISUAL = ['video', 'image', 'gif'];

const setValue = (clipId, id, v, coalesce) =>
  S().commit((d) => {
    const c = findClip(d, clipId);
    if (c) c.essentialValues = { ...(c.essentialValues || {}), [id]: v };
  }, coalesce);

const resetValue = (clipId, id) =>
  S().commit((d) => {
    const c = findClip(d, clipId);
    if (!c?.essentialValues) return;
    const { [id]: _, ...rest } = c.essentialValues;
    c.essentialValues = rest;
  });

/** The value a media hook stores for a media entry of the project. */
const mediaValue = (m, prev) => ({ mediaId: m.id, type: m.type, duration: m.duration || 0, ...(prev?.fit ? { fit: prev.fit } : {}), ...(prev?.timing ? { timing: prev.timing } : {}) });

/** Edit the comp this use plays (its essentials list), in one undo step. */
const editComp = (clipId, fn) =>
  S().commit((d) => {
    const c = findClip(d, clipId);
    if (c?.nested) fn(c.nested, c);
  });

export function EssentialControls({ clip, advanced = false }) {
  const doc = useStudio((s) => s.doc);
  const list = essentialsOf(clip);
  const values = clip.essentialValues || {};

  const addMediaHook = (e) => {
    const targets = hookTargets(clip.nested);
    openMenu(e, targets.length
      ? targets.map((t) => {
        const has = hookFor(clip.nested, t.trail, t.layer.id);
        return {
          label: `${has ? '✓  ' : '    '}${targetLabel(t)}`,
          disabled: !!has,
          onClick: () => {
            editComp(clip.id, (n) => createHook(n, t.trail, t.layer.id, { label: t.layer.name || (t.layer.kind === 'image' ? 'Image' : 'Video') }));
            S().notify(`Hooked “${targetLabel(t)}”: replace it right here${advanced ? ', or in Basic mode’s Customize tab' : ''}`);
          },
        };
      })
      : [{ label: 'No video or image layers inside this pre-comp', disabled: true }]);
  };
  const hookAll = () => {
    const targets = hookTargets(clip.nested).filter((t) => !hookFor(clip.nested, t.trail, t.layer.id));
    if (!targets.length) return S().notify('Every video and image inside is hooked already');
    editComp(clip.id, (n) => targets.forEach((t) => createHook(n, t.trail, t.layer.id, { label: t.layer.name || 'Media' })));
    S().notify(`Hooked ${targets.length} layer${targets.length === 1 ? '' : 's'}`);
  };

  const rowMenu = (ev, e) =>
    openMenu(ev, [
      { label: 'Rename…', onClick: async () => {
        const name = await askText({ title: 'Rename control', label: 'Name shown in Customize', value: e.label });
        if (name) editComp(clip.id, (n) => (n.essentials.find((x) => x.id === e.id).label = name));
      } },
      '-',
      { label: 'Remove this control', danger: true, onClick: () => editComp(clip.id, (n, c) => {
        removeHook(n, e.id);
        if (c.essentialValues?.[e.id] !== undefined) {
          const { [e.id]: _, ...rest } = c.essentialValues;
          c.essentialValues = rest;
        }
      }) },
    ]);

  return (
    <div className="ae-ec">
      {advanced && (
        <div className="hk-head">
          <span className="hk-head-title">Hooks</span>
          <span className="flex-1" />
          <button type="button" className="st-btn sm" onClick={addMediaHook} title="Make a video or image inside this pre-comp (at any depth) replaceable from here"><Plus className="w-3.5 h-3.5" />Media hook</button>
          <button type="button" className="ec-icon" onClick={(e) => openMenu(e, [{ label: 'Hook every video and image inside', onClick: hookAll }])} aria-label="More hook options" title="More"><MoreHorizontal className="w-4 h-4" /></button>
        </div>
      )}
      {!list.length && (
        <div className="ae-ec-empty">
          {advanced
            ? 'Nothing to customize yet. Add a media hook to replace a video or image inside, or right-click a property inside the pre-comp → Add to Essential Graphics.'
            : 'This pre-comp has nothing to customize yet. In Advanced mode, select it and add a Media hook in Effect Controls.'}
        </div>
      )}
      {list.map((e) => {
        const r = resolveEssential(clip.nested, e);
        const type = r?.entry.type;
        const overridden = e.id in values;
        const v = overridden ? values[e.id] : essentialDefault(clip.nested, e);
        if (type === 'media') return <MediaHookCard key={e.id} clip={clip} e={e} r={r} v={v} overridden={overridden} doc={doc} advanced={advanced} onMenu={rowMenu} />;
        return (
          <ControlRow key={e.id} clip={clip} e={e} r={r} v={v} overridden={overridden} doc={doc} advanced={advanced} onMenu={rowMenu} />
        );
      })}
    </div>
  );
}

function ControlRow({ clip, e, r, v, overridden, doc, advanced, onMenu }) {
  const type = r?.entry.type;
  const coalesce = `ess.${clip.id}.${e.id}`;
  const set = (x, c) => setValue(clip.id, e.id, x, c);
  let control;
  if (!r) control = <span className="ae-ec-note">Its layer was deleted</span>;
  else if (type === 'text') control = <textarea className="ae-ess-text" rows={Math.min(4, String(v ?? '').split('\n').length)} value={v ?? ''} onChange={(ev) => set(ev.target.value, coalesce)} aria-label={e.label} />;
  else if (type === 'color') control = <input type="color" className="ae-color" value={/^#[0-9a-f]{6}$/i.test(v) ? v : '#ffffff'} onChange={(ev) => set(ev.target.value, coalesce)} aria-label={e.label} />;
  else if (type === 'toggle') control = <label className="ae-check"><input type="checkbox" checked={!!v} onChange={(ev) => set(ev.target.checked)} />{v ? 'On' : 'Off'}</label>;
  else {
    const { width: W, height: H } = frameSize(doc.settings);
    const layer = r.layer;
    const prop = propsFor(layer, null).find((p) => p.keys.includes(r.entry.key)) || {};
    const box = layer.box || { x: 0, y: 0, w: 1, h: 1 };
    const u = units(r.entry.key, { W, H, rx: (box.x + box.w / 2) * W, ry: (box.y + box.h / 2) * H, fps: doc.settings.fps || 30 }, prop);
    control = <Scrub value={Number(v) || 0} units={u} onChange={(x) => set(x, coalesce)} />;
  }
  return (
    <div className="ae-ec-row" style={type === 'text' ? { alignItems: 'flex-start' } : undefined}>
      <span className="ae-ec-label" title={r?.path.length ? `${e.label} (in ${r.path.join(' › ')})` : e.label}>{e.label}</span>
      <span className="ae-ec-values">{control}</span>
      {overridden && <button type="button" className="ae-sw" title="Back to the template's value" onClick={() => resetValue(clip.id, e.id)}><RotateCcw className="w-3 h-3" /></button>}
      {advanced && <button type="button" className="ae-sw" title="Rename or remove" aria-label={`${e.label}: more`} onClick={(ev) => onMenu(ev, e)}><MoreHorizontal className="w-3 h-3" /></button>}
    </div>
  );
}

function MediaHookCard({ clip, e, r, v, overridden, doc, advanced, onMenu }) {
  const [over, setOver] = useState(false);
  if (!r) {
    return (
      <div className="hk-card" data-broken>
        <div className="hk-main"><Unlink className="w-4 h-4 opacity-60" /><span className="hk-label">{e.label}</span><span className="ae-ec-note">Its layer was deleted</span></div>
        {advanced && <button type="button" className="ae-sw" onClick={(ev) => onMenu(ev, e)} aria-label="More"><MoreHorizontal className="w-3 h-3" /></button>}
      </div>
    );
  }
  const media = doc.media.find((m) => m.id === v?.mediaId) || null;
  const fit = v?.fit || r.entry.fit || 'keep';
  const timing = v?.timing || r.entry.timing || 'trim';
  const isVideo = (media?.type || r.layer.kind) === 'video';
  const Icon = media?.type === 'image' ? ImageIcon : Film;
  const accept = (m) => VISUAL.includes(m.type);
  const replaceWith = (m) => setValue(clip.id, e.id, mediaValue(m, overridden ? v : null));
  const replace = async () => {
    const m = await pickMedia({ title: `Replace “${e.label}”`, subtitle: 'It takes this layer’s place inside the pre-comp, with its effects and animation.', accept: (x) => accept(x) && x.id !== v?.mediaId });
    if (m) replaceWith(m);
  };
  const setOpt = (patch) => {
    // an option on its own (no replacement yet): stored with the layer's own media
    const base = overridden ? v : media ? mediaValue(media) : null;
    if (!base) return;
    setValue(clip.id, e.id, { ...base, ...patch });
  };
  return (
    <div
      className="hk-card"
      data-over={over || undefined}
      onDragOver={(ev) => {
        if (![...ev.dataTransfer.types].includes(MEDIA_MIME)) return;
        ev.preventDefault();
        ev.dataTransfer.dropEffect = 'copy';
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(ev) => {
        setOver(false);
        const id = ev.dataTransfer.getData(MEDIA_MIME);
        const m = id && doc.media.find((x) => x.id === id);
        if (!m) return;
        ev.preventDefault();
        ev.stopPropagation();
        if (accept(m)) replaceWith(m);
        else S().notify('A media hook takes a video or an image', 'error');
      }}
    >
      <div className="hk-main">
        <button type="button" className="hk-thumb" onClick={replace} title="Replace">
          {media?.thumb ? <img src={media.thumb} alt="" draggable={false} /> : <Icon className="w-5 h-5 opacity-50" />}
          <span className="hk-thumb-over"><Replace className="w-4 h-4" /></span>
        </button>
        <div className="hk-text">
          <span className="hk-label" title={e.label}>{e.label}</span>
          <span className="hk-sub" title={media?.name}>{overridden ? media?.name || 'Missing media' : `${media?.name || r.layer.name || 'Layer media'} · original`}</span>
          {advanced && r.path.length > 0 && <span className="hk-path">in {r.path.join(' › ')}</span>}
        </div>
        <button type="button" className="st-btn sm hk-replace" onClick={replace}><Replace className="w-3.5 h-3.5" />Replace</button>
        {overridden && <button type="button" className="ae-sw" title="Back to the original media" aria-label="Back to the original media" onClick={() => resetValue(clip.id, e.id)}><RotateCcw className="w-3 h-3" /></button>}
        {advanced && <button type="button" className="ae-sw" aria-label={`${e.label}: more`} title="Rename or remove" onClick={(ev) => onMenu(ev, e)}><MoreHorizontal className="w-3 h-3" /></button>}
      </div>
      <div className="hk-opts">
        <span className="hk-opt-label">Fit</span>
        <div className="hk-chips" role="radiogroup" aria-label="Fit">
          {MEDIA_FITS.map(([id, label, about]) => (
            <button key={id} type="button" role="radio" aria-checked={fit === id} data-on={fit === id || undefined} title={about} onClick={() => setOpt({ fit: id })}>{label}</button>
          ))}
        </div>
      </div>
      {isVideo && (
        <div className="hk-opts">
          <span className="hk-opt-label">If shorter</span>
          <div className="hk-chips" role="radiogroup" aria-label="When the new video is shorter">
            {MEDIA_TIMINGS.map(([id, label, about]) => (
              <button key={id} type="button" role="radio" aria-checked={timing === id} data-on={timing === id || undefined} title={about} onClick={() => setOpt({ timing: id })}>{label}</button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
