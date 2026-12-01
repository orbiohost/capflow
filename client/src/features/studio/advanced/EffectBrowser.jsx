'use client';

/*
 * Effects & Presets (After Effects' panel of that name): search every effect and preset, click one
 * to put it on the selected layers. The selected layer's stack can be saved as a new preset.
 */
import { useState } from 'react';
import { Search, Sparkles, Star, Trash2 } from 'lucide-react';
import { useStudio } from '../store';
import { GFX, GFX_GROUPS } from '../engine/gfx/effects';
import { askText } from '../components/ui';
import { commitComp, effectFits } from './comp';
import { BUILT_IN_PRESETS, applyPreset, presetFrom } from './presets';

const S = useStudio.getState;

export function EffectBrowser({ ids, path, comp, onApply, onClose, onPresetApplied }) {
  const [q, setQ] = useState('');
  const mine = useStudio((s) => s.prefs.fxPresets || []);
  const clips = ids.map((id) => comp.clips.find((c) => c.id === id)).filter(Boolean);
  const fits = (type) => !clips.length || clips.some((c) => effectFits(c, type));
  const query = q.trim().toLowerCase();
  const match = (...texts) => !query || texts.some((t) => t?.toLowerCase().includes(query));

  const usePreset = (preset) => {
    onClose();
    if (!ids.length) return S().notify('Select the layers to apply the preset to');
    const n = commitComp(path, (cd) => applyPreset(cd, ids, preset));
    if (!n) return S().notify('None of that preset’s effects fit the selected layers');
    onPresetApplied?.();
    S().notify(`Applied “${preset.name}”`);
  };
  const save = async () => {
    const src = clips.find((c) => c.gfx?.length);
    if (!src) return S().notify('Select a layer that has effects to save them as a preset');
    onClose();
    const name = await askText({ title: 'Save effect preset', label: 'Preset name', value: `${src.name || 'Layer'} look` });
    if (!name) return;
    S().setPref('fxPresets', [...mine.filter((p) => p.name !== name), presetFrom(src, name)]);
    S().notify(`Saved “${name}”`);
  };

  const groups = GFX_GROUPS.map((g) => [g, GFX.filter((d) => d.group === g && fits(d.type) && match(d.name, g))]).filter(([, list]) => list.length);
  const presets = [...mine.map((p) => ({ ...p, group: 'My presets', mine: true })), ...BUILT_IN_PRESETS].filter((p) => match(p.name, p.group));

  return (
    <div className="ae-fxb" onKeyDown={(e) => e.stopPropagation()}>
      <div className="ae-search ae-fxb-search">
        <Search className="w-3.5 h-3.5 shrink-0 opacity-60" />
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search effects and presets" aria-label="Search effects and presets"
          onKeyDown={(e) => {
            if (e.key === 'Escape') onClose();
            // Enter: the first match
            if (e.key === 'Enter') {
              const first = groups[0]?.[1][0];
              if (first) onApply(first.type);
              else if (presets[0]) usePreset(presets[0]);
            }
          }} />
      </div>
      <div className="ae-fxb-list st-scroll">
        {presets.length > 0 && (
          <section>
            <div className="ae-fxb-group">Presets</div>
            {presets.map((p) => (
              <div key={`${p.group}:${p.name}`} className="ae-fxb-item" role="menuitem" tabIndex={0} onClick={() => usePreset(p)} onKeyDown={(e) => e.key === 'Enter' && usePreset(p)}>
                <Star className="w-3 h-3 shrink-0 opacity-60" />
                <span className="flex-1 truncate">{p.name}</span>
                <span className="ae-fxb-tag">{p.group}</span>
                {p.mine && (
                  <button type="button" className="ae-fxb-del" title="Delete this preset" onClick={(e) => {
                    e.stopPropagation();
                    S().setPref('fxPresets', mine.filter((x) => x.name !== p.name));
                  }}><Trash2 className="w-3 h-3" /></button>
                )}
              </div>
            ))}
          </section>
        )}
        {groups.map(([g, list]) => (
          <section key={g}>
            <div className="ae-fxb-group">{g}</div>
            {list.map((d) => (
              <div key={d.type} className="ae-fxb-item" role="menuitem" tabIndex={0} onClick={() => onApply(d.type)} onKeyDown={(e) => e.key === 'Enter' && onApply(d.type)}>
                <Sparkles className="w-3 h-3 shrink-0 opacity-60" />
                <span className="flex-1 truncate">{d.name}</span>
              </div>
            ))}
          </section>
        ))}
        {!groups.length && !presets.length && <div className="ae-fxb-empty">Nothing matches “{q}”.</div>}
      </div>
      <button type="button" className="ae-fxb-save" onClick={save}>Save the selected layer’s effects as a preset…</button>
    </div>
  );
}
