'use client';
/*
 * Properties > Animate: ready-made animations for any clip with a picture (shared/studio/moves.js). The
 * tiles move by the same maths as the canvas. Pointing at one tries it on the preview; a click keeps it.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Ban, Copy, Diamond, Play } from 'lucide-react';
import { MOVES, MOVE_EASES, MOVE_LIMITS, MOVE_SLOTS, canMove, moveOf, moveTimes, movesAt, plainSlots, setMove } from '@framity/shared/studio/moves';
import { movesToKeyframes } from '@framity/shared/studio/moveKeys';
import { getPlayer } from '../../engine/player';
import { useT } from '../../i18n';
import { frameSize } from '../../model';
import { findClip, localTime, projectTimeOf } from '../../scope';
import { useOpenStudio as useStudio } from '../../store';
import { Select } from '../ui';
import { upd } from './common';
import { Card, Row } from './controls';

const S = () => useStudio.getState();
const calm = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---- on the canvas -------------------------------------------------------------------------------
let run = 0;
/** Play a clip's animation on the preview while the playhead stands still. */
function show(clip, slot, moves, once) {
  cancelAnimationFrame(run);
  const player = getPlayer(), now = localTime(clip, S().time);
  if (!player || S().playing || calm() || now < 0 || now > clip.duration) return;
  const test = { ...clip, moves }, times = moveTimes(test), def = moveOf(slot, moves[slot]?.id);
  if (!def) return stop();
  const from = slot === 'out' ? Math.max(0, times.out[0] - 0.25) : slot === 'hit' ? Math.max(0, (moves.hit.delay || 0) - 0.15) : slot === 'loop' ? moves.loop.delay || 0 : times.in[0];
  const len = slot === 'out' ? times.out[1] - from + 0.25 : slot === 'loop' ? Math.min(def.whole ? clip.duration : 60, once ? 3 : 60) : slot === 'hit' ? (moves.hit.dur ?? def.dur) + 0.5 : times.in[1] - from + 0.5;
  const t0 = performance.now();
  const step = (at) => {
    const t = (at - t0) / 1000;
    if (S().playing || (once && t > len)) return stop();
    const movesTime = from + (t % len);
    player.setTrial((doc) => ({ ...doc, clips: doc.clips.map((c) => (c.id === clip.id ? { ...c, moves, movesTime } : c)) }));
    run = requestAnimationFrame(step);
  };
  run = requestAnimationFrame(step);
}
function stop() {
  cancelAnimationFrame(run);
  getPlayer()?.setTrial(null);
}

// ---- the tiles --------------------------------------------------------------------------------------
const CUT = {
  left: (p) => `inset(0 0 0 ${100 - p}%)`, right: (p) => `inset(0 ${100 - p}% 0 0)`, up: (p) => `inset(${100 - p}% 0 0 0)`, down: (p) => `inset(0 0 ${100 - p}% 0)`,
  splitX: (p) => `inset(0 ${(100 - p) / 2}%)`, splitY: (p) => `inset(${(100 - p) / 2}% 0)`, circle: (p) => `circle(${p * 0.72}%)`,
};
const stripes = (p, down) => `polygon(${[0, 1, 2, 3].flatMap((i) => { const a = i * 25, b = a + p / 4; return (down ? [[0, a], [100, a], [100, b], [0, b], [0, a]] : [[a, 0], [b, 0], [b, 100], [a, 100], [a, 0]]).map(([x, y]) => `${x}% ${y}%`); }).join(',')})`;
function dress(el, v) {
  const s = el.style;
  if (!v) return s.removeProperty('transform'), s.removeProperty('opacity'), s.removeProperty('filter'), s.removeProperty('clip-path');
  s.transformOrigin = `${50 + 50 * (v.hx || 0)}% ${50 + 50 * (v.hy || 0)}%`;
  const jump = v.glitch ? Math.sin(performance.now() / 23) * v.glitch * 0.04 : 0;
  s.transform = `perspective(120px) translate(${v.x * 84 + jump}px, ${v.y * 56}px) rotate(${v.r}deg) rotateX(${v.rx || 0}deg) rotateY(${v.ry || 0}deg) scale(${v.sx}, ${v.sy}) skewX(${v.wave ? Math.sin(((v.phase || 0) * Math.PI) / 180) * 9 : 0}deg)`;
  s.opacity = v.o;
  const blur = (v.blur || 0) * 0.13 + (v.zoomBlur || 0) * 0.08;
  s.filter = `${blur > 0.1 ? `blur(${blur.toFixed(2)}px) ` : ''}${v.flash ? `brightness(${1 + v.flash * 4}) ` : ''}${v.glow ? `drop-shadow(0 0 ${v.glow * 6}px currentColor) ` : ''}${v.glitch ? `hue-rotate(${v.glitch}deg)` : ''}` || 'none';
  const cut = v.cuts?.[0];
  s.clipPath = cut ? (cut[0].startsWith('blinds') ? stripes(cut[1] * 100, cut[0] === 'blindsY') : CUT[cut[0]](cut[1] * 100)) : '';
}

