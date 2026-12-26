'use client';

/*
 * The Motion tool in the sidebar: animated graphics (CTAs, callouts, counters, charts…) and
 * travel map animations. Previews are canvases drawn by the same code as the preview and the
 * export: a still frame at rest, the animation looping while hovered or focused.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { AppWindow, ArrowLeftRight, ChevronLeft, ChevronRight, Flag, BarChart3, Car, CircleDot, Flame, Globe, Heading, Map as MapIcon, Maximize, PenLine, Plane, Plus, Ship, Sparkles, TrainFront } from 'lucide-react';
import { useOpenStudio as useStudio } from '../../store';
import { addClip } from '../../actions';
import { MOTION, MOTION_BY_ID, MOTION_GROUPS, drawMotionThumb, motionFields, motionPhoto } from '../../engine/motion';
import { PLACES, findPlace, onMapData } from '../../engine/mapData';
import { Dropdown } from '../ui';
import { DEVICES } from '@framity/shared/studio/mockups';
import { addMockup } from '../../saas';
import { CategorySelect, LibrarySearch, ViewPill } from './LibraryHeader';

const S = () => useStudio.getState();

/** Which frame a tile shows at rest: late enough that the graphic has built. */
const restTime = (g, dur) => (g.map ? dur * 0.55 : g.full ? Math.min(dur * 0.5, 1.5) : Math.min(dur * 0.62, 2.4));

/**
 * A live canvas preview. `playing`: loop the animation; otherwise a still frame. Nothing is drawn
 * while the panel is hidden (another tool is open), so a looping preview costs nothing then.
 */
function MotionThumb({ type, overrides, playing: asked, live = false, w = 160, h = 90 }) {
  const ref = useRef(null);
  // live: without a mouse there is no hovering, so what is in view plays
  const [inView, setInView] = useState(false);
  useEffect(() => {
    if (!live || !matchMedia('(hover: none)').matches || matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined;
    const io = new IntersectionObserver(([e]) => setInView(e.isIntersecting), { threshold: 0.6 });
    io.observe(ref.current);
    return () => io.disconnect();
  }, [live]);
  const playing = asked || inView;
  const [mapTick, setMapTick] = useState(0);
  const g = MOTION_BY_ID[type];
  useEffect(() => (g?.map ? onMapData(() => setMapTick((n) => n + 1)) : undefined), [g]);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!ctx || !g) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    const dur = overrides?.duration || g.dur;
    const frame = (t) => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      drawMotionThumb(ctx, type, overrides, t, w, h);
    };
    if (!playing) {
      frame(restTime(g, dur));
      return;
    }
    let raf = 0, drawn = 0;
    const t0 = performance.now(), gap = asked ? 0 : 40;
    const tick = (now) => {
      raf = requestAnimationFrame(tick);
      if (!canvas.offsetParent || now - drawn < gap) return;
      drawn = now;
      // the whole animation, a short hold on the last frame, then again
      frame(Math.min(dur - 0.001, ((now - t0) / 1000) % (dur + 0.6)));
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [type, overrides, playing, asked, g, mapTick, w, h]);
  // the picture in it can come a moment later
  useEffect(() => { motionPhoto(overrides)?.then(() => setMapTick((n) => n + 1)); }, [overrides]);
  return <canvas ref={ref} width={w} height={h} className="st-fx-canvas" />;
}

export function useHover() {
  const [hovered, setHovered] = useState(null);
  const bind = (id) => ({
    onMouseEnter: () => setHovered(id),
    onMouseLeave: () => setHovered((x) => (x === id ? null : x)),
    onFocus: () => setHovered(id),
    onBlur: () => setHovered((x) => (x === id ? null : x)),
  });
  return [hovered, bind];
}

export function Tile({ id, type, overrides, name, hot, full, dur, playing, live, hover, onAdd }) {
  return (
    <button type="button" className="st-mg-tile" title={`Add “${name}” at the playhead`} onClick={onAdd} {...hover(id)}>
      <span className="st-mg-frame">
        <MotionThumb type={type} overrides={overrides} playing={playing} live={live} />
        <span className="st-mg-badges">
          {hot && <span className="st-mg-badge hot" title="Trending"><Flame className="w-2.5 h-2.5" /></span>}
          {full && <span className="st-mg-badge" title="Covers the whole frame"><Maximize className="w-2.5 h-2.5" /></span>}
        </span>
        <span className="st-mg-dur">{dur}s</span>
        <span className="st-mg-add"><Plus className="w-3.5 h-3.5" strokeWidth={2.6} /></span>
      </span>
      <span className="st-mg-name">{name}</span>
    </button>
  );
}

