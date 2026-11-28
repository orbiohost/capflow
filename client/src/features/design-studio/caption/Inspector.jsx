'use client';

import { useState } from 'react';
import { AlignCenter, AlignLeft, AlignRight, Plus, Trash2, X } from 'lucide-react';
import {
  CAPTION_FONTS, FONT_WEIGHT_LABELS, MOTION_PROPS, MOTION_SCOPES, MOTION_TRIGGERS, STAGGER_ORDERS, TEMPLATE_CATEGORIES,
  WORD_STATES, WORD_TARGETS, fontWeightsFor,
} from '@capflow/shared';
import { cn } from '@/lib/cn';
import { ColorField, IconButton, NumberField, Row, Section, Segmented, SelectField, SliderField, Switch, TextField } from './controls';
import { CurveEditor } from './CurveEditor';
import { previewStyle, useDesigner } from './store';

const FONT_OPTIONS = Object.keys(CAPTION_FONTS).sort().map((f) => ({ value: f, label: f }));
const weightOptions = (family) => {
  const ws = fontWeightsFor(family);
  if (!ws.length) return [{ value: String(CAPTION_FONTS[family]?.weight ?? 400), label: 'Default' }];
  return ws.map((w) => ({ value: String(w), label: FONT_WEIGHT_LABELS[w] || String(w) }));
};
const opts = (list) => list.map((x) => ({ value: x.id, label: x.label }));

function PanelHeader({ title, subtitle, children }) {
  return (
    <div className="px-3 pt-3 pb-2.5 border-b border-white/[0.06]">
      <div className="flex items-center gap-2">
        <h3 className="text-[13px] font-semibold text-white flex-1 truncate">{title}</h3>
        {children}
      </div>
      {subtitle && <p className="text-[11px] text-white/40 mt-0.5 leading-snug">{subtitle}</p>}
    </div>
  );
}

export function Inspector() {
  const selection = useDesigner((s) => s.selection);
  const design = useDesigner((s) => s.design);
  if (!design) return null;
  let body;
  if (selection.kind === 'wordStyle') body = <WordStyleInspector id={selection.id} />;
  else if (selection.kind === 'plate') body = <PlateInspector id={selection.id} />;
  else if (selection.kind === 'motion') body = <MotionInspector id={selection.id} />;
  else body = <DesignInspector />;
  return <div className="h-full overflow-y-auto ds-scroll">{body}</div>;
}

// ---- text & layout ---------------------------------------------------------------------------