/** What a tile shows at a time: the animation, a rest, and again. */
function sample(slot, def, sec) {
  const dur = Math.min(def.dur || 2, 1.4), rest = 0.9, whole = slot === 'loop' ? 1e6 : dur + rest;
  const clip = { duration: slot === 'loop' && !def.whole ? 1e6 : whole, moves: { [slot]: { id: def.id, ...(slot === 'loop' ? {} : { dur }), ...(slot === 'hit' ? { delay: 0.2 } : {}) } } };
  if (def.whole) { clip.duration = 3; return movesAt(clip, sec % 3); }
  return movesAt(clip, slot === 'loop' ? sec : sec % whole);
}

function Tiles({ slot, value, text, onPick, onTry }) {
  const t = useT(), box = useRef(null), items = useRef(new Map());
  useEffect(() => {
    if (calm()) return undefined;
    const seen = new Set(), list = items.current;
    const io = new IntersectionObserver((es) => es.forEach((e) => (e.isIntersecting ? seen.add(e.target.dataset.id) : seen.delete(e.target.dataset.id))));
    for (const el of box.current.querySelectorAll('[data-id]')) io.observe(el);
    let raf = 0, last = 0;
    const tick = (now) => {
      raf = requestAnimationFrame(tick);
      if (now - last < 30 || document.hidden || S().playing) return; // playback has the power to itself
      last = now;
      for (const id of seen) { const el = list.get(id), def = moveOf(slot, id); if (el && def) dress(el, sample(slot, def, now / 1000)); }
    };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); io.disconnect(); };
  }, [slot]);
  const wait = useRef(0);
  const point = (id) => (e) => { if (e.pointerType !== 'mouse') return; clearTimeout(wait.current); wait.current = setTimeout(() => onTry(id), 160); };
  const leave = () => { clearTimeout(wait.current); stop(); };
  useEffect(() => leave, []);
  return (
    <div className="st-mv-grid" ref={box} onPointerLeave={leave} role="group" aria-label={t(MOVE_SLOTS.find(([id]) => id === slot)[1])}>
      <button type="button" className="st-mv" aria-pressed={!value} onPointerEnter={leave} onClick={() => onPick(null)}><span className="st-mv-pic"><Ban className="w-4 h-4" /></span><i>{t('None')}</i></button>
      {MOVES[slot].map((m) => (
        <button key={m.id} type="button" className="st-mv" data-id={m.id} aria-pressed={value === m.id} title={t(m.name)} onPointerEnter={point(m.id)} onClick={() => { clearTimeout(wait.current); onPick(m.id); }}>
          <span className="st-mv-pic" aria-hidden="true"><b data-pic={!text || undefined} ref={(el) => { if (el) items.current.set(m.id, el); else items.current.delete(m.id); }}>{text ? 'Aa' : ''}</b></span>
          <i>{t(m.name)}</i>
        </button>
      ))}
    </div>
  );
}

