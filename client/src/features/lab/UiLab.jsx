'use client';
/*
 * /lab/ui: every Studio UI-kit building block in one place, in the dark and light themes, to
 * review the pro look before it goes into the editor's panels.
 */
import { useState } from 'react';
import {
  Circle, Diamond, Download, Eye, Hand, Lock, MousePointer2, Pen, Plus, RectangleHorizontal, Scissors, Search,
  SplitSquareHorizontal, Square, Type, Volume2, ZoomIn, Film, Sparkles,
} from 'lucide-react';
import '@/features/studio/studio.css';
import '@/features/studio/advanced/advanced.css';
import '@/features/studio/refresh.css';
import {
  BottomSheet, Button, Checkbox, ColorSwatch, ContextMenuHost, Dropdown, Fab, GradientSwatch, IconButton, Modal, Panel,
  PropertyRow, ScrubbyNumber, SegmentedControl, Slider, Splitter, TimecodeField, ToolButton, Tooltip, Twirl, openContextMenu,
} from '@/features/studio/ui-kit';

const TOOLS = [
  { id: 'select', label: 'Selection tool', icon: MousePointer2, shortcut: 'V' },
  { id: 'razor', label: 'Razor tool', icon: Scissors, shortcut: 'C' },
  { id: 'slip', label: 'Slip tool', icon: SplitSquareHorizontal, shortcut: 'Y' },
  { id: 'pen', label: 'Pen tool', icon: Pen, shortcut: 'P' },
  { id: 'hand', label: 'Hand tool', icon: Hand, shortcut: 'H' },
  { id: 'zoom', label: 'Zoom tool', icon: ZoomIn, shortcut: 'Z' },
  { id: 'type', label: 'Type tool', icon: Type, shortcut: 'T' },
];
const SHAPES = [
  { id: 'rect', label: 'Rectangle tool', icon: Square, shortcut: 'Q' },
  { id: 'ellipse', label: 'Ellipse tool', icon: Circle, shortcut: 'Q' },
  { id: 'polygon', label: 'Polygon tool', icon: Diamond, shortcut: 'Q' },
];

const TOKENS = [
  ['--bg-app', 'App / gutters'], ['--bg-panel', 'Panel'], ['--bg-panel-head', 'Tab strip'], ['--bg-field', 'Field / tracks'],
  ['--bg-hover', 'Hover'], ['--bg-selected', 'Selected'], ['--text', 'Text'], ['--text-dim', 'Text dim'], ['--text-faint', 'Text faint'],
  ['--accent', 'Accent'], ['--value-link', 'Value'], ['--kf', 'Keyframe'], ['--danger', 'Danger'], ['--ok', 'OK'], ['--warn', 'Warning'], ['--brand', 'Brand (Export)'],
];
const LABELS = [['--label-video', 'Video'], ['--label-audio', 'Audio'], ['--label-graphics', 'Graphics'], ['--label-adjustment', 'Adjustment'], ['--label-nested', 'Nested']];

const GRADIENTS = [
  { type: 'linear', angle: 90, stops: [{ pos: 0, color: '#ff5f6d' }, { pos: 1, color: '#ffc371' }] },
  { type: 'linear', angle: 135, stops: [{ pos: 0, color: '#2d8ceb' }, { pos: 0.5, color: '#7b5cff' }, { pos: 1, color: '#ff4fa3' }] },
  { type: 'radial', stops: [{ pos: 0, color: '#ffffff' }, { pos: 1, color: '#00000000' }] },
  { type: 'angular', angle: 0, stops: [{ pos: 0, color: '#ff0000' }, { pos: 0.33, color: '#00ff00' }, { pos: 0.66, color: '#0000ff' }, { pos: 1, color: '#ff0000' }] },
];

function Card({ title, children, wide }) {
  return (
    <section className={`lab-card ${wide ? 'lab-wide' : ''}`}>
      <h2>{title}</h2>
      <div className="lab-card-body">{children}</div>
    </section>
  );
}

