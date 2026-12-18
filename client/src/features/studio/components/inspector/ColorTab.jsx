'use client';
/*
 * Colour, laid out like a Lumetri panel: folding sections from the first fix to the finishing touch.
 *   Basic Correction  input LUT, white balance, tone (exposure … blacks), saturation
 *   Creative          a look (filter) and its strength, faded film, sharpen, vibrance, hue
 *   Curves            RGB curves, then hue vs saturation / hue vs hue / luma vs saturation
 *   Color Wheels      shadows / midtones / highlights, and the per-colour HSL mixer
 *   HSL Secondary     key one colour range and correct only that
 *   Vignette          amount, midpoint, roundness, feather
 * Every section folds, shows a dot when it changes the picture, and resets on its own.
 */

import { useEffect, useRef, useState } from 'react';
import { Copy, ClipboardPaste, RotateCcw, Upload, Wand2, Sparkles, ChevronRight, Pipette, Eye } from 'lucide-react';
import { useOpenStudio as useStudio } from '../../store';
import { DEFAULT_COLOR, uid } from '../../model';
import { edit } from '../../actions';
import { FILTERS } from '../../engine/catalog';
import { parseCube, sampleCurve } from '../../engine/gl';
import { autoColor } from '../../engine/ai';
import { getPlayer } from '../../engine/player';
import { getImage } from '../../media';
import { useT } from '../../i18n';
import { Btn, InfoTip, Section, Select, Slider, Toggle, pickFiles } from '../ui';
import { Prop, upd } from './common';
import { Scopes } from '../Scopes';
import { findClip } from '../../scope';

const BANDS = [['Red', '#ff3b30'], ['Orange', '#ff9500'], ['Yellow', '#ffcc00'], ['Green', '#34c759'], ['Aqua', '#30b0c7'], ['Blue', '#007aff'], ['Purple', '#af52de'], ['Magenta', '#ff2d92']];
const FLAT = [[0, 0.5], [1, 0.5]];
const IDENT = [[0, 0], [1, 1]];
const SECONDARY = { on: true, hue: 30, hueRange: 25, satMin: 15, satMax: 100, lumMin: 5, lumMax: 95, soft: 10, show: false, exposure: 0, temperature: 0, tint: 0, saturation: 0, hueShift: 0 };

/* --- which sections change the picture (the dot in the header) and what resetting one clears --- */
const isFlat = (p) => !p || p.every((x) => Math.abs(x[1] - 0.5) < 1e-4);
const isIdent = (p) => !p || (p.length === 2 && !p[0][0] && !p[0][1] && p[1][0] === 1 && p[1][1] === 1);
const any = (c, keys) => keys.some((k) => Math.abs(c[k] || 0) > 1e-3);
const BASIC_KEYS = ['temperature', 'tint', 'exposure', 'brightness', 'contrast', 'highlights', 'shadows', 'whites', 'blacks', 'saturation'];
const CREATIVE_KEYS = ['fade', 'sharpness', 'vibrance', 'hue'];
const VIGNETTE_KEYS = ['vignette', 'vignetteMid', 'vignetteRound', 'vignetteFeather'];
const SECTIONS = {
  basic: { used: (c) => any(c, BASIC_KEYS) || (c.lutId && c.lutIntensity > 0), reset: (c) => { for (const k of BASIC_KEYS) c[k] = 0; c.lutId = null; } },
  creative: { used: (c) => any(c, CREATIVE_KEYS) || !!c.filter, reset: (c) => { for (const k of CREATIVE_KEYS) c[k] = 0; c.filter = null; c.filterIntensity = 1; } },
  curves: {
    used: (c) => !Object.values(c.curves || {}).every(isIdent) || !Object.values(c.hueCurves || {}).every(isFlat),
    reset: (c) => { c.curves = structuredClone(DEFAULT_COLOR.curves); c.hueCurves = structuredClone(DEFAULT_COLOR.hueCurves); },
  },
  wheels: {
    used: (c) => Object.values(c.wheels || {}).some((w) => w.some((v) => Math.abs(v) > 1e-4)) || (c.hsl || []).some((b) => b.some((v) => v)),
    reset: (c) => { c.wheels = structuredClone(DEFAULT_COLOR.wheels); c.hsl = structuredClone(DEFAULT_COLOR.hsl); },
  },
  secondary: { used: (c) => !!c.secondary?.on, reset: (c) => { c.secondary = null; } },
  vignette: { used: (c) => any(c, VIGNETTE_KEYS), reset: (c) => { for (const k of VIGNETTE_KEYS) c[k] = 0; } },
};

