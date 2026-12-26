'use client';

/*
 * Inspector for motion graphics: every control comes from the graphic's `params` list in
 * engine/motion.js, so a new graphic needs no inspector code. Maps also get the stop editor.
 */
import { useMemo } from 'react';
import { smoothPath } from '@framity/shared/studio/motionPath';
import { ArrowDown, ArrowUp, ArrowLeftRight, ImagePlus, MapPin, MousePointerClick, Plus, RotateCcw, X } from 'lucide-react';
import { MOTION_BY_ID, MOTION_FONTS } from '../../engine/motion';
import { makePhoto } from '../../engine/photo';
import { PLACES, findPlace } from '../../engine/mapData';
import { Btn, ColorInput, Dropdown, InfoTip, NumberBox, Select, Slider, pickFiles } from '../ui';
import { Card, SwitchRow } from './controls';
import { frameSize, valueAt } from '../../model';
import { useOpenStudio as useStudio } from '../../store';
import { upd, useLocal } from './common';
import { RegionEditor } from './RegionEditor';

const FONT_OPTIONS = MOTION_FONTS.map((f) => [f, f]);

function Field({ clip, def, value }) {
  const [k, type, labelText, extra = {}] = def;
  const set = (v) => upd(clip, (c) => (c.motion[k] = v), `motion.${k}`);
  const hint = extra.hint ? <InfoTip>{extra.hint}</InfoTip> : null;
  switch (type) {
    case 'text':
      return (
        <div className="st-row">
          <span className="st-name">{labelText}{hint}</span>
          <input className="st-input" value={value ?? ''} onChange={(e) => set(e.target.value)} />
        </div>
      );
    case 'area':
      return (
        <div className="flex flex-col gap-1">
          <span className="st-sub flex items-center gap-1">{labelText}{hint}</span>
          <textarea className="st-input !h-auto py-1.5 leading-snug" rows={Math.min(6, Math.max(2, String(value || '').split('\n').length))} value={value ?? ''} onChange={(e) => set(e.target.value)} />
        </div>
      );
    case 'number':
      return (
        <div className="st-row">
          <span className="st-name">{labelText}</span>
          <NumberBox value={Number(value) || 0} onChange={set} width={110} />
        </div>
      );
    case 'color':
      return <ColorInput label={labelText} value={value || '#ffffff'} onChange={set} />;
    case 'range':
      return <Slider label={labelText} value={Number(value) || 0} min={extra.min} max={extra.max} step={extra.step ?? 0.01} suffix={extra.suffix} onChange={set} />;
    case 'select':
      return <Select label={labelText} value={value} onChange={set} options={extra.options} />;
    case 'photo':
      return <PhotoField label={labelText} value={value} onChange={set} />;
    case 'toggle':
      return <SwitchRow label={labelText} checked={value} onChange={set} info={extra.hint} />;
    case 'font':
      return (
        <div className="st-row">
          <span className="st-name">{labelText}</span>
          <Dropdown className="flex-1 min-w-0" value={value} onChange={(v) => set(String(v))} options={FONT_OPTIONS} searchable ariaLabel={labelText} />
        </div>
      );
    default:
      return null;
  }
}

/** The face or logo in a graphic: kept in the project, so no media file is needed for it. */
function PhotoField({ label, value, onChange }) {
  const pick = async () => {
    const [file] = (await pickFiles({ accept: 'image/*' })) || [];
    if (!file) return;
    try { onChange(await makePhoto(file)); } catch { useStudio.getState().notify('This picture could not be read. Try a JPG or PNG.', 'error'); }
  };
  return (
    <div className="st-row">
      <span className="st-name">{label}</span>
      { }
      {value && <img src={value} alt="" className="w-7 h-7 rounded-full object-cover" />}
      <Btn size="sm" onClick={pick}><ImagePlus className="w-3.5 h-3.5" />{value ? 'Change' : 'Choose'}</Btn>
      {value && <Btn size="sm" variant="ghost" aria-label="Remove the picture" title="Remove the picture" onClick={() => onChange('')}><X className="w-3.5 h-3.5" /></Btn>}
    </div>
  );
}

export function MotionTab({ clip }) {
  const m = clip.motion || {};
  const g = MOTION_BY_ID[m.type];
  if (!g) return <p className="st-label p-3">Unknown motion graphic.</p>;
  const reset = () => upd(clip, (c) => (c.motion = { type: m.type, ...structuredClone(g.defaults), ...(m.type === 'map' ? { stops: c.motion.stops } : m.type === 'region' ? { highlights: c.motion.highlights } : {}) }));
  return (
    <div className="st-cards">
      {m.type === 'cursor' && <CursorMoves clip={clip} />}
      {g.region ? <RegionEditor clip={clip} /> : g.map && <StopsEditor clip={clip} />}
      <Card id="motion.main" defaultOpen title={g.map ? 'Map & animation' : g.name} actions={<Btn size="sm" variant="ghost" title="Back to the default look" onClick={reset}><RotateCcw className="w-3.5 h-3.5" />Reset</Btn>}>
        {g.params.map((def) => <Field key={def[0]} clip={clip} def={def} value={m[def[0]] ?? g.defaults[def[0]]} />)}
        {g.full && !g.map && <p className="st-label mt-1">Covers the whole frame. Use Transform to move or shrink it.</p>}
      </Card>
    </div>
  );
}

// ---- the mouse cursor --------------------------------------------------------------------------

