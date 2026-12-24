'use client';
/*
 * Tools panel (Premiere): a thin vertical strip beside the timeline. The timeline tools change
 * what a click / drag on a clip does (see Timeline.jsx); Type, Pen and the shapes add to the
 * picture. Tools that share a slot open from a long press or right click.
 */
import {
  ArrowRightToLine, Circle, Hand, MoveHorizontal, MousePointer2, PenTool, Pencil, Scissors, SplitSquareHorizontal, Square, Star, Triangle, Type, ZoomIn,
} from 'lucide-react';
import { useEffect } from 'react';
import { useOpenStudio as useStudio } from '../store';
import { addClip, editTextOnCanvas } from '../actions';
import { shapeDefaults } from '../components/Timeline';
import { ToolButton } from '../ui-kit';
import { pickPencil } from '../drawing';

/** Timeline tools; `key` is the shortcut (handled in shortcuts.js). */
export const TL_TOOLS = [
  { id: 'select', label: 'Selection tool', icon: MousePointer2, shortcut: 'V' },
  { id: 'track', label: 'Track Select Forward tool (Shift: all tracks)', icon: ArrowRightToLine, shortcut: 'A' },
  { id: 'ripple', label: 'Ripple Edit tool', icon: SplitSquareHorizontal, shortcut: 'B' },
  { id: 'razor', label: 'Razor tool (Shift: all tracks)', icon: Scissors, shortcut: 'C' },
  { id: 'slip', label: 'Slip tool', icon: MoveHorizontal, shortcut: 'Y' },
  { id: 'hand', label: 'Hand tool', icon: Hand, shortcut: 'H' },
  { id: 'zoom', label: 'Zoom tool (Alt: zoom out)', icon: ZoomIn, shortcut: 'Z' },
];
const byId = Object.fromEntries(TL_TOOLS.map((t) => [t.id, t]));
// slots that hold more than one tool (long press)
const EDIT_GROUP = ['ripple', 'slip'].map((id) => byId[id]);
const NAV_GROUP = ['hand', 'zoom'].map((id) => byId[id]);

const SHAPE_TOOLS = [
  { id: 'rect', label: 'Rectangle', icon: Square },
  { id: 'circle', label: 'Ellipse', icon: Circle },
  { id: 'triangle', label: 'Triangle', icon: Triangle },
  { id: 'star', label: 'Star', icon: Star },
];

export function ToolsPanel() {
  const tool = useStudio((s) => s.tlTool);
  const canvasTool = useStudio((s) => s.canvasTool);
  const S = useStudio.getState;
  useEffect(() => {
    const add = (n) => useStudio.setState((s) => ({ toolsShown: Math.max(0, s.toolsShown + n) }));
    add(1);
    return () => add(-1);
  }, []);
  const pick = (id) => {
    S().setTlTool(id);
    if (['pen', 'pencil'].includes(S().canvasTool?.type)) S().setCanvasTool(null);
  };
  const slot = (group) => byId[group.some((t) => t.id === tool) ? tool : group[0].id];
  const pen = canvasTool?.type === 'pen';
  const pencil = canvasTool?.type === 'pencil';
  const addShape = (id) => {
    const t = SHAPE_TOOLS.find((x) => x.id === id);
    if (t) addClip('shape', { name: t.label, shape: shapeDefaults(id) });
  };
  return (
    <div className="dk-tools" role="toolbar" aria-label="Tools" aria-orientation="vertical">
      <ToolButton tool={byId.select} active={tool === 'select' && !pen && !pencil} onSelect={pick} />
      <ToolButton tool={byId.track} active={tool === 'track'} onSelect={pick} />
      <ToolButton tool={slot(EDIT_GROUP)} group={EDIT_GROUP} active={EDIT_GROUP.some((t) => t.id === tool)} onSelect={pick} />
      <ToolButton tool={byId.razor} active={tool === 'razor'} onSelect={pick} />
      <ToolButton tool={slot(NAV_GROUP)} group={NAV_GROUP} active={NAV_GROUP.some((t) => t.id === tool)} onSelect={pick} />
      <span className="dk-tools-sep" />
      <ToolButton tool={{ id: 'pen', label: 'Pen tool: draw a shape on the Program monitor', icon: PenTool }} active={pen}
        onSelect={() => S().setCanvasTool(pen ? null : { type: 'pen', mode: 'shape' })} />
      <ToolButton tool={{ id: 'pencil', label: 'Pencil tool: draw freely on the Program monitor', icon: Pencil }} active={pencil} onSelect={pickPencil} />
      <ToolButton tool={{ id: 'shape', label: 'Rectangle (long press: other shapes)', icon: Square }} group={SHAPE_TOOLS} onSelect={(id) => addShape(id === 'shape' ? 'rect' : id)} />
      <ToolButton tool={{ id: 'type', label: 'Type tool: add text at the playhead', icon: Type }} onSelect={() => editTextOnCanvas(addClip('text', {}))} />
    </div>
  );
}