export function UiLab() {
  const [theme, setTheme] = useState('dark');
  const [tool, setTool] = useState('select');
  const [shape, setShape] = useState('rect');
  const [mode, setMode] = useState('edit');
  const [fit, setFit] = useState('full');
  const [pos, setPos] = useState([960, 540]);
  const [scale, setScale] = useState(100);
  const [rot, setRot] = useState(0);
  const [opacity, setOpacity] = useState(100);
  const [animated, setAnimated] = useState({ position: true });
  const [open, setOpen] = useState({ motion: true, opacity: true });
  const [time, setTime] = useState(12.4);
  const [color, setColor] = useState('#2d8ceb');
  const [check, setCheck] = useState(true);
  const [snap, setSnap] = useState(true);
  const [res, setRes] = useState('full');
  const [vol, setVol] = useState(0.8);
  const [modal, setModal] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [leftW, setLeftW] = useState(260);
  const shapeTool = SHAPES.find((s) => s.id === shape);

  return (
    <div className="studio lab-root" data-theme={theme} data-layout="desktop">
      <header className="lab-top">
        <strong>Studio UI kit</strong>
        <span className="lab-dim">Design tokens and building blocks for the pro editor (Premiere / After Effects style)</span>
        <span style={{ flex: 1 }} />
        <SegmentedControl ariaLabel="Theme" value={theme} onChange={setTheme} options={[{ value: 'dark', label: 'Dark' }, { value: 'light', label: 'Light' }]} />
      </header>

      <div className="lab-grid">
        <Card title="Colour tokens" wide>
          <div className="lab-tokens">
            {TOKENS.map(([v, l]) => (
              <div key={v} className="lab-token"><span style={{ background: `var(${v})` }} /><b>{l}</b><code>{v}</code></div>
            ))}
          </div>
          <div className="lab-row" style={{ marginTop: 10 }}>
            <span className="lab-dim">Clip labels</span>
            {LABELS.map(([v, l]) => <span key={v} className="lab-clip" style={{ background: `var(${v})` }}>{l}</span>)}
          </div>
        </Card>

        <Card title="Type">
          <p style={{ fontSize: 'var(--fs-md)' }}>Panel title, 13px</p>
          <p>Body and labels, 12px Inter (tabular numbers: 1,234.56)</p>
          <p style={{ fontSize: 'var(--fs-sm)', color: 'var(--text-dim)' }}>Secondary, 11px</p>
          <p className="uk-timecode" style={{ color: 'var(--cti)' }}>00:01:23:12 &nbsp;mono timecode</p>
        </Card>

        <Card title="Buttons">
          <div className="lab-row">
            <Button>Default</Button>
            <Button variant="primary">Primary</Button>
            <Button variant="primary" className="st-export"><Download className="w-3.5 h-3.5" />Export</Button>
            <Button disabled>Disabled</Button>
          </div>
          <div className="lab-row">
            <IconButton icon={Eye} label="Toggle track output" />
            <IconButton icon={Lock} label="Lock track" active />
            <IconButton icon={Volume2} label="Mute" shortcut="M" />
            <IconButton icon={Search} label="Search" size="sm" />
            <IconButton icon={Plus} label="Add" size="lg" />
          </div>
        </Card>

        <Card title="Tools panel (long press / right click the shape tool)">
          <div className="lab-row">
            <div className="lab-toolbar">
              {TOOLS.map((t) => <ToolButton key={t.id} tool={t} active={tool === t.id} onSelect={setTool} />)}
              <ToolButton tool={shapeTool} group={SHAPES} active={tool === 'shape'} onSelect={(id) => { setTool('shape'); if (SHAPES.some((s) => s.id === id)) setShape(id); }} />
            </div>
            <div className="lab-row" style={{ flexDirection: 'column', alignItems: 'flex-start' }}>
              <span>Active: <b>{tool === 'shape' ? shapeTool.label : TOOLS.find((t) => t.id === tool)?.label}</b></span>
              <SegmentedControl ariaLabel="Editor mode" value={mode} onChange={setMode} options={[{ value: 'edit', label: 'Edit', icon: Film }, { value: 'motion', label: 'Motion', icon: Sparkles }]} />
            </div>
          </div>
        </Card>

        <Card title="Docked panels, tab strip, 2px gutter" wide>
          <div className="lab-dock">
            <Panel style={{ width: leftW }} tabs={[
              { id: 'project', title: 'Project', render: () => <div className="lab-pad lab-dim">Bins and media</div>, menu: [{ label: 'List view' }, { label: 'Icon view' }] },
              { id: 'browser', title: 'Media Browser', render: () => <div className="lab-pad lab-dim">Files on this device</div> },
              { id: 'fx', title: 'Effects', render: () => <div className="lab-pad lab-dim">Video effects, transitions…</div> },
            ]} menu={[{ label: 'Close panel' }, { label: 'Undock panel' }]} />
            <Splitter dir="v" onStart={() => (window.__w = leftW)} onDrag={(d) => setLeftW(Math.max(160, Math.min(480, window.__w + d)))} />
            <Panel style={{ flex: 1 }} tabs={[{ id: 'program', title: 'Program: Sequence 01', render: () => (
              <div className="lab-monitor">
                <div className="lab-frame" />
                <div className="lab-row" style={{ justifyContent: 'space-between', padding: '4px 8px' }}>
                  <TimecodeField value={time} onChange={setTime} fps={30} max={600} />
                  <div style={{ width: 90 }}><Dropdown value={fit} onChange={setFit} options={[{ value: 'fit', label: 'Fit' }, { value: 'full', label: 'Full' }, { value: 'half', label: '1/2' }]} /></div>
                  <span className="uk-timecode" style={{ color: 'var(--text-dim)' }}>00:10:00:00</span>
                </div>
              </div>
            ) }]} />
          </div>
        </Card>

        <Card title="Effect Controls rows: twirl, stopwatch, scrubby values" wide>
          <div className="lab-props">
            <div className="uk-prop"><span><Twirl open={open.motion} onToggle={(v) => setOpen({ ...open, motion: v })} /></span><span className="uk-prop-name"><b>Motion</b></span><span /><span /></div>
            {open.motion && (
              <>
                <PropertyRow name="Position" indent={1} animated={animated.position} onAnimate={(v) => setAnimated({ ...animated, position: v })} changed={pos[0] !== 960 || pos[1] !== 540} onReset={() => setPos([960, 540])}>
                  <ScrubbyNumber value={pos[0]} step={1} onChange={(x) => setPos([x, pos[1]])} ariaLabel="Position X" />
                  <ScrubbyNumber value={pos[1]} step={1} onChange={(y) => setPos([pos[0], y])} ariaLabel="Position Y" />
                </PropertyRow>
                <PropertyRow name="Scale" indent={1} animated={animated.scale} onAnimate={(v) => setAnimated({ ...animated, scale: v })} changed={scale !== 100} onReset={() => setScale(100)}>
                  <ScrubbyNumber value={scale} step={0.1} min={0} max={10000} onChange={setScale} ariaLabel="Scale" />
                </PropertyRow>
                <PropertyRow name="Rotation" indent={1} animated={animated.rot} onAnimate={(v) => setAnimated({ ...animated, rot: v })} changed={rot !== 0} onReset={() => setRot(0)}>
                  <ScrubbyNumber value={rot} step={0.1} suffix="°" onChange={setRot} ariaLabel="Rotation" />
                </PropertyRow>
              </>
            )}
            <div className="uk-prop"><span><Twirl open={open.opacity} onToggle={(v) => setOpen({ ...open, opacity: v })} /></span><span className="uk-prop-name"><b>Opacity</b></span><span /><span /></div>
            {open.opacity && (
              <PropertyRow name="Opacity" indent={1} animated={animated.op} onAnimate={(v) => setAnimated({ ...animated, op: v })} changed={opacity !== 100} onReset={() => setOpacity(100)}>
                <ScrubbyNumber value={opacity} step={0.1} min={0} max={100} suffix=" %" onChange={setOpacity} ariaLabel="Opacity" />
              </PropertyRow>
            )}
          </div>
          <p className="lab-dim" style={{ marginTop: 6 }}>Drag a blue value left/right (Shift x10, Ctrl x0.1); click to type ("+10", "*2" work); arrows nudge.</p>
        </Card>

        <Card title="Form controls">
          <div className="lab-col">
            <Checkbox checked={check} onChange={setCheck} label="Linked selection" />
            <Checkbox checked={snap} onChange={setSnap} label="Snap in timeline" />
            <Checkbox checked mixed onChange={() => {}} label="Mixed state" />
            <SegmentedControl ariaLabel="Playback resolution" value={res} onChange={setRes} options={[{ value: 'full', label: 'Full' }, { value: 'half', label: '1/2' }, { value: 'quarter', label: '1/4' }]} />
            <div style={{ width: 260 }}><Slider label="Volume" value={vol} min={0} max={1} onChange={setVol} /></div>
          </div>
        </Card>

        <Card title="Colour and gradient swatches">
          <div className="lab-row">
            <ColorSwatch value={color} onChange={setColor} label="Fill colour" />
            <code>{color}</code>
          </div>
          <div className="lab-row">
            {GRADIENTS.map((g, i) => <GradientSwatch key={i} paint={g} label={`${g.type} gradient`} width={48} height={20} />)}
          </div>
        </Card>

        <Card title="Menus, tooltips, dialogs, sheets">
          <div className="lab-row">
            <Tooltip label="Ripple delete" shortcut="Shift+Del"><Button>Hover for tooltip</Button></Tooltip>
            <Button onClick={(e) => openContextMenu(e, [{ label: 'Cut', shortcut: 'Ctrl+X' }, { label: 'Copy', shortcut: 'Ctrl+C' }, { label: 'Paste', shortcut: 'Ctrl+V' }, '-', { label: 'Nest…' }, { label: 'Disabled', disabled: true }])}>Context menu</Button>
            <Button onClick={() => setModal(true)}>Modal</Button>
            <Button onClick={() => setSheet(true)}>Bottom sheet</Button>
          </div>
        </Card>
      </div>

      {modal && (
        <Modal title="Sequence settings" onClose={() => setModal(false)} footer={<><Button onClick={() => setModal(false)}>Cancel</Button><Button variant="primary" onClick={() => setModal(false)}>OK</Button></>}>
          <div className="lab-col">
            <PropertyRow name="Frame rate"><ScrubbyNumber value={30} step={1} onChange={() => {}} /> fps</PropertyRow>
            <PropertyRow name="Frame size"><RectangleHorizontal className="uk-icon" /> 1920 × 1080</PropertyRow>
          </div>
        </Modal>
      )}
      <BottomSheet open={sheet} onClose={() => setSheet(false)} title="Speed">
        <div className="lab-pad">Tap the handle to cycle peek / half / full; drag it or fling down to close.</div>
      </BottomSheet>
      <Fab icon={Plus} label="Add media" onClick={() => setSheet(true)} />
      <ContextMenuHost />
    </div>
  );
}
