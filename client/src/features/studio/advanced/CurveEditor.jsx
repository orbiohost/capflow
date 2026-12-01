'use client';

/*
 * The Curves editor: master (RGB) and per-channel curves. Click to add a point, drag to move it,
 * double-click (or drag it off the side) to remove it. The ends stay at x = 0 and x = 1.
 */
import { useRef, useState } from 'react';
import { curveAt } from '../engine/gfx/effects';

const SIZE = 168;
const CHANNELS = [['m', 'RGB', 'var(--s-text)'], ['r', 'Red', '#ff5a5a'], ['g', 'Green', '#4cd964'], ['b', 'Blue', '#5ab0ff']];
const IDENTITY = [[0, 0], [1, 1]];

export function CurveEditor({ value, onChange }) {
  const [ch, setCh] = useState('m');
  const svg = useRef(null);
  const curve = value || {};
  const pts = curve[ch] || IDENTITY;
  const color = CHANNELS.find((c) => c[0] === ch)[2];
  const X = (x) => x * SIZE, Y = (y) => (1 - y) * SIZE;
  const toUnit = (e) => {
    const r = svg.current.getBoundingClientRect();
    return [Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), Math.max(0, Math.min(1, 1 - (e.clientY - r.top) / r.height))];
  };
  const write = (list, live) => onChange({ ...curve, [ch]: list.map(([x, y]) => [Math.round(x * 1000) / 1000, Math.round(y * 1000) / 1000]) }, live);

  const dragPoint = (e, i) => {
    e.preventDefault();
    e.stopPropagation();
    const ends = i === 0 || i === pts.length - 1;
    let list = pts;
    const move = (ev) => {
      let [x, y] = toUnit(ev);
      if (ends) x = pts[i][0];
      else x = Math.max(pts[i - 1][0] + 0.01, Math.min(pts[i + 1][0] - 0.01, x));
      list = pts.map((p, j) => (j === i ? [x, y] : p));
      write(list, true);
    };
    const up = (ev) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      // dragged off the box: remove the point
      const r = svg.current.getBoundingClientRect();
      const out = ev.clientX < r.left - 12 || ev.clientX > r.right + 12 || ev.clientY < r.top - 12 || ev.clientY > r.bottom + 12;
      write(out && !ends ? pts.filter((_, j) => j !== i) : list, false);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const add = (e) => {
    if (e.button !== 0) return;
    const [x, y] = toUnit(e);
    if (pts.some((p) => Math.abs(p[0] - x) < 0.02)) return;
    const list = [...pts, [x, y]].sort((a, b) => a[0] - b[0]);
    write(list, false);
  };

  const line = [];
  for (let i = 0; i <= 64; i++) line.push(`${X(i / 64).toFixed(1)},${Y(Math.max(0, Math.min(1, curveAt(pts, i / 64)))).toFixed(1)}`);

  return (
    <div className="ae-curves">
      <div className="ae-curves-tabs">
        {CHANNELS.map(([k, label, c]) => (
          <button key={k} type="button" aria-pressed={ch === k} onClick={() => setCh(k)} style={{ color: ch === k ? c : undefined }}>{label}</button>
        ))}
        <button type="button" onClick={() => write(IDENTITY, false)} title="Reset this curve">Reset</button>
      </div>
      <svg ref={svg} width={SIZE} height={SIZE} viewBox={`0 0 ${SIZE} ${SIZE}`} className="ae-curves-box" onPointerDown={add}>
        {[0.25, 0.5, 0.75].map((g) => (
          <g key={g}>
            <line x1={X(g)} x2={X(g)} y1={0} y2={SIZE} className="ae-graph-grid" />
            <line y1={Y(g)} y2={Y(g)} x1={0} x2={SIZE} className="ae-graph-grid" />
          </g>
        ))}
        <line x1={0} y1={SIZE} x2={SIZE} y2={0} stroke="var(--s-line-strong)" strokeDasharray="3 3" />
        <polyline points={line.join(' ')} fill="none" stroke={color} strokeWidth="1.6" />
        {pts.map((p, i) => (
          <rect key={i} x={X(p[0]) - 4} y={Y(p[1]) - 4} width="8" height="8" fill="var(--s-panel)" stroke={color} strokeWidth="1.5" style={{ cursor: 'move' }}
            onPointerDown={(e) => dragPoint(e, i)}
            onDoubleClick={(e) => {
              e.stopPropagation();
              if (i > 0 && i < pts.length - 1) write(pts.filter((_, j) => j !== i), false);
            }} />
        ))}
      </svg>
    </div>
  );
}