function DesignInspector() {
  const design = useDesigner((s) => s.design);
  const meta = useDesigner((s) => s.meta);
  const edit = useDesigner((s) => s.edit);
  const pickedWord = useDesigner((s) => s.pickedWord);
  const b = design.base;
  const set = (key) => (v, o) => edit((d) => { d.base[key] = v; }, o);
  const style = previewStyle(design);

  return (
    <>
      <PanelHeader title="Text & layout" subtitle="The caption every word style builds on. Users can still move and resize it in the editor." />
      {pickedWord && <PickedWord />}
      <Section title="Preview text">
        <textarea
          defaultValue={design.sample}
          key={design.sample}
          onBlur={(e) => e.target.value !== design.sample && edit((d) => { d.sample = e.target.value.slice(0, 200); })}
          rows={3}
          className="w-full rounded-[6px] bg-white/[0.045] border border-transparent focus:border-brand/60 text-[12px] text-white/90 p-2 outline-none resize-none leading-snug"
        />
        <p className="text-[10.5px] text-white/30">Use a real hook line. Several captions are made from it with the grouping below.</p>
      </Section>
      <Section title="Typography">
        <Row label="Font"><SelectField value={b.fontFamily} onChange={(v) => edit((d) => { d.base.fontFamily = v; d.base.fontWeight = weightOptions(v).at(-1).value; })} options={FONT_OPTIONS} /></Row>
        <Row label="Weight"><SelectField value={String(b.fontWeight ?? '')} onChange={set('fontWeight')} options={weightOptions(b.fontFamily)} /></Row>
        <Row label="Size"><SliderField value={b.fontSize ?? 72} onChange={set('fontSize')} min={20} max={240} unit="px" /></Row>
        <Row label="Tracking"><SliderField value={b.letterSpacing ?? 0} onChange={set('letterSpacing')} min={-5} max={20} step={0.5} unit="px" /></Row>
        <Row label="Line height"><SliderField value={b.lineSpacing ?? 1.1} onChange={set('lineSpacing')} min={0.6} max={2} step={0.05} /></Row>
        <Row label="Case">
          <Segmented value={!!b.uppercase} onChange={set('uppercase')} options={[{ value: true, label: 'AA' }, { value: false, label: 'Aa' }]} />
          <Segmented value={!!b.italic} onChange={set('italic')} options={[{ value: false, label: 'Upright' }, { value: true, label: 'Italic' }]} />
        </Row>
        <Row label="Align">
          <Segmented value={b.alignment || 'center'} onChange={set('alignment')} options={[{ value: 'left', icon: AlignLeft, title: 'Left' }, { value: 'center', icon: AlignCenter, title: 'Centre' }, { value: 'right', icon: AlignRight, title: 'Right' }]} />
        </Row>
      </Section>
      <Section title="Position">
        <Row label="Centre">
          <NumberField label="X" value={b.positionX ?? 50} onChange={set('positionX')} min={0} max={100} step={0.5} unit="%" />
          <NumberField label="Y" value={b.positionY ?? 70} onChange={set('positionY')} min={0} max={100} step={0.5} unit="%" />
        </Row>
        <Row label="Rotation"><SliderField value={design.block?.rotation ?? 0} onChange={(v, o) => edit((d) => { d.block = { ...(d.block || {}), rotation: v }; }, o)} min={-45} max={45} unit="°" /></Row>
        <p className="text-[10.5px] text-white/30">Drag the caption on the canvas, pull a corner to resize, use the round handle to rotate.</p>
      </Section>
      <Section title="Grouping">
        <Row label="Words / line"><SliderField value={b.maxWordsPerLine ?? 3} onChange={set('maxWordsPerLine')} min={1} max={10} /></Row>
        <Row label="Letters / line"><SliderField value={b.maxCharsPerLine ?? 18} onChange={set('maxCharsPerLine')} min={10} max={60} /></Row>
        <Row label="Lines"><Segmented value={b.maxLines ?? 2} onChange={set('maxLines')} options={[1, 2, 3].map((n) => ({ value: n, label: String(n) }))} /></Row>
      </Section>
      <Section title="User colours" defaultOpen={false}>
        <p className="text-[10.5px] text-white/35 leading-snug">Colours linked with the chain icon follow these. Users change them in the editor to recolour your design.</p>
        <Row label="Text"><ColorField value={b.textColor || '#FFFFFF'} onChange={set('textColor')} tokens={false} style={style} /></Row>
        <Row label="Highlight"><ColorField value={b.highlightColor || '#FFE600'} onChange={set('highlightColor')} tokens={false} style={style} /></Row>
        <Row label="Outline"><ColorField value={b.outlineColor || '#000000'} onChange={set('outlineColor')} tokens={false} style={style} /></Row>
        <Row label="Shadow"><ColorField value={b.shadowColor || '#000000'} onChange={set('shadowColor')} tokens={false} style={style} /></Row>
        <Row label="Box"><ColorField value={b.boxColor || '#000000'} onChange={set('boxColor')} tokens={false} style={style} /></Row>
      </Section>
      <Section title="Gallery card" defaultOpen={false}>
        <Row label="Name"><TextField value={meta.name} onChange={(v) => edit((_, m) => { m.name = v.slice(0, 60) || 'Untitled style'; })} /></Row>
        <Row label="Description"><TextField value={meta.description} onChange={(v) => edit((_, m) => { m.description = v.slice(0, 200); })} placeholder="One line for the card" /></Row>
        <Row label="Category"><SelectField value={meta.category} onChange={(v) => edit((_, m) => { m.category = v; })} options={TEMPLATE_CATEGORIES.map((c) => ({ value: c.id, label: c.name }))} /></Row>
        <Row label="Tags"><TextField value={meta.tags.join(', ')} onChange={(v) => edit((_, m) => { m.tags = v.split(',').map((x) => x.trim()).filter(Boolean).slice(0, 8).map((x) => x.slice(0, 24)); })} placeholder="Bold, Outline, Caps" /></Row>
        <Row label="Card colours">
          <ColorField value={meta.mood[0]} onChange={(v) => edit((_, m) => { m.mood = [v, m.mood[1]]; })} tokens={false} />
          <ColorField value={meta.mood[1]} onChange={(v) => edit((_, m) => { m.mood = [m.mood[0], v]; })} tokens={false} />
        </Row>
      </Section>
    </>
  );
}

