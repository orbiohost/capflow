'use client';

/*
 * The field an expression is typed in: coloured, and with suggestions for the word being typed
 * (functions, layer names, effect names). The colours are a copy of the text drawn behind a
 * see-through textarea, so selecting, undo and typing in any language stay the browser's own.
 */
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { highlight, suggest } from '@framity/shared/studio/exprHelp';
import { GFX_BY_TYPE } from '../engine/gfx/effects';

/** The names an expression on `clip` can use between quotes. */
export function exprNames(clip, comp, doc) {
  const of = (name) => (name === null ? clip : comp.clips.find((c) => (c.name || c.kind) === name));
  return {
    layers: [...new Set(comp.clips.map((c) => c.name || c.kind))],
    effects: (name) => {
      const c = of(name), seen = {};
      const fx = (c?.gfx || []).map((e) => GFX_BY_TYPE[e.type]?.name).filter(Boolean).map((n) => ((seen[n] = (seen[n] || 0) + 1) > 1 ? `${n} ${seen[n]}` : n));
      return [...(c?.controls || []).map((x) => x.name), ...fx];
    },
    masks: (name) => (of(name)?.masks || []).map((m) => m.name),
    comps: (doc?.comps || []).map((c) => c.name),
    hooks: [],
  };
}

const LINE = 15, PAD = 8;

export function ExprEditor({ inputRef, value, rows, names, label, onChange, onSave, onCancel }) {
  const own = useRef(null);
  const ref = inputRef || own;
  const back = useRef(null);
  const [caret, setCaret] = useState(null); // where to suggest from; null: closed
  const [pick, setPick] = useState(0);
  const pieces = useMemo(() => highlight(value), [value]);
  const hints = useMemo(() => (caret === null ? { items: [] } : suggest(value, caret, names)), [value, caret, names]);
  const open = hints.items.length > 0;
  const active = Math.min(pick, hints.items.length - 1);

  // a suggestion moves the caret past what it wrote
  const after = useRef(null);
  useLayoutEffect(() => {
    if (after.current === null || !ref.current) return;
    ref.current.setSelectionRange(after.current, after.current);
    after.current = null;
  }, [value, ref]);

  const take = (item) => {
    const next = value.slice(0, hints.from) + item.insert + value.slice(caret);
    after.current = hints.from + item.insert.length;
    setCaret(null);
    onChange(next);
    ref.current?.focus();
  };

  // under the word: the field is monospaced, so the column gives the place
  let place = null;
  if (open && ref.current) {
    const r = ref.current.getBoundingClientRect();
    const before = value.slice(0, hints.from).split('\n');
    const x = r.left + PAD + before.at(-1).length * 7.2 - ref.current.scrollLeft;
    const y = r.top + 4 + before.length * LINE - ref.current.scrollTop;
    const tall = Math.min(8, hints.items.length) * 24 + 40;
    place = { left: Math.max(4, Math.min(window.innerWidth - 330, x)), ...(y + tall > window.innerHeight ? { bottom: window.innerHeight - y + LINE + 4 } : { top: y + 2 }) };
  }

  return (
    <div className="ae-expr-wrap">
      <pre ref={back} className="ae-expr ae-expr-back" aria-hidden>{pieces.map((p, i) => (p.kind ? <span key={i} data-k={p.kind}>{p.text}</span> : p.text))}{'\n'}</pre>
      <textarea
        ref={ref}
        className="ae-expr"
        spellCheck={false}
        autoCapitalize="off"
        autoComplete="off"
        wrap="off"
        value={value}
        rows={rows}
        role="combobox"
        aria-label={label}
        aria-autocomplete="list"
        aria-expanded={open}
        onScroll={(e) => {
          back.current.scrollLeft = e.currentTarget.scrollLeft;
          back.current.scrollTop = e.currentTarget.scrollTop;
        }}
        onChange={(e) => {
          onChange(e.target.value);
          setCaret(e.target.selectionStart === e.target.selectionEnd ? e.target.selectionStart : null);
          setPick(0);
        }}
        onPointerDown={() => setCaret(null)}
        onBlur={() => {
          setCaret(null);
          onSave();
        }}
        onKeyDown={(e) => {
          if (open && !e.nativeEvent.isComposing) {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault();
              return setPick((active + (e.key === 'ArrowDown' ? 1 : hints.items.length - 1)) % hints.items.length);
            }
            if (e.key === 'Tab' || (e.key === 'Enter' && !e.ctrlKey && !e.metaKey)) {
              e.preventDefault();
              return take(hints.items[active]);
            }
            if (e.key === 'Escape') {
              e.stopPropagation();
              return setCaret(null);
            }
          }
          if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) setCaret(null);
          if (e.key === ' ' && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            setCaret(e.currentTarget.selectionStart);
          } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey || e.code === 'NumpadEnter')) {
            e.preventDefault();
            onSave();
          } else if (e.key === 'Escape') {
            onCancel();
            e.currentTarget.blur();
          }
          return undefined;
        }}
      />
      {open && createPortal(
        <ul className="ae-hints" role="listbox" style={place}>
          {hints.items.map((item, i) => (
            <li key={item.label} role="option" aria-selected={i === active} onPointerDown={(e) => {
              e.preventDefault(); // keep typing in the field
              take(item);
            }} onPointerEnter={() => setPick(i)}>{item.sig}</li>
          ))}
          {hints.items[active]?.help && <li className="ae-hints-help" role="presentation">{hints.items[active].help}</li>}
        </ul>,
        ref.current?.closest('.studio') || document.body,
      )}
    </div>
  );
}
