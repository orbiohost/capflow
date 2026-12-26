'use client';

import { useState } from 'react';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { BLANK_TYPES } from '@framity/shared/studio/aiSkills';
import { Button, Field, Input, Select, Textarea, Toggle } from '@/features/admin/components/ui';

const swap = (list, a, b) => { const next = [...list]; [next[a], next[b]] = [next[b], next[a]]; return next; };

/** What a step gives its tool, as JSON. It is passed on only while it can be read. */
function Args({ value, onChange }) {
  const [text, setText] = useState(() => JSON.stringify(value, null, 1).replace(/\n\s*/g, ' ')), [bad, setBad] = useState(false);
  return (
    <Field label="Settings (JSON)" hint={bad ? <span className="text-rose-300">This can&apos;t be read as JSON yet, so it is not taken over.</span> : undefined}>
      <Textarea rows={3} spellCheck={false} aria-invalid={bad} className="font-mono text-[12px]" value={text} onChange={(e) => {
        setText(e.target.value);
        try { const v = JSON.parse(e.target.value); if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('no object'); setBad(false); onChange(v); } catch { setBad(true); }
      }} />
    </Field>
  );
}

/** The blanks and steps of a skill: the model fills in the blanks, the steps are done by our code. */
export function RecipeEditor({ recipe, onChange, tools }) {
  const [keys, setKeys] = useState(() => (recipe?.steps || []).map((_, i) => i)); // (so a step keeps its text while others move)
  const r = recipe || { blanks: [], steps: [] }, usable = tools.filter((t) => t.step);
  const blank = (i, v) => onChange({ ...r, blanks: r.blanks.map((b, k) => (k === i ? { ...b, ...v } : b)) });
  const step = (i, v) => onChange({ ...r, steps: r.steps.map((s, k) => (k === i ? { ...s, ...v } : s)) });
  const add = () => { setKeys((k) => [...k, Math.max(-1, ...k) + 1]); onChange({ ...r, steps: [...r.steps, { tool: 'add_text', args: { text: 'Hello', start: '{start}', duration: 3 } }] }); };
  const drop = (i) => { setKeys((k) => k.filter((_, n) => n !== i)); const steps = r.steps.filter((_, k) => k !== i); onChange(steps.length || r.blanks.length ? { ...r, steps } : null); };
  const move = (i, to) => { setKeys((k) => swap(k, i, to)); onChange({ ...r, steps: swap(r.steps, i, to) }); };
  return (
    <div className="space-y-6">
      <p className="text-[13px] text-white/55">The AI only fills in the blanks, in one short call; these steps then make the piece, with one undo. That is what makes a skill cheap, and lets Lune Lite do large jobs.</p>
      <section className="space-y-3">
        <div className="flex items-center justify-between"><h3 className="text-[13.5px] font-semibold">Blanks</h3><Button size="sm" onClick={() => onChange({ ...r, blanks: [...r.blanks, { key: `blank${r.blanks.length + 1}`, about: '', type: 'text' }] })}><Plus className="w-3.5 h-3.5" /> Blank</Button></div>
        {r.blanks.map((b, i) => (
          <div key={i} className="grid grid-cols-2 sm:grid-cols-[1fr_1fr_1fr_auto] gap-2.5 items-end rounded-xl border border-white/[0.07] p-3">
            <Field label="Name"><Input value={b.key} onChange={(e) => blank(i, { key: e.target.value })} /></Field>
            <Field label="Kind"><Select value={b.type} onChange={(e) => blank(i, { type: e.target.value })}>{BLANK_TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Field>
            <Field label="When left out"><Input value={b.value ?? ''} onChange={(e) => blank(i, { value: e.target.value })} /></Field>
            <Button variant="ghost" aria-label={`Remove blank ${b.key}`} onClick={() => onChange({ ...r, blanks: r.blanks.filter((_, k) => k !== i) })}><Trash2 className="w-4 h-4" /></Button>
            <Field label="What goes in there" className="col-span-2"><Input value={b.about} onChange={(e) => blank(i, { about: e.target.value })} /></Field>
            <div className="pb-2 col-span-2 flex flex-wrap gap-4"><Toggle checked={!!b.needed} onChange={(v) => blank(i, { needed: v })} label="Needed" />{b.type === 'color' && <Toggle checked={!!b.brand} onChange={(v) => blank(i, { brand: v })} label="From the brand kit" />}</div>
          </div>
        ))}
      </section>
      <section className="space-y-3">
        <div className="flex items-center justify-between"><h3 className="text-[13.5px] font-semibold">Steps</h3><Button size="sm" onClick={add}><Plus className="w-3.5 h-3.5" /> Step</Button></div>
        {r.steps.map((s, i) => (
          <div key={keys[i] ?? `n${i}`} className="space-y-2.5 rounded-xl border border-white/[0.07] p-3">
            <div className="flex flex-wrap items-end justify-end gap-x-2 gap-y-1">
              <Field label={`Step ${i + 1}`} className="basis-full sm:basis-0 grow min-w-0"><Select value={s.tool} onChange={(e) => step(i, { tool: e.target.value })}>{!usable.some((t) => t.name === s.tool) && <option value={s.tool}>{s.tool}</option>}{usable.map((t) => <option key={t.name} value={t.name}>{t.name}</option>)}</Select></Field>
              <Button variant="ghost" aria-label="Move up" disabled={!i} onClick={() => move(i, i - 1)}><ArrowUp className="w-4 h-4" /></Button>
              <Button variant="ghost" aria-label="Move down" disabled={i === r.steps.length - 1} onClick={() => move(i, i + 1)}><ArrowDown className="w-4 h-4" /></Button>
              <Button variant="ghost" aria-label={`Remove step ${i + 1}`} onClick={() => drop(i)}><Trash2 className="w-4 h-4" /></Button>
            </div>
            <Args value={s.args} onChange={(args) => step(i, { args })} />
            <div className="grid grid-cols-3 gap-2.5">
              <Field label="Call it"><Input value={s.as || ''} onChange={(e) => step(i, { as: e.target.value })} /></Field>
              <Field label="Only with"><Input value={s.if || ''} placeholder="a blank" onChange={(e) => step(i, { if: e.target.value })} /></Field>
              <Field label="For each of"><Input value={s.each || ''} placeholder="a list" onChange={(e) => step(i, { each: e.target.value })} /></Field>
            </div>
          </div>
        ))}
        {!r.steps.length && <p className="rounded-xl border border-white/[0.07] px-4 py-6 text-center text-[13px] text-white/45">No steps: the AI does it by itself, with the instructions.</p>}
      </section>
      <details className="text-[12.5px] text-white/50">
        <summary className="cursor-pointer">How to write settings</summary>
        <ul className="mt-2 list-disc pl-4 space-y-1">
          <li>{'"{title}"'} puts in a blank. What nobody filled in is left out.</li>
          <li>{'"{start+0.5}"'}: start is where it begins, end is where the video ended before. + - * / work.</li>
          <li>{'"$title.clip_id"'} is the clip that the step called title made.</li>
          <li>For each of: {'{item}'} is the entry, {'{i}'} counts from 0, {'{item_1}'} and {'{item_2}'} are its parts around |.</li>
          <li>{'{tips_count}'} is how many entries the list tips has. {'{off}'} is the discount from the blanks price and was.</li>
        </ul>
      </details>
    </div>
  );
}