/** The word clicked on the canvas: which styles it wears, and tagging it for "tagged" styles. */
function PickedWord() {
  const word = useDesigner((s) => s.pickedWord);
  const design = useDesigner((s) => s.design);
  const sampleTags = useDesigner((s) => s.sampleTags);
  const setSampleTag = useDesigner((s) => s.setSampleTag);
  const assignWord = useDesigner((s) => s.assignWord);
  const select = useDesigner((s) => s.select);
  const pickWord = useDesigner((s) => s.pickWord);
  const tagged = design.wordStyles.filter((w) => w.match.target === 'tagged');
  const keywordStyles = design.wordStyles.filter((w) => w.match.target === 'keywords');
  return (
    <div className="m-2 p-2.5 rounded-[10px] bg-white/[0.04] border border-white/[0.07] space-y-2">
      <div className="flex items-center gap-2">
        <span className="text-[10.5px] text-white/40">Word</span>
        <span className="text-[12.5px] font-semibold text-white flex-1 truncate">{word.text}</span>
        <IconButton icon={X} title="Close" onClick={() => pickWord(null)} />
      </div>
      <div className="flex flex-wrap gap-1">
        {word.styles.length ? word.styles.map((id) => {
          const ws = design.wordStyles.find((w) => w.id === id);
          return (
            <button key={id} onClick={() => select('wordStyle', id)} className="h-5 px-1.5 rounded-[5px] bg-white/[0.07] hover:bg-white/[0.12] text-[10.5px] text-white/75 flex items-center gap-1">
              <span className="w-2 h-2 rounded-[2px]" style={{ background: ws?.color }} />{ws?.name || id}
            </button>
          );
        }) : <span className="text-[10.5px] text-white/35">No style matches this word right now.</span>}
      </div>
      {keywordStyles.length > 0 && (
        <Row label="Add as keyword">
          <SelectField value="" onChange={(v) => v && assignWord(v, word.text)} options={[{ value: '', label: 'Choose a style…' }, ...keywordStyles.map((w) => ({ value: w.id, label: w.name }))]} />
        </Row>
      )}
      {tagged.length > 0 && (
        <Row label="Preview tag" hint="In real projects users tag words in the transcript; this only tags the preview">
          <SelectField value={sampleTags[word.index] || ''} onChange={(v) => setSampleTag(word.index, v)} options={[{ value: '', label: 'Not tagged' }, ...tagged.map((w) => ({ value: w.id, label: `#${w.id}` }))]} />
        </Row>
      )}
    </div>
  );
}

// ---- word styles -----------------------------------------------------------------------------

function useItem(listKey, id) {
  const design = useDesigner((s) => s.design);
  const edit = useDesigner((s) => s.edit);
  const item = design[listKey].find((x) => x.id === id);
  const update = (fn, o) => edit((d) => { const x = d[listKey].find((y) => y.id === id); if (x) fn(x, d); }, o);
  return [item, update, design];
}

function OverrideSection({ title, on, onToggle, children, hint }) {
  return (
    <Section title={title} toggle={<Switch checked={on} onChange={onToggle} title={on ? 'Stop overriding' : 'Override'} />} defaultOpen>
      {on ? children : <p className="text-[10.5px] text-white/30">{hint || 'Inherited from the styles above.'}</p>}
    </Section>
  );
}

