'use client';

/*
 * The compact header every library panel uses (Motion, Stickers, the Effects library):
 *
 *   ┌──────────────────────────────────────────┐
 *   │ 🔍 Search…                  [slot] (i)   │  one row: search, an optional control, a hint
 *   │ All · Social · Highlight · Info …     ›  │  one line of chips: scrolls sideways, never wraps
 *   └──────────────────────────────────────────┘
 *
 * Chips scroll with the wheel too, fade at a clipped edge and get ‹ › buttons while there is more.
 */
import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Info, Search, X } from 'lucide-react';
import { Dropdown } from '../ui';

/** The search box. `right`: a control at its end (a view picker). `hint`: an ⓘ tooltip. */
export function LibrarySearch({ value, onChange, placeholder, label, right, hint, inputProps }) {
  return (
    <div className="lib-row">
      <div className="st-sticker-search lib-search">
        <Search className="w-3.5 h-3.5 shrink-0" />
        <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={label || placeholder} {...inputProps} />
        {value && <button type="button" title="Clear" aria-label="Clear" onClick={() => onChange('')}><X className="w-3.5 h-3.5" /></button>}
      </div>
      {right}
      {hint && (
        <span className="lib-hint" title={hint} aria-label={hint} role="note">
          <Info className="w-3.5 h-3.5" />
        </span>
      )}
    </div>
  );
}

/**
 * One line of filter chips. items: [[id, label, Icon?]]. `value`: the pressed chip (null: none,
 * for instance while searching).
 */
export function ChipRow({ items, value, onPick, label = 'Categories', renderIcon }) {
  const ref = useRef(null);
  const [edges, setEdges] = useState({ l: false, r: false });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setEdges({ l: el.scrollLeft > 2, r: el.scrollLeft + el.clientWidth < el.scrollWidth - 2 });
    measure();
    // a mouse wheel scrolls the row sideways
    const onWheel = (e) => {
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX) || el.scrollWidth <= el.clientWidth) return;
      e.preventDefault();
      el.scrollLeft += e.deltaY;
    };
    el.addEventListener('scroll', measure, { passive: true });
    el.addEventListener('wheel', onWheel, { passive: false });
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => {
      el.removeEventListener('scroll', measure);
      el.removeEventListener('wheel', onWheel);
      ro.disconnect();
    };
  }, [items.length]);
  // the pressed chip stays in view
  useEffect(() => {
    const el = ref.current?.querySelector('[aria-pressed="true"]');
    el?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [value]);
  const by = (d) => ref.current?.scrollBy({ left: d * ref.current.clientWidth * 0.7, behavior: 'smooth' });
  return (
    <div className="lib-chips-wrap" data-l={edges.l || undefined} data-r={edges.r || undefined}>
      {edges.l && <button type="button" className="lib-chips-arrow l" aria-label="Scroll left" tabIndex={-1} onClick={() => by(-1)}><ChevronLeft className="w-3.5 h-3.5" /></button>}
      <div ref={ref} className="lib-chips" role="tablist" aria-label={label}>
        {items.map(([id, text, Icon]) => (
          <button key={id} type="button" role="tab" className="st-chip lib-chip" aria-pressed={value === id} onClick={() => onPick(id)}>
            {renderIcon ? renderIcon(id) : Icon ? <Icon className="w-3 h-3" /> : null}
            {text}
          </button>
        ))}
      </div>
      {edges.r && <button type="button" className="lib-chips-arrow r" aria-label="Scroll right" tabIndex={-1} onClick={() => by(1)}><ChevronRight className="w-3.5 h-3.5" /></button>}
    </div>
  );
}

/**
 * The category picker that sits after the search box: a dropdown, "All" by default.
 * items: [[id, label]]. `value`: the chosen category.
 */
export function CategorySelect({ items, value, onPick, label = 'Category' }) {
  return (
    <Dropdown className="lib-cat" value={value} onChange={onPick} options={items} title={label} ariaLabel={label} searchable={false} />
  );
}

/** A small pill that picks between views (Graphics / Maps). options: [[id, label, count?]]. */
export function ViewPill({ value, options, onChange, label = 'View' }) {
  return (
    <div className="lib-pill" role="tablist" aria-label={label}>
      {options.map(([id, text, Icon]) => (
        <button key={id} type="button" role="tab" aria-selected={value === id} title={text} onClick={() => onChange(id)}>
          {Icon ? <Icon className="w-3.5 h-3.5" /> : null}
          <span>{text}</span>
        </button>
      ))}
    </div>
  );
}