/** Where the cursor goes and when it clicks, written down at the playhead. */
function CursorMoves({ clip }) {
  const local = useLocal(clip);
  const at = Math.max(0, Math.min(clip.duration, Math.round(local * 100) / 100));
  const stops = clip.keyframes?.x?.length || 0;
  const stop = (c) => {
    for (const k of ['x', 'y']) {
      const v = valueAt(c, k, at);
      const list = (c.keyframes[k] ||= []);
      const here = list.find((f) => Math.abs(f.t - at) < 1 / 60);
      if (!here) list.push({ t: at, v, ease: 'easeInOut' });
      list.sort((a, b) => a.t - b.t);
    }
  };
  const click = (c) => {
    const list = String(c.motion.clicks || '').split(',').map(Number).filter((n) => Number.isFinite(n) && n >= 0);
    c.motion.clicks = [...list.filter((n) => Math.abs(n - at) > 0.05), at].sort((a, b) => a - b).join(', ');
    if (c.keyframes?.x?.length) stop(c);
  };
  const smooth = () => upd(clip, (c) => {
    const { width, height } = frameSize(useStudio.getState().doc.settings);
    smoothPath(c, width / height);
  });
  return (
    <Card defaultOpen title="Moves and clicks" info="Move the playhead, press “Stop here”, and drag the cursor where it should be then. Do the same at the next moment: it glides from stop to stop.">
      <div className="flex flex-wrap gap-1.5">
        <Btn size="sm" onClick={() => upd(clip, stop)}><MapPin className="w-3.5 h-3.5" />Stop here</Btn>
        <Btn size="sm" onClick={() => upd(clip, click)}><MousePointerClick className="w-3.5 h-3.5" />Click here</Btn>
        <Btn size="sm" disabled={stops < 3} title="Round off the corners between the stops" onClick={smooth}>Smooth the way</Btn>
      </div>
    </Card>
  );
}

// ---- map stops ---------------------------------------------------------------------------------

const CUSTOM = '__custom';

function placeOptions() {
  const groups = new Map();
  for (const [name, country] of PLACES) {
    if (!groups.has(country)) groups.set(country, []);
    groups.get(country).push([name, name]);
  }
  return [{ group: 'Custom', options: [[CUSTOM, 'Custom coordinates…']] }, ...[...groups].map(([group, options]) => ({ group, options }))];
}

function StopsEditor({ clip }) {
  const stops = clip.motion.stops || [];
  const options = useMemo(placeOptions, []);
  const change = (fn, key) => upd(clip, (c) => {
    c.motion.stops = (c.motion.stops || []).map((s) => ({ ...s }));
    fn(c.motion.stops);
  }, key);
  const pick = (i, name) => {
    if (name === CUSTOM) return change((st) => (st[i].place = CUSTOM));
    const p = findPlace(name);
    if (p) change((st) => (st[i] = { name: p[0], lat: p[2], lon: p[3] }));
  };
  const add = () => change((st) => {
    // suggest somewhere not on the route yet
    const used = new Set(st.map((s) => s.name));
    const p = PLACES.find((x) => !used.has(x[0]) && ['Paris', 'Tokyo', 'New York', 'Bali', 'Singapore', 'Sydney'].includes(x[0])) || PLACES[0];
    st.push({ name: p[0], lat: p[2], lon: p[3] });
  });
  const move = (i, d) => change((st) => {
    const j = i + d;
    if (j < 0 || j >= st.length) return;
    [st[i], st[j]] = [st[j], st[i]];
  });
  return (
    <Card defaultOpen title="Route" info="Pick each place in order. Choose “Custom coordinates” for anywhere else (latitude, longitude from any map app). The label is the name shown on the map.">
      <div className="flex flex-col gap-2">
        {stops.map((s, i) => {
          const known = s.place !== CUSTOM && findPlace(s.name) && Math.abs(findPlace(s.name)[2] - s.lat) < 1e-3;
          return (
            <div key={i} className="st-map-stop">
              <div className="flex items-center gap-1.5">
                <span className="st-map-num" data-end={i === stops.length - 1 || undefined}>{i === 0 ? <MapPin className="w-3 h-3" /> : i + 1}</span>
                <Dropdown className="flex-1 min-w-0" value={known ? s.name : CUSTOM} onChange={(v) => pick(i, String(v))} options={options} searchable ariaLabel={`Place ${i + 1}`} />
                <button type="button" className="st-btn ghost icon sm" title="Earlier" disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp className="w-3.5 h-3.5" /></button>
                <button type="button" className="st-btn ghost icon sm" title="Later" disabled={i === stops.length - 1} onClick={() => move(i, 1)}><ArrowDown className="w-3.5 h-3.5" /></button>
                <button type="button" className="st-btn ghost icon sm" title="Remove" disabled={stops.length < 2} onClick={() => change((st) => st.splice(i, 1))}><X className="w-3.5 h-3.5" /></button>
              </div>
              <div className="flex items-center gap-1.5 mt-1.5 pl-[26px]">
                <input className="st-input flex-1 min-w-0" value={s.name || ''} placeholder="Label" aria-label="Label" onChange={(e) => change((st) => (st[i].name = e.target.value), `stop.${i}.name`)} />
                {!known && (
                  <>
                    <NumberBox value={s.lat} width={62} onChange={(v) => change((st) => (st[i].lat = Math.max(-85, Math.min(85, v))))} />
                    <NumberBox value={s.lon} width={62} onChange={(v) => change((st) => (st[i].lon = ((((v + 180) % 360) + 360) % 360) - 180))} />
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>
      <div className="flex gap-1">
        <Btn size="sm" className="flex-1" disabled={stops.length >= 12} onClick={add}><Plus className="w-3.5 h-3.5" />Add stop</Btn>
        <Btn size="sm" variant="ghost" title="Reverse the trip" disabled={stops.length < 2} onClick={() => change((st) => st.reverse())}><ArrowLeftRight className="w-3.5 h-3.5" />Reverse</Btn>
      </div>
    </Card>
  );
}
