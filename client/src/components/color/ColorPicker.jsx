'use client';

/*
 * The colour picker used across the app (Studio inspector, caption editor, brand kits):
 * saturation/brightness area, hue and opacity strips, hex + opacity fields, the screen
 * eyedropper where the browser has one, and rows of brand, saved and recent colours.
 *
 *   <ColorButton value onChange alpha>{children}</ColorButton>   a trigger that opens it
 *   <ColorPopover value onChange onClose anchor alpha />         the popover on its own
 *
 * Values in and out are CSS colours: '#rrggbb', or 'rgba(r, g, b, a)' when alpha is on and
 * the colour is see-through.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { Pipette, Star } from 'lucide-react';
import { brandColors, normalizeHex, pushRecentColor, recentColors, useBrand } from '@/features/brand/store';
import { usePhoneSheet } from '../phoneSheet';
import './color-picker.css';

// ---- colour maths ------------------------------------------------------------------------------

const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));

export function parseColor(input) {
  const v = String(input || '').trim().toLowerCase();
  const hex = normalizeHex(v);
  if (hex) {
    const n = (i) => parseInt(hex.slice(i, i + 2), 16);
    return { r: n(1), g: n(3), b: n(5), a: hex.length === 9 ? n(7) / 255 : 1 };
  }
  const m = v.match(/^rgba?\(([^)]+)\)$/);
  if (m) {
    const [r, g, b, a = '1'] = m[1].split(/[\s,/]+/).filter(Boolean);
    return { r: clamp(+r, 0, 255), g: clamp(+g, 0, 255), b: clamp(+b, 0, 255), a: clamp(a.endsWith('%') ? parseFloat(a) / 100 : +a) };
  }
  if (v === 'transparent') return { r: 0, g: 0, b: 0, a: 0 };
  return { r: 255, g: 255, b: 255, a: 1 };
}

function rgbToHsv({ r, g, b }) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  let h = 0;
  if (d) h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: (h * 60 + 360) % 360, s: max ? d / max : 0, v: max };
}

function hsvToRgb({ h, s, v }) {
  const f = (n) => {
    const k = (n + h / 60) % 6;
    return Math.round((v - v * s * Math.max(0, Math.min(k, 4 - k, 1))) * 255);
  };
  return { r: f(5), g: f(3), b: f(1) };
}

const toHex = ({ r, g, b }) => `#${[r, g, b].map((x) => Math.round(x).toString(16).padStart(2, '0')).join('')}`;

export function formatColor(rgb, a = 1, alpha = false) {
  if (alpha && a < 0.999) return `rgba(${Math.round(rgb.r)}, ${Math.round(rgb.g)}, ${Math.round(rgb.b)}, ${Math.round(a * 100) / 100})`;
  return toHex(rgb);
}

/** The colour as '#rrggbb' (opacity dropped), for comparing and saving. */
export const solidHex = (c) => toHex(parseColor(c));

// ---- trigger -----------------------------------------------------------------------------------

export function ColorButton({ value, onChange, onClose, alpha = false, className = '', style, title = 'Pick a colour', children, ...rest }) {
  const ref = useRef(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <button ref={ref} type="button" className={className} style={style} title={title} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen((o) => !o)} {...rest}>
        {children ?? <span className="cp-chip" style={{ '--c': value }} />}
      </button>
      {open && <ColorPopover anchor={ref.current} value={value} alpha={alpha} onChange={onChange} onClose={() => (setOpen(false), onClose?.())} />}
    </>
  );
}

// ---- popover -----------------------------------------------------------------------------------

const W = 252;

