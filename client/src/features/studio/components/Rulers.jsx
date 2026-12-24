'use client';

/*
 * Rulers along the viewer and the guides pulled out of them (@framity/shared/studio/guideLines).
 * Drag from a ruler: a new guide. Drag a guide: move it, off the picture: gone. Double-click: type
 * where it goes. Layers snap to them while they show.
 */
import { useEffect, useRef, useState } from 'react';
import { putGuide } from '@framity/shared/studio/guideLines';
import { frameSize } from '../model';
import { useOpenStudio as useStudio } from '../store';
import { askText } from './ui';

const S = () => useStudio.getState();
export const RULER = 18; // px
const pct = (v) => `${v * 100}%`;
const STEPS = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000];

export const guidesShown = (prefs) => prefs.guideLines !== false;

const sideOf = (axis) => frameSize(S().doc.settings)[axis === 'x' ? 'width' : 'height'];

/** Follow the pointer with a guide until it is let go. id: an existing one; else it is made on the way in. */
function dragGuide(e, axis, id = null) {
  if (e.button !== 0) return;
  e.preventDefault();
  e.stopPropagation();
  const frame = e.currentTarget.closest('.st-viewer-wrap').querySelector('.st-frame');
  const size = sideOf(axis);
  let shown = id, at = null;
  const place = (ev) => {
    const r = frame.getBoundingClientRect();
    at = axis === 'x' ? (ev.clientX - r.left) / r.width : (ev.clientY - r.top) / r.height;
    // whole pixels of the project
    at = Math.round(at * size) / size;
    if (at < 0 || at > 1) {
      if (!id && shown) (S().mutate((d) => putGuide(d, { id: shown, axis, at: -1 })), (shown = null));
      return;
    }
    S().mutate((d) => { shown = putGuide(d, { id: shown, axis, at }); });
  };
  S().checkpoint();
  const up = () => {
    window.removeEventListener('pointermove', place);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', up);
    if (id && at !== null && (at < 0 || at > 1)) S().mutate((d) => putGuide(d, { id, axis, at }));
  };
  window.addEventListener('pointermove', place);
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', up);
}

export async function typeGuide(axis, id = null) {
  const size = sideOf(axis);
  const now = id && S().doc.guideLines?.find((g) => g.id === id);
  const v = await askText({
    title: id ? 'Move the guide' : axis === 'x' ? 'New vertical guide' : 'New horizontal guide', label: `Pixels from the ${axis === 'x' ? 'left' : 'top'} (0 to ${size})`,
    value: String(Math.round((now?.at ?? 0.5) * size * 100) / 100), confirmLabel: id ? 'Move' : 'Add',
    validate: (t) => (t.trim() !== '' && Number(t) >= 0 && Number(t) <= size ? null : `A number from 0 to ${size}`),
  });
  if (v !== null && v !== undefined) S().commit((d) => putGuide(d, { id, axis, at: Number(v) / size }));
}

/** The guides over the picture (inside the frame). */
export function GuideLines() {
  const lines = useStudio((s) => s.doc.guideLines);
  const on = useStudio((s) => guidesShown(s.prefs));
  const locked = useStudio((s) => !!s.prefs.guidesLocked);
  if (!on || !lines?.length) return null;
  return lines.map((g) => (
    <div key={g.id} className="st-guideline" data-axis={g.axis} data-locked={locked || undefined} style={g.axis === 'x' ? { left: pct(g.at) } : { top: pct(g.at) }}
      title={`${Math.round(g.at * sideOf(g.axis))} px · drag to move, off the picture to remove, double-click to type`}
      onPointerDown={(e) => dragGuide(e, g.axis, g.id)} onDoubleClick={(e) => (e.stopPropagation(), typeGuide(g.axis, g.id))} />
  ));
}