export function MovesCard({ clip }) {
  const t = useT();
  const [slot, setSlot] = useState(() => MOVE_SLOTS.find(([id]) => clip.moves?.[id])?.[0] || 'in');
  const count = useStudio((s) => s.selection.length);
  const set = clip.moves?.[slot], def = set && moveOf(slot, set.id);
  const plain = useMemo(() => plainSlots(clip), [clip]);
  const mine = () => findClip(S().doc, clip.id) || clip;
  const with_ = (id) => ({ ...clip.moves, [slot]: { ...(set?.id === id ? set : {}), id } });
  const pick = (id) => {
    stop();
    upd(clip, (c) => setMove(c, slot, id && (set?.id === id ? set : { id, ...(slot === 'hit' && set ? { delay: set.delay, every: set.every } : {}) })));
    if (!id) return;
    const at = localTime(clip, S().time);
    if (!S().playing && (at < 0 || at > clip.duration)) S().setTime(projectTimeOf(clip, clip.duration / 2));
    show(mine(), slot, with_(id), true);
  };
  const change = (patch) => upd(clip, (c) => setMove(c, slot, { ...c.moves?.[slot], ...patch }), `moves.${slot}.${Object.keys(patch)[0]}`);
  const toAll = () => {
    const ids = S().selection;
    S().commit((d) => { for (const id of ids) { const c = findClip(d, id); if (canMove(c) && c.id !== clip.id) for (const [s] of MOVE_SLOTS) setMove(c, s, clip.moves?.[s]); } });
    S().notify(t('Every selected clip has this animation now'));
  };
  const toKeys = () => {
    stop();
    const { width: W, height: H } = frameSize(S().doc.settings), fps = S().doc.settings.fps || 30;
    let left = false;
    upd(clip, (c) => { movesToKeyframes(c, { fps, W, H }); left = !!c.moves; });
    S().notify(t(left ? 'Keyframes added. Blurs, wipes and 3D stay as an animation.' : 'Keyframes added'));
  };
  const durMax = slot === 'loop' ? MOVE_LIMITS.loopDur[1] : Math.min(MOVE_LIMITS.dur[1], Math.max(0.2, clip.duration));
  return (
    <>
      <Card id="moves" title={t('Animation')} defaultOpen summary={MOVE_SLOTS.filter(([id]) => clip.moves?.[id]).map(([id]) => t(moveOf(id, clip.moves[id].id)?.name || '')).join(', ')}
        info="Point at a tile to try it on the preview, click to keep it. It stays right when you trim the clip, and your own keyframes are not touched.">
        <div className="st-seg !flex" role="tablist">
          {MOVE_SLOTS.map(([id, name]) => (
            <button key={id} type="button" role="tab" aria-pressed={slot === id} aria-selected={slot === id} className="flex-1 !h-7 !text-[12px] !px-1" onClick={() => { stop(); setSlot(id); }}>
              {t(name)}{clip.moves?.[id] && <span className="ml-1 inline-block w-1.5 h-1.5 rounded-full align-middle" style={{ background: 'var(--s-accent)' }} />}
            </button>
          ))}
        </div>
        <Tiles key={slot} slot={slot} value={set?.id} text={clip.kind === 'text'} onPick={pick} onTry={(id) => show(clip, slot, with_(id))} />
      </Card>
      {def && (
        <Card id="moves.set" title={t(def.name)} defaultOpen summary={def.whole ? '' : `${Math.round((set.dur ?? def.dur) * 100) / 100}s`}>
          {!def.whole && <Row label={slot === 'loop' ? 'One round' : 'Length'} value={set.dur ?? def.dur} min={0.1} max={durMax} step={0.05} suffix="s" onChange={(v) => change({ dur: v })} />}
          {!def.plain && <Row label="Strength" value={Math.round((set.power ?? 1) * 100)} min={10} max={200} step={5} suffix="%" onChange={(v) => change({ power: v / 100 })} />}
          {def.dirs && (
            <div className="st-row">
              <span className="st-name">{t('Direction')}</span>
              <div className="st-seg flex-1 !flex" role="group" aria-label={t('Direction')}>
                {def.dirs.map((name, i) => <button key={name} type="button" aria-pressed={(set.dir === -1) === (i === 1)} className="flex-1 !h-7 !text-[12px]" onClick={() => change({ dir: i ? -1 : 1 })}>{t(name)}</button>)}
              </div>
            </div>
          )}
          {(slot === 'in' || slot === 'out') && <Select label="Smoothness" value={set.ease || ''} onChange={(v) => change({ ease: v })} options={MOVE_EASES.map(([id, name]) => [id, t(name)])} />}
          <Row label={slot === 'hit' ? 'Starts after' : slot === 'out' ? 'Ends early' : 'Delay'} value={set.delay || 0} min={0} max={Math.max(0.1, Math.round(clip.duration * 10) / 10)} step={0.05} suffix="s" onChange={(v) => change({ delay: v })} />
          {slot === 'hit' && <Row label="Again every" value={set.every || 0} min={0} max={10} step={0.1} suffix="s" onChange={(v) => change({ every: v })} />}
          <div className="flex flex-wrap gap-1.5 pt-1">
            <button type="button" className="st-btn sm" onClick={() => show(mine(), slot, clip.moves, true)}><Play className="w-3.5 h-3.5" />{t('Play it')}</button>
            {count > 1 && <button type="button" className="st-btn sm" onClick={toAll}><Copy className="w-3.5 h-3.5" />{t('Apply to all selected')}</button>}
            {plain.length > 0 && <button type="button" className="st-btn sm" title={t('For full control: every step becomes a keyframe you can move')} onClick={toKeys}><Diamond className="w-3.5 h-3.5" />{t('Turn into keyframes')}</button>}
          </div>
        </Card>
      )}
    </>
  );
}
