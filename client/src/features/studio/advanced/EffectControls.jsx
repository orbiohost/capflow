'use client';

/*
 * Effect Controls (After Effects): the selected layer's effect stack in the Inspector, with every
 * parameter, its stopwatch and keyframe navigator. Same data as the effect rows in the layer timeline.
 */
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Diamond, Plus, Sparkles, Timer, Trash2 } from 'lucide-react';
import { useStudio } from '../store';
import * as ops from '../ops';
import { frameSize, valueAt } from '../model';
import { GFX_BY_TYPE, isAnimatable, paramKeys } from '../engine/gfx/effects';
import { openMenu } from '../components/ui';
import { addEffect, commitComp, compAt, duplicateEffect, layersOf, moveEffect, removeEffect, resetEffect, setEffect, toggleKeyAt, toggleStopwatch } from './comp';
import { Scrub, units } from './CompTimeline';
import { CurveEditor } from './CurveEditor';
import { PaintButton } from '../ui-kit/paint';
import { EffectBrowser } from './EffectBrowser';

const S = useStudio.getState;
const near = (a, b) => Math.abs(a - b) < 1 / 120;

export function EffectControls({ clip }) {
  const doc = useStudio((s) => s.doc);
  const time = useStudio((s) => s.time);
  const comp = compAt(doc, []);
  const { width: W, height: H } = frameSize(doc.settings);
  const fps = doc.settings.fps || 30;
  const lt = Math.max(0, Math.min(clip.duration, time - clip.start));
  const box = clip.box || { x: 0, y: 0, w: 1, h: 1 };
  const frame = { W, H, fps, rx: (box.x + box.w / 2) * W, ry: (box.y + box.h / 2) * H };
  const run = (fn, coalesce) => commitComp([], fn, coalesce);
  const layers = layersOf(comp).filter((l) => l.clip.id !== clip.id && l.clip.kind !== 'audio');
  const list = (clip.gfx || []).filter((e) => GFX_BY_TYPE[e.type]);

  const browse = (e) => openMenu(e, [{ render: (close) => <EffectBrowser ids={[clip.id]} path={[]} comp={comp} onClose={close} onApply={(type) => {
    close();
    const added = run((cd) => addEffect(cd, [clip.id], type));
    if (!added?.length) S().notify('That effect does not fit this layer');
  }} /> }]);

  return (
    <div className="ae-ec">
      <div className="ae-ec-bar">
        <button type="button" className="st-btn sm" onClick={browse}><Plus className="w-3.5 h-3.5" />Add effect</button>
        {clip.fxOff && <span className="ae-ec-note">Effects are switched off for this layer</span>}
      </div>
      {!list.length && <div className="ae-ec-empty">No effects yet. Add one here, or from Effect in the Advanced timeline.</div>}
      {list.map((e, i) => {
        const def = GFX_BY_TYPE[e.type];
        const menu = (ev) => openMenu(ev, [
          { label: 'Reset', onClick: () => run((cd) => resetEffect(cd, clip.id, e.id)) },
          { label: 'Duplicate', onClick: () => run((cd) => duplicateEffect(cd, clip.id, e.id)) },
          '-',
          { label: 'Delete effect', danger: true, onClick: () => run((cd) => removeEffect(cd, clip.id, e.id)) },
        ]);
        return (
          <section key={e.id} className="ae-ec-fx" data-off={e.enabled === false || undefined}>
            <header onContextMenu={menu}>
              <button type="button" className="ae-sw" aria-pressed={e.enabled !== false} onClick={() => run((cd) => setEffect(cd, clip.id, e.id, { enabled: e.enabled === false }))} title={e.enabled === false ? 'Turn on' : 'Turn off'}>
                <Sparkles className={`w-3 h-3 ${e.enabled === false ? 'opacity-25' : ''}`} />
              </button>
              <span className="flex-1 truncate font-semibold">{def.name}</span>
              <button type="button" className="ae-sw" disabled={i === 0} onClick={() => run((cd) => moveEffect(cd, clip.id, e.id, -1))} title="Move up"><ChevronUp className="w-3 h-3" /></button>
              <button type="button" className="ae-sw" disabled={i === list.length - 1} onClick={() => run((cd) => moveEffect(cd, clip.id, e.id, 1))} title="Move down"><ChevronDown className="w-3 h-3" /></button>
              <button type="button" className="ae-sw" onClick={() => run((cd) => removeEffect(cd, clip.id, e.id))} title="Delete"><Trash2 className="w-3 h-3" /></button>
            </header>
            {def.params.map((p) => {
              if (isAnimatable(p)) {
                const keys = paramKeys(p).map((k) => `gfx.${e.id}.${k}`);
                const prop = { param: p };
                const animated = keys.some((k) => clip.keyframes?.[k]?.length);
                const times = [...new Set(keys.flatMap((k) => (clip.keyframes?.[k] || []).map((f) => f.t)))].sort((a, b) => a - b);
                const onKey = times.some((t) => near(t, lt));
                const prev = [...times].reverse().find((t) => t < lt - 1e-4);
                const next = times.find((t) => t > lt + 1e-4);
                const seek = (t) => S().scrubTo(clip.start + t);
                return (
                  <div key={p.key} className="ae-ec-row">
                    <button type="button" className="ae-stopwatch" aria-pressed={animated} onClick={() => run((cd) => toggleStopwatch(cd, clip.id, keys, lt))} title={animated ? 'Stop animating' : 'Animate'}><Timer className="w-3 h-3" /></button>
                    <span className="ae-ec-label" title={p.label}>{p.label}</span>
                    <span className="ae-ec-values">
                      {keys.map((k) => (
                        <Scrub key={k} value={valueAt(clip, k, lt)} units={units(k, frame, prop)} onChange={(v, mode) => {
                          if (mode === 'start') S().checkpoint();
                          const fn = (cd) => ops.setAnimated(cd, clip.id, k, v, lt);
                          if (mode === 'commit') run(fn);
                          else S().mutate((d) => fn(d));
                        }} />
                      ))}
                    </span>
                    {animated && (
                      <span className="ae-kfnav">
                        <button type="button" disabled={prev == null} onClick={() => seek(prev)} title="Previous keyframe"><ChevronLeft className="w-3 h-3" /></button>
                        <button type="button" aria-pressed={onKey} onClick={() => run((cd) => toggleKeyAt(cd, clip.id, keys, lt))} title="Add / remove a keyframe here"><Diamond className="w-3 h-3" /></button>
                        <button type="button" disabled={next == null} onClick={() => seek(next)} title="Next keyframe"><ChevronRight className="w-3 h-3" /></button>
                      </span>
                    )}
                  </div>
                );
              }
              const v = e.params[p.key];
              const set = (value) => run((cd) => setEffect(cd, clip.id, e.id, { params: { [p.key]: value } }), `gfx.${e.id}.${p.key}`);
              let control = null;
              if (p.type === 'curve') control = <CurveEditor value={v} onChange={set} />;
              else if (p.type === 'gradient') control = <PaintButton value={v} onChange={set} label={p.label} allowNone={false} width={120} height={16} />;
              else if (p.type === 'color') control = <input type="color" className="ae-color" value={v || '#000000'} onChange={(ev) => set(ev.target.value)} aria-label={p.label} />;
              else if (p.type === 'checkbox') control = <label className="ae-check"><input type="checkbox" checked={!!v} onChange={(ev) => set(ev.target.checked ? 1 : 0)} />{v ? 'On' : 'Off'}</label>;
              else if (p.type === 'value') control = <Scrub value={Number(v) || 0} units={{ to: (x) => x, from: (d) => Math.max(p.min ?? -Infinity, Math.min(p.max ?? Infinity, d)), step: p.step || 0.5 }} onChange={(x) => set(x)} />;
              else if (p.type === 'select') {
                control = <button type="button" className="ae-pick" onClick={(ev) => openMenu(ev, p.options.map(([ov, ol]) => ({ label: `${ov === v ? '✓  ' : '    '}${ol}`, onClick: () => set(ov) })))}>{p.options.find(([ov]) => ov === v)?.[1] || p.options[0][1]}</button>;
              } else if (p.type === 'layer') {
                const cur = layers.find((l) => l.clip.id === v);
                control = <button type="button" className="ae-pick" onClick={(ev) => openMenu(ev, [{ label: 'None', onClick: () => set(null) }, '-', ...layers.map((l) => ({ label: `${l.index}. ${l.clip.name || l.clip.kind}`, onClick: () => set(l.clip.id) }))])}>{cur ? `${cur.index}. ${cur.clip.name || cur.clip.kind}` : 'None'}</button>;
              }
              return (
                <div key={p.key} className={`ae-ec-row ${p.type === 'curve' ? 'tall' : ''}`}>
                  <span className="ae-stopwatch" />
                  <span className="ae-ec-label" title={p.label}>{p.label}</span>
                  <span className="ae-ec-values">{control}</span>
                </div>
              );
            })}
          </section>
        );
      })}
    </div>
  );
}
