'use client';

/* Auto layout in the Inspector: the box's own settings, and a way to put a text in a box that fits it. */
import { AlignHorizontalSpaceAround, AlignVerticalSpaceAround, LayoutGrid } from 'lucide-react';
import { FLOW_ALIGNS, FLOW_DEFAULTS, FLOW_HUGS, FLOW_JUSTIFY, canFlow, flowItems, flowOf } from '@framity/shared/studio/autoLayout';
import { changeFlow } from '../../autoLayout';
import { holderOf } from '../../scope';
import { useOpenStudio as useStudio } from '../../store';
import { Select, Slider } from '../ui';
import { Card } from './controls';

const DIRS = [['row', 'Row', AlignHorizontalSpaceAround], ['column', 'Column', AlignVerticalSpaceAround], ['grid', 'Grid', LayoutGrid]];

export function LayoutCard({ clip }) {
  const count = useStudio((s) => (clip.flow ? flowItems(holderOf(s.doc, clip.id).clips, clip).length : 0));
  if (!canFlow(clip)) return null;
  const f = flowOf(clip) || FLOW_DEFAULTS;
  const set = (k, v) => changeFlow(clip.id, { [k]: v }, k);
  return (
    <div className="mt-2">
      <Card title="Auto layout" enabled={!!clip.flow} onToggle={(on) => changeFlow(clip.id, on ? {} : null)}
        summary={`${DIRS.find(([d]) => d === f.dir)?.[1]}, ${count} layer${count === 1 ? '' : 's'}`}
        info="Lines up the layers whose parent is this box, and grows the box to fit them when their words change. Drag a layer past its neighbour on the preview to change the order.">
        {!count && <p className="st-label">Nothing in the box yet. Set this box as the parent of a layer (Advanced mode), or select layers and choose “Put in a box” from the right-click menu.</p>}
        <div className="flex gap-1 p-0.5 rounded-lg" style={{ background: 'var(--s-bg)' }}>
          {DIRS.map(([d, label, Icon]) => (
            <button key={d} type="button" className="st-chip flex-1 !h-7 flex items-center justify-center gap-1" aria-pressed={f.dir === d} onClick={() => set('dir', d)}><Icon className="w-3.5 h-3.5" />{label}</button>
          ))}
        </div>
        {f.dir === 'grid' && <Slider label="Columns" value={f.cols} min={1} max={8} step={1} onChange={(v) => set('cols', v)} />}
        <Slider label="Gap" value={f.gap} min={0} max={200} step={1} onChange={(v) => set('gap', v)} />
        <Slider label="Side padding" value={f.padX} min={0} max={200} step={1} onChange={(v) => set('padX', v)} />
        <Slider label="Top padding" value={f.padY} min={0} max={200} step={1} onChange={(v) => set('padY', v)} />
        <Select label="Align" value={f.align} onChange={(v) => set('align', v)} options={FLOW_ALIGNS} />
        <Select label="Box size" value={f.hug} onChange={(v) => set('hug', v)} options={FLOW_HUGS} />
        {f.hug !== 'both' && <Select label="Spread" value={f.justify} onChange={(v) => set('justify', v)} options={FLOW_JUSTIFY} />}
      </Card>
    </div>
  );
}
