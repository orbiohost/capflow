'use client';

import { useState } from 'react';
import { ArrowDown, ArrowUp, Copy, Eye, EyeOff, GripVertical, Layers, Plus, RectangleHorizontal, Sparkles, Trash2, Type } from 'lucide-react';
import { MOTION_PRESET_GROUPS, MOTION_SCOPES, MOTION_TRIGGERS, WORD_STATES, WORD_TARGETS } from '@framity/shared';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/cn';
import { IconButton } from './controls';
import { useDesigner } from './store';

const label = (list, id) => list.find((x) => x.id === id)?.label || id;

export function ruleSummary(ws) {
  const m = ws.match || {};
  let who = label(WORD_TARGETS, m.target);
  if (m.target === 'keywords') who = m.words?.length ? `“${m.words.slice(0, 3).join('”, “')}”${m.words.length > 3 ? ` +${m.words.length - 3}` : ''}` : 'No keywords yet';
  if (m.target === 'long') who = `${m.minChars}+ letters`;
  if (m.target === 'nth') who = `Every ${m.every}${m.offset ? ` from ${m.offset + 1}` : ''}`;
  const when = m.state && m.state !== 'any' ? ` · ${label(WORD_STATES, m.state).toLowerCase()}` : '';
  return who + when;
}

const motionSummary = (m) => `${label(MOTION_SCOPES, m.scope)} · ${label(MOTION_TRIGGERS, m.trigger).toLowerCase()} · ${m.duration}ms`;

function Group({ title, icon: Icon, count, onAdd, addMenu, children }) {
  return (
    <div className="py-1.5">
      <div className="flex items-center h-7 px-3 gap-1.5">
        <Icon className="w-3.5 h-3.5 text-white/35" />
        <span className="text-[11px] font-semibold text-white/55 flex-1">{title}</span>
        <span className="text-[10.5px] text-white/25 tabular-nums mr-1">{count}</span>
        {addMenu || <IconButton icon={Plus} title={`Add ${title.toLowerCase()}`} onClick={onAdd} />}
      </div>
      <div className="px-1.5">{children}</div>
    </div>
  );
}

function Item({ kind, item, index, active, onSelect, swatch, subtitle, mono, draggableStyle }) {
  const edit = useDesigner((s) => s.edit);
  const move = useDesigner((s) => s.move);
  const remove = useDesigner((s) => s.remove);
  const duplicate = useDesigner((s) => s.duplicate);
  const [over, setOver] = useState(null);
  const listKey = { wordStyle: 'wordStyles', plate: 'plates', motion: 'motion' }[kind];
  const last = useDesigner((s) => s.design[listKey].length - 1);
  const mime = `application/x-framity-${kind}`;

  return (
    <div
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData(mime, String(index));
        if (draggableStyle) e.dataTransfer.setData('application/x-framity-word-style', item.id);
        e.dataTransfer.effectAllowed = 'copyMove';
      }}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes(mime)) return;
        e.preventDefault();
        const r = e.currentTarget.getBoundingClientRect();
        setOver(e.clientY < r.top + r.height / 2 ? 'above' : 'below');
      }}
      onDragLeave={() => setOver(null)}
      onDrop={(e) => {
        const from = Number(e.dataTransfer.getData(mime));
        setOver(null);
        if (!Number.isFinite(from)) return;
        let to = over === 'below' ? index + 1 : index;
        if (from < to) to -= 1;
        move(kind, from, to);
      }}
      onClick={onSelect}
      className={cn(
        'group relative flex items-center gap-2 h-[42px] max-lg:h-[50px] pl-1 pr-1.5 rounded-[8px] cursor-default select-none',
        active ? 'bg-white/[0.09]' : 'hover:bg-white/[0.04]',
        item.enabled === false && 'opacity-45',
      )}
    >
      {over && <div className={cn('absolute left-2 right-2 h-[2px] bg-brand rounded-full', over === 'above' ? '-top-px' : '-bottom-px')} />}
      {/* a finger can't drag these: arrows instead */}
      <div className="flex lg:hidden -space-x-1">
        <IconButton icon={ArrowUp} title="Move up" disabled={index === 0} onClick={(e) => { e.stopPropagation(); move(kind, index, index - 1); }} />
        <IconButton icon={ArrowDown} title="Move down" disabled={index === last} onClick={(e) => { e.stopPropagation(); move(kind, index, index + 1); }} />
      </div>
      <GripVertical className="max-lg:hidden w-3.5 h-3.5 text-white/20 group-hover:text-white/40 cursor-grab shrink-0" />
      {swatch}
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-1.5">
          <span className="text-[12px] text-white/90 truncate">{item.name}</span>
          {mono && <span className="font-mono text-[10px] text-white/30 truncate">#{item.id}</span>}
        </div>
        <div className="text-[10.5px] text-white/40 truncate">{subtitle}</div>
      </div>
      <div className="flex lg:hidden lg:group-hover:flex items-center">
        <IconButton icon={Copy} title="Duplicate" onClick={(e) => { e.stopPropagation(); duplicate(kind, item.id); }} />
        <IconButton icon={Trash2} title="Delete" onClick={(e) => { e.stopPropagation(); remove(kind, item.id); }} />
      </div>
      <IconButton
        icon={item.enabled === false ? EyeOff : Eye}
        title={item.enabled === false ? 'Show' : 'Hide'}
        className={item.enabled === false ? '' : 'lg:opacity-0 lg:group-hover:opacity-100'}
        onClick={(e) => {
          e.stopPropagation();
          edit((d) => {
            const x = d[listKey].find((y) => y.id === item.id);
            x.enabled = x.enabled === false;
          });
        }}
      />
    </div>
  );
}

