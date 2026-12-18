'use client';

/*
 * The Essential Graphics of a compound clip (a Motion Graphics template), in the Inspector: one
 * control per exposed property. Values belong to this use of the comp (clip.essentialValues).
 */
import { RotateCcw } from 'lucide-react';
import { useOpenStudio as useStudio } from '../store';
import { frameSize } from '../model';
import { essentialDefault, essentialsOf } from './essentials';
import { Scrub, propsFor, units } from './layerProps';

const S = useStudio.getState;

export function EssentialControls({ clip }) {
  const doc = useStudio((s) => s.doc);
  const list = essentialsOf(clip);
  const { width: W, height: H } = frameSize(doc.settings);
  const values = clip.essentialValues || {};
  const set = (id, v, coalesce) =>
    S().commit((d) => {
      const c = d.clips.find((x) => x.id === clip.id);
      if (c) c.essentialValues = { ...(c.essentialValues || {}), [id]: v };
    }, coalesce);
  const reset = (id) =>
    S().commit((d) => {
      const c = d.clips.find((x) => x.id === clip.id);
      if (!c?.essentialValues) return;
      const { [id]: _, ...rest } = c.essentialValues;
      c.essentialValues = rest;
    });

  if (!list.length) {
    return (
      <div className="ae-ec-empty">
        This composition has no Essential Graphics yet. Open it in Advanced mode and right-click a property (or a layer) → Add to Essential Graphics.
      </div>
    );
  }
  return (
    <div className="ae-ec">
      {list.map((e) => {
        const layer = clip.nested.clips.find((c) => c.id === e.layerId);
        const missing = !layer;
        const v = e.id in values ? values[e.id] : essentialDefault(clip.nested, e);
        let control = null;
        if (missing) control = <span className="ae-ec-note">Its layer was deleted</span>;
        else if (e.type === 'text') {
          control = <textarea className="ae-ess-text" rows={Math.min(4, String(v).split('\n').length)} value={v ?? ''} onChange={(ev) => set(e.id, ev.target.value, `ess.${clip.id}.${e.id}`)} aria-label={e.label} />;
        } else if (e.type === 'color') {
          control = <input type="color" className="ae-color" value={/^#[0-9a-f]{6}$/i.test(v) ? v : '#ffffff'} onChange={(ev) => set(e.id, ev.target.value, `ess.${clip.id}.${e.id}`)} aria-label={e.label} />;
        } else if (e.type === 'toggle') {
          control = <label className="ae-check"><input type="checkbox" checked={!!v} onChange={(ev) => set(e.id, ev.target.checked)} />{v ? 'On' : 'Off'}</label>;
        } else {
          const prop = propsFor(layer, null).find((p) => p.keys.includes(e.key)) || {};
          const box = layer.box || { x: 0, y: 0, w: 1, h: 1 };
          const u = units(e.key, { W, H, rx: (box.x + box.w / 2) * W, ry: (box.y + box.h / 2) * H, fps: doc.settings.fps || 30 }, prop);
          control = <Scrub value={Number(v) || 0} units={u} onChange={(x) => set(e.id, x, `ess.${clip.id}.${e.id}`)} />;
        }
        return (
          <div key={e.id} className="ae-ec-row" style={e.type === 'text' ? { alignItems: 'flex-start' } : undefined}>
            <span className="ae-ec-label" title={e.label}>{e.label}</span>
            <span className="ae-ec-values">{control}</span>
            {e.id in values && (
              <button type="button" className="ae-sw" title="Back to the template's value" onClick={() => reset(e.id)}><RotateCcw className="w-3 h-3" /></button>
            )}
          </div>
        );
      })}
    </div>
  );
}