export function addMotion(type, overrides = {}, label) {
  addClip('motion', motionFields(type, overrides));
  S().notify(`${label || MOTION_BY_ID[type].name} added: customise it in the inspector`);
}

// ---- the panel ----------------------------------------------------------------------------------

// a device is added with a screen to fill (saas.js), so each kind has a tile of its own
const MOCKUPS = DEVICES.map(([device, name]) => ({
  id: `mockup:${device}`, type: 'device', name, group: 'Product', hot: device === 'browser', dur: 6,
  overrides: { device, theme: device === 'phone' || device === 'tablet' ? 'dark' : 'light', size: device === 'phone' ? 0.85 : 0.62 },
  add: () => addMockup(device),
}));
// (Social has a tab of its own next to Text and Stickers: SocialPanel.jsx)
const GRAPHICS = [...MOTION.filter((g) => !g.map && g.id !== 'device' && g.group !== 'Social'), ...MOCKUPS];

export function MotionPanel() {
  const [view, setView] = useState(() => {
    try { return localStorage.getItem('capflow.studio.motionView') || 'graphics'; } catch { return 'graphics'; }
  });
  const pick = (v) => {
    setView(v);
    try { localStorage.setItem('capflow.studio.motionView', v); } catch {}
  };
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  // a motion clip is selected: say where its settings are
  const selected = useStudio((s) => {
    const c = s.doc?.clips.find((x) => x.id === s.selection[s.selection.length - 1]);
    return c?.kind === 'motion' ? MOTION_BY_ID[c.motion?.type]?.name || 'Motion graphic' : null;
  });
  const maps = view === 'maps';
  return (
    <div className="st-scroll h-full">
      <div className="lib-head">
        <LibrarySearch
          value={query}
          onChange={setQuery}
          placeholder={maps ? 'Search maps…' : 'Search graphics…'}
          label={maps ? 'Search map animations' : 'Search motion graphics'}
          hint="Hover a tile to preview it · click to add it at the playhead · every colour, word and timing is editable in the inspector"
          right={
            <>
              {!maps && <CategorySelect items={FILTERS} value={filter} onPick={setFilter} />}
              <ViewPill value={view} onChange={(v) => { pick(v); setQuery(''); }} label="Motion library" options={[['graphics', 'Graphics', Sparkles], ['maps', 'Maps', MapIcon]]} />
            </>
          }
        />
        {selected && (
          <div className="lib-selected">
            <span className="st-fx-dot on" />
            <span className="flex-1 min-w-0 truncate"><b>{selected}</b> selected · edit it in the inspector</span>
          </div>
        )}
      </div>
      {maps ? <MapsView query={query} /> : <GraphicsView query={query} filter={filter} setFilter={setFilter} />}
    </div>
  );
}

// ---- graphics -----------------------------------------------------------------------------------

const GROUP_ICONS = { Annotate: PenLine, Data: BarChart3, Titles: Heading, Product: AppWindow };
// the category dropdown: All, Trending, then the groups
const FILTERS = [['all', 'All'], ['hot', 'Trending'], ...MOTION_GROUPS];
// tiles a section shows in the All view before "See all"
const PEEK = 4;

/** A section heading: icon, title, count, and "See all ›" (or "‹ All" in a one-section view). */
function SectionHead({ id, title, count, onSeeAll, onBack }) {
  const Icon = id === 'hot' ? Flame : GROUP_ICONS[id];
  return (
    <h4>
      {Icon && <Icon className="w-3.5 h-3.5" style={id === 'hot' ? { color: '#ff9f0a' } : undefined} />}
      <span className="flex-1">{title}</span>
      {onBack ? (
        <button type="button" className="lib-see" onClick={onBack}><ChevronLeft className="w-3 h-3" />All</button>
      ) : onSeeAll ? (
        <button type="button" className="lib-see" onClick={onSeeAll}>See all {count}<ChevronRight className="w-3 h-3" /></button>
      ) : (
        <span className="st-acc-count">{count}</span>
      )}
    </h4>
  );
}