export function LayersPanel() {
  const design = useDesigner((s) => s.design);
  const selection = useDesigner((s) => s.selection);
  const select = useDesigner((s) => s.select);
  const addWordStyle = useDesigner((s) => s.addWordStyle);
  const addPlate = useDesigner((s) => s.addPlate);
  const addMotion = useDesigner((s) => s.addMotion);
  if (!design) return null;
  const is = (kind, id) => selection.kind === kind && selection.id === id;

  return (
    <div className="h-full overflow-y-auto ds-scroll">
      <button
        onClick={() => select('design')}
        className={cn('mx-1.5 mt-2 w-[calc(100%-12px)] flex items-center gap-2 h-9 px-2.5 rounded-[8px] text-left', selection.kind === 'design' ? 'bg-white/[0.09]' : 'hover:bg-white/[0.04]')}
      >
        <Type className="w-3.5 h-3.5 text-white/50" />
        <span className="text-[12px] text-white/90 flex-1">Text & layout</span>
        <span className="text-[10.5px] text-white/35 truncate max-w-[110px]">{design.base.fontFamily}</span>
      </button>

      <Group title="Word styles" icon={Layers} count={design.wordStyles.length} onAdd={() => addWordStyle()}>
        {design.wordStyles.map((ws, i) => (
          <Item
            key={ws.id}
            kind="wordStyle"
            item={ws}
            index={i}
            active={is('wordStyle', ws.id)}
            onSelect={() => select('wordStyle', ws.id)}
            swatch={<span className="w-3 h-3 rounded-[4px] shrink-0 ring-1 ring-black/40" style={{ background: ws.color }} />}
            subtitle={ruleSummary(ws)}
            mono
            draggableStyle
          />
        ))}
        <p className="px-2.5 pt-1.5 pb-1 text-[10.5px] leading-snug text-white/30">
          Lower styles win. Drag a style onto a word on the canvas to add that word to it.
        </p>
      </Group>

      <Group title="Plates" icon={RectangleHorizontal} count={design.plates.length} onAdd={() => addPlate()}>
        {design.plates.map((p, i) => (
          <Item
            key={p.id}
            kind="plate"
            item={p}
            index={i}
            active={is('plate', p.id)}
            onSelect={() => select('plate', p.id)}
            swatch={<span className="w-3 h-3 rounded-[3px] shrink-0 ring-1 ring-white/15" style={{ background: p.color.startsWith('$') ? '#888' : p.color, opacity: Math.max(0.35, p.opacity / 100) }} />}
            subtitle={p.scope === 'block' ? 'Behind the caption' : 'Behind each line'}
          />
        ))}
      </Group>

      <Group
        title="Motion"
        icon={Sparkles}
        count={design.motion.length}
        addMenu={
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" title="Add motion" className="w-6 h-6 inline-flex items-center justify-center rounded-[6px] text-white/50 hover:text-white hover:bg-white/[0.07]">
                <Plus className="w-3.5 h-3.5" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-56 max-h-[70vh] overflow-y-auto">
              <DropdownMenuItem onSelect={() => addMotion(null)}>Empty track</DropdownMenuItem>
              {MOTION_PRESET_GROUPS.map((g) => (
                <div key={g.id}>
                  <DropdownMenuSeparator />
                  <DropdownMenuLabel>{g.label}</DropdownMenuLabel>
                  {g.presets.map((p) => (
                    <DropdownMenuItem key={p.id} onSelect={() => addMotion(p.id)}>{p.name}</DropdownMenuItem>
                  ))}
                </div>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        }
      >
        {design.motion.map((m, i) => (
          <Item
            key={m.id}
            kind="motion"
            item={m}
            index={i}
            active={is('motion', m.id)}
            onSelect={() => select('motion', m.id)}
            swatch={<span className="w-3 h-3 rotate-45 scale-75 rounded-[2px] shrink-0 bg-amber-300/80" />}
            subtitle={motionSummary(m)}
          />
        ))}
        {!design.motion.length && <p className="px-2.5 py-2 text-[11px] text-white/35">No motion. The caption appears and stays still.</p>}
      </Group>
    </div>
  );
}