function WordStyleInspector({ id }) {
  const [ws, update, design] = useItem('wordStyles', id);
  const edit = useDesigner((s) => s.edit);
  const select = useDesigner((s) => s.select);
  const [idError, setIdError] = useState('');
  if (!ws) return null;
  const style = previewStyle(design);
  const look = ws.look || {};
  const m = ws.match;
  const setLook = (key, value, o) => update((x) => {
    x.look = { ...x.look };
    if (value === undefined) delete x.look[key];
    else x.look[key] = value;
  }, o);
  const patch = (key) => (k, v, o) => update((x) => { x.look[key] = { ...x.look[key], [k]: v }; }, o);
  const isBase = design.wordStyles[0]?.id === id;

  const renameId = (next) => {
    const clean = next.trim().toLowerCase().replace(/[^a-z0-9-_]/g, '-').slice(0, 40);
    if (!/^[a-z0-9][a-z0-9-_]*$/.test(clean)) return setIdError('Use letters, numbers, - or _');
    if (clean !== id && design.wordStyles.some((w) => w.id === clean)) return setIdError('Another style has this id');
    setIdError('');
    if (clean === id) return;
    edit((d) => {
      d.wordStyles.find((w) => w.id === id).id = clean;
      for (const t of d.motion) t.wordStyles = t.wordStyles.map((w) => (w === id ? clean : w));
    });
    select('wordStyle', clean);
  };

  return (
    <>
      <PanelHeader title={ws.name} subtitle={isBase ? 'The first style is the base every word starts from.' : 'Applies on top of the styles above it, for the words its rule picks.'}>
        <ColorField value={ws.color} onChange={(v) => update((x) => { x.color = v; })} tokens={false} />
      </PanelHeader>
      <Section title="Identity">
        <Row label="Name"><TextField value={ws.name} onChange={(v) => update((x) => { x.name = v.slice(0, 40) || 'Style'; })} /></Row>
        <Row label="Style id" hint="Used to tag words in the transcript (#id) and to aim motion at these words">
          <TextField value={ws.id} onChange={renameId} mono />
        </Row>
        {idError && <p className="text-[10.5px] text-rose-300 pl-[92px]">{idError}</p>}
      </Section>

      <Section title="Applies to">
        <Row label="Words"><SelectField value={m.target} onChange={(v) => update((x) => { x.match = { ...x.match, target: v }; })} options={opts(WORD_TARGETS)} /></Row>
        {WORD_TARGETS.find((t) => t.id === m.target)?.hint && <p className="text-[10.5px] text-white/35 pl-[92px] -mt-1">{WORD_TARGETS.find((t) => t.id === m.target).hint}</p>}
        {m.target === 'keywords' && <KeywordEditor words={m.words} onChange={(words) => update((x) => { x.match = { ...x.match, words }; })} />}
        {m.target === 'tagged' && (
          <p className="text-[10.5px] text-white/45 leading-snug pl-[92px]">
            Words tagged <span className="font-mono text-brand-soft">#{ws.id}</span>. Click a word on the canvas to tag it in the preview.
          </p>
        )}
        {m.target === 'long' && <Row label="At least"><SliderField value={m.minChars} onChange={(v, o) => update((x) => { x.match.minChars = v; }, o)} min={2} max={20} unit="letters" /></Row>}
        {m.target === 'nth' && (
          <Row label="Every">
            <NumberField value={m.every} onChange={(v) => update((x) => { x.match.every = v; })} min={1} max={20} unit="words" />
            <NumberField label="from" value={m.offset + 1} onChange={(v) => update((x) => { x.match.offset = v - 1; })} min={1} max={20} />
          </Row>
        )}
        <Row label="When"><SelectField value={m.state} onChange={(v) => update((x) => { x.match = { ...x.match, state: v }; })} options={opts(WORD_STATES)} /></Row>
      </Section>

      <OverrideSection title="Font" on={!!look.font} onToggle={(on) => setLook('font', on ? { sizeScale: 100 } : undefined)}>
        <Row label="Family">
          <SelectField value={look.font?.family || ''} onChange={(v) => patch('font')('family', v || undefined)} options={[{ value: '', label: `Same as base (${design.base.fontFamily})` }, ...FONT_OPTIONS]} />
        </Row>
        <Row label="Weight">
          <SelectField value={look.font?.weight ? String(look.font.weight) : ''} onChange={(v) => patch('font')('weight', v || undefined)} options={[{ value: '', label: 'Same as base' }, ...weightOptions(look.font?.family || design.base.fontFamily)]} />
        </Row>
        <Row label="Size"><SliderField value={look.font?.sizeScale ?? 100} onChange={(v, o) => patch('font')('sizeScale', v, o)} min={20} max={400} unit="%" /></Row>
        <Row label="Tracking"><SliderField value={look.font?.tracking ?? design.base.letterSpacing ?? 0} onChange={(v, o) => patch('font')('tracking', v, o)} min={-20} max={60} step={0.5} unit="px" /></Row>
        <Row label="Case">
          <Segmented value={look.font?.uppercase ?? null} onChange={(v) => patch('font')('uppercase', v ?? undefined)} options={[{ value: null, label: 'Base' }, { value: true, label: 'AA' }, { value: false, label: 'As typed' }]} />
        </Row>
        <Row label="Style">
          <Segmented value={look.font?.italic ?? null} onChange={(v) => patch('font')('italic', v ?? undefined)} options={[{ value: null, label: 'Base' }, { value: false, label: 'Upright' }, { value: true, label: 'Italic' }]} />
        </Row>
      </OverrideSection>

      <OverrideSection title="Fill" on={!!look.fill} onToggle={(on) => setLook('fill', on ? { type: 'solid', color: '$highlight', color2: '$text', angle: 90 } : undefined)}>
        <Row label="Type"><Segmented value={look.fill?.type} onChange={(v) => patch('fill')('type', v)} options={[{ value: 'solid', label: 'Solid' }, { value: 'linear', label: 'Gradient' }]} /></Row>
        <Row label={look.fill?.type === 'linear' ? 'From' : 'Colour'}><ColorField value={look.fill?.color} onChange={(v) => patch('fill')('color', v)} style={style} /></Row>
        {look.fill?.type === 'linear' && (
          <>
            <Row label="To"><ColorField value={look.fill?.color2 ?? '$text'} onChange={(v) => patch('fill')('color2', v)} style={style} /></Row>
            <Row label="Angle"><SliderField value={look.fill?.angle ?? 90} onChange={(v, o) => patch('fill')('angle', v, o)} min={-180} max={180} unit="°" /></Row>
          </>
        )}
      </OverrideSection>

      <OverrideSection title="Outlines" on={!!look.strokes} onToggle={(on) => setLook('strokes', on ? [{ color: '#000000', width: 6, opacity: 100 }] : undefined)} hint="Inherited. Switch on to set outlines here (switch on with none to remove them).">
        <LayerList
          items={look.strokes || []}
          max={4}
          make={() => ({ color: '#FFFFFF', width: 10, opacity: 100 })}
          onChange={(v, o) => setLook('strokes', v, o)}
          render={(s, set) => (
            <>
              <Row label="Colour"><ColorField value={s.color} onChange={(v) => set('color', v)} style={style} /></Row>
              <Row label="Width"><SliderField value={s.width} onChange={(v, o) => set('width', v, o)} min={0} max={40} step={0.5} unit="px" /></Row>
              <Row label="Opacity"><SliderField value={s.opacity} onChange={(v, o) => set('opacity', v, o)} min={0} max={100} unit="%" /></Row>
            </>
          )}
          addLabel="Add outline"
          note="Wider outlines sit behind narrower ones, so two outlines make a double border."
        />
      </OverrideSection>

      <OverrideSection title="Shadows & glow" on={!!look.shadows} onToggle={(on) => setLook('shadows', on ? [{ color: '#000000', opacity: 80, x: 0, y: 6, blur: 0, depth: 0 }] : undefined)} hint="Inherited. Switch on to set shadows here.">
        <LayerList
          items={look.shadows || []}
          max={4}
          make={() => ({ color: '$highlight', opacity: 70, x: 0, y: 0, blur: 24, depth: 0 })}
          onChange={(v, o) => setLook('shadows', v, o)}
          render={(s, set) => (
            <>
              <Row label="Kind">
                <Segmented
                  value={s.depth > 0 ? 'extrude' : s.blur > 0 && !s.x && !s.y ? 'glow' : 'drop'}
                  onChange={(k) => {
                    if (k === 'glow') set({ x: 0, y: 0, depth: 0, blur: Math.max(16, s.blur) });
                    if (k === 'drop') set({ depth: 0, blur: 0, y: s.y || 6 });
                    if (k === 'extrude') set({ blur: 0, depth: Math.max(8, s.depth), y: s.y || 6, opacity: 100 });
                  }}
                  options={[{ value: 'drop', label: 'Drop' }, { value: 'glow', label: 'Glow' }, { value: 'extrude', label: '3D' }]}
                />
              </Row>
              <Row label="Colour"><ColorField value={s.color} onChange={(v) => set('color', v)} style={style} /></Row>
              <Row label="Offset">
                <NumberField label="X" value={s.x} onChange={(v, o) => set('x', v, o)} min={-80} max={80} />
                <NumberField label="Y" value={s.y} onChange={(v, o) => set('y', v, o)} min={-80} max={80} />
              </Row>
              {s.depth > 0
                ? <Row label="Depth"><SliderField value={s.depth} onChange={(v, o) => set('depth', v, o)} min={1} max={40} unit="px" /></Row>
                : <Row label="Blur"><SliderField value={s.blur} onChange={(v, o) => set('blur', v, o)} min={0} max={80} unit="px" /></Row>}
              <Row label="Opacity"><SliderField value={s.opacity} onChange={(v, o) => set('opacity', v, o)} min={0} max={100} unit="%" /></Row>
            </>
          )}
          addLabel="Add shadow"
        />
      </OverrideSection>

      <OverrideSection title="Box" on={look.box !== undefined} onToggle={(on) => setLook('box', on ? { color: '$highlight', opacity: 100, padX: 14, padY: 4, radius: 10, rotation: 0, shape: 'fill' } : undefined)}>
        <Row label="Shape">
          <Segmented
            value={look.box === null ? 'none' : look.box?.shape}
            onChange={(v) => (v === 'none' ? setLook('box', null) : setLook('box', { color: '$highlight', opacity: 100, padX: 14, padY: 4, radius: 10, rotation: 0, ...(look.box || {}), shape: v }))}
            options={[{ value: 'fill', label: 'Pill' }, { value: 'marker', label: 'Marker' }, { value: 'underline', label: 'Underline' }, { value: 'none', label: 'None' }]}
          />
        </Row>
        {look.box && (
          <>
            <Row label="Colour"><ColorField value={look.box.color} onChange={(v) => patch('box')('color', v)} style={style} /></Row>
            <Row label="Opacity"><SliderField value={look.box.opacity} onChange={(v, o) => patch('box')('opacity', v, o)} min={0} max={100} unit="%" /></Row>
            <Row label="Padding">
              <NumberField label="X" value={look.box.padX} onChange={(v, o) => patch('box')('padX', v, o)} min={0} max={80} />
              <NumberField label="Y" value={look.box.padY} onChange={(v, o) => patch('box')('padY', v, o)} min={0} max={60} />
            </Row>
            <Row label="Radius"><SliderField value={look.box.radius} onChange={(v, o) => patch('box')('radius', v, o)} min={0} max={80} unit="px" /></Row>
            <Row label="Tilt"><SliderField value={look.box.rotation} onChange={(v, o) => patch('box')('rotation', v, o)} min={-30} max={30} unit="°" /></Row>
          </>
        )}
      </OverrideSection>

      <OverrideSection title="Transform" on={!!look.transform} onToggle={(on) => setLook('transform', on ? { scale: 100 } : undefined)}>
        <Row label="Offset">
          <NumberField label="X" value={look.transform?.x ?? 0} onChange={(v, o) => patch('transform')('x', v, o)} min={-400} max={400} />
          <NumberField label="Y" value={look.transform?.y ?? 0} onChange={(v, o) => patch('transform')('y', v, o)} min={-400} max={400} />
        </Row>
        <Row label="Scale"><SliderField value={look.transform?.scale ?? 100} onChange={(v, o) => patch('transform')('scale', v, o)} min={10} max={400} unit="%" /></Row>
        <Row label="Rotation"><SliderField value={look.transform?.rotation ?? 0} onChange={(v, o) => patch('transform')('rotation', v, o)} min={-180} max={180} unit="°" /></Row>
        <Row label="Skew"><SliderField value={look.transform?.skew ?? 0} onChange={(v, o) => patch('transform')('skew', v, o)} min={-60} max={60} unit="°" /></Row>
      </OverrideSection>

      <OverrideSection title="Opacity" on={look.opacity !== undefined} onToggle={(on) => setLook('opacity', on ? 100 : undefined)}>
        <Row label="Opacity"><SliderField value={look.opacity ?? 100} onChange={(v, o) => setLook('opacity', v, o)} min={0} max={100} unit="%" /></Row>
      </OverrideSection>
    </>
  );
}

