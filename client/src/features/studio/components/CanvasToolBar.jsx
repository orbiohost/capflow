'use client';
/*
 * Options of the canvas tool in use (Pencil, Rig limb), in a strip above the viewer: next to the
 * picture, never on it. Same strip in the Basic and Advanced workspaces and on phones.
 */
import { Pencil, Undo2 } from 'lucide-react';
import { useOpenStudio as useStudio } from '../store';
import { PaintButton, ScrubbyNumber } from '../ui-kit';
import { RIG_STEPS, undoPencilLine, usePencil } from '../drawing';
import { findClip } from '../scope';

export function CanvasToolBar() {
  const tool = useStudio((s) => s.canvasTool);
  if (tool?.type === 'pencil') return <PencilBar tool={tool} />;
  if (tool?.type === 'rig') return <RigBar tool={tool} />;
  return null;
}

const done = () => useStudio.getState().setCanvasTool(null);

function PencilBar({ tool }) {
  const { color, width, smooth, filled } = usePencil();
  const lines = useStudio((s) => findClip(s.doc, tool.clipId)?.shape?.parts?.length || 0);
  return (
    <div className="st-ctool" role="toolbar" aria-label="Pencil options">
      <Pencil className="w-3.5 h-3.5 shrink-0 opacity-70" />
      <PaintButton value={color} allowNone={false} label="Line colour" width={28} height={18} onChange={(v) => typeof v === 'string' && usePencil.setState({ color: v })} />
      <label className="st-ctool-f"><span>Size</span><ScrubbyNumber value={width} min={1} max={200} step={1} suffix=" px" width={52} ariaLabel="Line width" onChange={(v) => usePencil.setState({ width: v })} /></label>
      <label className="st-ctool-f" title="How much the hand’s wobble is taken out"><span>Smooth</span><ScrubbyNumber value={smooth} min={0} max={10} step={1} width={36} ariaLabel="Smoothing" onChange={(v) => usePencil.setState({ smooth: v })} /></label>
      <button type="button" className="st-ctool-b" aria-pressed={filled} title="Fill what each line goes round" onClick={() => usePencil.setState({ filled: !filled })}>Fill</button>
      <span className="st-ctool-sep" />
      <button type="button" className="st-ctool-b" disabled={!lines} title="Undo the last line (Ctrl+Z)" aria-label="Undo the last line" onClick={undoPencilLine}><Undo2 className="w-3.5 h-3.5" /></button>
      <button type="button" className="st-ctool-b" disabled={!lines} title="The next line starts a layer of its own" onClick={() => useStudio.getState().setCanvasTool({ ...tool, clipId: null })}>New layer</button>
      <span className="flex-1" />
      <button type="button" className="st-ctool-b primary" title="Esc" onClick={done}>Done</button>
    </div>
  );
}

function RigBar({ tool }) {
  const step = tool.joints.length;
  return (
    <div className="st-ctool" role="toolbar" aria-label="Rig limb">
      <span className="st-ctool-steps" aria-hidden="true">{RIG_STEPS.map((_, i) => <i key={i} data-on={i <= step || undefined} />)}</span>
      <span className="st-ctool-hint" aria-live="polite">{step + 1} of 3 · {RIG_STEPS[step]}</span>
      <span className="flex-1" />
      <button type="button" className="st-ctool-b" disabled={!step} onClick={() => useStudio.getState().setCanvasTool({ ...tool, joints: tool.joints.slice(0, -1) })}>Back</button>
      <button type="button" className="st-ctool-b" title="Esc" onClick={done}>Cancel</button>
    </div>
  );
}
