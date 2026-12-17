'use client';
/*
 * Value fields of the pro editor.
 *  ScrubbyNumber  blue underlined number: drag left / right to change it (Shift x10, Ctrl / Cmd
 *                 x0.1), click to type, arrow keys to nudge, Esc to cancel (After Effects style)
 *  TimecodeField  HH:MM:SS:FF; scrubs in frames, accepts "1:12", "90" (frames), "+15", "-1:00"
 *  PropertyRow    stopwatch | name | value(s) | reset: one row of Effect Controls / Properties
 */
import { useEffect, useRef, useState } from 'react';
import { RotateCcw, Timer } from 'lucide-react';

const cx = (...c) => c.filter(Boolean).join(' ');
const clamp = (v, min, max) => Math.max(min ?? -Infinity, Math.min(max ?? Infinity, v));
const decimals = (step) => Math.max(0, Math.min(4, -Math.floor(Math.log10(step || 1) + 1e-9)));

/**
 * value, onChange(v) while dragging / typing; onStart / onEnd around a drag (one undo step).
 * step: change per pixel dragged (and per arrow key); precision: decimals shown (from step).
 */
export function ScrubbyNumber({ value, onChange, onStart, onEnd, min, max, step = 1, precision, suffix = '', disabled, width, ariaLabel, format, parse }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const drag = useRef(null);
  const input = useRef(null);
  const dp = precision ?? decimals(step);
  const v = Number.isFinite(value) ? value : 0;
  const shown = format ? format(v) : `${v.toFixed(dp)}${suffix}`;

  useEffect(() => {
    if (editing) requestAnimationFrame(() => input.current?.select());
  }, [editing]);

  const down = (e) => {
    if (disabled || e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, start: v, moved: false, last: v };
  };
  const move = (e) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.x;
    if (!d.moved && Math.abs(dx) < 3) return;
    if (!d.moved) {
      d.moved = true;
      onStart?.();
    }
    const k = e.shiftKey ? 10 : e.ctrlKey || e.metaKey ? 0.1 : 1;
    const next = clamp(Number((d.start + dx * step * k).toFixed(dp + 1)), min, max);
    if (next !== d.last) {
      d.last = next;
      onChange(next);
    }
  };
  const up = () => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (d.moved) onEnd?.();
    else {
      setDraft(format ? shown : String(Number(v.toFixed(dp))));
      setEditing(true);
    }
  };
  const commit = () => {
    const n = parse ? parse(draft, v) : evalNumber(draft, v);
    if (Number.isFinite(n)) {
      onStart?.();
      onChange(clamp(n, min, max));
      onEnd?.();
    }
    setEditing(false);
  };

  if (editing) {
    return (
      <input ref={input} className="uk-scrub-input" style={width ? { width } : undefined} value={draft} aria-label={ariaLabel}
        onChange={(e) => setDraft(e.target.value)} onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit();
          if (e.key === 'Escape') setEditing(false);
          e.stopPropagation();
        }} />
    );
  }
  return (
    <span role="spinbutton" tabIndex={disabled ? -1 : 0} aria-label={ariaLabel} aria-valuenow={v} aria-valuemin={min} aria-valuemax={max} aria-disabled={disabled || undefined}
      className={cx('uk-scrub', disabled && 'uk-disabled')} style={width ? { minWidth: width } : undefined}
      data-scrub="" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
      onKeyDown={(e) => {
        if (disabled) return;
        const k = e.shiftKey ? 10 : e.ctrlKey || e.metaKey ? 0.1 : 1;
        if (e.key === 'ArrowUp' || e.key === 'ArrowRight') onChange(clamp(v + step * k, min, max));
        else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') onChange(clamp(v - step * k, min, max));
        else if (e.key === 'Enter') {
          setDraft(String(Number(v.toFixed(dp))));
          setEditing(true);
        } else return;
        e.preventDefault();
        e.stopPropagation();
      }}>
      {shown}
    </span>
  );
}

