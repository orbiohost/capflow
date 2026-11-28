'use client';

/*
 * Inspector editor for region highlight maps: a list of highlights (country, city area or a
 * custom region), each with its own colour and label. Custom regions are drawn on a small
 * interactive map: click to add points, drag them, right-click to remove, scroll to zoom,
 * drag the map to pan.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Building2, Flag, Maximize2, Minus, PenTool, Plus, Trash2, Undo2, X } from 'lucide-react';
import { PLACES, countryNames, findCountry, findPlace, mapData, mercLat, mercX, mercY, onMapData } from '../../engine/mapData';
import { Btn, ColorInput, Dropdown, NumberBox, Section, Slider } from '../ui';
import { upd } from './common';

const KINDS = [['country', 'Country', Flag], ['city', 'City', Building2], ['custom', 'Custom', PenTool]];
const PALETTE = ['#ff6b35', '#30d158', '#0a84ff', '#ff375f', '#ffd60a', '#bf5af2', '#64d2ff', '#ff9f0a'];

function useMapReady() {
  const [ready, setReady] = useState(!!mapData());
  useEffect(() => onMapData(() => setReady(true)), []);
  return ready;
}

const placeOptions = (() => {
  const groups = new Map();
  for (const [name, country] of PLACES) {
    if (!groups.has(country)) groups.set(country, []);
    groups.get(country).push([name, name]);
  }
  return [...groups].map(([group, options]) => ({ group, options }));
})();

export function RegionEditor({ clip }) {
  const ready = useMapReady();
  const list = clip.motion.highlights || [];
  const countries = useMemo(() => (ready ? countryNames().map((n) => [n, n]) : []), [ready]);
  const change = (fn, key) => upd(clip, (c) => {
    c.motion.highlights = (c.motion.highlights || []).map((h) => ({ ...h, points: h.points ? h.points.map((q) => [...q]) : h.points }));
    fn(c.motion.highlights);
  }, key);
  const add = (kind) => change((hs) => {
    const color = PALETTE[hs.length % PALETTE.length];
    if (kind === 'country') hs.push({ kind, name: 'France', label: 'FRANCE', color });
    else if (kind === 'city') hs.push({ kind, name: 'Mumbai', label: 'Mumbai', lat: 19.076, lon: 72.8777, radius: 40, color });
    else hs.push({ kind, name: 'My region', label: 'My region', color, points: [] });
  });
  const move = (i, d) => change((hs) => {
    const j = i + d;
    if (j >= 0 && j < hs.length) [hs[i], hs[j]] = [hs[j], hs[i]];
  });

  return (
    <Section title="Highlights" info="Each highlight lights up in order (see First reveal and Gap between below). Mix countries, city areas and regions you draw yourself.">
      <div className="flex flex-col gap-2">
        {list.map((h, i) => {
          const set = (k, v, key) => change((hs) => (hs[i][k] = v), key);
          const missing = h.kind === 'country' && ready && !findCountry(h.name);
          return (
            <div key={i} className="st-rg-card" style={{ '--rg': h.color || '#ff6b35' }}>
              <div className="flex items-center gap-1.5">
                <span className="st-rg-index">{i + 1}</span>
                <div className="st-rg-kinds">
                  {KINDS.map(([id, label, Icon]) => (
                    <button key={id} type="button" aria-pressed={h.kind === id} title={label} onClick={() => {
                      if (h.kind === id) return;
                      change((hs) => {
                        const c = hs[i];
                        c.kind = id;
                        if (id === 'city' && !Number.isFinite(c.lat)) Object.assign(c, { name: 'Mumbai', label: c.label || 'Mumbai', lat: 19.076, lon: 72.8777, radius: 40 });
                        if (id === 'custom' && !c.points) c.points = [];
                        if (id === 'country' && !findCountry(c.name)) Object.assign(c, { name: 'India', label: c.label || 'INDIA' });
                      });
                    }}>
                      <Icon className="w-3 h-3" />{label}
                    </button>
                  ))}
                </div>
                <span className="flex-1" />
                <button type="button" className="st-btn ghost icon sm" title="Earlier" disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp className="w-3.5 h-3.5" /></button>
                <button type="button" className="st-btn ghost icon sm" title="Later" disabled={i === list.length - 1} onClick={() => move(i, 1)}><ArrowDown className="w-3.5 h-3.5" /></button>
                <button type="button" className="st-btn ghost icon sm" title="Remove" onClick={() => change((hs) => hs.splice(i, 1))}><X className="w-3.5 h-3.5" /></button>
              </div>

              {h.kind === 'country' && (
                <div className="st-row mt-1.5">
                  <span className="st-label w-[64px] shrink-0">Country</span>
                  {ready ? (
                    <Dropdown className="flex-1 min-w-0" value={findCountry(h.name)?.name || h.name} options={countries} searchable ariaLabel="Country" onChange={(v) => change((hs) => {
                      const prevAuto = !hs[i].label || hs[i].label.toUpperCase() === String(hs[i].name).toUpperCase();
                      hs[i].name = String(v);
                      if (prevAuto) hs[i].label = String(v).toUpperCase();
                    })} />
                  ) : <span className="st-label">Loading countries…</span>}
                </div>
              )}
              {missing && <p className="st-label mt-1" style={{ color: 'var(--s-danger)' }}>“{h.name}” is not on the map: pick it from the list.</p>}

              {h.kind === 'city' && (
                <>
                  <div className="st-row mt-1.5">
                    <span className="st-label w-[64px] shrink-0">City</span>
                    <Dropdown className="flex-1 min-w-0" value={findPlace(h.name) ? h.name : ''} placeholder="Custom location" options={placeOptions} searchable ariaLabel="City" onChange={(v) => {
                      const p = findPlace(String(v));
                      if (p) change((hs) => Object.assign(hs[i], { name: p[0], label: p[0], lat: p[2], lon: p[3] }));
                    }} />
                  </div>
                  <div className="st-row">
                    <span className="st-label w-[64px] shrink-0">Lat, lon</span>
                    <NumberBox value={h.lat} width={70} onChange={(v) => set('lat', Math.max(-85, Math.min(85, v)))} />
                    <NumberBox value={h.lon} width={70} onChange={(v) => set('lon', ((((v + 180) % 360) + 360) % 360) - 180)} />
                  </div>
                  <Slider label="Radius" value={h.radius || 25} min={1} max={600} step={1} suffix=" km" onChange={(v) => set('radius', v, `hl.${i}.radius`)} />
                </>
              )}

              {h.kind === 'custom' && (
                <RegionDrawer points={h.points || []} color={h.color || '#ff6b35'} onChange={(pts) => set('points', pts)} />
              )}

              <div className="st-row mt-1">
                <span className="st-label w-[64px] shrink-0">Label</span>
                <input className="st-input" value={h.label ?? ''} placeholder="Shown on the map" onChange={(e) => set('label', e.target.value, `hl.${i}.label`)} />
              </div>
              <ColorInput label="Colour" value={h.color || '#ff6b35'} onChange={(v) => set('color', v, `hl.${i}.color`)} />
            </div>
          );
        })}
        {!list.length && <p className="st-label text-center py-2">Nothing highlighted yet. Add one below.</p>}
      </div>
      <div className="grid grid-cols-3 gap-1 mt-2">
        {KINDS.map(([id, label, Icon]) => (
          <Btn key={id} size="sm" disabled={list.length >= 12} onClick={() => add(id)}><Icon className="w-3.5 h-3.5" />{label}</Btn>
        ))}
      </div>
    </Section>
  );
}

// ---- the drawing map -----------------------------------------------------------------------------

const CW = 280, CH = 190;

function viewFor(points) {
  if (points.length) {
    const xs = points.map((q) => mercX(q[1])), ys = points.map((q) => mercY(q[0]));
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const s = Math.min((CW * 0.7) / Math.max(x1 - x0, 0.002), (CH * 0.7) / Math.max(y1 - y0, 0.002));
    return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, s: Math.min(s, CW / 0.002) };
  }
  // India, a good first guess for this app's creators; the place picker moves it anywhere
  return { x: mercX(79), y: mercY(22), s: CW / 0.12 };
}

function RegionDrawer({ points, color, onChange }) {
  const ref = useRef(null);
  const ready = useMapReady();
  const [view, setView] = useState(() => viewFor(points));
  const [live, setLive] = useState(null); // points while dragging one
  const drag = useRef(null);
  const pts = live || points;

  const toScreen = (lat, lon, v = view) => [(mercX(lon) - v.x) * v.s + CW / 2, (mercY(lat) - v.y) * v.s + CH / 2];
  const toGeo = (sx, sy) => {
    const wx = view.x + (sx - CW / 2) / view.s, wy = Math.max(0.001, Math.min(0.999, view.y + (sy - CH / 2) / view.s));
    const lon = ((((wx * 360 - 180) + 180) % 360) + 360) % 360 - 180;
    return [Math.round(mercLat(wy) * 1e4) / 1e4, Math.round(lon * 1e4) / 1e4];
  };

  // draw
  useEffect(() => {
    const c = ref.current;
    const ctx = c?.getContext('2d');
    if (!ctx) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    c.width = CW * dpr;
    c.height = CH * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#0d1b30';
    ctx.fillRect(0, 0, CW, CH);
    const data = mapData();
    if (data) {
      ctx.save();
      ctx.translate(CW / 2, CH / 2);
      ctx.scale(view.s, view.s);
      ctx.translate(-view.x, -view.y);
      for (const k of [-1, 0, 1]) {
        ctx.translate(k, 0);
        ctx.fillStyle = '#26364f';
        ctx.fill(data.land);
        ctx.strokeStyle = 'rgba(150,180,230,0.35)';
        ctx.lineWidth = 0.8 / view.s;
        ctx.stroke(data.borders);
        ctx.translate(-k, 0);
      }
      ctx.restore();
    }
    const sp = pts.map(([la, lo]) => toScreen(la, lo));
    if (sp.length) {
      ctx.beginPath();
      sp.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      if (sp.length > 2) {
        ctx.closePath();
        ctx.globalAlpha = 0.35;
        ctx.fillStyle = color;
        ctx.fill();
        ctx.globalAlpha = 1;
      }
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.lineJoin = 'round';
      ctx.stroke();
      sp.forEach(([x, y], i) => {
        ctx.beginPath();
        ctx.arc(x, y, i === 0 ? 5.5 : 4.5, 0, Math.PI * 2);
        ctx.fillStyle = '#fff';
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = color;
        ctx.stroke();
      });
    }
    if (!data) {
      ctx.fillStyle = 'rgba(255,255,255,0.7)';
      ctx.font = '600 12px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Loading map…', CW / 2, CH / 2);
    }
  }, [view, pts, color, ready]); // eslint-disable-line react-hooks/exhaustive-deps

  // wheel zoom around the cursor (non-passive, so the panel doesn't scroll)
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const onWheel = (e) => {
      e.preventDefault();
      const r = c.getBoundingClientRect();
      const mx = ((e.clientX - r.left) / r.width) * CW, my = ((e.clientY - r.top) / r.height) * CH;
      setView((v) => {
        const k = Math.exp(-e.deltaY * 0.0015);
        const s = Math.max(CH, Math.min(CW / 0.0008, v.s * k));
        const wx = v.x + (mx - CW / 2) / v.s, wy = v.y + (my - CH / 2) / v.s;
        return { s, x: wx - (mx - CW / 2) / s, y: wy - (my - CH / 2) / s };
      });
    };
    c.addEventListener('wheel', onWheel, { passive: false });
    return () => c.removeEventListener('wheel', onWheel);
  }, []);

  const local = (e) => {
    const r = ref.current.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * CW, ((e.clientY - r.top) / r.height) * CH];
  };
  const hit = (x, y) => pts.findIndex(([la, lo]) => {
    const [px, py] = toScreen(la, lo);
    return Math.hypot(px - x, py - y) < 9;
  });

  const onDown = (e) => {
    if (e.button === 2) return;
    const [x, y] = local(e);
    const i = hit(x, y);
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = i >= 0 ? { kind: 'point', i, moved: false } : { kind: 'pan', x, y, view, moved: false };
  };
  const onMove = (e) => {
    const d = drag.current;
    if (!d) return;
    const [x, y] = local(e);
    if (d.kind === 'point') {
      d.moved = true;
      const next = pts.map((q) => [...q]);
      next[d.i] = toGeo(x, y);
      setLive(next);
    } else {
      if (Math.hypot(x - d.x, y - d.y) > 3) d.moved = true;
      if (d.moved) setView({ ...d.view, x: d.view.x - (x - d.x) / d.view.s, y: d.view.y - (y - d.y) / d.view.s });
    }
  };
  const onUp = (e) => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (d.kind === 'point') {
      if (d.moved && live) onChange(live);
      setLive(null);
      return;
    }
    if (d.moved) return;
    // a click: a new point, put into the nearest edge if it is close to one, else at the end
    const [x, y] = local(e);
    const g = toGeo(x, y);
    const sp = pts.map(([la, lo]) => toScreen(la, lo));
    let best = -1, bestD = 8;
    for (let i = 0; i < sp.length && sp.length > 2; i++) {
      const a = sp[i], b = sp[(i + 1) % sp.length];
      const dx = b[0] - a[0], dy = b[1] - a[1];
      const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1)));
      const dd = Math.hypot(a[0] + dx * t - x, a[1] + dy * t - y);
      if (dd < bestD) (bestD = dd), (best = i);
    }
    const next = pts.map((q) => [...q]);
    if (best >= 0) next.splice(best + 1, 0, g);
    else next.push(g);
    onChange(next);
  };
  const onContext = (e) => {
    e.preventDefault();
    const [x, y] = local(e);
    const i = hit(x, y);
    if (i >= 0) onChange(pts.filter((_, j) => j !== i));
  };
  const zoomBy = (k) => setView((v) => ({ ...v, s: Math.max(CH, Math.min(CW / 0.0008, v.s * k)) }));

  return (
    <div className="mt-1.5">
      <div className="st-rg-draw">
        <canvas
          ref={ref}
          width={CW}
          height={CH}
          style={{ width: '100%', aspectRatio: `${CW} / ${CH}`, touchAction: 'none' }}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={() => ((drag.current = null), setLive(null))}
          onContextMenu={onContext}
        />
        <div className="st-rg-zoom">
          <button type="button" title="Zoom in" onClick={() => zoomBy(1.5)}><Plus className="w-3 h-3" /></button>
          <button type="button" title="Zoom out" onClick={() => zoomBy(1 / 1.5)}><Minus className="w-3 h-3" /></button>
          <button type="button" title="Fit the region" onClick={() => setView(viewFor(points))}><Maximize2 className="w-3 h-3" /></button>
        </div>
        <span className="st-rg-count">{pts.length} point{pts.length === 1 ? '' : 's'}{pts.length < 3 ? ' · need 3+' : ''}</span>
      </div>
      <p className="st-label mt-1 leading-snug">Click to add points · drag to move · right-click removes · scroll zooms · drag the map to pan</p>
      <div className="flex items-center gap-1 mt-1.5">
        <Dropdown className="flex-1 min-w-0" value="" placeholder="Go to a place…" options={placeOptions} searchable ariaLabel="Go to a place" onChange={(v) => {
          const p = findPlace(String(v));
          if (p) setView({ x: mercX(p[3]), y: mercY(p[2]), s: CW / 0.02 });
        }} />
        <button type="button" className="st-btn ghost icon sm" title="Remove the last point" disabled={!points.length} onClick={() => onChange(points.slice(0, -1))}><Undo2 className="w-3.5 h-3.5" /></button>
        <button type="button" className="st-btn ghost icon sm" title="Clear all points" disabled={!points.length} onClick={() => onChange([])}><Trash2 className="w-3.5 h-3.5" /></button>
      </div>
    </div>
  );
}