// which sections are open, remembered across clips and sessions
const OPEN_KEY = 'capflow:studio:lumetriOpen';
function useOpenSections() {
  const [open, setOpen] = useState(() => {
    try { return JSON.parse(localStorage.getItem(OPEN_KEY)) || { basic: true }; } catch { return { basic: true }; }
  });
  useEffect(() => { try { localStorage.setItem(OPEN_KEY, JSON.stringify(open)); } catch {} }, [open]);
  return [open, (id) => setOpen((o) => ({ ...o, [id]: !o[id] }))];
}

function Fold({ id, title, open, onToggle, color, clip, children }) {
  const used = SECTIONS[id].used(color);
  return (
    <div className="st-lumetri-sec" data-open={open || undefined}>
      <div className="st-lumetri-head">
        <button type="button" className="st-lumetri-title" aria-expanded={!!open} onClick={onToggle}>
          <ChevronRight className="w-3.5 h-3.5 st-lumetri-chev" />
          <span>{title}</span>
          {used && <span className="st-lumetri-dot" title="Changes the picture" />}
        </button>
        {used && (
          <button type="button" className="st-htool" title={`Reset ${title}`} aria-label={`Reset ${title}`} onClick={() => upd(clip, (c) => SECTIONS[id].reset(c.color))}>
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
      {open && <div className="st-lumetri-body">{children}</div>}
    </div>
  );
}

export function ColorTab({ clip, local, noScopes }) {
  const t = useT();
  const [open, toggle] = useOpenSections();
  const color = { ...DEFAULT_COLOR, ...clip.color };
  const luts = useStudio((s) => s.doc.luts || []);
  const set = (key, v) => upd(clip, (c) => (c.color[key] = v), `color.${key}`);
  const fold = (id, title, body) => (
    <Fold id={id} title={title} open={open[id]} onToggle={() => toggle(id)} color={color} clip={clip}>{body}</Fold>
  );
  // sliders that can carry keyframes go through Prop, the rest straight to the colour settings
  const P = (k, label, min = -100, max = 100) => <Prop key={k} clip={clip} k={`color.${k}`} label={t(label)} min={min} max={max} step={1} local={local} />;
  const S = (k, label, min = -100, max = 100) => <Slider key={k} label={t(label)} value={color[k] || 0} min={min} max={max} step={1} onChange={(v) => set(k, v)} />;

  const auto = async (enhance) => {
    let src = getPlayer()?.sourceFor(clip);
    if (!src && clip.kind === 'image') src = await getImage(clip.mediaId);
    if (!src) return useStudio.getState().notify('Move the playhead over the clip so its frame is visible', 'error');
    const fix = autoColor(src, enhance);
    upd(clip, (c) => Object.assign(c.color, fix));
  };

  const importLut = async () => {
    const [file] = await pickFiles({ accept: '.cube', multiple: false });
    if (!file) return;
    try {
      const lut = { id: uid('lut_'), name: file.name.replace(/\.cube$/i, ''), ...parseCube(await file.text()) };
      useStudio.getState().commit((d) => {
        d.luts = [...(d.luts || []), lut];
        const c = findClip(d, clip.id);
        c.color.lutId = lut.id;
        c.color.lutIntensity = 1;
      });
    } catch (e) {
      useStudio.getState().notify(e.message, 'error');
    }
  };

  return (
    <div className="st-lumetri">
      <Section>
        <div className="flex flex-wrap gap-1">
          <Btn size="sm" onClick={() => auto(false)} title="Balance exposure, contrast and white balance from the current frame"><Wand2 className="w-3.5 h-3.5" />{t('Auto color')}</Btn>
          <Btn size="sm" onClick={() => auto(true)} title="Auto colour plus a little extra saturation and sharpness"><Sparkles className="w-3.5 h-3.5" />{t('Auto enhance')}</Btn>
          <Btn size="sm" onClick={edit.copyColor} title="Copy this clip's colour"><Copy className="w-3.5 h-3.5" />{t('Copy color')}</Btn>
          <Btn size="sm" onClick={edit.pasteColor} disabled={!useStudio.getState().colorClipboard} title="Paste colour onto the selected clips"><ClipboardPaste className="w-3.5 h-3.5" />{t('Paste color')}</Btn>
          <Btn size="sm" variant="ghost" onClick={() => upd(clip, (c) => (c.color = structuredClone(DEFAULT_COLOR)))} title="Reset every colour setting"><RotateCcw className="w-3.5 h-3.5" />{t('Reset')}</Btn>
        </div>
      </Section>

      {/* scopes inside the panel, for layouts without a Scopes panel (phones, the classic editor) */}
      {!noScopes && (
        <div className="st-lumetri-sec" data-open={open.scopes || undefined}>
          <div className="st-lumetri-head">
            <button type="button" className="st-lumetri-title" aria-expanded={!!open.scopes} onClick={() => toggle('scopes')}>
              <ChevronRight className="w-3.5 h-3.5 st-lumetri-chev" />
              <span>{t('Scopes')}</span>
            </button>
          </div>
          {open.scopes && <div className="st-lumetri-body"><Scopes compact height={190} /></div>}
        </div>
      )}

      {fold('basic', t('Basic Correction'), (
        <>
          <div className="flex items-end gap-1">
            <div className="flex-1 min-w-0">
              <Select label="Input LUT" value={color.lutId || ''} onChange={(v) => set('lutId', v || null)} options={[['', 'None'], ...luts.map((l) => [l.id, `${l.name} (${l.size}³)`])]} />
            </div>
            <Btn size="sm" onClick={importLut} title="Import a .cube LUT"><Upload className="w-3.5 h-3.5" />.cube</Btn>
          </div>
          {color.lutId && <Slider label="LUT strength" value={color.lutIntensity ?? 1} min={0} max={1} onChange={(v) => set('lutIntensity', v)} />}
          <div className="st-lumetri-sub">{t('White balance')}</div>
          {P('temperature', 'Temperature')}
          {P('tint', 'Tint')}
          <div className="st-lumetri-sub">{t('Tone')}</div>
          {P('exposure', 'Exposure')}
          {P('contrast', 'Contrast')}
          {P('highlights', 'Highlights')}
          {P('shadows', 'Shadows')}
          {P('whites', 'Whites')}
          {P('blacks', 'Blacks')}
          {P('brightness', 'Brightness')}
          <div className="st-lumetri-sub" />
          {P('saturation', 'Saturation')}
        </>
      ))}

      {fold('creative', t('Creative'), (
        <>
          <div className="st-lumetri-sub">{t('Look')}</div>
          <div className="st-grid grid-cols-3">
            <div className={`st-tile !p-1.5 text-[11px] ${!color.filter ? 'active' : ''}`} onClick={() => set('filter', null)}>None</div>
            {FILTERS.map((f) => (
              <div key={f.id} className={`st-tile !p-1.5 text-[11px] ${color.filter === f.id ? 'active' : ''}`} onClick={() => upd(clip, (c) => ((c.color.filter = f.id), (c.color.filterIntensity ??= 1)))}>
                {f.name}
              </div>
            ))}
          </div>
          {color.filter && <Slider label="Intensity" value={color.filterIntensity ?? 1} min={0} max={1} onChange={(v) => set('filterIntensity', v)} />}
          <div className="st-lumetri-sub">{t('Adjustments')}</div>
          {P('fade', 'Faded film', 0, 100)}
          {S('sharpness', 'Sharpen')}
          {P('vibrance', 'Vibrance')}
          {S('hue', 'Hue rotate')}
        </>
      ))}

      {fold('curves', t('Curves'), <CurvesEditor clip={clip} color={color} />)}

      {fold('wheels', t('Color Wheels'), (
        <>
          <Wheels clip={clip} color={color} />
          <div className="st-lumetri-sub">{t('HSL by colour')}</div>
          <HslEditor clip={clip} color={color} />
        </>
      ))}

      {fold('secondary', t('HSL Secondary'), <Secondary clip={clip} color={color} />)}

      {fold('vignette', t('Vignette'), (
        <>
          {P('vignette', 'Amount')}
          {P('vignetteMid', 'Midpoint')}
          {P('vignetteRound', 'Roundness', 0, 100)}
          {P('vignetteFeather', 'Feather')}
        </>
      ))}
    </div>
  );
}

function HslEditor({ clip, color }) {
  const [band, setBand] = useState(0);
  const hsl = color.hsl || DEFAULT_COLOR.hsl;
  const setV = (i, v) => upd(clip, (c) => {
    c.color.hsl = structuredClone(c.color.hsl || DEFAULT_COLOR.hsl);
    c.color.hsl[band][i] = v;
  }, `hsl.${band}.${i}`);
  return (
    <>
      <div className="flex gap-1.5 mb-3">
        {BANDS.map(([name, c], i) => (
          <button key={name} type="button" title={name} aria-label={name} onClick={() => setBand(i)} className="w-6 h-6 rounded-full" style={{ background: c, outline: band === i ? '2px solid var(--s-text)' : hsl[i].some((x) => x) ? '1px dashed var(--s-text)' : 'none', outlineOffset: 2 }} />
        ))}
      </div>
      <Slider label="Hue" value={hsl[band][0]} min={-100} max={100} step={1} onChange={(v) => setV(0, v)} />
      <Slider label="Saturation" value={hsl[band][1]} min={-100} max={100} step={1} onChange={(v) => setV(1, v)} />
      <Slider label="Lightness" value={hsl[band][2]} min={-100} max={100} step={1} onChange={(v) => setV(2, v)} />
    </>
  );
}

/* --- curves --- */

const CH = { m: '#e5e5e5', r: '#ff453a', g: '#30d158', b: '#0a84ff' };
const HUE_BG = 'linear-gradient(90deg, #f33, #fb3, #df3, #3f5, #3fd, #39f, #73f, #f3d, #f33)';
const HC = [
  ['hs', 'Hue vs Sat', HUE_BG, 'Make chosen colours richer or greyer'],
  ['hh', 'Hue vs Hue', HUE_BG, 'Shift chosen colours to another hue'],
  ['ls', 'Luma vs Sat', 'linear-gradient(90deg, #000, #fff)', 'Saturation by brightness: e.g. greyer shadows'],
];

function CurvesEditor({ clip, color }) {
  const [ch, setCh] = useState('m');
  const hue = HC.find((h) => h[0] === ch);
  const curves = color.curves || DEFAULT_COLOR.curves;
  const hueCurves = { ...DEFAULT_COLOR.hueCurves, ...color.hueCurves };
  const write = (points, coalesce) =>
    upd(clip, (c) => {
      if (hue) {
        c.color.hueCurves = structuredClone({ ...DEFAULT_COLOR.hueCurves, ...c.color.hueCurves });
        c.color.hueCurves[ch] = points;
      } else {
        c.color.curves = structuredClone(c.color.curves || DEFAULT_COLOR.curves);
        c.color.curves[ch] = points;
      }
    }, coalesce && `curve.${ch}.${coalesce}`);
  return (
    <>
      <div className="flex flex-wrap gap-1 mb-1">
        {Object.entries(CH).map(([k, c]) => (
          <Btn key={k} size="sm" pressed={ch === k} onClick={() => setCh(k)}><span style={{ color: c }}>●</span>{k === 'm' ? 'Luma' : k.toUpperCase()}</Btn>
        ))}
      </div>
      <div className="flex flex-wrap gap-1 mb-2">
        {HC.map(([k, label, , tip]) => (
          <Btn key={k} size="sm" pressed={ch === k} onClick={() => setCh(k)} title={tip}>{label}</Btn>
        ))}
        <Btn size="sm" variant="ghost" onClick={() => write(hue ? FLAT : IDENT)}>Reset</Btn>
        <InfoTip className="ml-auto self-center">Click to add a point, drag to move, double-click a point to remove it.</InfoTip>
      </div>
      <CurveBox
        key={ch}
        points={hue ? hueCurves[ch] : curves[ch]}
        stroke={hue ? '#fff' : CH[ch]}
        neutral={hue ? 'flat' : 'diag'}
        linkEnds={ch === 'hh' || ch === 'hs'}
        band={hue?.[2]}
        onChange={write}
      />
    </>
  );
}

/**
 * One curve: points [x, y] in 0..1. `neutral` draws the do-nothing line (diagonal or flat at 0.5),
 * `linkEnds` keeps both ends at the same height (hue wraps round), `band` paints a strip under the box.
 */
function CurveBox({ points, onChange, stroke, neutral = 'diag', linkEnds, band }) {
  const ref = useRef(null);
  const S = 200;
  const samples = sampleCurve(points);
  const path = Array.from(samples, (v, i) => `${i ? 'L' : 'M'}${(i / 255) * S},${S - v * S}`).join(' ');
  const pos = (e) => {
    const r = ref.current.getBoundingClientRect();
    return [Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), Math.max(0, Math.min(1, 1 - (e.clientY - r.top) / r.height))];
  };
  // drag works on a private copy so the stored document is never mutated in place
  const dragPoint = (e, index, start = points) => {
    e.stopPropagation();
    let cur = start.map((p) => [...p]);
    const move = (ev) => {
      const [x, y] = pos(ev);
      const next = cur.map((p) => [...p]);
      const last = next.length - 1;
      const lo = index === 0 ? 0 : next[index - 1][0] + 0.01;
      const hi = index === last ? 1 : next[index + 1][0] - 0.01;
      next[index] = [index === 0 ? 0 : index === last ? 1 : Math.max(lo, Math.min(hi, x)), y];
      if (linkEnds && index === 0) next[last][1] = y;
      if (linkEnds && index === last) next[0][1] = y;
      cur = next;
      onChange(next, index);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  return (
    <div>
      <svg
        ref={ref}
        viewBox={`0 0 ${S} ${S}`}
        className="w-full aspect-square rounded cursor-crosshair"
        style={{ background: 'var(--s-raised)', touchAction: 'none' }}
        onPointerDown={(e) => {
          const [x, y] = pos(e);
          const next = [...points.map((p) => [...p]), [x, y]].sort((a, b) => a[0] - b[0]);
          onChange(next);
          dragPoint(e, next.findIndex((p) => p[0] === x), next);
        }}
      >
        {[0.25, 0.5, 0.75].map((g) => (
          <g key={g} stroke="var(--s-line)" strokeWidth="1">
            <line x1={g * S} y1="0" x2={g * S} y2={S} />
            <line x1="0" y1={g * S} x2={S} y2={g * S} />
          </g>
        ))}
        {neutral === 'diag'
          ? <line x1="0" y1={S} x2={S} y2="0" stroke="var(--s-faint)" strokeDasharray="3 3" />
          : <line x1="0" y1={S / 2} x2={S} y2={S / 2} stroke="var(--s-faint)" strokeDasharray="3 3" />}
        <path d={path} fill="none" stroke={stroke} strokeWidth="2" />
        {points.map(([x, y], i) => (
          <circle
            key={i}
            cx={x * S}
            cy={S - y * S}
            r="5"
            fill={stroke}
            stroke="#000"
            onPointerDown={(e) => dragPoint(e, i)}
            onDoubleClick={(e) => {
              e.stopPropagation();
              if (i > 0 && i < points.length - 1) onChange(points.filter((_, j) => j !== i));
            }}
          />
        ))}
      </svg>
      {band && <div className="st-lumetri-band" style={{ background: band }} />}
    </div>
  );
}

/* --- colour wheels --- */

const C120 = (2 * Math.PI) / 3;
const wheelToRgb = (x, y, level) => [Math.cos(Math.atan2(y, x)), Math.cos(Math.atan2(y, x) - C120), Math.cos(Math.atan2(y, x) + C120)].map((v) => v * Math.hypot(x, y) * 0.25 + level);
function rgbToWheel([r, g, b]) {
  const level = (r + g + b) / 3;
  const X = (r - (g + b) / 2) / 0.375;
  const Y = (g - b) / (0.25 * Math.sqrt(3));
  return { x: X, y: Y, level };
}

function Wheels({ clip, color }) {
  const wheels = color.wheels || DEFAULT_COLOR.wheels;
  return (
    <div className="grid grid-cols-3 gap-2 mb-2">
      {[['lift', 'Shadows'], ['gamma', 'Midtones'], ['gain', 'Highlights']].map(([k, label]) => (
        <Wheel key={k} label={label} value={wheels[k]} onChange={(rgb) => upd(clip, (c) => {
          c.color.wheels = structuredClone(c.color.wheels || DEFAULT_COLOR.wheels);
          c.color.wheels[k] = rgb;
        }, `wheel.${k}`)} />
      ))}
    </div>
  );
}

function Wheel({ label, value, onChange }) {
  const ref = useRef(null);
  const { x, y, level } = rgbToWheel(value);
  const R = 34;
  const drag = (e) => {
    const r = ref.current.getBoundingClientRect();
    const move = (ev) => {
      let px = ((ev.clientX - r.left) / r.width) * 2 - 1;
      let py = -(((ev.clientY - r.top) / r.height) * 2 - 1);
      const len = Math.hypot(px, py);
      if (len > 1) (px /= len), (py /= len);
      onChange(wheelToRgb(px, py, level));
    };
    move(e);
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  return (
    <div className="flex flex-col items-center gap-1">
      <svg ref={ref} viewBox={`${-R} ${-R} ${R * 2} ${R * 2}`} className="w-full aspect-square cursor-pointer" style={{ touchAction: 'none' }} onPointerDown={drag} onDoubleClick={() => onChange([0, 0, 0])}>
        <defs>
          <radialGradient id={`wg-${label}`}>
            <stop offset="0" stopColor="#888" />
            <stop offset="1" stopColor="#888" stopOpacity="0" />
          </radialGradient>
        </defs>
        {Array.from({ length: 36 }, (_, i) => {
          const a0 = (i / 36) * Math.PI * 2, a1 = ((i + 1) / 36) * Math.PI * 2;
          return <path key={i} d={`M0 0 L${Math.cos(a0) * (R - 1)} ${-Math.sin(a0) * (R - 1)} A${R - 1} ${R - 1} 0 0 0 ${Math.cos(a1) * (R - 1)} ${-Math.sin(a1) * (R - 1)} Z`} fill={`hsl(${(i / 36) * 360} 80% 50%)`} />;
        })}
        <circle r={R - 1} fill={`url(#wg-${label})`} />
        <circle cx={x * (R - 4)} cy={-y * (R - 4)} r="4" fill="#fff" stroke="#000" />
      </svg>
      <span className="st-label">{label}</span>
      <input type="range" className="st-range" min={-0.3} max={0.3} step={0.005} value={level} onChange={(e) => onChange(wheelToRgb(x, y, Number(e.target.value)))} title="Level" aria-label={`${label} level`} />
    </div>
  );
}

/* --- HSL secondary --- */

function hexToHsl(hex) {
  const n = parseInt(hex.replace('#', ''), 16);
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let h = 0;
  if (d) h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  const v = mx;
  const s = mx ? d / mx : 0;
  const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return { h: (h * 60 + 360) % 360, s: s * 100, l: l * 100, v: v * 100 };
}

function Secondary({ clip, color }) {
  const t = useT();
  const sec = color.secondary;
  const set = (k, v) => upd(clip, (c) => (c.color.secondary = { ...SECONDARY, ...c.color.secondary, [k]: v }), `sec.${k}`);
  const S = (k, label, min, max) => <Slider key={k} label={t(label)} value={sec?.[k] ?? SECONDARY[k]} min={min} max={max} step={1} onChange={(v) => set(k, v)} />;
  // the browser's eyedropper (Chrome / Edge): pick the colour to key straight off the viewer
  const canPick = typeof window !== 'undefined' && 'EyeDropper' in window;
  const pick = async () => {
    try {
      const { sRGBHex } = await new window.EyeDropper().open();
      const { h, s, l } = hexToHsl(sRGBHex);
      upd(clip, (c) => (c.color.secondary = {
        ...SECONDARY, ...c.color.secondary, on: true, hue: Math.round(h), hueRange: 20,
        satMin: Math.max(0, Math.round(s - 35)), satMax: 100, lumMin: Math.max(0, Math.round(l - 35)), lumMax: Math.min(100, Math.round(l + 35)),
      }));
    } catch {}
  };
  if (!sec?.on) {
    return (
      <div className="flex flex-col gap-2">
        <p className="st-hint">{t('Pick one colour range (a sky, skin, a shirt) and correct only that.')}</p>
        <div className="flex gap-1">
          {canPick && <Btn size="sm" onClick={pick}><Pipette className="w-3.5 h-3.5" />{t('Pick a colour')}</Btn>}
          <Btn size="sm" onClick={() => upd(clip, (c) => (c.color.secondary = { ...SECONDARY }))}>{t('Start with orange')}</Btn>
        </div>
      </div>
    );
  }
  return (
    <>
      <div className="flex items-center gap-1 mb-1">
        {canPick && <Btn size="sm" onClick={pick} title="Pick the colour to key from the screen"><Pipette className="w-3.5 h-3.5" />{t('Pick')}</Btn>}
        <Btn size="sm" pressed={!!sec.show} onClick={() => set('show', !sec.show)} title="Show the key as black and white: white is what gets corrected"><Eye className="w-3.5 h-3.5" />{t('Show mask')}</Btn>
        <span className="ml-auto" />
        <Toggle label={t('On')} checked={!!sec.on} onChange={(v) => set('on', v)} />
      </div>
      <div className="st-lumetri-sub">{t('Key')}</div>
      <div className="st-lumetri-band" style={{ background: HUE_BG }}>
        <span className="st-lumetri-hue" style={{ left: `${(((sec.hue ?? 0) - (sec.hueRange ?? 25)) / 360) * 100}%`, width: `${((sec.hueRange ?? 25) * 2 / 360) * 100}%` }} />
      </div>
      {S('hue', 'Hue', 0, 360)}
      {S('hueRange', 'Hue range', 2, 180)}
      {S('satMin', 'Sat from', 0, 100)}
      {S('satMax', 'Sat to', 0, 100)}
      {S('lumMin', 'Luma from', 0, 100)}
      {S('lumMax', 'Luma to', 0, 100)}
      {S('soft', 'Softness', 1, 50)}
      <div className="st-lumetri-sub">{t('Correction')}</div>
      {S('exposure', 'Exposure', -100, 100)}
      {S('temperature', 'Temperature', -100, 100)}
      {S('tint', 'Tint', -100, 100)}
      {S('saturation', 'Saturation', -100, 100)}
      {S('hueShift', 'Hue shift', -100, 100)}
    </>
  );
}
