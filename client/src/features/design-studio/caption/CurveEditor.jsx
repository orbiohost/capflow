'use client';

import { useRef } from 'react';
import { EASE_PRESETS } from '@framity/shared';
import { curveOf, easeFn } from '@/features/motion/engine/easing';
import { SelectField } from './controls';

const W = 248, H = 150, PX = 12, TOP = 34, BOX = H - TOP * 2 + 30; // room for overshoot

/** Graph of an ease + draggable bezier handles. value: preset id or [x1, y1, x2, y2]. */
export function CurveEditor({ value, onChange }) {
  const svg = useRef(null);
  const bez = curveOf(value);
  const fn = easeFn(value);
  const bw = W - PX * 2;
  const y0 = TOP + BOX - 15; // y of value 0
  const X = (x) => PX + x * bw;
  const Y = (v) => y0 - v * (BOX - 30);

  const pts = Array.from({ length: 65 }, (_, i) => i / 64);
  const path = pts.map((p, i) => `${i ? 'L' : 'M'}${X(p).toFixed(1)},${Y(fn(p)).toFixed(1)}`).join('');

  const drag = (h) => (e) => {
    e.preventDefault();
    const r = svg.current.getBoundingClientRect();
    const start = bez ? [...bez] : [0.333, 0, 0.667, 1];
    const key = `curve-${Math.random()}`;
    const move = (ev) => {
      const x = Math.max(0, Math.min(1, ((ev.clientX - r.left) * (W / r.width) - PX) / bw));
      let v = (y0 - (ev.clientY - r.top) * (H / r.height)) / (BOX - 30);
      v = Math.max(-1, Math.min(2, v));
      if (!ev.altKey && Math.abs(v - (h === 0 ? 0 : 1)) < 0.04) v = h === 0 ? 0 : 1;
      const next = [...start];
      next[h * 2] = Math.round(x * 1000) / 1000;
      next[h * 2 + 1] = Math.round(v * 1000) / 1000;
      onChange(next, { merge: key });
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const presetId = Array.isArray(value) ? '' : value;
  return (
    <div className="space-y-2">
      <SelectField
        value={presetId}
        onChange={onChange}
        options={[...(presetId ? [] : [{ value: '', label: 'Custom curve' }]), ...EASE_PRESETS.map((e) => ({ value: e.id, label: e.label }))]}
      />
      <svg ref={svg} viewBox={`0 0 ${W} ${H}`} className="w-full rounded-[8px] bg-black/30 border border-white/[0.06] select-none" style={{ touchAction: 'none' }}>
        <rect x={X(0)} y={Y(1)} width={bw} height={Y(0) - Y(1)} fill="none" stroke="rgba(255,255,255,0.08)" />
        {[0.25, 0.5, 0.75].map((g) => (
          <line key={g} x1={X(g)} x2={X(g)} y1={Y(1)} y2={Y(0)} stroke="rgba(255,255,255,0.05)" />
        ))}
        <path d={path} fill="none" stroke="#ff7a59" strokeWidth="2" strokeLinecap="round" />
        {bez && (
          <>
            <line x1={X(0)} y1={Y(0)} x2={X(bez[0])} y2={Y(bez[1])} stroke="rgba(255,255,255,0.4)" />
            <line x1={X(1)} y1={Y(1)} x2={X(bez[2])} y2={Y(bez[3])} stroke="rgba(255,255,255,0.4)" />
            {[0, 1].map((h) => (
              <circle key={h} cx={X(bez[h * 2])} cy={Y(bez[h * 2 + 1])} r="5.5" fill="#fff" stroke="#ff7a59" strokeWidth="2" className="touch-none cursor-grab" onPointerDown={drag(h)} />
            ))}
          </>
        )}
        <circle cx={X(0)} cy={Y(0)} r="2.5" fill="rgba(255,255,255,0.6)" />
        <circle cx={X(1)} cy={Y(1)} r="2.5" fill="rgba(255,255,255,0.6)" />
      </svg>
      <div className="font-mono text-[10px] text-white/35 text-center">
        {bez ? `cubic-bezier(${bez.join(', ')})` : 'Physics curve: pick a bezier preset to edit handles'}
      </div>
    </div>
  );
}
