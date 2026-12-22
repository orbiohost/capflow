'use client';

/* The cloner in the Inspector: any layer repeated in a line, a grid or a circle. */
import { Circle, Grid3x3, MoreHorizontal } from 'lucide-react';
import { CLONER_DEFAULTS, CLONER_NUMBERS, CLONER_ORDERS, canClone, clonerNumbers, hasCloner, newCloner } from '@framity/shared/studio/cloner';
import { Select } from '../ui';
import { upd } from './common';
import { Card, KRow, SubLabel, Switch } from './controls';

const MODES = [['line', 'Line', MoreHorizontal], ['grid', 'Grid', Grid3x3], ['circle', 'Circle', Circle]];

export function ClonerCard({ clip, local }) {
  if (!canClone(clip)) return null;
  const c = { ...CLONER_DEFAULTS, ...clip.cloner };
  const set = (k, v) => upd(clip, (x) => (x.cloner = { ...x.cloner, [k]: v }), `cloner.${k}`);
  const keys = clonerNumbers(c.mode);
  const row = (k) => {
    const n = CLONER_NUMBERS[k];
    return <KRow key={k} clip={clip} k={`clone.${k}`} label={n.label} min={n.min} max={n.max} step={n.step} suffix={n.suffix} local={local} />;
  };
  // another shape of cloner: a grid with no Step Y would be one row on top of itself
  const pick = (mode) => upd(clip, (x) => (x.cloner = { ...x.cloner, mode, ...(mode === 'grid' && !x.cloner?.gapY ? { gapY: x.cloner?.gapX || 220 } : {}) }));
  return (
    <Card title="Cloner" enabled={hasCloner(clip)} onToggle={(on) => upd(clip, (x) => (x.cloner = x.cloner ? { ...x.cloner, on } : newCloner('grid')))}
      summary={MODES.find(([m]) => m === c.mode)?.[1]}
      info="Repeats this layer in a line, a grid or a circle. The copies follow the layer: move, turn or animate it and they all do. With a delay, each copy does what the layer does a little later, so one animation becomes a wave.">
      <div className="flex gap-1 p-0.5 rounded-lg" style={{ background: 'var(--s-bg)' }}>
        {MODES.map(([m, label, Icon]) => (
          <button key={m} type="button" className="st-chip flex-1 !h-7 flex items-center justify-center gap-1" aria-pressed={c.mode === m} onClick={() => pick(m)}><Icon className="w-3.5 h-3.5" />{label}</button>
        ))}
      </div>
      {keys.filter((k) => !CLONER_NUMBERS[k].random && k !== 'delay').map(row)}
      {c.mode === 'circle' && (
        <div className="flex items-center justify-between">
          <span className="text-[12px]" style={{ color: 'var(--s-dim)' }} title="Each copy turns to point away from the middle">Face outwards</span>
          <Switch checked={!!c.align} onChange={(on) => set('align', on)} label="Face outwards" />
        </div>
      )}
      {row('delay')}
      <Select label="Delay order" value={c.order} onChange={(v) => set('order', v)} options={CLONER_ORDERS} />
      <SubLabel>Random</SubLabel>
      {keys.filter((k) => CLONER_NUMBERS[k].random).map(row)}
      <button type="button" className="st-btn w-full" onClick={() => set('seed', 1 + Math.floor(Math.random() * 9999))}>Shuffle</button>
    </Card>
  );
}