function KeywordEditor({ words, onChange }) {
  const [text, setText] = useState('');
  const add = () => {
    const next = text.split(/[,\n]/).map((w) => w.trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')).filter(Boolean);
    if (next.length) onChange([...new Set([...words, ...next])].slice(0, 200));
    setText('');
  };
  return (
    <div className="pl-[92px] space-y-1.5">
      <div className="flex flex-wrap gap-1">
        {words.map((w) => (
          <span key={w} className="h-5 pl-1.5 pr-0.5 rounded-[5px] bg-white/[0.08] text-[10.5px] text-white/80 flex items-center gap-0.5">
            {w}
            <button onClick={() => onChange(words.filter((x) => x !== w))} className="w-4 h-4 flex items-center justify-center rounded text-white/40 hover:text-white" aria-label={`Remove ${w}`}><X className="w-3 h-3" /></button>
          </span>
        ))}
      </div>
      <input
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && add()}
        onBlur={add}
        placeholder="money, free, secret…"
        className="w-full h-7 rounded-[6px] bg-white/[0.045] border border-transparent focus:border-brand/60 text-[11.5px] text-white/90 px-2 outline-none"
      />
    </div>
  );
}

function LayerList({ items, max, make, onChange, render, addLabel, note }) {
  return (
    <div className="space-y-2">
      {items.map((it, i) => (
        <div key={i} className="rounded-[8px] bg-white/[0.025] border border-white/[0.06] p-2 space-y-1.5">
          <div className="flex items-center">
            <span className="text-[10.5px] text-white/40 flex-1">#{i + 1}</span>
            <IconButton icon={Trash2} title="Remove" onClick={() => onChange(items.filter((_, j) => j !== i))} />
          </div>
          {render(it, (k, v, o) => onChange(items.map((x, j) => (j === i ? (typeof k === 'object' ? { ...x, ...k } : { ...x, [k]: v }) : x)), o))}
        </div>
      ))}
      {items.length < max && (
        <button onClick={() => onChange([...items, make()])} className="w-full h-7 rounded-[6px] border border-dashed border-white/[0.12] text-[11px] text-white/50 hover:text-white hover:border-white/25 flex items-center justify-center gap-1">
          <Plus className="w-3 h-3" /> {addLabel}
        </button>
      )}
      {note && <p className="text-[10.5px] text-white/30">{note}</p>}
    </div>
  );
}

