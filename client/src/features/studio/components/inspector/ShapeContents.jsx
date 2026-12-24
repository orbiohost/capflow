'use client';

/*
 * The contents of a shape layer: its paths, groups, fills, strokes and operators as a list, with the
 * settings of the picked one below it. An ordinary shape gets the list with "Edit contents".
 */
import { ArrowDown, ArrowUp, Copy, Eye, EyeOff, Group, Plus, Trash2 } from 'lucide-react';
import {
  ADDABLE, MERGE_MODES, STROKE_CAPS, STROKE_JOINS, addItem, duplicateItem, findItem, groupItem, hasItems, itemLabel, itemNumbers, moveItem, newItem, removeItem, setItem, toItems, ungroupItem, walkItems,
} from '@framity/shared/studio/shapeItems';
import { useStudio } from '../../store';
import { edit } from '../../actions';
import { valueAt } from '../../model';
import { openMenu, Select } from '../ui';
import { PaintButton } from '../../ui-kit/paint';
import { upd, useLocal } from './common';
import { Card, KRow, SwitchRow } from './controls';

// slider ends, in shown units, where the allowed values go further than is handy to drag
const HANDY = { x: 100, y: 100, w: 200, h: 200, ax: 500, ay: 500, sx: 300, sy: 300, rot: 360, width: 80, radius: 300, dash: 200, gap: 200, dashOffset: 400, waLength: 400, waPhase: 360 };
const RULES = [['', 'As the path says'], ['nonzero', 'Non-zero winding'], ['evenodd', 'Even-odd']];

export function ShapeContents({ clip }) {
  const local = useLocal(clip);
  const picked = useStudio((s) => (s.activeItem?.clipId === clip.id ? s.activeItem.itemId : null));
  const pick = (id) => useStudio.getState().setActiveItem(id ? { clipId: clip.id, itemId: id } : null);
  const change = (fn, key) => upd(clip, fn, key);

  if (!hasItems(clip.shape)) {
    return (
      <Card title="Contents" info="Turns this shape into a list of paths, fills, strokes and groups, so one layer can hold a whole logo: several colours, holes, two outlines, Merge Paths. It looks the same, and its keyframes are kept.">
        <button type="button" className="st-btn sm" onClick={() => change((c) => toItems(c))}>Edit contents</button>
      </Card>
    );
  }
  const rows = [];
  walkItems(clip.shape.items, (item, depth, list, index) => void rows.push({ item, depth, first: index === 0, last: index === list.length - 1 }));
  const item = picked && findItem(clip.shape, picked)?.item;
  const add = (what) => {
    const made = newItem(what);
    // inside the picked group, or next to the picked item
    const at = item?.type === 'group' ? { into: item.id } : item ? { before: ['fill', 'stroke', 'path'].includes(made.type) ? item.id : null, into: null } : {};
    change((c) => addItem(c, made, at));
    pick(made.id);
  };
  return (
    <Card title="Contents" summary={`${rows.length}`} defaultOpen
      info="Read from the top: an operator changes the paths above it, a fill or stroke paints the paths above it, and what is higher is in front. Pick a path to drag its points on the preview.">
      <ul className="st-items" role="listbox" aria-label="Contents">
        {rows.map(({ item: i, depth }) => (
          <li key={i.id} role="option" aria-selected={i.id === picked} data-off={i.on === false || undefined} style={{ paddingLeft: 6 + depth * 14 }}>
            <button type="button" className="st-item-eye" aria-label={`${i.on === false ? 'Show' : 'Hide'} ${itemLabel(i)}`} onClick={() => change((c) => setItem(c, i.id, { on: i.on === false }))}>
              {i.on === false ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            </button>
            <button type="button" className="st-item-name" onClick={() => pick(i.id === picked ? null : i.id)}>{itemLabel(i)}</button>
            {i.color !== undefined && <PaintButton value={valueAt(clip, `item.${i.id}.color`, local)} label={`${itemLabel(i)} colour`} allowNone={false} width={34} height={14} onChange={(v) => edit.setProp(clip, `item.${i.id}.color`, v)} />}
          </li>
        ))}
      </ul>
      <div className="flex items-center gap-1">
        <button type="button" className="st-btn sm" onClick={(e) => openMenu(e, ADDABLE().map(([what, label]) => ({ label, onClick: () => add(what) })))}><Plus className="w-3.5 h-3.5" />Add</button>
        <span className="flex-1" />
        {item && [
          ['Move up', ArrowUp, () => change((c) => moveItem(c, item.id, -1)), rows.find((r) => r.item === item)?.first],
          ['Move down', ArrowDown, () => change((c) => moveItem(c, item.id, 1)), rows.find((r) => r.item === item)?.last],
          [item.type === 'group' ? 'Ungroup' : 'Put in a group', Group, () => change((c) => (item.type === 'group' ? ungroupItem(c, item.id) : groupItem(c, item.id)))],
          ['Duplicate', Copy, () => change((c) => duplicateItem(c, item.id))],
          ['Delete', Trash2, () => (change((c) => removeItem(c, item.id)), pick(null))],
        ].map(([label, Icon, run, off]) => (
          <button key={label} type="button" className="st-btn icon sm" title={label} aria-label={label} disabled={!!off} onClick={run}><Icon className="w-3.5 h-3.5" /></button>
        ))}
      </div>
      {item && (
        <div className="st-card-body">
          {item.type === 'merge' && <Select label="Mode" value={item.mode} options={MERGE_MODES} onChange={(v) => change((c) => setItem(c, item.id, { mode: v }))} />}
          {item.type === 'fill' && <Select label="Holes" value={item.rule || ''} options={RULES} onChange={(v) => change((c) => setItem(c, item.id, { rule: v || undefined }))} />}
          {item.type === 'stroke' && <Select label="Ends" value={item.cap || 'round'} options={STROKE_CAPS} onChange={(v) => change((c) => setItem(c, item.id, { cap: v }))} />}
          {item.type === 'stroke' && <Select label="Corners" value={item.join || 'round'} options={STROKE_JOINS} onChange={(v) => change((c) => setItem(c, item.id, { join: v }))} />}
          {item.op === 'trim' && <SwitchRow label="Fade the fill in" checked={item.fillIn} onChange={(v) => change((c) => setItem(c, item.id, { fillIn: v }))} />}
          {Object.entries(itemNumbers(item)).map(([k, d]) => {
            const s = d.scale || 1, far = HANDY[k] ?? Infinity;
            const min = Math.max(d.min * s, -far), max = Math.min(d.max * s, far === Infinity ? 1000 : far);
            return <KRow key={k} clip={clip} k={`item.${item.id}.${k}`} label={d.label} min={['w', 'h', 'width'].includes(k) ? 0 : Math.max(min, -1000)} max={max} step={max - min <= 10 ? 0.05 : 1} scale={s} suffix={d.suffix?.trim()} local={local} />;
          })}
        </div>
      )}
    </Card>
  );
}