function GraphicsView({ query, filter, setFilter }) {
  const [hovered, hover] = useHover();
  const q = query.trim().toLowerCase();
  // the All view: a short peek of each section; a filter or a search: one full grid
  const sections = useMemo(() => {
    // a search looks inside the chosen category
    const pool = filter === 'all' ? GRAPHICS : filter === 'hot' ? GRAPHICS.filter((g) => g.hot) : GRAPHICS.filter((g) => g.group === filter);
    if (q) return [['search', `Results for “${query.trim()}”`, pool.filter((g) => `${g.name} ${g.group}`.toLowerCase().includes(q))]];
    if (filter === 'hot') return [['hot', 'Trending now', GRAPHICS.filter((g) => g.hot)]];
    if (filter !== 'all') return MOTION_GROUPS.filter(([id]) => id === filter).map(([id, name]) => [id, name, GRAPHICS.filter((g) => g.group === id)]);
    return [['hot', 'Trending now', GRAPHICS.filter((g) => g.hot)], ...MOTION_GROUPS.map(([id, name]) => [id, name, GRAPHICS.filter((g) => g.group === id)])];
  }, [q, query, filter]);
  const peek = !q && filter === 'all';

  return (
    <>
      {sections.map(([id, title, list]) => {
        const shown = peek ? list.slice(0, PEEK) : list;
        return (
          <section key={id} className="st-mg-section">
            <SectionHead
              id={id}
              title={title}
              count={list.length}
              onSeeAll={peek && list.length > PEEK ? () => setFilter(id) : null}
              onBack={!peek && !q ? () => setFilter('all') : null}
            />
            {list.length ? (
              <div className="st-mg-grid">
                {shown.map((g) => (
                  <Tile key={`${id}:${g.id}`} id={`${id}:${g.id}`} type={g.type || g.id} overrides={g.overrides} name={g.name} hot={g.hot && id !== 'hot'} full={g.full} dur={g.dur} playing={hovered === `${id}:${g.id}`} hover={hover} onAdd={g.add || (() => addMotion(g.id))} />
                ))}
              </div>
            ) : (
              <p className="st-label py-6 text-center">Nothing matches that search.</p>
            )}
          </section>
        );
      })}
    </>
  );
}

// ---- maps ---------------------------------------------------------------------------------------

const stopsOf = (...names) => names.map((n) => {
  const p = findPlace(n);
  return { name: p[0], lat: p[2], lon: p[3] };
});

const MAP_PRESETS = [
  { id: 'flight', name: 'Flight route', hot: true, o: { stops: stopsOf('New Delhi', 'Dubai', 'London') } },
  { id: 'globe', name: '3D globe flight', hot: true, o: { projection: 'globe', routeColor: '#64d2ff', pinColor: '#ff375f', stops: stopsOf('Mumbai', 'Tokyo') } },
  { id: 'road', name: 'Road trip', hot: true, o: { style: 'light', vehicle: 'car', routeStyle: 'dashed', curve: 0.08, camera: 'follow', routeColor: '#e63946', pinColor: '#e63946', stops: stopsOf('Jaipur', 'Udaipur', 'Jodhpur', 'Jaisalmer') } },
  { id: 'zoom', name: 'Zoom to place', hot: true, o: { style: 'satellite', camera: 'zoomIn', distance: false, stops: stopsOf('Santorini') } },
  { id: 'neon', name: 'Neon route', o: { style: 'neon', vehicle: 'dot', routeColor: '#00f0ff', pinColor: '#ff2bd6', stops: stopsOf('Mumbai', 'Singapore', 'Bali') } },
  { id: 'dots', name: 'Dotted world', o: { style: 'dots', routeColor: '#ffd60a', pinColor: '#ffd60a', stops: stopsOf('Paris', 'New York') } },
  { id: 'vintage', name: 'Vintage voyage', o: { style: 'vintage', vehicle: 'ship', routeStyle: 'dots', routeColor: '#8c2f1b', pinColor: '#8c2f1b', curve: 0.2, stops: stopsOf('Lisbon', 'Rio de Janeiro') } },
  { id: 'visited', name: 'Countries visited', o: { style: 'light', camera: 'fit', vehicle: 'none', routeStyle: 'dashed', distance: false, highlight: 'India, Thailand, Japan, France, Italy', highlightColor: '#ff9f0a', routeColor: '#333333', pinColor: '#ff3b30', stops: stopsOf('New Delhi', 'Bangkok', 'Tokyo', 'Paris', 'Rome') } },
  { id: 'card', name: 'Map card (PiP)', o: { frame: 'card', vehicle: 'car', camera: 'follow', curve: 0.1, stops: stopsOf('Bengaluru', 'Mysuru', 'Ooty') } },
  { id: 'globeSpin', name: 'Globe: whole trip', o: { projection: 'globe', camera: 'fit', style: 'neon', routeColor: '#00f0ff', pinColor: '#ff2bd6', stops: stopsOf('London', 'Dubai', 'Singapore', 'Sydney') } },
];