export const guideMenuItems = () => {
  const { prefs, doc } = S();
  const has = !!doc.guideLines?.length;
  return [
    { label: `${prefs.rulers ? '✓  ' : '    '}Rulers`, onClick: () => S().setPref('rulers', !prefs.rulers) },
    { label: `${has && guidesShown(prefs) ? '✓  ' : '    '}Guides`, items: [
      { label: guidesShown(prefs) ? 'Hide guides' : 'Show guides', disabled: !has, onClick: () => S().setPref('guideLines', !guidesShown(prefs)) },
      { label: prefs.guidesLocked ? 'Unlock guides' : 'Lock guides', disabled: !has, onClick: () => S().setPref('guidesLocked', !prefs.guidesLocked) },
      '-',
      { label: 'New vertical guide…', onClick: () => typeGuide('x') },
      { label: 'New horizontal guide…', onClick: () => typeGuide('y') },
      '-',
      { label: 'Remove all guides', disabled: !has, onClick: () => S().commit((d) => { d.guideLines = []; }) },
    ] },
  ];
};

/** win: the open composition's window on the canvas (its own top-left counts as 0). */
export function Rulers({ viewer, box, win }) {
  const top = useRef(null), left = useRef(null);
  const settings = useStudio((s) => s.doc.settings);
  const { width: W, height: H } = frameSize(settings);
  const [, again] = useState(0);
  useEffect(() => {
    const el = viewer.current;
    if (!el) return undefined;
    const bump = () => again((n) => n + 1);
    const ro = new ResizeObserver(bump);
    ro.observe(el);
    el.addEventListener('scroll', bump, { passive: true });
    return () => { ro.disconnect(); el.removeEventListener('scroll', bump); };
  }, [viewer]);
  useEffect(() => {
    const frame = viewer.current?.querySelector('.st-frame');
    if (!frame) return;
    const fr = frame.getBoundingClientRect();
    const draw = (c, across) => {
      const cr = c.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
      const zoom = cr.width / c.offsetWidth || 1; // the editor is drawn a little smaller than its CSS says
      c.width = Math.round(cr.width * dpr);
      c.height = Math.round(cr.height * dpr);
      const g = c.getContext('2d');
      g.scale(dpr * zoom, dpr * zoom);
      const css = getComputedStyle(c);
      g.fillStyle = g.strokeStyle = css.color;
      g.font = '9px system-ui, sans-serif';
      const length = across ? c.offsetWidth : c.offsetHeight;
      const size = across ? W : H;
      const per = (across ? fr.width : fr.height) / zoom / size; // screen px for a project px
      const zero = ((across ? fr.left - cr.left : fr.top - cr.top) / zoom) + (win ? (across ? win.x : win.y) * size * per : 0);
      const step = STEPS.find((s) => s * per >= 46) || 10000, small = step / (step % 4 === 0 && step > 4 ? 4 : 5);
      g.beginPath();
      for (let v = Math.ceil(-zero / per / small) * small; zero + v * per <= length; v += small) {
        const at = Math.round(zero + v * per) + 0.5, main = Math.abs(v / step - Math.round(v / step)) < 1e-6;
        const len = main ? RULER : 5;
        if (across) { g.moveTo(at, RULER); g.lineTo(at, RULER - len); } else { g.moveTo(RULER, at); g.lineTo(RULER - len, at); }
        if (!main) continue;
        if (across) g.fillText(String(Math.round(v)), at + 3, 9);
        else { g.save(); g.translate(9, at - 3); g.rotate(-Math.PI / 2); g.fillText(String(Math.round(v)), 0, 0); g.restore(); }
      }
      g.globalAlpha = 0.5;
      g.stroke();
    };
    draw(top.current, true);
    draw(left.current, false);
  });
  return (
    <>
      <canvas ref={top} className="st-ruler-c" data-axis="y" title="Drag down for a horizontal guide" onPointerDown={(e) => dragGuide(e, 'y')} data-box={box.w} />
      <canvas ref={left} className="st-ruler-c" data-axis="x" title="Drag right for a vertical guide" onPointerDown={(e) => dragGuide(e, 'x')} />
      <div className="st-ruler-corner" />
    </>
  );
}
