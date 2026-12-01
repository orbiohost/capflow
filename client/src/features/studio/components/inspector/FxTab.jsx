'use client';

import { useState } from 'react';
import { BoxSelect, Brush, Eraser, PenTool, Pipette, Plus, ScanFace, Trash2 } from 'lucide-react';
import { useStudio } from '../../store';
import { DEFAULT_MASK, uid, valueAt } from '../../model';
import { edit, runTask } from '../../actions';
import { EFFECTS, effectDefaults, effectsByCategory } from '../../engine/catalog';
import { loadSegmenter, segmenterReady, trackFaces } from '../../engine/ai';
import { getPlayer } from '../../engine/player';
import { getImage } from '../../media';
import { useT } from '../../i18n';
import { Btn, ColorInput, InfoTip, Section, Select, Slider, Toggle } from '../ui';
import { keyframeNav, upd } from './common';

export function EffectsTab({ clip, local }) {
  const t = useT();
  const add = (type) => upd(clip, (c) => c.effects.push({ id: uid('fx_'), ...effectDefaults(type) }));
  return (
    <div>
      <Section title={`${t('Effects')} (${clip.effects.length})`} info="Add one below, or drag one from the Effects panel onto a clip.">
        {clip.effects.length === 0 && <p className="st-label">No effects yet.</p>}
        {clip.effects.map((fx) => {
          const def = EFFECTS.find((e) => e.type === fx.type);
          const key = `fx.${fx.id}`;
          return (
            <div key={fx.id} className="mb-2 p-2 rounded-md" style={{ background: 'var(--s-raised)', opacity: fx.enabled === false ? 0.5 : 1 }}>
              <div className="st-row">
                <input type="checkbox" checked={fx.enabled !== false} onChange={(e) => upd(clip, (c) => (c.effects.find((x) => x.id === fx.id).enabled = e.target.checked))} className="accent-[#ff6b35]" title="Enable" />
                <span className="flex-1 font-medium">{def?.name || fx.type}</span>
                <Btn icon size="sm" variant="ghost" title="Remove effect" onClick={() => upd(clip, (c) => {
                  c.effects = c.effects.filter((x) => x.id !== fx.id);
                  delete c.keyframes[key];
                })}><Trash2 className="w-3.5 h-3.5" /></Btn>
              </div>
              <Slider
                label="Intensity"
                value={valueAt(clip, key, local)}
                min={0}
                max={1}
                onChange={(v) => edit.setProp(clip, key, v)}
                keyframe={keyframeNav(clip, key, local)}
              />
              {def?.params?.mode && (
                <Select
                  label={fx.type === 'duotone' ? 'Palette' : fx.type === 'colorPop' ? 'Keep colour' : fx.type === 'kaleidoscope' ? 'Segments' : fx.type === 'motionBlur' ? 'Direction' : 'Mode'}
                  value={fx.params?.mode || def.params.mode[0]}
                  options={def.params.mode.map((m) => [m, m[0].toUpperCase() + m.slice(1)])}
                  onChange={(v) => upd(clip, (c) => (c.effects.find((x) => x.id === fx.id).params = { ...c.effects.find((x) => x.id === fx.id).params, mode: v }))}
                />
              )}
            </div>
          );
        })}
      </Section>
      <Section title="Add effect">
        {effectsByCategory(EFFECTS).map((g) => (
          <div key={g.id} className="mb-2">
            <p className="st-label mb-1">{t(g.label)}</p>
            <div className="st-grid grid-cols-3">
              {g.items.map((e) => (
                <div key={e.type} className="st-tile !p-1.5 text-[11px]" onClick={() => add(e.type)} title={`Add ${e.name}`}>
                  <Plus className="w-3 h-3 inline -mt-0.5" /> {e.name}
                </div>
              ))}
            </div>
          </div>
        ))}
      </Section>
    </div>
  );
}

/** Read the colour of the clip's source at uv (for the chroma key eyedropper). */
async function sampleSource(clip, u, v) {
  let src = getPlayer()?.sourceFor(clip);
  if (!src && clip.kind === 'image') src = await getImage(clip.mediaId);
  if (!src) return null;
  const w = src.videoWidth || src.width, h = src.videoHeight || src.height;
  const c = document.createElement('canvas');
  c.width = c.height = 1;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(src, Math.floor(u * w), Math.floor(v * h), 1, 1, 0, 0, 1, 1);
  const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
  return `#${[r, g, b].map((x) => x.toString(16).padStart(2, '0')).join('')}`;
}

