'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ExternalLink, Trash2 } from 'lucide-react';
import { GUIDE_LIMIT, SKILL_CATEGORIES, SKILL_LIMITS, SKILL_PLACES, skillTokens } from '@framity/shared/studio/aiSkills';
import { confirmDialog, toast } from '@/components/ui/dialogs';
import { adminApi, fmtDateTime } from '@/features/admin/api';
import { Badge, Button, Popup, ErrorNote, Field, Input, Segmented, Select, Spinner, Textarea, Toggle } from '@/features/admin/components/ui';
import { RecipeEditor } from './RecipeEditor';
import { SourcePanel } from './SourcePanel';
import { TryPanel } from './TryPanel';

const BLANK = { type: 'skill', name: '', about: '', category: 'social', words: [], text: '', lite: '', plan: '', on: ['high', 'apps'], liteTools: [], recipe: null };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function Counted({ label, hint, value, limit, onChange, rows = 8 }) {
  const n = skillTokens(value);
  return (
    <Field label={<span className="flex justify-between gap-3"><span>{label}</span><span className={`tabular-nums font-normal ${n > limit ? 'text-rose-300' : 'text-white/40'}`}>{n} of {limit} tokens</span></span>} hint={hint}>
      <Textarea rows={rows} value={value} onChange={(e) => onChange(e.target.value)} className="leading-relaxed" />
    </Field>
  );
}

