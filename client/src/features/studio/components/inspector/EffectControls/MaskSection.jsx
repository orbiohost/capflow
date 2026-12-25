'use client';

import { useState } from 'react';
/*
 * Effect Controls' "Mask & cutout" section: mask shape, chroma key, AI background removal and
 * mosaic areas (these were the Inspector's Mask tab).
 */
import { BoxSelect, Brush, Eraser, PenTool, Pipette, ScanFace, Trash2 } from 'lucide-react';
import { useOpenStudio as useStudio } from '../../../store';
import { DEFAULT_MASK, uid } from '../../../model';
import { runTask } from '../../../actions';
import { loadSegmenter, segmenterReady, trackFaces } from '../../../engine/ai';
import { getPlayer } from '../../../engine/player';
import { getImage } from '../../../media';
import { useT } from '../../../i18n';
import { CUTOUT_MINUTES } from '@framity/shared/studio/photoCutout';
import { PhotoCutoutButton } from '../../PhotoCutoutButton';
import { Btn, ColorInput, InfoTip, Select, Slider, Toggle } from '../../ui';
import { upd } from '../common';

/** A small heading inside the section (in place of the old tab's cards). */
const Sub = ({ children }) => <p className="ec-sub">{children}</p>;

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

export function MaskSection({ clip }) {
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
    <div className="ec-custom">
      <Sub>{t('Mask')}</Sub>
      <div>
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
      </div>
      {isVisualMedia && (
        <div>
          <Sub>{t('Chroma key')}</Sub>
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
        </div>
      )}
      {isVisualMedia && (
        <div>
          <Sub>{t('Remove background')}</Sub>
          {clip.kind === 'image' && (
            <div className="st-row">
              <span className="flex-1 min-w-0">{t('Cut out a photo')}<InfoTip>{`Products, people, animals, anything, with clean edges. Uses ${CUTOUT_MINUTES} AI minutes per photo.`}</InfoTip></span>
              <PhotoCutoutButton clipId={clip.id} />
            </div>
          )}
          <Toggle label={clip.kind === 'image' ? 'Free cutout of people' : 'AI background removal (no green screen)'} checked={clip.cutout} onChange={toggleCutout} />
          {clip.cutout && (segState === 'loading' || segState === 'failed') && <p className="st-label">{segState === 'loading' ? 'Downloading the model…' : segState === 'failed' ? 'Model failed to load (needs internet the first time).' : null}</p>}
        </div>
      )}
      {isVisualMedia && (
        <div>
          <Sub>{t('Blur area')}</Sub>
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
        </div>
      )}
    </div>
  );
}