/** "12.5" (absolute; "-5" is a negative number), "+5" (relative), "*2" / "/2" (scale). */
function evalNumber(text, current) {
  const s = String(text).trim().replace(',', '.').replace(/[^\d.+\-*/e]/gi, '');
  if (!s) return NaN;
  const rel = s.match(/^([+\-*/])\s*(\d*\.?\d+)$/);
  if (rel && /^[+*/]/.test(s)) {
    const n = Number(rel[2]);
    return rel[1] === '+' ? current + n : rel[1] === '*' ? current * n : current / n;
  }
  return Number(s);
}

// ---- timecode --------------------------------------------------------------------------------

export function formatTimecode(seconds, fps = 30) {
  const total = Math.max(0, Math.round((seconds || 0) * fps + 1e-6));
  const f = total % fps;
  const s = Math.floor(total / fps);
  const p = (n) => String(n).padStart(2, '0');
  return `${p(Math.floor(s / 3600))}:${p(Math.floor(s / 60) % 60)}:${p(s % 60)}:${p(f)}`;
}

/**
 * "01:02:03:04" / "2:03:04" / "3:04" -> seconds (the last part is frames); "90" -> 90 frames;
 * "+15" / "-1:00" -> relative to the current time.
 */
export function parseTimecode(text, fps = 30, current = 0) {
  const s = String(text).trim();
  const sign = s[0] === '+' ? 1 : s[0] === '-' ? -1 : 0;
  const body = sign ? s.slice(1) : s;
  const parts = body.split(/[:;.]/).map((x) => Number(x || 0));
  if (!parts.length || parts.some((n) => !Number.isFinite(n))) return NaN;
  const [f = 0, sec = 0, min = 0, hr = 0] = parts.reverse();
  const t = ((hr * 60 + min) * 60 + sec) + f / fps;
  return sign ? current + sign * t : t;
}

export function TimecodeField({ value, onChange, fps = 30, min = 0, max, disabled, ariaLabel = 'Timecode', className }) {
  return (
    <span className={cx('uk-timecode', className)}>
      <ScrubbyNumber value={value} onChange={onChange} min={min} max={max} step={1 / fps} disabled={disabled} ariaLabel={ariaLabel}
        format={(v) => formatTimecode(v, fps)}
        parse={(text, cur) => parseTimecode(text, fps, cur)} />
    </span>
  );
}

// ---- property row ----------------------------------------------------------------------------

/** The stopwatch: off = static value; on = animated (keyframes). */
export function Stopwatch({ on, onToggle, label = 'Animate' }) {
  return (
    <button type="button" className="uk-stopwatch" aria-pressed={!!on} aria-label={on ? `${label}: on (remove keyframes)` : `${label}: add a keyframe`} title={on ? 'Stop animating (removes keyframes)' : 'Animate: add a keyframe here'} onClick={() => onToggle(!on)}>
      <Timer className="uk-icon" strokeWidth={1.5} />
    </button>
  );
}

/**
 * One property: [stopwatch] name ........ value(s) [reset].
 * `animated` / `onAnimate` show the stopwatch; `onReset` shows reset when `changed`.
 * `indent` nests it under a twirled group.
 */
export function PropertyRow({ name, children, animated, onAnimate, onReset, changed, indent = 0, title }) {
  return (
    <div className="uk-prop" style={{ '--indent': indent }} title={title}>
      <span className="uk-prop-sw">{onAnimate && <Stopwatch on={animated} onToggle={onAnimate} label={name} />}</span>
      <span className="uk-prop-name">{name}</span>
      <span className="uk-prop-value">{children}</span>
      <span className="uk-prop-reset">
        {onReset && changed && (
          <button type="button" className="uk-icon-btn uk-sm" aria-label={`Reset ${name}`} title="Reset" onClick={onReset}>
            <RotateCcw className="uk-icon" strokeWidth={1.5} />
          </button>
        )}
      </span>
    </div>
  );
}
