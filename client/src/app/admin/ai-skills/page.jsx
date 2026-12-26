'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Plus, Search } from 'lucide-react';
import { SKILL_CATEGORIES, SKILL_PLACES } from '@framity/shared/studio/aiSkills';
import { confirmDialog, toast } from '@/components/ui/dialogs';
import { adminApi } from '@/features/admin/api';
import { Badge, Button, Card, Empty, ErrorNote, Field, Input, PageHeader, Segmented, Spinner, Toggle } from '@/features/admin/components/ui';
import { LibrariesPanel } from '@/features/admin/aiSkills/LibrariesPanel';
import { SkillPopup } from '@/features/admin/aiSkills/SkillPopup';

const SHORT = { high: 'High', lite: 'Lite', editor: 'AI Editor', apps: 'Apps' };
const place = (id) => SKILL_PLACES.find(([p]) => p === id)[1];

function Row({ s, first, last, sorting, onOpen, onMove }) {
  return (
    <li className="flex items-center gap-2 pr-3">
      <button type="button" onClick={onOpen} className="flex-1 min-w-0 grid grid-cols-[minmax(0,1fr)_auto] lg:grid-cols-[minmax(0,1fr)_170px_85px_150px] items-center gap-x-4 gap-y-1 px-5 py-3 text-left text-[13px] hover:bg-white/[0.03] outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand/60">
        <span className={`min-w-0 ${s.live ? '' : 'opacity-60'}`}>
          <span className="flex flex-wrap items-center gap-1.5"><span className="font-medium text-white">{s.name}</span>
            {!s.published ? <Badge tone="amber">Not published</Badge> : !s.enabled ? <Badge>Off</Badge> : null}
            {s.published && s.hasDraft && <Badge tone="amber">Draft</Badge>}
            {s.newer && <Badge tone="cyan">Newer version</Badge>}
            {s.worry && <Badge tone="rose">Look at it</Badge>}
          </span>
          <span className="line-clamp-2 sm:line-clamp-1 text-white/45">{s.worry || s.about}</span>
        </span>
        <span className="hidden lg:block text-[12px] text-white/45">{s.on.map((p) => SHORT[p]).join(', ')}</span>
        <span className="hidden lg:block text-right text-[12px] tabular-nums text-white/45" title="Size of the instructions">{s.tokens.text || s.tokens.lite || s.tokens.plan} tokens</span>
        <span className="text-right text-[12px] tabular-nums text-white/45">{s.used || s.videos ? <>{s.used + s.videos} use{s.used + s.videos === 1 ? '' : 's'}{s.success !== null && <span className="block">{Math.round(s.success * 100)}% worked{s.credits ? `, ${s.credits.toFixed(1)} cr` : ''}</span>}</> : 'Not used yet'}</span>
      </button>
      {sorting && <span className="flex"><Button size="sm" variant="ghost" aria-label={`Move ${s.name} up`} disabled={first} onClick={() => onMove(-1)}><ArrowUp className="w-3.5 h-3.5" /></Button><Button size="sm" variant="ghost" aria-label={`Move ${s.name} down`} disabled={last} onClick={() => onMove(1)}><ArrowDown className="w-3.5 h-3.5" /></Button></span>}
    </li>
  );
}

/** Which skills a request would bring in. */
function WordTest({ onOpen }) {
  const [text, setText] = useState(''), [res, setRes] = useState(null), [error, setError] = useState('');
  const run = async (e) => { e.preventDefault(); setError(''); try { setRes(await adminApi.aiSkillCall('match', 'POST', { text })); } catch (err) { setError(err.message); } };
  return (
    <Card title="Which skill comes in?" description="Write what a user would write. No AI is asked, so this is free.">
      <form onSubmit={run} className="p-5 flex gap-2 items-end"><Field label="Request" className="flex-1"><Input value={text} onChange={(e) => setText(e.target.value)} placeholder="Diwali offer ki reel banao" maxLength={1000} /></Field><Button type="submit" variant="primary" disabled={!text.trim()}>Test</Button></form>
      {error && <div className="px-5 pb-5"><ErrorNote>{error}</ErrorNote></div>}
      {res && <ul className="border-t border-white/[0.06] divide-y divide-white/[0.06]" aria-live="polite">
        {!res.on && <li className="px-5 py-3 text-[13px] text-amber-300">All skills are switched off at the moment.</li>}
        {Object.entries(res.places).map(([p, found]) => <li key={p} className="flex flex-wrap gap-x-4 gap-y-1 px-5 py-3 text-[13px]"><span className="w-32 text-white/45">{place(p)}</span><span className="flex-1 min-w-[200px]">{found.length ? found.map((f) => <button key={f.id} type="button" className="block py-1.5 lg:py-0 text-left hover:underline" onClick={() => onOpen(f.id)}>{f.name} <span className="text-white/40">because of: {f.words.join(', ')}</span></button>) : <span className="text-white/45">None: it works as it did without skills</span>}</span></li>)}
      </ul>}
    </Card>
  );
}