// region highlights: countries, city areas and hand-drawn regions
const KERALA = [[12.79, 74.86], [12.05, 75.6], [11.5, 76.35], [10.6, 76.85], [10.15, 77.25], [9.5, 77.2], [8.75, 77.2], [8.29, 77.1], [8.5, 76.85], [9.2, 76.45], [10.2, 76.15], [11.15, 75.8], [11.9, 75.3]];
const REGION_PRESETS = [
  { id: 'rg-country', name: 'Country pop-out', hot: true, o: { highlights: [{ kind: 'country', name: 'India', label: 'INDIA', color: '#ff6b35' }], title: 'INCREDIBLE INDIA', labelStyle: 'none' } },
  { id: 'rg-city', name: 'City spotlight', hot: true, o: { style: 'satellite', highlights: [{ kind: 'city', name: 'Mumbai', label: 'Mumbai', lat: 19.076, lon: 72.8777, radius: 45, color: '#ffd60a' }], zoom: 0.45, dim: 0.4 } },
  { id: 'rg-custom', name: 'Custom region', hot: true, o: { style: 'light', highlights: [{ kind: 'custom', name: 'Kerala', label: 'KERALA', color: '#30d158', points: KERALA }], zoom: 0.9, dim: 0.2, lift: 12, outlineColor: '#1d6b33', glow: false } },
  { id: 'rg-tour', name: 'Countries tour', o: { camera: 'tour', stagger: 1.6, labelStyle: 'big', highlights: [{ kind: 'country', name: 'Japan', label: 'JAPAN', color: '#ff375f' }, { kind: 'country', name: 'South Korea', label: 'KOREA', color: '#0a84ff' }, { kind: 'country', name: 'Thailand', label: 'THAILAND', color: '#ffd60a' }] } },
  { id: 'rg-europe', name: 'Europe trip', o: { style: 'vintage', camera: 'fit', dim: 0.25, lift: 10, outlineColor: '#3b2a1a', glow: false, stagger: 0.45, title: 'EUROPE 2026', highlights: [{ kind: 'country', name: 'France', label: 'France', color: '#c0392b' }, { kind: 'country', name: 'Italy', label: 'Italy', color: '#27ae60' }, { kind: 'country', name: 'Switzerland', label: 'Swiss', color: '#d35400' }, { kind: 'country', name: 'Spain', label: 'Spain', color: '#f39c12' }] } },
  { id: 'rg-neon', name: 'Neon outline', o: { style: 'neon', dim: 0.3, fillOpacity: 0.25, lift: 0, outlineColor: '#00f0ff', outlineWidth: 4, highlights: [{ kind: 'country', name: 'Australia', label: 'AUSTRALIA', color: '#b14cff' }], labelStyle: 'big' } },
];

const VEHICLES = [['plane', 'Plane', Plane], ['car', 'Car', Car], ['train', 'Train', TrainFront], ['ship', 'Ship', Ship], ['dot', 'Dot', CircleDot]];
// [style id, name, swatch (ocean, land), route colour that suits it]
const LOOKS = [
  ['dark', 'Midnight', ['#0d1b30', '#2a3b58'], '#ff6b35'],
  ['light', 'Paper', ['#c4dcef', '#f7f3ea'], '#e63946'],
  ['satellite', 'Ocean', ['#0f5a8a', '#4f7d4a'], '#ffd60a'],
  ['vintage', 'Vintage', ['#c9b78c', '#f0e4c6'], '#8c2f1b'],
  ['neon', 'Neon', ['#0d0424', '#b14cff'], '#00f0ff'],
  ['dots', 'Dotted', ['#09090c', '#4a5466'], '#ffd60a'],
];

const placeOptions = (() => {
  const groups = new Map();
  for (const [name, country] of PLACES) {
    if (!groups.has(country)) groups.set(country, []);
    groups.get(country).push([name, name]);
  }
  return [...groups].map(([group, options]) => ({ group, options }));
})();

