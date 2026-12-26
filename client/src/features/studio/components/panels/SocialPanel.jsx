'use client';

/*
 * Libraries -> Social: subscribe buttons, follow cards, comments, messages and calls to action
 * (engine/socialKit.js). "Your details" are filled in once, kept on this device, and are then in every
 * template; each can still be changed in Properties after it was added.
 */
import { useEffect, useMemo, useState } from 'react';
import { AtSign, ChevronDown, ImagePlus, X } from 'lucide-react';
import { MOTION, MOTION_BY_ID } from '../../engine/motion';
import { makePhoto } from '../../engine/photo';
import { SOCIAL_GROUPS } from '../../engine/socialKit';
import { useT } from '../../i18n';
import { useOpenStudio as useStudio } from '../../store';
import { pickFiles } from '../ui';
import { ChipRow, LibrarySearch } from './LibraryHeader';
import { Tile, addMotion, useHover } from './MotionPanels';

const SOCIAL = MOTION.filter((g) => g.group === 'Social');
const KEY = 'framity:social:me', EMPTY = { name: '', handle: '', photo: '', color: '' };
const WORDS = { subscribe: 'channel button bell youtube', follow: 'button profile qr', like: 'heart comment share save reply', profile: 'name handle account story live', messages: 'chat phone notification call email reminder', actions: 'cta tap swipe link order shop part' };

/** What of "your details" a graphic has a place for. Its own example stays where nothing was filled in. */
function mine(g, me) {
  const has = (k) => g.params.some((p) => p[0] === k), out = {}, at = me.handle.trim() && `@${me.handle.trim().replace(/^@+/, '')}`;
  // (a comment, a message or a call is from somebody else)
  const other = ['commentBubble', 'replyComment', 'typing', 'incomingCall', 'notification', 'chat'].includes(g.id);
  if (has('name') && me.name.trim() && !other) out.name = me.name.trim();
  if (has('handle') && at && !other) out.handle = at;
  if (g.id === 'accounts' && at) out.list = g.defaults.list.replace('@yourhandle', at);
  if (has('photo') && me.photo && !other) out.photo = me.photo;
  if (me.color) for (const k of ['color', 'accent']) if (g.params.some((p) => p[0] === k && p[1] === 'color') && !(k === 'color' && ['#ffffff', '#111111'].includes(g.defaults.color))) { out[k] = me.color; break; }
  return out;
}


export function SocialPanel() {
  const t = useT();
  const [query, setQuery] = useState(''), [group, setGroup] = useState('all'), [me, setMe] = useState(EMPTY), [open, setOpen] = useState(false);
  const [hovered, hover] = useHover();
  const selected = useStudio((s) => { const c = s.doc?.clips.find((x) => x.id === s.selection.at(-1)); return c?.kind === 'motion' && MOTION_BY_ID[c.motion?.type]?.group === 'Social' ? MOTION_BY_ID[c.motion.type].name : null; });
  useEffect(() => { try { setMe({ ...EMPTY, ...JSON.parse(localStorage.getItem(KEY)) }); } catch { /* nothing kept */ } }, []);
  const keep = (part) => setMe((was) => { const next = { ...was, ...part }; try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* full or private */ } return next; });
  const choose = async () => {
    const [file] = (await pickFiles({ accept: 'image/*' })) || [];
    if (!file) return;
    try { keep({ photo: await makePhoto(file) }); } catch { useStudio.getState().notify(t('This picture could not be read. Try a JPG or PNG.'), 'error'); }
  };
  const fields = useMemo(() => new Map(SOCIAL.map((g) => [g.id, mine(g, me)])), [me]);
  const q = query.trim().toLowerCase();
  const sections = SOCIAL_GROUPS.filter(([id]) => q || group === 'all' || group === id)
    .map(([id, name]) => [id, name, SOCIAL.filter((g) => g.sub === id && (!q || `${g.name} ${name} ${WORDS[id]}`.toLowerCase().includes(q)))]).filter(([, , list]) => list.length);
  const filled = me.name || me.handle || me.photo || me.color;
  return (
    <div className="st-scroll h-full">
      <div className="lib-head">
        <LibrarySearch value={query} onChange={setQuery} placeholder={t('Search subscribe, follow, comment…')} label={t('Search social graphics')} />
        <ChipRow items={[['all', t('All')], ...SOCIAL_GROUPS.map(([id, name]) => [id, t(name)])]} value={q ? null : group} onPick={(id) => { setGroup(id); setQuery(''); }} />
        {selected && <div className="lib-selected"><span className="st-fx-dot on" /><span className="flex-1 min-w-0 truncate"><b>{selected}</b> {t('selected: change its words and colours in Properties')}</span></div>}
      </div>
      <div className="st-me" data-open={open || undefined}>
        <button type="button" className="st-me-head" aria-expanded={open} onClick={() => setOpen(!open)}>
          { }
          <span className="st-me-face">{me.photo ? <img src={me.photo} alt="" /> : <AtSign className="w-3.5 h-3.5" />}</span>
          <span className="flex-1 min-w-0 truncate">{me.name || me.handle || t('Your name and picture')}</span>
          <em>{filled ? t('Change') : t('Fill in once')}</em><ChevronDown className="w-3.5 h-3.5" />
        </button>
        {open && (
          <div className="st-me-body">
            <label><span>{t('Name')}</span><input className="st-input" value={me.name} maxLength={60} placeholder={t('Your Name')} onChange={(e) => keep({ name: e.target.value })} onKeyDown={(e) => e.stopPropagation()} /></label>
            <label><span>{t('Handle')}</span><input className="st-input" value={me.handle} maxLength={60} placeholder="@yourhandle" onChange={(e) => keep({ handle: e.target.value })} onKeyDown={(e) => e.stopPropagation()} /></label>
            <div className="st-me-row">
              <button type="button" className="st-btn sm" onClick={choose}><ImagePlus className="w-3.5 h-3.5" />{me.photo ? t('Another picture') : t('Picture')}</button>
              {me.photo && <button type="button" className="st-btn ghost sm icon" aria-label={t('Remove the picture')} title={t('Remove the picture')} onClick={() => keep({ photo: '' })}><X className="w-3.5 h-3.5" /></button>}
              <label className="st-me-color"><span>{t('Colour')}</span><input type="color" value={me.color || '#ff2d55'} onChange={(e) => keep({ color: e.target.value })} /></label>
              {me.color && <button type="button" className="st-btn ghost sm" onClick={() => keep({ color: '' })}>{t('Own colours')}</button>}
            </div>
            <p>{t('Used in every template you add from here. Kept on this device.')}</p>
          </div>
        )}
      </div>
      {sections.map(([id, name, list]) => (
        <section key={id} className="st-mg-section">
          <h4><span className="flex-1">{t(name)}</span><span className="st-acc-count">{list.length}</span></h4>
          <div className="st-mg-grid">
            {list.map((g) => <Tile key={g.id} id={g.id} type={g.id} overrides={fields.get(g.id)} name={t(g.name)} hot={g.hot} full={g.full} dur={g.dur} live playing={hovered === g.id} hover={hover} onAdd={() => addMotion(g.id, structuredClone(fields.get(g.id)), t(g.name))} />)}
          </div>
        </section>
      ))}
      {!sections.length && <p className="st-label py-6 text-center">{t('Nothing found for')} “{query.trim()}”</p>}
    </div>
  );
}
