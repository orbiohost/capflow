import { useMemo, useState } from 'react';
import { Check, Search } from 'lucide-react';
import { animationLabel, designStyle, TEMPLATE_CATEGORIES, TEMPLATES } from '@framity/shared';
import { DesignPreview } from '@/features/motion/DesignPreview';
import { useDesigns } from '@/features/motion/registry';
import { TemplatePreview } from '../../../TemplatePreview';
import { useCustomPresets } from '../../hooks/useCustomPresets';
import { useEditorStore } from '../../store';

const BASE_CATEGORIES = [{ id: 'all', name: 'All', emoji: '✨' }, ...TEMPLATE_CATEGORIES];
const STUDIO_CATEGORY = { id: 'studio', name: 'Studio', emoji: '🎨', description: 'Animated styles made by the Framity design team.' };

const designMatches = (d, query) =>
  !query || [d.name, d.description, ...(d.tags || [])].join(' ').toLowerCase().includes(query.toLowerCase());

const matchesSearch = (template, query) =>
  !query ||
  [template.name, template.description, template.style.fontFamily, animationLabel(template.style.animation), ...template.tags]
    .join(' ')
    .toLowerCase()
    .includes(query.toLowerCase());

/** Short sample so the look reads at card size. */
const cardSample = (template) => (template.design ? template.sample : template.sample.split(/\s+/).slice(0, 3).join(' '));