function MapsView({ query = '' }) {
  const q = query.trim().toLowerCase();
  const regions = REGION_PRESETS.filter((p) => !q || p.name.toLowerCase().includes(q));
  const routes = MAP_PRESETS.filter((p) => !q || p.name.toLowerCase().includes(q));
  const [from, setFrom] = useState('New Delhi');
  const [to, setTo] = useState('Paris');
  const [vehicle, setVehicle] = useState('plane');
  const [projection, setProjection] = useState('flat');
  const [look, setLook] = useState('dark');
  const [hovered, hover] = useHover();
  const lookDef = LOOKS.find((l) => l[0] === look);
  // what the builder makes (a stable object, so the big preview only restarts when it changes)
  const built = useMemo(() => ({
    stops: stopsOf(from, to),
    vehicle,
    projection,
    style: look,
    routeColor: lookDef[3],
    pinColor: look === 'neon' ? '#ff2bd6' : look === 'vintage' ? '#8c2f1b' : '#ff3b30',
  }), [from, to, vehicle, projection, look, lookDef]);

  return (
    <>
      {!q && <div className="st-mg-builder">
        <div className="st-mg-stage">
          <MotionThumb type="map" overrides={built} playing w={320} h={180} />
          <span className="st-mg-live"><span />Live preview</span>
        </div>
        <div className="st-mg-route">
          <div className="st-mg-place">
            <span className="st-mg-dotlabel">From</span>
            <Dropdown className="w-full" value={from} onChange={(v) => setFrom(String(v))} options={placeOptions} searchable ariaLabel="From" />
          </div>
          <button type="button" className="st-btn ghost icon sm st-mg-swap" title="Swap" onClick={() => { setFrom(to); setTo(from); }}>
            <ArrowLeftRight className="w-3.5 h-3.5" />
          </button>
          <div className="st-mg-place">
            <span className="st-mg-dotlabel end">To</span>
            <Dropdown className="w-full" value={to} onChange={(v) => setTo(String(v))} options={placeOptions} searchable ariaLabel="To" />
          </div>
        </div>
        <div className="st-mg-opts">
          <span className="st-label">Travel by</span>
          <div className="st-mg-vehicles">
            {VEHICLES.map(([id, label, Icon]) => (
              <button key={id} type="button" title={label} aria-label={label} aria-pressed={vehicle === id} onClick={() => setVehicle(id)}><Icon className="w-4 h-4" /></button>
            ))}
          </div>
        </div>
        <div className="st-mg-opts">
          <span className="st-label">View</span>
          <div className="st-seg !flex flex-1">
            <button type="button" className="flex-1 !h-7 !text-[12px]" aria-pressed={projection === 'flat'} onClick={() => setProjection('flat')}><MapIcon className="w-3 h-3 inline mr-1" />Flat map</button>
            <button type="button" className="flex-1 !h-7 !text-[12px]" aria-pressed={projection === 'globe'} onClick={() => setProjection('globe')}><Globe className="w-3 h-3 inline mr-1" />3D globe</button>
          </div>
        </div>
        <div className="st-mg-looks">
          {LOOKS.map(([id, name, [a, b], route]) => (
            <button key={id} type="button" aria-pressed={look === id} title={name} onClick={() => setLook(id)}>
              <span className="st-mg-swatch" style={{ background: `linear-gradient(135deg, ${a} 0 50%, ${b} 50% 100%)` }}><i style={{ background: route }} /></span>
              <span>{name}</span>
            </button>
          ))}
        </div>
        <button type="button" className="st-mg-primary" disabled={from === to} onClick={() => addMotion('map', built, `${from} → ${to} map`)}>
          <Plus className="w-4 h-4" />{from === to ? 'Pick two different places' : 'Add map to timeline'}
        </button>
        <p className="st-mg-hint">Add more stops, a custom place, countries to highlight or another camera move in the inspector.</p>
      </div>}
      {q && !regions.length && !routes.length && <p className="st-label py-6 text-center">No map animation matches that search.</p>}

      {regions.length > 0 && <section className="st-mg-section">
        <h4><Flag className="w-3.5 h-3.5" style={{ color: 'var(--s-accent-text)' }} /><span className="flex-1">Highlight a place</span><span className="st-acc-count">{regions.length}</span></h4>
        <p className="st-mg-sub">Light up countries, a city area or a region you draw yourself. It pops up in 3D while the world dims.</p>
        <div className="st-mg-grid">
          {regions.map((p) => (
            <Tile key={p.id} id={p.id} type="region" overrides={p.o} name={p.name} hot={p.hot} dur={MOTION_BY_ID.region.dur} playing={hovered === p.id} hover={hover} onAdd={() => addMotion('region', p.o, p.name)} />
          ))}
        </div>
      </section>}

      {routes.length > 0 && <section className="st-mg-section">
        <h4><Sparkles className="w-3.5 h-3.5" /><span className="flex-1">Route animations</span><span className="st-acc-count">{routes.length}</span></h4>
        <div className="st-mg-grid">
          {routes.map((p) => (
            <Tile key={p.id} id={p.id} type="map" overrides={p.o} name={p.name} hot={p.hot} dur={MOTION_BY_ID.map.dur} playing={hovered === p.id} hover={hover} onAdd={() => addMotion('map', p.o, p.name)} />
          ))}
        </div>
      </section>}
    </>
  );
}