export function ColorPopover({ anchor, value, onChange, onClose, alpha = false }) {
  const start = parseColor(value);
  const [hsv, setHsv] = useState(() => rgbToHsv(start));
  const [a, setA] = useState(start.a);
  const [hexDraft, setHexDraft] = useState(null);
  const [pos, setPos] = useState(null);
  const box = useRef(null);
  const last = useRef(value);
  const changed = useRef(false);
  const kits = useBrand((s) => s.kits);
  const saved = useBrand((s) => s.library.savedColors);
  const status = useBrand((s) => s.status);
  const [recent] = useState(recentColors);

  useEffect(() => {
    useBrand.getState().load();
  }, []);

  // follow outside changes (undo, another control) unless we made them
  useEffect(() => {
    if (value === last.current) return;
    last.current = value;
    const c = parseColor(value);
    setHsv((cur) => {
      const next = rgbToHsv(c);
      // keep the hue on greys, where it can't be read back
      return next.s === 0 || next.v === 0 ? { ...next, h: cur.h } : next;
    });
    setA(c.a);
  }, [value]);

  const rgb = hsvToRgb(hsv);
  const hex = toHex(rgb);
  const emit = (nextHsv, nextA = a) => {
    const out = formatColor(hsvToRgb(nextHsv), nextA, alpha);
    last.current = out;
    changed.current = true;
    onChange(out);
  };
  const setColor = (c) => {
    const p = parseColor(c);
    const next = rgbToHsv(p);
    const h = next.s === 0 ? hsv.h : next.h;
    setHsv({ ...next, h });
    const nextA = alpha ? p.a : 1;
    setA(nextA);
    emit({ ...next, h }, nextA);
  };

  // place it next to the trigger, inside the screen
  useLayoutEffect(() => {
    const place = () => {
      const r = anchor?.getBoundingClientRect();
      const h = box.current?.offsetHeight || 420;
      if (!r) return setPos({ left: 16, top: 16 });
      const below = r.bottom + 8 + h <= window.innerHeight - 8;
      const top = below ? r.bottom + 8 : Math.max(8, r.top - 8 - h);
      const left = clamp(r.left, 8, window.innerWidth - W - 8);
      setPos({ left, top });
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [anchor]);

  useEffect(() => {
    const onDown = (e) => {
      if (box.current?.contains(e.target) || anchor?.contains(e.target)) return;
      close();
    };
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        close();
      }
    };
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKey, true);
    };
  });

  const close = () => {
    // a colour picked here comes back under Recent next time
    if (changed.current) pushRecentColor(solidHex(last.current));
    onClose();
  };
  const closeRef = useRef(close);
  closeRef.current = close;
  // phones: a sheet above the keyboard, closed by back before what is under it
  const phone = usePhoneSheet(useCallback(() => closeRef.current(), []));

  const drag = (el, fn) => (e) => {
    e.preventDefault();
    const r = el.current.getBoundingClientRect();
    const at = (ev) => fn(clamp((ev.clientX - r.left) / r.width), clamp((ev.clientY - r.top) / r.height));
    at(e);
    const move = (ev) => at(ev);
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };
  const sv = useRef(null);
  const hueRef = useRef(null);
  const alphaRef = useRef(null);
  const onSv = drag(sv, (x, y) => {
    const next = { ...hsv, s: x, v: 1 - y };
    setHsv(next);
    emit(next);
  });
  const onHue = drag(hueRef, (x) => {
    const next = { ...hsv, h: x * 360 };
    setHsv(next);
    emit(next);
  });
  const onAlpha = drag(alphaRef, (x) => {
    setA(x);
    emit(hsv, x);
  });
  // arrow keys nudge the focused control
  const keys = (fn) => (e) => {
    const d = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[e.key];
    if (!d) return;
    e.preventDefault();
    fn(d * (e.shiftKey ? 10 : 1));
  };

  const eyedrop = async () => {
    try {
      const { sRGBHex } = await new window.EyeDropper().open();
      setColor(sRGBHex);
    } catch {}
  };

  const isSaved = saved.includes(hex);
  const brand = brandColors(kits);
  const host = anchor?.closest?.('.studio') || (typeof document !== 'undefined' ? document.body : null);
  if (!host) return null;

  return createPortal(
    <div ref={box} className={`cp${phone ? ' ph-sheet' : ''}`} role="dialog" aria-label="Colour picker" style={phone ? undefined : { width: W, left: pos?.left ?? -9999, top: pos?.top ?? -9999 }}>
      <div ref={sv} className="cp-sv" style={{ '--hue': `hsl(${hsv.h} 100% 50%)` }} onPointerDown={onSv}>
        <span
          className="cp-thumb"
          role="slider"
          tabIndex={0}
          aria-label="Saturation and brightness"
          aria-valuetext={hex}
          style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%`, background: hex }}
          onKeyDown={keys((d) => {
            const next = { ...hsv, s: clamp(hsv.s + d / 100) };
            setHsv(next);
            emit(next);
          })}
        />
      </div>

      <div className="cp-strips">
        {typeof window !== 'undefined' && 'EyeDropper' in window && (
          <button type="button" className="cp-icon" title="Pick a colour from the screen" aria-label="Eyedropper" onClick={eyedrop}><Pipette className="w-3.5 h-3.5" /></button>
        )}
        <div className="flex-1 flex flex-col gap-2 min-w-0">
          <div ref={hueRef} className="cp-strip cp-hue" onPointerDown={onHue}>
            <span className="cp-knob" role="slider" tabIndex={0} aria-label="Hue" aria-valuenow={Math.round(hsv.h)} aria-valuemin={0} aria-valuemax={360} style={{ left: `${(hsv.h / 360) * 100}%`, background: `hsl(${hsv.h} 100% 50%)` }} onKeyDown={keys((d) => {
              const next = { ...hsv, h: (hsv.h + d * 2 + 360) % 360 };
              setHsv(next);
              emit(next);
            })} />
          </div>
          {alpha && (
            <div ref={alphaRef} className="cp-strip cp-alpha" style={{ '--solid': hex }} onPointerDown={onAlpha}>
              <span className="cp-knob" role="slider" tabIndex={0} aria-label="Opacity" aria-valuenow={Math.round(a * 100)} aria-valuemin={0} aria-valuemax={100} style={{ left: `${a * 100}%` }} onKeyDown={keys((d) => {
                const next = clamp(a + d / 100);
                setA(next);
                emit(hsv, next);
              })} />
            </div>
          )}
        </div>
        <span className="cp-now" style={{ '--c': formatColor(rgb, a, true) }} />
      </div>

      <div className="cp-fields">
        <label className="cp-field flex-1">
          <span>#</span>
          <input
            value={hexDraft ?? hex.slice(1)}
            spellCheck={false}
            aria-label="Hex colour"
            onFocus={(e) => e.target.select()}
            onChange={(e) => {
              setHexDraft(e.target.value);
              const h = normalizeHex(e.target.value);
              if (h && h.length === 7) setColor(alpha ? formatColor(parseColor(h), a, true) : h);
            }}
            onBlur={() => setHexDraft(null)}
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          />
        </label>
        {alpha && (
          <label className="cp-field w-[64px]">
            <input
              value={Math.round(a * 100)}
              aria-label="Opacity percent"
              inputMode="numeric"
              onFocus={(e) => e.target.select()}
              onChange={(e) => {
                const n = clamp(Number(e.target.value.replace(/\D/g, '')) / 100);
                setA(n);
                emit(hsv, n);
              }}
            />
            <span>%</span>
          </label>
        )}
        {status !== 'signedOut' && (
          <button type="button" className="cp-icon" data-on={isSaved || undefined} title={isSaved ? 'Remove from saved colours' : 'Save this colour'} aria-pressed={isSaved} onClick={() => useBrand.getState().toggleSavedColor(hex)}>
            <Star className="w-3.5 h-3.5" fill={isSaved ? 'currentColor' : 'none'} />
          </button>
        )}
      </div>

      {brand.length > 0 && <Swatches title="Brand" colors={brand.map((c) => ({ value: c.hex, label: `${c.name || c.hex} · ${c.kit}` }))} current={hex} onPick={setColor} />}
      {status !== 'signedOut' && (
        <Swatches
          title="Saved"
          colors={saved.map((c) => ({ value: c, label: c }))}
          current={hex}
          onPick={setColor}
          empty={<>Press <Star className="inline w-3 h-3 -mt-0.5" /> to keep a colour here, on all your devices.</>}
        />
      )}
      {recent.length > 0 && <Swatches title="Recent" colors={recent.map((c) => ({ value: c, label: c }))} current={hex} onPick={setColor} />}

      {status !== 'signedOut' && (
        <div className="cp-foot">
          <Link href="/brand" target="_blank" rel="noreferrer">{brand.length ? 'Edit brand kits' : 'Add brand colours'}</Link>
        </div>
      )}
    </div>,
    host,
  );
}

function Swatches({ title, colors, current, onPick, empty }) {
  return (
    <div className="cp-sec">
      <div className="cp-sech">{title}</div>
      {colors.length ? (
        <div className="cp-swatches">
          {colors.map((c) => (
            <button key={c.value} type="button" className="cp-sw" data-on={solidHex(c.value) === current || undefined} style={{ '--c': c.value }} title={c.label} aria-label={c.label} onClick={() => onPick(c.value)} />
          ))}
        </div>
      ) : (
        <p className="cp-empty">{empty}</p>
      )}
    </div>
  );
}