/** One skill: read, change, try and publish it. id: null for a new one. */
export function SkillPopup({ id: firstId, tools, onClose, onChanged }) {
  const [id, setId] = useState(firstId), [skill, setSkill] = useState(null), [form, setForm] = useState(firstId ? null : BLANK), [words, setWords] = useState('');
  const [tab, setTab] = useState('text'), [busy, setBusy] = useState(''), [error, setError] = useState(''), [check, setCheck] = useState(null);
  const saved = useRef(firstId ? null : BLANK);
  const take = useCallback((s) => {
    const f = { ...BLANK, ...(s.draft || s.content) };
    setSkill(s); setForm(f); setWords(f.words.join('\n')); setCheck({ ...s.check, callsText: s.callsText });
    saved.current = f;
  }, []);
  useEffect(() => { if (firstId) adminApi.aiSkill(firstId).then(take).catch((e) => setError(e.message)); }, [firstId, take]);
  const dirty = !!form && !same(form, saved.current);
  // what is wrong with it, a moment after the last change
  useEffect(() => {
    if (!form || !dirty) return undefined;
    const t = setTimeout(() => adminApi.aiSkillCall('check', 'POST', { skill: form }).then(setCheck).catch(() => {}), 500);
    return () => clearTimeout(t);
  }, [form, dirty]);
  const close = useCallback(async () => { if (dirty && !(await confirmDialog('What you changed is not saved.', { title: 'Close without saving?', confirmLabel: 'Close', danger: true }))) return; onClose(); }, [dirty, onClose]);

  if (!form) return <Popup title="AI skill" onClose={onClose} wide tall>{error ? <ErrorNote>{error}</ErrorNote> : <Spinner />}</Popup>;
  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v?.target ? v.target.value : v }));
  const run = async (name, fn, done) => {
    setBusy(name); setError('');
    try { const r = await fn(); if (r?.skill) take(r.skill); if (done) toast.success(done); onChanged(); return r; } catch (e) { setError(e.message); return null; } finally { setBusy(''); }
  };
  const save = async () => {
    const r = await run('save', () => (id ? adminApi.aiSkillCall(id, 'PUT', { skill: form }) : adminApi.aiSkillCall('', 'POST', { skill: form })), 'Draft saved');
    if (r?.skill) setId(r.skill.id);
    return r;
  };
  const publish = async () => {
    if (dirty && !(await save())) return;
    await run('publish', () => adminApi.aiSkillCall(`${id}/publish`, 'POST'), 'Published: users get it within a minute');
  };
  const act = (path, method, body, done) => run(path, () => adminApi.aiSkillCall(`${id}/${path}`.replace(/\/$/, ''), method, body), done);
  const ask = async (words2, title, opts, fn) => { if (await confirmDialog(words2, { title, ...opts })) await fn(); };
  const isSkill = form.type === 'skill', problems = check?.problems || [];
  const tabs = [['text', 'Instructions'], ...(isSkill ? [['steps', 'Ready-made steps']] : []), ...(id && isSkill ? [['try', 'Try it']] : []), ...(id ? [['history', 'Versions']] : []), ...(skill?.kind === 'library' ? [['source', 'Source']] : [])];
  const places = SKILL_PLACES.filter(([p]) => isSkill || (form.type === 'style' ? ['high', 'apps'].includes(p) : p === 'apps'));
  return (
    <Popup wide tall onClose={close} title={form.name || 'New skill'}
      footer={<>
        {skill?.hasDraft && skill.published && !dirty && <Button variant="ghost" disabled={!!busy} onClick={() => ask('The draft is thrown away. Users keep what is published.', 'Throw the draft away?', { confirmLabel: 'Throw away', danger: true }, () => act('draft', 'DELETE'))}>Throw draft away</Button>}
        <Button onClick={save} disabled={!!busy || !dirty}>{busy === 'save' ? 'Saving…' : 'Save draft'}</Button>
        <Button variant="primary" onClick={publish} disabled={!!busy || !id || problems.length > 0 || !!skill?.blocked || (!dirty && !skill?.hasDraft)}>{busy === 'publish' ? 'Publishing…' : 'Publish'}</Button>
      </>}>
      <ErrorNote>{error}</ErrorNote>
      <div className="flex flex-wrap items-center gap-2">
        {skill?.published ? <Badge tone={skill.enabled ? 'emerald' : 'slate'}>{skill.enabled ? 'Users have it' : 'Switched off'}</Badge> : <Badge tone="amber">Not published yet</Badge>}
        {skill?.hasDraft && skill.published && <Badge tone="amber">Draft not published</Badge>}
        {skill?.own && skill.changed && <Badge>Changed from the original</Badge>}
        {skill?.published && <span className="ml-auto"><Toggle checked={skill.enabled} onChange={(v) => act('', 'PATCH', { enabled: v })} label={skill.enabled ? 'On' : 'Off'} /></span>}
      </div>
      {skill?.worry && <p role="alert" className="rounded-xl border border-amber-400/30 px-3.5 py-2.5 text-[13px] text-amber-300">{skill.worry}</p>}
      {skill?.blocked && <p role="alert" className="rounded-xl border border-amber-400/30 px-3.5 py-2.5 text-[13px] text-amber-300">{skill.blocked}</p>}
      {problems.length > 0 && (skill?.hasDraft || dirty) && (
        <div role="status" className="rounded-xl border border-rose-400/25 px-3.5 py-2.5 text-[13px] text-rose-300">
          <div className="font-medium">Put right before publishing</div>
          <ul className="mt-1 list-disc pl-4 space-y-0.5">{problems.map((p) => <li key={p}>{p}</li>)}</ul>
        </div>
      )}
      {tabs.length > 1 && <div className="overflow-x-auto"><Segmented value={tab} onChange={setTab} options={tabs} /></div>}

      {tab === 'text' && <>
        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="Name"><Input value={form.name} onChange={set('name')} maxLength={80} /></Field>
          {isSkill && <Field label="Group"><Select value={form.category} onChange={set('category')}>{SKILL_CATEGORIES.slice(0, 4).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Field>}
          <Field label="What it is for" className="sm:col-span-2"><Input value={form.about} onChange={set('about')} maxLength={200} /></Field>
        </div>
        <fieldset>
          <legend className="text-[12.5px] font-medium text-white/70 mb-2">Where it works</legend>
          <div className="grid sm:grid-cols-2 gap-3">{places.map(([p, name, , about]) => <Toggle key={p} checked={form.on.includes(p)} label={name} hint={about} onChange={(v) => setForm((f) => ({ ...f, on: v ? [...f.on, p] : f.on.filter((x) => x !== p) }))} />)}</div>
        </fieldset>
        {form.type !== 'guide' && <Field label="Words that bring it in" hint='One on each line, in any language. A line that starts with "-" keeps it away. No AI is asked, so this costs nothing.'>
          <Textarea rows={5} value={words} onChange={(e) => { setWords(e.target.value); set('words')(e.target.value.split('\n').map((w) => w.trim().toLowerCase()).filter(Boolean)); }} />
        </Field>}
        <Counted label={isSkill ? 'Instructions for Lune High and connected apps' : 'Text'} rows={isSkill ? 9 : 16} value={form.text} limit={form.type === 'guide' ? GUIDE_LIMIT : SKILL_LIMITS.text} onChange={set('text')}
          hint={form.type === 'job' ? 'One step on each line: tool: why' : isSkill ? 'Short lines with what makes the result good. Name our tools exactly. It goes along with every request that uses this skill, so each word costs the user a little.' : undefined} />
        {check?.callsText && isSkill && <details className="text-[12.5px] text-white/50"><summary className="cursor-pointer">Added by itself: how to call the tools it names ({skillTokens(check.callsText)} tokens)</summary><pre className="mt-2 whitespace-pre-wrap break-words font-mono text-[11.5px] leading-relaxed">{check.callsText}</pre></details>}
        {form.on.includes('lite') && <>
          <Counted label="Instructions for Lune Lite" rows={4} value={form.lite} limit={SKILL_LIMITS.lite} onChange={set('lite')} hint="Lune Lite knows only a few simple tools. Tell it which one to use, in one to three sentences." />
          <fieldset>
            <legend className="text-[12.5px] font-medium text-white/70 mb-2">Tools Lune Lite needs for it</legend>
            <div className="flex flex-wrap gap-1.5">{(tools?.lite || []).map((t) => { const on = form.liteTools.includes(t.name); return <button key={t.name} type="button" title={t.about} aria-pressed={on} onClick={() => set('liteTools')(on ? form.liteTools.filter((x) => x !== t.name) : [...form.liteTools, t.name])} className={`h-7 max-lg:h-9 px-2.5 rounded-lg text-[12px] transition-colors ${on ? 'bg-white/[0.16] text-white' : 'bg-white/[0.04] text-white/50 hover:text-white'}`}>{t.name}</button>; })}</div>
            <p className="mt-1.5 text-[12px] text-white/40">It always has change_text, add_text, place, set_time and delete. Fewer tools make a request cheaper.</p>
          </fieldset>
        </>}
        {form.on.includes('editor') && <Counted label="Instructions for the AI Editor" rows={4} value={form.plan} limit={SKILL_LIMITS.plan} onChange={set('plan')} hint="Which scenes, in which order. No tools: the plan is made before anything is edited." />}
        {check?.notes?.length > 0 && <p className="text-[12px] text-white/40">Worth a look: {check.notes.join(' ')}</p>}
      </>}
      {tab === 'steps' && <RecipeEditor recipe={form.recipe} onChange={set('recipe')} tools={tools?.tools || []} />}
      {tab === 'try' && <TryPanel skill={skill} dirty={dirty} />}
      {tab === 'source' && skill && <SourcePanel skill={skill} busy={busy} dirty={dirty} act={act} onAdapted={() => setTab('text')} />}
      {tab === 'history' && skill && <div className="space-y-4">
        <ul className="divide-y divide-white/[0.06] rounded-xl border border-white/[0.07]">
          {skill.versions.map((v, i) => <li key={v.version} className="flex items-center gap-3 px-4 py-2.5 text-[13px]"><span className="flex-1">Version {v.version}{i === 0 && skill.version === v.version && (!skill.own || skill.changed) ? ', in use' : ''}<span className="block text-[12px] text-white/40">{fmtDateTime(v.at)}, {v.by}</span></span><Button size="sm" disabled={!!busy || dirty} onClick={() => act('restore', 'POST', { version: v.version }, 'It is in the draft now. Publish it to use it.')}>Put into the draft</Button></li>)}
          {!skill.versions.length && <li className="px-4 py-6 text-center text-[13px] text-white/45">{skill.own ? 'Nobody has changed it: this is how it came with the app.' : 'Not published yet'}</li>}
        </ul>
        {skill.own && (skill.changed || skill.hasDraft) && <Button disabled={!!busy} onClick={() => ask('Users get our original text again. Your versions stay in this list.', 'Back to the original?', { confirmLabel: 'Restore original' }, () => act('restore', 'POST', { original: true }, 'Back to the original'))}>Restore original</Button>}
        {!skill.own && <Button variant="danger" disabled={!!busy} onClick={() => ask('The skill, its draft and all its versions are deleted. This can\'t be undone.', `Delete "${skill.name}"?`, { confirmLabel: 'Delete', danger: true }, async () => { try { await adminApi.aiSkillCall(id, 'DELETE'); onChanged(); onClose(); } catch (e) { setError(e.message); } })}><Trash2 className="w-4 h-4" /> Delete skill</Button>}
      </div>}
      {skill?.source?.url && tab === 'text' && <a href={skill.source.url} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1.5 text-[12.5px] text-white/50 hover:text-white">From {skill.source.repo} by {skill.source.author} <ExternalLink className="w-3.5 h-3.5" /></a>}
    </Popup>
  );
}