// ---- plates ----------------------------------------------------------------------------------

function PlateInspector({ id }) {
  const [p, update, design] = useItem('plates', id);
  if (!p) return null;
  const style = previewStyle(design);
  const set = (k) => (v, o) => update((x) => { x[k] = v; }, o);
  return (
    <>
      <PanelHeader title={p.name} subtitle="A shape behind the text. Moves with block and line motion." />
      <Section title="Plate">
        <Row label="Name"><TextField value={p.name} onChange={(v) => update((x) => { x.name = v.slice(0, 40) || 'Plate'; })} /></Row>
        <Row label="Behind"><Segmented value={p.scope} onChange={set('scope')} options={[{ value: 'block', label: 'Whole caption' }, { value: 'line', label: 'Each line' }]} /></Row>
        <Row label="Colour"><ColorField value={p.color} onChange={set('color')} style={style} /></Row>
        <Row label="Opacity"><SliderField value={p.opacity} onChange={set('opacity')} min={0} max={100} unit="%" /></Row>
        <Row label="Padding">
          <NumberField label="X" value={p.padX} onChange={set('padX')} min={0} max={200} />
          <NumberField label="Y" value={p.padY} onChange={set('padY')} min={0} max={200} />
        </Row>
        <Row label="Radius"><SliderField value={p.radius} onChange={set('radius')} min={0} max={200} unit="px" /></Row>
        <Row label="Offset">
          <NumberField label="X" value={p.offsetX} onChange={set('offsetX')} min={-400} max={400} />
          <NumberField label="Y" value={p.offsetY} onChange={set('offsetY')} min={-400} max={400} />
        </Row>
        <Row label="Tilt"><SliderField value={p.rotation} onChange={set('rotation')} min={-30} max={30} unit="°" /></Row>
      </Section>
      <Section title="Border">
        <Row label="Width"><SliderField value={p.strokeWidth} onChange={set('strokeWidth')} min={0} max={20} unit="px" /></Row>
        {p.strokeWidth > 0 && <Row label="Colour"><ColorField value={p.strokeColor} onChange={set('strokeColor')} style={style} /></Row>}
      </Section>
    </>
  );
}

