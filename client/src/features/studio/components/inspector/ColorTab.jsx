'use client';

import { useRef, useState } from 'react';
import { Copy, ClipboardPaste, RotateCcw, Upload, Wand2, Sparkles } from 'lucide-react';
import { useStudio } from '../../store';
import { DEFAULT_COLOR, uid } from '../../model';
import { edit } from '../../actions';
import { FILTERS } from '../../engine/catalog';
import { parseCube, sampleCurve } from '../../engine/gl';
import { autoColor } from '../../engine/ai';
import { getPlayer } from '../../engine/player';
import { getImage } from '../../media';
import { useT } from '../../i18n';
import { Btn, InfoTip, Section, Select, Slider, Tabs, pickFiles } from '../ui';
import { Prop, upd } from './common';

const BANDS = [['Red', '#ff3b30'], ['Orange', '#ff9500'], ['Yellow', '#ffcc00'], ['Green', '#34c759'], ['Aqua', '#30b0c7'], ['Blue', '#007aff'], ['Purple', '#af52de'], ['Magenta', '#ff2d92']];

export function ColorTab({ clip, local }) {
  const t = useT();
  const [sub, setSub] = useState('basic');
  const color = { ...DEFAULT_COLOR, ...clip.color };
  const luts = useStudio((s) => s.doc.luts || []);
  const set = (key, v) => upd(clip, (c) => (c.color[key] = v), `color.${key}`);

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
        const c = d.clips.find((x) => x.id === clip.id);
        c.color.lutId = lut.id;
        c.color.lutIntensity = 1;
      });
    } catch (e) {
      useStudio.getState().notify(e.message, 'error');
    }
  };

  return (
    <div>
      <Section title={t('Filters')} right={color.filter && <Btn size="sm" variant="ghost" onClick={() => set('filter', null)}>None</Btn>}>
        <div className="st-grid grid-cols-3">
          {FILTERS.map((f) => (
            <div key={f.id} className={`st-tile !p-1.5 text-[11px] ${color.filter === f.id ? 'active' : ''}`} onClick={() => upd(clip, (c) => ((c.color.filter = f.id), (c.color.filterIntensity ??= 1)))}>
              {f.name}
            </div>
          ))}
        </div>
        {color.filter && <Slider label="Intensity" value={color.filterIntensity ?? 1} min={0} max={1} onChange={(v) => set('filterIntensity', v)} />}
      </Section>
      <Section>
        <div className="flex flex-wrap gap-1">
          <Btn size="sm" onClick={() => auto(false)} title="Balance exposure, contrast and white balance from the current frame"><Wand2 className="w-3.5 h-3.5" />{t('Auto color')}</Btn>
          <Btn size="sm" onClick={() => auto(true)} title="Auto colour plus a little extra saturation and sharpness"><Sparkles className="w-3.5 h-3.5" />{t('Auto enhance')}</Btn>
          <Btn size="sm" onClick={edit.copyColor}><Copy className="w-3.5 h-3.5" />{t('Copy color')}</Btn>
          <Btn size="sm" onClick={edit.pasteColor} disabled={!useStudio.getState().colorClipboard}><ClipboardPaste className="w-3.5 h-3.5" />{t('Paste color')}</Btn>
          <Btn size="sm" variant="ghost" onClick={() => upd(clip, (c) => (c.color = structuredClone(DEFAULT_COLOR)))}><RotateCcw className="w-3.5 h-3.5" />{t('Reset')}</Btn>
        </div>
      </Section>
      <Tabs tabs={[['basic', 'Basic'], ['hsl', 'HSL'], ['curves', 'Curves'], ['wheels', 'Wheels'], ['lut', 'LUT']]} value={sub} onChange={setSub} />
      {sub === 'basic' && (
        <Section>
          <Prop clip={clip} k="color.exposure" label={t('Exposure')} min={-100} max={100} step={1} local={local} />
          <Prop clip={clip} k="color.brightness" label={t('Brightness')} min={-100} max={100} step={1} local={local} />
          <Prop clip={clip} k="color.contrast" label={t('Contrast')} min={-100} max={100} step={1} local={local} />
          <Prop clip={clip} k="color.saturation" label={t('Saturation')} min={-100} max={100} step={1} local={local} />
          {[['vibrance', 'Vibrance'], ['highlights', 'Highlights'], ['shadows', 'Shadows'], ['temperature', 'Temperature'], ['tint', 'Tint'], ['hue', 'Hue'], ['sharpness', 'Sharpness'], ['vignette', 'Vignette']].map(([k, l]) => (
            <Slider key={k} label={t(l)} value={color[k] || 0} min={-100} max={100} step={1} onChange={(v) => set(k, v)} />
          ))}
        </Section>
      )}
      {sub === 'hsl' && <HslEditor clip={clip} color={color} />}
      {sub === 'curves' && <CurvesEditor clip={clip} color={color} />}
      {sub === 'wheels' && <Wheels clip={clip} color={color} />}
      {sub === 'lut' && (
        <Section title="LUT (.cube)">
          <div className="flex gap-1 mb-2">
            <Btn size="sm" onClick={importLut}><Upload className="w-3.5 h-3.5" />Import .cube</Btn>
          </div>
          <Select label="LUT" value={color.lutId || ''} onChange={(v) => set('lutId', v || null)} options={[['', 'None'], ...luts.map((l) => [l.id, `${l.name} (${l.size}³)`])]} />
          {color.lutId && <Slider label="Intensity" value={color.lutIntensity ?? 1} min={0} max={1} onChange={(v) => set('lutIntensity', v)} />}
        </Section>
      )}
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
    <Section>
      <div className="flex gap-1.5 mb-3">
        {BANDS.map(([name, c], i) => (
          <button key={name} type="button" title={name} onClick={() => setBand(i)} className="w-6 h-6 rounded-full" style={{ background: c, outline: band === i ? '2px solid var(--s-text)' : hsl[i].some((x) => x) ? '1px dashed var(--s-text)' : 'none', outlineOffset: 2 }} />
        ))}
      </div>
      <div className="st-label mb-1">{BANDS[band][0]}</div>
      <Slider label="Hue" value={hsl[band][0]} min={-100} max={100} step={1} onChange={(v) => setV(0, v)} />
      <Slider label="Saturation" value={hsl[band][1]} min={-100} max={100} step={1} onChange={(v) => setV(1, v)} />
      <Slider label="Lightness" value={hsl[band][2]} min={-100} max={100} step={1} onChange={(v) => setV(2, v)} />
    </Section>
  );
}