export function PresetsTab() {
  const style = useEditorStore((s) => s.style);
  const activePresetId = useEditorStore((s) => s.activePresetId);
  const applyPreset = useEditorStore((s) => s.applyPreset);
  const customPresets = useCustomPresets();

  const [category, setCategory] = useState('all');
  const [search, setSearch] = useState('');
  const [newPresetName, setNewPresetName] = useState('');

  const designs = useDesigns();
  const CATEGORIES = useMemo(
    () => (designs.length ? [BASE_CATEGORIES[0], STUDIO_CATEGORY, ...BASE_CATEGORIES.slice(1)] : BASE_CATEGORIES),
    [designs],
  );
  const counts = useMemo(
    () => Object.fromEntries(CATEGORIES.map((c) => [
      c.id,
      c.id === 'studio' ? designs.length
        : (c.id === 'all' ? TEMPLATES.length + designs.length : TEMPLATES.filter((t) => t.category === c.id).length + designs.filter((d) => d.category === c.id).length),
    ])),
    [designs, CATEGORIES],
  );
  const visible = category === 'studio' ? [] : TEMPLATES.filter(
    (t) => (category === 'all' || t.category === category) && matchesSearch(t, search.trim()),
  );
  const visibleDesigns = designs.filter(
    (d) => (category === 'all' || category === 'studio' || d.category === category) && designMatches(d, search.trim()),
  );
  const activeDesign = designs.find((d) => activePresetId === `design:${d.id}`) ?? TEMPLATES.find((t) => t.design && t.id === activePresetId);

  const saveCurrentStyle = async () => {
    if (!newPresetName.trim()) return;
    if (await customPresets.save(newPresetName.trim(), style)) setNewPresetName('');
  };

  return (
    <div className="space-y-3">
      <div className="flex gap-1.5 overflow-x-auto pb-1 -mx-1 px-1 scrollbar-none">
        {CATEGORIES.map((c) => (
          <button
            key={c.id}
            onClick={() => setCategory(c.id)}
            className={`shrink-0 px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-colors ${
              category === c.id
                ? 'bg-indigo-600 border-indigo-400 text-white'
                : 'bg-zinc-900/70 border-zinc-800 text-zinc-400 hover:text-white'
            }`}
          >
            {c.emoji} {c.name} <span className="opacity-70">{counts[c.id]}</span>
          </button>
        ))}
      </div>

      <div className="relative">
        <Search className="w-3 h-3 text-zinc-500 absolute left-2.5 top-1/2 -tranzinc-y-1/2 pointer-events-none" />
        <input
          type="search"
          placeholder="Search: karaoke, script, neon, outline, Hindi…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="w-full pl-7 pr-3 py-1.5 text-xs rounded-xl bg-zinc-900 border border-zinc-800 text-white placeholder-zinc-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
        />
      </div>

      {category !== 'all' && (
        <p className="text-[10px] text-zinc-500 leading-snug">{CATEGORIES.find((c) => c.id === category)?.description}</p>
      )}

      {activeDesign && (
        <p className="text-[10px] text-zinc-400 leading-snug rounded-lg bg-zinc-900/70 border border-zinc-800 px-2.5 py-2">
          <span className="font-semibold text-zinc-200">{activeDesign.name}</span> sets its own word styles and motion. Your colours, size,
          position and line grouping still apply.
        </p>
      )}

      <div className="grid grid-cols-2 gap-2">
        {visibleDesigns.map((d) => {
          const selected = activePresetId === `design:${d.id}`;
          return (
            <button
              key={d.id}
              onClick={() => applyPreset(`design:${d.id}`, designStyle(d.design, d.id))}
              title={d.description}
              className={`group text-left rounded-xl overflow-hidden border transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 ${
                selected ? 'border-indigo-400 ring-2 ring-indigo-500/60' : 'border-zinc-800 hover:border-zinc-600'
              }`}
            >
              <DesignPreview design={d.design} mood={d.mood} sample={cardSample({ sample: d.design.sample })} play="hover" aspect={4 / 5} zoom={2.8} className="w-full">
                {selected && (
                  <span className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full bg-indigo-500 text-white flex items-center justify-center shadow z-30">
                    <Check className="w-3 h-3" />
                  </span>
                )}
              </DesignPreview>
              <div className="px-2 py-1.5 bg-zinc-950/80">
                <div className="text-[11px] font-bold text-white truncate">{d.name}</div>
                <div className="text-[9px] text-zinc-500 truncate">{d.design.base?.fontFamily} · Studio motion</div>
              </div>
            </button>
          );
        })}
        {visible.length === 0 && visibleDesigns.length === 0 && (
          <span className="col-span-2 text-xs text-zinc-500 text-center py-6">No templates match “{search}”.</span>
        )}
        {visible.map((template) => {
          const selected = activePresetId === template.id;
          return (
            <button
              key={template.id}
              onClick={() => applyPreset(template.id, template.style)}
              title={template.description}
              className={`group text-left rounded-xl overflow-hidden border transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 ${
                selected ? 'border-indigo-400 ring-2 ring-indigo-500/60' : 'border-zinc-800 hover:border-zinc-600'
              }`}
            >
              <TemplatePreview
                template={template}
                sample={cardSample(template)}
                play="hover"
                aspect={4 / 5}
                zoom={2.8}
                centered
                fit
                className="w-full"
              >
                {selected && (
                  <span className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full bg-indigo-500 text-white flex items-center justify-center shadow z-30">
                    <Check className="w-3 h-3" />
                  </span>
                )}
              </TemplatePreview>
              <div className="px-2 py-1.5 bg-zinc-950/80">
                <div className="text-[11px] font-bold text-white truncate">{template.name}</div>
                <div className="text-[9px] text-zinc-500 truncate">
                  {template.design ? template.tags.slice(0, 2).join(' · ') : `${template.style.fontFamily} · ${animationLabel(template.style.animation)}`}
                </div>
              </div>
            </button>
          );
        })}
      </div>

      <div className="mt-4 pt-4 border-t border-zinc-800">
        <span className="text-xs font-bold text-white block mb-2">Save current style as a preset</span>
        <div className="flex gap-2">
          <input
            type="text"
            placeholder="My lyric style"
            value={newPresetName}
            onChange={(e) => setNewPresetName(e.target.value)}
            className="w-full px-3 py-1.5 text-xs rounded-xl bg-zinc-900 border border-zinc-800 text-white focus:outline-none focus:ring-1 focus:ring-indigo-500"
          />
          <button
            onClick={saveCurrentStyle}
            disabled={!newPresetName.trim()}
            className="px-3 py-1.5 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-500 text-white disabled:opacity-40 transition-colors shrink-0"
          >
            Save
          </button>
        </div>
      </div>

      {customPresets.presets.length > 0 && (
        <div className="space-y-2 mt-3">
          <span className="text-[11px] font-bold text-zinc-400 uppercase tracking-wider block">My presets</span>
          <div className="grid grid-cols-2 gap-2">
            {customPresets.presets.map((preset) => (
              <button
                key={preset.id}
                onClick={() => applyPreset(preset.id, preset.style)}
                className="rounded-xl overflow-hidden border border-zinc-800 hover:border-zinc-600 text-left"
              >
                <TemplatePreview
                  style={preset.style}
                  sample="your style here"
                  play="hover"
                  aspect={4 / 5}
                  zoom={2.8}
                  centered
                  fit
                  className="w-full"
                />
                <div className="px-2 py-1.5 bg-zinc-950/80 text-[11px] font-bold text-white truncate">{preset.name}</div>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