/** Instructions and ready-made steps for the AI, for all users. */
export default function AdminAiSkillsPage() {
  const [data, setData] = useState(null), [tools, setTools] = useState(null), [error, setError] = useState(''), [tab, setTab] = useState('skills'), [open, setOpen] = useState(undefined), [q, setQ] = useState(''), [group, setGroup] = useState('all'), [sorting, setSorting] = useState(false);
  const load = useCallback(() => adminApi.aiSkills().then(setData).catch((e) => setError(e.message)), []);
  useEffect(() => { load(); adminApi.aiSkillCall('tools').then(setTools).catch(() => {}); }, [load]);
  const groups = useMemo(() => {
    const words = q.trim().toLowerCase();
    return SKILL_CATEGORIES.filter(([c]) => group === 'all' || group === c).map(([c, name]) => [c, name, (data?.skills || []).filter((s) => s.category === c && (!words || `${s.name} ${s.about} ${s.words.join(' ')}`.toLowerCase().includes(words)))]).filter(([, , list]) => list.length);
  }, [data, q, group]);
  if (!data) return error ? <ErrorNote>{error}</ErrorNote> : <Spinner />;
  const setSwitch = async (on) => {
    if (!on && !(await confirmDialog('The AI then works as it did before there were skills. Your texts stay.', { title: 'Switch all skills off?', confirmLabel: 'Switch off' }))) return;
    try { await adminApi.aiSkillCall('switch', 'PUT', { on }); await load(); } catch (e) { toast.error(e.message); }
  };
  const move = async (list, i, by) => {
    const ids = data.skills.map((s) => s.id), a = ids.indexOf(list[i].id), b = ids.indexOf(list[i + by].id);
    [ids[a], ids[b]] = [ids[b], ids[a]];
    setData((d) => ({ ...d, skills: ids.map((id) => d.skills.find((s) => s.id === id)) }));
    try { await adminApi.aiSkillCall('order', 'PUT', { ids }); } catch (e) { toast.error(e.message); load(); }
  };
  return (
    <div className="max-w-5xl">
      <PageHeader title="AI skills" subtitle="Short instructions and ready-made steps for the Assistant, the AI Editor and connected apps. One is added only when a request needs it. Users never see this page."
        actions={<><Toggle checked={data.on} onChange={setSwitch} label={data.on ? 'Skills are on' : 'Skills are off'} /><Button variant="primary" onClick={() => setOpen(null)}><Plus className="w-4 h-4" /> New skill</Button></>} />
      <div className="space-y-6">
        <div className="overflow-x-auto"><Segmented value={tab} onChange={setTab} options={[['skills', 'Skills'], ['libraries', 'Libraries'], ['words', 'Test a request']]} /></div>
        {tab === 'skills' && <>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[200px]"><Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-white/35" /><Input className="pl-9" aria-label="Search skills" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} /></div>
            <select aria-label="Group" value={group} onChange={(e) => setGroup(e.target.value)} className="max-sm:flex-1 h-9 px-3 rounded-[10px] bg-white/[0.04] border border-white/[0.08] text-[13px]"><option value="all">All groups</option>{SKILL_CATEGORIES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
            <Button onClick={() => setSorting((v) => !v)} disabled={!!q} aria-pressed={sorting}>{sorting ? 'Done' : 'Change order'}</Button>
          </div>
          <p className="text-[12.5px] text-white/45">Numbers are from the last 30 days.{data.usual > 0 && ` A paid request without a skill costs ${data.usual.toFixed(1)} credits on average.`}{sorting && ' When two skills fit equally well, the upper one is used.'}</p>
          {groups.map(([c, name, list]) => <Card key={c} title={name}><ul className="divide-y divide-white/[0.05]">{list.map((s, i) => <Row key={s.id} s={s} sorting={sorting && !q} first={!i} last={i === list.length - 1} onOpen={() => setOpen(s.id)} onMove={(by) => move(list, i, by)} />)}</ul></Card>)}
          {!groups.length && <Card><Empty>No skill fits this search.</Empty></Card>}
        </>}
        {tab === 'libraries' && <LibrariesPanel onInstalled={(id) => { load(); setOpen(id); }} />}
        {tab === 'words' && <WordTest onOpen={setOpen} />}
      </div>
      {open !== undefined && <SkillPopup key={open || 'new'} id={open} tools={tools} onClose={() => setOpen(undefined)} onChanged={load} />}
    </div>
  );
}
