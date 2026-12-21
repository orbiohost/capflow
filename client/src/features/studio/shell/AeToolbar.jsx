'use client';
/*
 * The Advanced workspace's toolbar (After Effects style), a 34px strip under the menu bar:
 *   Selection · Hand · Zoom | Camera · Anchor point | Shapes · Pen · Type | Brush · Clone · Eraser ·
 *   Puppet | Fill · Stroke · stroke width | Snapping
 * While the pen is on, its options come first: Shape | Mask, RotoBezier, and for a mask its mode,
 * feather and inverted.
 * Tools that share a slot open from a long press or right click. Our own icons, no Adobe artwork.
 */
import {
  ArrowUpDown, Bone, Brush, Circle, Crosshair, Eraser, Hand, Magnet, MousePointer2, Move, Orbit, PenTool, Pencil, PersonStanding, Square, Stamp, Star, Triangle, Type, ZoomIn,
} from 'lucide-react';
import { useStudio } from '../store';
import { Checkbox, Dropdown, PaintButton, ScrubbyNumber, SegmentedControl, ToolButton, Tooltip } from '../ui-kit';
import { MASK_MODES } from '../model';
import { compAt } from '../advanced/comp';
import { pickPencil, pickRig, strokeOf } from '../drawing';
import {
  SHAPES, activeTool, addTextLayer, has3D, pickAnchor, pickCamera, pickPaint, pickPen, pickPuppet, pickSelect, pickShape, pickViewTool,
  selectedLayers, setPenTarget, setShapePaint, usePenOptions, useShapeStyle,
} from './aeTools';

/** The pen's options: what it draws (Alt+G switches), RotoBezier, and a new mask's settings. */
function PenOptions() {
  const tool = useStudio((s) => s.canvasTool);
  const target = useStudio((s) => {
    const t = s.canvasTool;
    if (t?.mode !== 'layerMask' || !s.doc) return null;
    const c = compAt(s.doc, s.compPath).clips.find((x) => x.id === t.clipId);
    return c ? c.name || 'Layer' : null;
  });
  const o = usePenOptions();
  const set = (patch) => usePenOptions.setState(patch);
  const mask = tool?.mode === 'layerMask';
  return (
    <div className="ae-tools-group ae-pen-opts" aria-label="Pen options">
      <SegmentedControl size="sm" ariaLabel="The pen draws" value={mask ? 'mask' : 'shape'} onChange={setPenTarget}
        options={[
          { value: 'shape', label: 'Shape', title: 'Draw a new shape layer (Alt+G)' },
          { value: 'mask', label: 'Mask', title: 'Draw a mask on the selected layer (Alt+G)' },
        ]} />
      <Tooltip label="RotoBezier: click points and the curves are worked out for you (no handles to drag)" side="bottom">
        <span className="ae-pen-check"><Checkbox checked={o.roto} onChange={(v) => set({ roto: v })} label="RotoBezier" /></span>
      </Tooltip>
      {mask && (
        <>
          <span className="ae-tools-sep" />
          <span className="ae-tools-lbl ae-pen-target" title={`Masks go on ${target}`}>on <b>{target || '—'}</b></span>
          <Dropdown className="ae-pen-mode" ariaLabel="Mode of new masks" title="Mode of new masks" value={o.maskMode} options={MASK_MODES} onChange={(v) => set({ maskMode: v })} />
          <span className="ae-tools-lbl">Feather</span>
          <ScrubbyNumber value={o.feather} min={0} max={1000} step={1} suffix=" px" width={52} ariaLabel="Feather of new masks" onChange={(v) => set({ feather: v })} />
          <span className="ae-pen-check"><Checkbox checked={o.inverted} onChange={(v) => set({ inverted: v })} label="Inverted" /></span>
        </>
      )}
    </div>
  );
}

const SHAPE_ICONS = { rect: Square, circle: Circle, triangle: Triangle, star: Star };
const SHAPE_TOOLS = SHAPES.map(([id, label]) => ({ id, label: `${label} tool: drag in the viewer (Shift: square, Alt: from the centre)`, icon: SHAPE_ICONS[id], shortcut: 'Q' }));
const CAMERA_TOOLS = [
  { id: 'orbit', label: 'Orbit camera tool', icon: Orbit, shortcut: 'C' },
  { id: 'track', label: 'Track XY camera tool', icon: Move, shortcut: 'C' },
  { id: 'dolly', label: 'Track Z camera tool (dolly)', icon: ArrowUpDown, shortcut: 'C' },
];
const PAINT_TOOLS = [
  { id: 'brush', label: 'Brush tool: paint on the selected layer', icon: Brush },
  { id: 'clone', label: 'Clone stamp tool (Alt+click sets the source)', icon: Stamp },
  { id: 'eraser', label: 'Eraser tool', icon: Eraser },
];

/** Picks the last-used tool of a slot (the slot shows it, as After Effects does). */
const slotTool = (tools, current, fallback) => tools.find((t) => t.id === current) || tools.find((t) => t.id === fallback) || tools[0];