export function MaskTab({ clip }) {
  const t = useT();
  const S = useStudio.getState;
  const tool = useStudio((s) => s.canvasTool);
  const [brush, setBrush] = useState({ size: 0.06, erase: false });
  const [segState, setSegState] = useState(segmenterReady() ? 'ready' : 'idle');
  const m = { ...DEFAULT_MASK, ...clip.mask };
  const setMask = (changes, key) => upd(clip, (c) => (c.mask = { ...DEFAULT_MASK, ...c.mask, ...changes }), key && `mask.${key}`);
  const ch = clip.chroma || {};
  const setChroma = (changes, key) => upd(clip, (c) => (c.chroma = { ...c.chroma, ...changes }), key && `chroma.${key}`);
  const isVisualMedia = ['video', 'image', 'gif', 'compound', 'lottie'].includes(clip.kind);

  const toggleCutout = async (on) => {
    upd(clip, (c) => (c.cutout = on));
    if (on && !segmenterReady()) {
      setSegState('loading');
      try {
        await loadSegmenter();
        setSegState('ready');
        getPlayer()?.invalidate();
      } catch (e) {
        setSegState('failed');
        S().notify(`Background removal model could not load: ${e.message}`, 'error');
      }
    }
  };

  const blurFaces = () =>
    runTask('Finding faces', async (progress, signal) => {
      const faces = await trackFaces(clip.mediaId, clip.in, clip.in + clip.duration * clip.speed, (p) => progress(p));
      if (signal.aborted) return;
      // one region per face slot, following the biggest faces over time
      const slots = [];
      for (const [srcT, list] of faces) {
        const lt = (srcT - clip.in) / clip.speed;
        list.slice(0, 4).forEach((f, i) => {
          const pad = 0.25;
          const box = { x: f.x - f.w * pad, y: f.y - f.h * pad, w: f.w * (1 + pad * 2), h: f.h * (1 + pad * 2) };
          (slots[i] ||= { id: uid('mo_'), w: box.w, h: box.h, size: 0.035, track: [] }).track.push([lt, box.x, box.y]);
          slots[i].w = Math.max(slots[i].w, box.w);
          slots[i].h = Math.max(slots[i].h, box.h);
        });
      }
      if (!slots.length) return S().notify('No faces found in this clip');
      upd(clip, (c) => (c.mosaic = [...(c.mosaic || []), ...slots.map((s) => ({ ...s, x: s.track[0][1], y: s.track[0][2] }))].slice(0, 4)));
      S().notify(`Blurring ${slots.length} face${slots.length > 1 ? 's' : ''}`);
    });

  return (
    <div>
      <Section title={t('Mask')}>
        <Select label="Shape" value={m.type} onChange={(v) => {
          setMask(v === 'circle' ? { type: 'ellipse', w: 0.5, h: 0.5 * (16 / 9) } : { type: v });
          // a new pen mask: start drawing straight away
          if (v === 'path' && !(m.points?.length > 2)) S().setCanvasTool({ type: 'pen', mode: 'mask', clipId: clip.id });
        }} options={[['none', 'None'], ['path', 'Pen (bezier path)'], ['rect', 'Rectangle'], ['ellipse', 'Ellipse'], ['circle', 'Circle'], ['heart', 'Heart'], ['star', 'Star'], ['linear', 'Split (linear)'], ['brush', 'Brush (paint)']]} />
        {m.type === 'path' && (
          <>
            <div className="flex gap-1 my-1">
              <Btn size="sm" pressed={tool?.type === 'pen'} onClick={() => S().setCanvasTool(tool?.type === 'pen' ? null : { type: 'pen', mode: 'mask', clipId: clip.id })}>
                <PenTool className="w-3.5 h-3.5" />{m.points?.length > 2 ? 'Redraw path' : 'Draw path'}
              </Btn>
              {m.points?.length > 2 && <Btn size="sm" variant="ghost" onClick={() => setMask({ points: [] })}>Clear</Btn>}
              <InfoTip className="ml-auto self-center">
                {tool?.type === 'pen'
                  ? 'Click on the preview to add points, drag to curve, click the first point (or Enter) to close.'
                  : m.points?.length > 2
                    ? 'Drag points on the preview to reshape, the white dots to bend; double-click a point for corner / curve, right-click to remove it.'
                    : 'Draw a path around what should stay visible.'}
              </InfoTip>
            </div>
          </>
        )}
        {m.type !== 'none' && m.type !== 'brush' && m.type !== 'path' && (
          <>
            <Slider label="Centre X" value={m.x} min={-0.5} max={0.5} onChange={(v) => setMask({ x: v }, 'x')} />
            <Slider label="Centre Y" value={m.y} min={-0.5} max={0.5} onChange={(v) => setMask({ y: v }, 'y')} />
            {m.type !== 'linear' && <Slider label="Width" value={m.w} min={0.02} max={1.5} onChange={(v) => setMask({ w: v }, 'w')} />}
            {m.type !== 'linear' && <Slider label="Height" value={m.h} min={0.02} max={1.5} onChange={(v) => setMask({ h: v }, 'h')} />}
            <Slider label="Rotation" value={m.rotation} min={-180} max={180} step={1} onChange={(v) => setMask({ rotation: v }, 'rot')} />
          </>
        )}
        {m.type === 'brush' && (
          <>
            <div className="flex gap-1 my-1">
              <Btn size="sm" pressed={tool?.type === 'brush' && !tool.erase} onClick={() => S().setCanvasTool(tool?.type === 'brush' && !tool.erase ? null : { type: 'brush', clipId: clip.id, size: brush.size, erase: false })}><Brush className="w-3.5 h-3.5" />Paint</Btn>
              <Btn size="sm" pressed={tool?.type === 'brush' && tool.erase} onClick={() => S().setCanvasTool(tool?.type === 'brush' && tool.erase ? null : { type: 'brush', clipId: clip.id, size: brush.size, erase: true })}><Eraser className="w-3.5 h-3.5" />Erase</Btn>
              <Btn size="sm" variant="ghost" onClick={() => setMask({ strokes: [] })}>Clear</Btn>
              <InfoTip className="ml-auto self-center">Paint on the preview: what you paint stays visible.</InfoTip>
            </div>
            <Slider label="Brush size" value={brush.size} min={0.01} max={0.3} onChange={(v) => {
              setBrush({ ...brush, size: v });
              if (tool?.type === 'brush') S().setCanvasTool({ ...tool, size: v });
            }} />
          </>
        )}
        {m.type !== 'none' && (
          <>
            <Slider label="Feather" value={m.feather} min={0} max={0.3} onChange={(v) => setMask({ feather: v }, 'feather')} />
            <Toggle label="Invert mask" checked={m.invert} onChange={(v) => setMask({ invert: v })} />
          </>
        )}
      </Section>
      {isVisualMedia && (
        <Section title="Chroma key (green screen)">
          <Toggle label="Remove a colour" checked={ch.enabled} onChange={(v) => setChroma({ enabled: v })} />
          {ch.enabled && (
            <>
              <div className="st-row">
                <ColorInput value={ch.color} onChange={(v) => setChroma({ color: v }, 'color')} />
                <Btn size="sm" pressed={tool?.type === 'pick'} onClick={() => S().setCanvasTool({ type: 'pick', clipId: clip.id, onPick: async (u, v) => {
                  const hex = await sampleSource(clip, u, v);
                  if (hex) setChroma({ color: hex });
                } })}><Pipette className="w-3.5 h-3.5" />Pick from preview</Btn>
              </div>
              <Slider label="Tolerance" value={ch.tolerance} min={0} max={1} onChange={(v) => setChroma({ tolerance: v }, 'tol')} />
              <Slider label="Edge softness" value={ch.softness} min={0} max={1} onChange={(v) => setChroma({ softness: v }, 'soft')} />
              <Slider label="Spill removal" value={ch.spill ?? 0.5} min={0} max={1} onChange={(v) => setChroma({ spill: v }, 'spill')} />
            </>
          )}
        </Section>
      )}
      {isVisualMedia && (
        <Section title={t('Remove background')} info="Removes the background behind people. Works best when the person is clearly visible.">
          <Toggle label="AI background removal (no green screen)" checked={clip.cutout} onChange={toggleCutout} />
          {clip.cutout && (segState === 'loading' || segState === 'failed') && <p className="st-label">{segState === 'loading' ? 'Downloading the model…' : segState === 'failed' ? 'Model failed to load (needs internet the first time).' : null}</p>}
        </Section>
      )}
      {isVisualMedia && (
        <Section title="Mosaic / blur area">
          {(clip.mosaic || []).map((r, i) => (
            <div key={r.id} className="mb-1">
              <div className="st-row">
                <span className="flex-1">Area {i + 1}{r.track?.length ? ' (tracked)' : ''}</span>
                <Btn icon size="sm" variant="ghost" title="Remove" onClick={() => upd(clip, (c) => (c.mosaic = c.mosaic.filter((x) => x.id !== r.id)))}><Trash2 className="w-3.5 h-3.5" /></Btn>
              </div>
              <Slider label="Block size" value={r.size} min={0.005} max={0.12} step={0.001} onChange={(v) => upd(clip, (c) => (c.mosaic.find((x) => x.id === r.id).size = v), `mosaic.${r.id}`)} />
            </div>
          ))}
          <div className="flex flex-wrap gap-1">
            <Btn size="sm" disabled={(clip.mosaic || []).length >= 4} pressed={tool?.type === 'box'} onClick={() => S().setCanvasTool({ type: 'box', clipId: clip.id, onDone: (b) => upd(clip, (c) => (c.mosaic = [...(c.mosaic || []), { id: uid('mo_'), ...b, size: 0.03 }])) })}><BoxSelect className="w-3.5 h-3.5" />Draw area</Btn>
            {clip.kind === 'video' && <Btn size="sm" onClick={blurFaces}><ScanFace className="w-3.5 h-3.5" />{t('Blur faces')} (AI)</Btn>}
          </div>
        </Section>
      )}
    </div>
  );
}