// ---- motion ----------------------------------------------------------------------------------

function MotionInspector({ id }) {
  const [tr, update, design] = useItem('motion', id);
  const keyIndex = useDesigner((s) => s.keyIndex);
  const selectKey = useDesigner((s) => s.selectKey);
  if (!tr) return null;
  const set = (k) => (v, o) => update((x) => { x[k] = v; }, o);
  const used = [...new Set(tr.keys.flatMap((k) => Object.keys(k.v)))];
  const key = keyIndex !== null ? tr.keys[keyIndex] : null;
  const filterable = tr.scope === 'word' || tr.scope === 'char';

  return (
    <>
      <PanelHeader title={tr.name} subtitle={MOTION_TRIGGERS.find((t) => t.id === tr.trigger)?.hint} />
      <Section title="Track">
        <Row label="Name"><TextField value={tr.name} onChange={(v) => update((x) => { x.name = v.slice(0, 40) || 'Motion'; })} /></Row>
        <Row label="Starts when"><SelectField value={tr.trigger} onChange={set('trigger')} options={opts(MOTION_TRIGGERS)} /></Row>
        <Row label="Animates"><SelectField value={tr.scope} onChange={set('scope')} options={opts(MOTION_SCOPES)} /></Row>
        {filterable && (
          <Row label="Only words" hint="Limit to words wearing one of these styles">
            <div className="flex flex-wrap gap-1">
              {design.wordStyles.map((ws) => {
                const on = tr.wordStyles.includes(ws.id);
                return (
                  <button
                    key={ws.id}
                    onClick={() => update((x) => { x.wordStyles = on ? x.wordStyles.filter((w) => w !== ws.id) : [...x.wordStyles, ws.id]; })}
                    className={cn('h-5 px-1.5 rounded-[5px] text-[10.5px] flex items-center gap-1 border', on ? 'bg-white/[0.12] border-white/25 text-white' : 'border-white/[0.08] text-white/45 hover:text-white/75')}
                  >
                    <span className="w-2 h-2 rounded-[2px]" style={{ background: ws.color }} />{ws.name}
                  </button>
                );
              })}
            </div>
          </Row>
        )}
        {filterable && !tr.wordStyles.length && <p className="text-[10.5px] text-white/30 pl-[92px] -mt-1">All words.</p>}
      </Section>
      <Section title="Timing">
        <Row label="Duration"><SliderField value={tr.duration} onChange={set('duration')} min={30} max={4000} step={10} unit="ms" /></Row>
        <Row label="Delay"><SliderField value={tr.delay} onChange={set('delay')} min={-1000} max={3000} step={10} unit="ms" /></Row>
        {tr.scope !== 'block' && (
          <>
            <Row label="Stagger"><SliderField value={tr.stagger} onChange={set('stagger')} min={0} max={500} step={5} unit="ms" /></Row>
            <Row label="Order"><SelectField value={tr.order} onChange={set('order')} options={opts(STAGGER_ORDERS)} /></Row>
          </>
        )}
        {tr.trigger === 'loop' && <Row label="Pause"><SliderField value={tr.gap} onChange={set('gap')} min={0} max={4000} step={10} unit="ms" /></Row>}
      </Section>
      <Section title="Animated properties">
        <div className="flex flex-wrap gap-1">
          {Object.entries(MOTION_PROPS).map(([p, def]) => {
            const on = used.includes(p);
            return (
              <button
                key={p}
                onClick={() => update((x) => {
                  for (const k of x.keys) {
                    if (on) delete k.v[p];
                    else k.v[p] = def.identity;
                  }
                })}
                className={cn('h-6 px-2 rounded-[6px] text-[11px] border', on ? 'bg-brand/15 border-brand/40 text-brand-soft' : 'border-white/[0.08] text-white/45 hover:text-white/80')}
              >
                {def.label}
              </button>
            );
          })}
        </div>
        <p className="text-[10.5px] text-white/30">Values are absolute: 100% scale and 0 px are the resting pose.</p>
      </Section>
      <Section title={key ? `Keyframe at ${Math.round(key.t * tr.duration)} ms` : 'Keyframe'}>
        {!key ? (
          <p className="text-[10.5px] text-white/35">Select a keyframe in the timeline, or double-click a lane to add one.</p>
        ) : (
          <>
            <Row label="Time">
              <SliderField
                value={Math.round(key.t * 1000) / 10}
                onChange={(v, o) => update((x) => {
                  x.keys[keyIndex].t = v / 100;
                  const moved = x.keys[keyIndex];
                  x.keys.sort((a, b) => a.t - b.t);
                  selectKey(x.keys.indexOf(moved));
                }, o)}
                min={0}
                max={100}
                step={0.5}
                unit="%"
              />
            </Row>
            {used.map((p) => (
              <Row key={p} label={MOTION_PROPS[p].label}>
                <SliderField
                  value={key.v[p] ?? MOTION_PROPS[p].identity}
                  onChange={(v, o) => update((x) => { x.keys[keyIndex].v[p] = v; }, o)}
                  min={MOTION_PROPS[p].min}
                  max={MOTION_PROPS[p].max}
                  step={MOTION_PROPS[p].step}
                  unit={MOTION_PROPS[p].unit}
                />
              </Row>
            ))}
            {keyIndex < tr.keys.length - 1 ? (
              <div className="pt-1">
                <div className="text-[10.5px] text-white/40 mb-1.5">Curve to the next keyframe</div>
                <CurveEditor value={key.ease} onChange={(v, o) => update((x) => { x.keys[keyIndex].ease = v; }, o)} />
              </div>
            ) : (
              <p className="text-[10.5px] text-white/30">Last keyframe: the pose is held after it.</p>
            )}
            <button
              disabled={tr.keys.length <= 1}
              onClick={() => { update((x) => { x.keys.splice(keyIndex, 1); }); selectKey(null); }}
              className="w-full h-7 rounded-[6px] text-[11px] text-rose-300/80 hover:text-rose-200 hover:bg-rose-400/10 disabled:opacity-30"
            >
              Delete keyframe
            </button>
          </>
        )}
      </Section>
    </>
  );
}
