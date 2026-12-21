'use client';

/*
 * A custom canvas size in pixels: width × height with a ratio lock, a swap button, common sizes
 * and a warning when this device can't draw or export that large.
 *
 * Typing doesn't touch the project: the size is applied on Enter or when the field loses focus
 * (changing the canvas drops the rendered preview, so it should happen once, not per keystroke).
 */
import { ArrowLeftRight, Link2, Link2Off, TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import { CANVAS_MAX, CANVAS_MIN, canvasSide, frameSize, setCanvasSize } from '../../model';
import { deviceCanvasMax } from '../../engine/perf';

const COMMON = [
  [1080, 1350, 'Portrait post'],
  [1200, 628, 'Link preview'],
  [1500, 500, 'Banner'],
  [2560, 1080, 'Ultrawide'],
  [1000, 1000, 'Square'],
  [3840, 1600, 'Cinema 4K'],
];

const gcd = (a, b) => (b ? gcd(b, a % b) : a);

/** "16 : 9" for tidy sizes, else "1.91 : 1". */
export function ratioText(w, h) {
  const g = gcd(w, h);
  const a = w / g, b = h / g;
  if (a <= 32 && b <= 32) return `${a} : ${b}`;
  return w >= h ? `${(w / h).toFixed(2)} : 1` : `1 : ${(h / w).toFixed(2)}`;
}

function Side({ label, value, onCommit }) {
  const [draft, setDraft] = useState(null);
  const commit = () => {
    if (draft == null) return;
    const n = parseInt(draft, 10);
    setDraft(null);
    if (Number.isFinite(n) && n > 0) onCommit(n);
  };
  return (
    <label className="flex-1 min-w-0 flex items-center gap-1.5 rounded-lg px-2 h-8" style={{ background: 'var(--s-bg)', boxShadow: 'inset 0 0 0 1px var(--s-line)' }}>
      <span className="text-[10px] font-semibold" style={{ color: 'var(--s-faint)' }}>{label}</span>
      <input
        className="flex-1 min-w-0 bg-transparent outline-none text-[12px] font-semibold tabular-nums text-right"
        inputMode="numeric"
        aria-label={label === 'W' ? 'Canvas width in pixels' : 'Canvas height in pixels'}
        value={draft ?? String(value)}
        onFocus={(e) => {
          setDraft(String(value));
          requestAnimationFrame(() => e.target.select());
        }}
        onChange={(e) => setDraft(e.target.value.replace(/[^\d]/g, ''))}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
          else if (e.key === 'Escape') {
            setDraft(null);
            requestAnimationFrame(() => e.target.blur());
          }
        }}
      />
      <span className="text-[10px]" style={{ color: 'var(--s-faint)' }}>px</span>
    </label>
  );
}

/**
 * settings: the project's settings; commit(fn): one undo step. Works for preset projects too:
 * typing a size there makes the canvas custom, starting from the preset's pixels.
 */
export function CanvasSizeFields({ settings, commit }) {
  const { width, height } = frameSize(settings);
  const [locked, setLocked] = useState(false);
  const apply = (w, h) => commit((d) => setCanvasSize(d.settings, w, h));
  const setW = (w) => apply(w, locked ? (w * height) / width : height);
  const setH = (h) => apply(locked ? (h * width) / height : width, h);
  const max = deviceCanvasMax();
  const big = Math.max(width, height) > max;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-1.5">
        <Side label="W" value={width} onCommit={setW} />
        <button type="button" onClick={() => setLocked((v) => !v)} aria-pressed={locked}
          title={locked ? 'Ratio locked: changing one side changes the other' : 'Lock the ratio'} aria-label="Lock the ratio"
          className="w-7 h-7 shrink-0 rounded-md flex items-center justify-center hover:bg-[var(--s-hover)]"
          style={{ color: locked ? 'var(--s-accent)' : 'var(--s-dim)' }}>
          {locked ? <Link2 className="w-3.5 h-3.5" /> : <Link2Off className="w-3.5 h-3.5" />}
        </button>
        <Side label="H" value={height} onCommit={setH} />
        <button type="button" onClick={() => apply(height, width)} title="Swap width and height" aria-label="Swap width and height"
          className="w-7 h-7 shrink-0 rounded-md flex items-center justify-center hover:bg-[var(--s-hover)]" style={{ color: 'var(--s-dim)' }}>
          <ArrowLeftRight className="w-3.5 h-3.5" />
        </button>
      </div>
      <div className="text-[11px] tabular-nums" style={{ color: 'var(--s-faint)' }}>
        Ratio {ratioText(width, height)} · {CANVAS_MIN}–{CANVAS_MAX} px, even numbers
      </div>
      <div className="flex flex-wrap gap-1">
        {COMMON.map(([w, h, name]) => {
          const on = w === width && h === height;
          return (
            <button key={`${w}x${h}`} type="button" title={name} onClick={() => apply(w, h)}
              className="rounded-full px-2 h-6 text-[10.5px] font-semibold tabular-nums transition-colors hover:bg-[var(--s-hover)]"
              style={{ background: on ? 'var(--s-accent-soft)' : 'var(--s-bg)', boxShadow: on ? '0 0 0 1.5px var(--s-accent)' : 'inset 0 0 0 1px var(--s-line)', color: on ? 'var(--s-text)' : 'var(--s-dim)' }}>
              {w}×{h}
            </button>
          );
        })}
      </div>
      {big && (
        <div className="flex gap-1.5 items-start text-[11px] rounded-lg p-2" role="note" style={{ background: 'rgba(245,158,11,0.1)', color: '#f59e0b' }}>
          <TriangleAlert className="w-3.5 h-3.5 shrink-0 mt-px" />
          <span>This device draws at most {max} px a side. The preview is scaled down, and exports on this device are limited to {max} px.</span>
        </div>
      )}
    </div>
  );
}

export { canvasSide, deviceCanvasMax };