export function AeToolbar() {
  const active = useStudio(activeTool);
  const camMode = useStudio((s) => (s.canvasTool?.type === 'camera3d' ? s.canvasTool.mode : null));
  const shapeNow = useStudio((s) => (s.canvasTool?.type === 'shapeDraw' ? s.canvasTool.shape : null));
  const threeD = useStudio(has3D);
  const snapping = useStudio((s) => !!s.prefs.snapping);
  // drawing a mask: fill and stroke don't apply, the pen's mask options take their place
  const penMask = useStudio((s) => s.canvasTool?.type === 'pen' && s.canvasTool.mode === 'layerMask');
  // fill / stroke: the selected shape layer's, else the style the next shape is drawn with
  const shapeSel = useStudio((s) => {
    const c = s.selection.length ? selectedLayers(['shape'])[0] : null;
    return c?.shape || null;
  });
  const nextStyle = useShapeStyle();
  const paint = shapeSel || nextStyle;
  const S = useStudio.getState;

  const shapeTool = slotTool(SHAPE_TOOLS, shapeNow, 'rect');
  const camTool = slotTool(CAMERA_TOOLS, camMode, 'orbit');
  const paintTool = slotTool(PAINT_TOOLS, ['brush', 'clone', 'eraser'].includes(active) ? active : null, 'brush');

  return (
    <div className="ae-tools" role="toolbar" aria-label="Tools">
      <div className="ae-tools-group">
        <ToolButton orientation="horizontal" tool={{ id: 'select', label: 'Selection tool', icon: MousePointer2, shortcut: 'V' }} active={active === 'select'} onSelect={pickSelect} />
        <ToolButton orientation="horizontal" tool={{ id: 'hand', label: 'Hand tool: drag to pan the viewer', icon: Hand, shortcut: 'H' }} active={active === 'hand'} onSelect={() => pickViewTool('hand')} />
        <ToolButton orientation="horizontal" tool={{ id: 'zoom', label: 'Zoom tool: click to zoom in, Alt+click to zoom out', icon: ZoomIn, shortcut: 'Z' }} active={active === 'zoom'} onSelect={() => pickViewTool('zoom')} />
      </div>
      <span className="ae-tools-sep" />
      <div className="ae-tools-group">
        <span className={threeD ? undefined : 'ae-tools-off'}>
          <ToolButton orientation="horizontal" tool={camTool} group={CAMERA_TOOLS} active={active === 'camera'} onSelect={(id) => pickCamera(CAMERA_TOOLS.some((t) => t.id === id) ? id : undefined)} />
        </span>
        <ToolButton orientation="horizontal" tool={{ id: 'anchor', label: 'Anchor point tool: snap the anchor to a corner, edge or centre', icon: Crosshair, shortcut: 'Y' }} active={active === 'anchor'} onSelect={pickAnchor} />
      </div>
      <span className="ae-tools-sep" />
      <div className="ae-tools-group">
        <ToolButton orientation="horizontal" tool={shapeTool} group={SHAPE_TOOLS} active={active === 'shape'} onSelect={pickShape} />
        <ToolButton orientation="horizontal" tool={{ id: 'pen', label: 'Pen tool: click for corners, drag for curves, Enter to finish', icon: PenTool, shortcut: 'G' }} active={active === 'pen'} onSelect={pickPen} />
        <ToolButton orientation="horizontal" tool={{ id: 'pencil', label: 'Pencil tool: draw freely (Shift: straight line). Lines join one drawing layer', icon: Pencil, shortcut: 'Shift+G' }} active={active === 'pencil'} onSelect={pickPencil} />
        <ToolButton orientation="horizontal" tool={{ id: 'type', label: 'Type tool: add a text layer', icon: Type }} onSelect={addTextLayer} />
      </div>
      <span className="ae-tools-sep" />
      <div className="ae-tools-group">
        <ToolButton orientation="horizontal" tool={paintTool} group={PAINT_TOOLS} active={['brush', 'clone', 'eraser'].includes(active)} onSelect={pickPaint} />
        <ToolButton orientation="horizontal" tool={{ id: 'puppet', label: 'Puppet Position pin tool: bend the selected layer', icon: PersonStanding }} active={active === 'puppet'} onSelect={pickPuppet} />
        <ToolButton orientation="horizontal" tool={{ id: 'rig', label: 'Rig limb tool: select the upper and lower part of an arm or leg, then click its three joints', icon: Bone }} active={active === 'rig'} onSelect={pickRig} />
      </div>
      <span className="ae-tools-sep" />
      {active === 'pen' && (
        <>
          <PenOptions />
          {!penMask && <span className="ae-tools-sep" />}
        </>
      )}
      {!penMask && (
      <div className="ae-tools-group ae-tools-paint" aria-label={shapeSel ? 'Selected shape' : 'Next shape'}>
        <span className="ae-tools-lbl">Fill</span>
        <PaintButton value={paint.fill} label={shapeSel ? 'Fill of the selected shape' : 'Fill for new shapes'} width={30} height={18} onChange={(v) => setShapePaint({ fill: v }, 'fill')} />
        <span className="ae-tools-lbl">Stroke</span>
        <PaintButton value={paint.stroke || '#ffffff'} allowNone={false} label={shapeSel ? 'Stroke of the selected shape' : 'Stroke for new shapes'} width={30} height={18}
          onChange={(v) => setShapePaint({ stroke: v, ...(strokeOf(paint) ? {} : { strokeWidth: 4 }) }, 'stroke')} />
        <ScrubbyNumber value={strokeOf(paint)} min={0} max={200} step={1} suffix=" px" width={52} ariaLabel="Stroke width" onChange={(v) => setShapePaint({ strokeWidth: v }, 'strokeWidth')} />
      </div>
      )}
      <span className="flex-1" />
      <div className="ae-tools-group">
        <Tooltip label={snapping ? 'Snapping on: layers snap to the frame centre in the viewer, and to edits in the timeline (Ctrl while dragging: off for that drag)' : 'Snapping off (Ctrl while dragging: on for that drag)'} side="bottom">
          <button type="button" className="uk-tool ae-tools-snap" aria-pressed={snapping} aria-label="Snapping" onClick={() => S().setPref('snapping', !snapping)}>
            <Magnet className="uk-icon" strokeWidth={1.5} />
            <span>Snapping</span>
          </button>
        </Tooltip>
      </div>
    </div>
  );
}