const CH = { m: '#e5e5e5', r: '#ff453a', g: '#30d158', b: '#0a84ff' };

function CurvesEditor({ clip, color }) {
  const [ch, setCh] = useState('m');
  const ref = useRef(null);
  const S = 200;
  const curves = color.curves || DEFAULT_COLOR.curves;
  const pts = curves[ch];
  const samples = sampleCurve(pts);
  const path = Array.from(samples, (v, i) => `${i ? 'L' : 'M'}${(i / 255) * S},${S - v * S}`).join(' ');
  const write = (points, coalesce) =>
    upd(clip, (c) => {
      c.color.curves = structuredClone(c.color.curves || DEFAULT_COLOR.curves);
      c.color.curves[ch] = points;
    }, coalesce);
  const pos = (e) => {
    const r = ref.current.getBoundingClientRect();
    return [Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), Math.max(0, Math.min(1, 1 - (e.clientY - r.top) / r.height))];
  };
  // drag works on a private copy so the stored document is never mutated in place
  const dragPoint = (e, index, start = pts) => {
    e.stopPropagation();
    let cur = start.map((p) => [...p]);
    const move = (ev) => {
      const [x, y] = pos(ev);
      const next = cur.map((p) => [...p]);
      const lo = index === 0 ? 0 : next[index - 1][0] + 0.01;
      const hi = index === next.length - 1 ? 1 : next[index + 1][0] - 0.01;
      next[index] = [index === 0 ? 0 : index === next.length - 1 ? 1 : Math.max(lo, Math.min(hi, x)), y];
      cur = next;
      write(next, `curve.${ch}.${index}`);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  return (
    <Section>
      <div className="flex gap-1 mb-2">
        {Object.entries(CH).map(([k, c]) => (
          <Btn key={k} size="sm" pressed={ch === k} onClick={() => setCh(k)}><span style={{ color: c }}>●</span>{k === 'm' ? 'Master' : k.toUpperCase()}</Btn>
        ))}
        <Btn size="sm" variant="ghost" onClick={() => write([[0, 0], [1, 1]])}>Reset</Btn>
        <InfoTip className="ml-auto self-center">Click to add a point, drag to move, double-click to remove.</InfoTip>
      </div>
      <svg
        ref={ref}
        viewBox={`0 0 ${S} ${S}`}
        className="w-full aspect-square rounded cursor-crosshair"
        style={{ background: 'var(--s-raised)', touchAction: 'none' }}
        onPointerDown={(e) => {
          const [x, y] = pos(e);
          const next = [...pts.map((p) => [...p]), [x, y]].sort((a, b) => a[0] - b[0]);
          write(next);
          dragPoint(e, next.findIndex((p) => p[0] === x), next);
        }}
      >
        {[0.25, 0.5, 0.75].map((g) => (
          <g key={g} stroke="var(--s-line)" strokeWidth="1">
            <line x1={g * S} y1="0" x2={g * S} y2={S} />
            <line x1="0" y1={g * S} x2={S} y2={g * S} />
          </g>
        ))}
        <line x1="0" y1={S} x2={S} y2="0" stroke="var(--s-faint)" strokeDasharray="3 3" />
        <path d={path} fill="none" stroke={CH[ch]} strokeWidth="2" />
        {pts.map(([x, y], i) => (
          <circle
            key={i}
            cx={x * S}
            cy={S - y * S}
            r="5"
            fill={CH[ch]}
            stroke="#000"
            onPointerDown={(e) => dragPoint(e, i)}
            onDoubleClick={(e) => {
              e.stopPropagation();
              if (i > 0 && i < pts.length - 1) write(pts.filter((_, j) => j !== i));
            }}
          />
        ))}
      </svg>
    </Section>
  );
}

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
    <Section>
      <div className="grid grid-cols-3 gap-2">
        {[['lift', 'Shadows'], ['gamma', 'Midtones'], ['gain', 'Highlights']].map(([k, label]) => (
          <Wheel key={k} label={label} value={wheels[k]} onChange={(rgb) => upd(clip, (c) => {
            c.color.wheels = structuredClone(c.color.wheels || DEFAULT_COLOR.wheels);
            c.color.wheels[k] = rgb;
          }, `wheel.${k}`)} />
        ))}
      </div>
    </Section>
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
      <input type="range" className="st-range" min={-0.3} max={0.3} step={0.005} value={level} onChange={(e) => onChange(wheelToRgb(x, y, Number(e.target.value)))} title="Level" />
    </div>
  );
}
