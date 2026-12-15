'use client';
/*
 * Keyframe Velocity (After Effects: right-click a keyframe > Keyframe Velocity…): the speed and
 * influence of the keyframe's incoming and outgoing sides, typed in exactly.
 *
 * Speed is in the property's own units per second (px/s, °/s, %/s). It is read from the
 * property's dimension that changes most, and the same curve shape goes to every dimension
 * (Position X and Y move together). "Continuous" keeps both sides at the same speed.
 */
import { useState } from 'react';
import { Btn, Modal } from '../components/ui';
import { ScrubbyNumber } from '../ui-kit';
import { setSideSlope, sideSlope } from '../components/inspector/keyframes/ease';
import { commitComp } from './comp';

const near = (a, b) => Math.abs(a - b) < 1 / 240;

/** The dimension that changes most around keyframe time t, for showing speeds. */
function mainKey(clip, keys, t) {
  let best = keys[0], size = -1;
  for (const k of keys) {
    const frames = clip.keyframes?.[k] || [];
    const i = frames.findIndex((f) => near(f.t, t));
    if (i < 0 || typeof frames[i].v !== 'number') continue;
    const d = Math.max(Math.abs((frames[i + 1]?.v ?? frames[i].v) - frames[i].v), Math.abs(frames[i].v - (frames[i - 1]?.v ?? frames[i].v)));
    if (d > size) {
      size = d;
      best = k;
    }
  }
  return best;
}

export function KeyVelocityDialog({ clip, prop, t, path, unitsOf, onClose }) {
  const key = mainKey(clip, prop.keys, t);
  const frames = clip.keyframes?.[key] || [];
  const i = frames.findIndex((f) => near(f.t, t));
  const u = unitsOf(key);
  const scale = (u.to(1) - u.to(0)) || 1; // display units per stored unit
  const PX = ['x', 'y', 'z', 'ax', 'ay'];
  const suffix = `${(u.suffix || '').trim() || (PX.includes(key) ? 'px' : 'units')}/s`;

  // the side's speed in display units per second, and its influence (%)
  const read = (side) => {
    const s = i >= 0 ? sideSlope(frames, i, side) : null;
    if (!s || !(s.dt > 0)) return null;
    return { speed: (s.slope * s.dv * scale) / s.dt, influence: s.influence * 100, dv: s.dv, dt: s.dt };
  };
  const [vals, setVals] = useState(() => ({ in: read('in'), out: read('out') }));
  const [continuous, setContinuous] = useState(() => {
    const a = read('in'), b = read('out');
    return !!a && !!b && Math.abs(a.speed - b.speed) < 0.01 * Math.max(1, Math.abs(a.speed));
  });

  const apply = (next) => commitComp(path, (cd) => {
    const c = cd.clips.find((x) => x.id === clip.id);
    if (!c) return;
    for (const side of ['in', 'out']) {
      const v = next[side];
      if (!v) continue;
      // the relative slope the speed asks for, from the main dimension; flat segments stay flat
      const slope = Math.abs(v.dv * scale) > 1e-9 ? (v.speed * v.dt) / (v.dv * scale) : 0;
      for (const k of prop.keys) {
        const fr = c.keyframes?.[k];
        const j = fr ? fr.findIndex((f) => near(f.t, t)) : -1;
        if (j >= 0) setSideSlope(fr, j, side, slope, v.influence / 100);
      }
    }
  }, `kv:${clip.id}:${prop.id}:${t}`);

  const change = (side, patch) => {
    const next = { ...vals, [side]: { ...vals[side], ...patch } };
    const other = side === 'in' ? 'out' : 'in';
    if (continuous && 'speed' in patch && next[other]) next[other] = { ...next[other], speed: patch.speed };
    setVals(next);
    apply(next);
  };

  const side = (name, label) => {
    const v = vals[name];
    return (
      <fieldset className="kv-side" disabled={!v}>
        <legend>{label}</legend>
        {v ? (
          <>
            <label className="kv-row"><span>Speed</span>
              <ScrubbyNumber value={v.speed} step={0.1} precision={2} suffix={` ${suffix}`} ariaLabel={`${label} speed`} onChange={(s) => change(name, { speed: s })} />
            </label>
            <label className="kv-row"><span>Influence</span>
              <ScrubbyNumber value={v.influence} min={0.1} max={100} step={0.5} precision={1} suffix="%" ariaLabel={`${label} influence`} onChange={(s) => change(name, { influence: s })} />
            </label>
          </>
        ) : <p className="kv-none">{i <= 0 && name === 'in' ? 'First keyframe: nothing comes in.' : name === 'out' && i >= frames.length - 1 ? 'Last keyframe: nothing goes out.' : 'A hold or bounce keyframe has no speed to set.'}</p>}
      </fieldset>
    );
  };

  return (
    <Modal title={`Keyframe Velocity: ${prop.label}`} onClose={onClose} width={420}
      footer={<><span className="flex-1" /><Btn variant="primary" onClick={onClose}>OK</Btn></>}>
      <div className="kv">
        {side('in', 'Incoming velocity')}
        {side('out', 'Outgoing velocity')}
        <label className="kv-check">
          <input type="checkbox" checked={continuous} disabled={!vals.in || !vals.out}
            onChange={(e) => {
              setContinuous(e.target.checked);
              if (e.target.checked && vals.in && vals.out) change('out', { speed: vals.in.speed });
            }} />
          Continuous (same speed in and out)
        </label>
        <p className="kv-hint">0 {suffix} with ~33% influence is Easy Ease. Higher influence reaches further toward the next keyframe.</p>
      </div>
    </Modal>
  );
}
