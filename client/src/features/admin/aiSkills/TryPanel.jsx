'use client';

import { useEffect, useRef, useState } from 'react';
import { adminApi, fmtDateTime } from '@/features/admin/api';
import { Button, ErrorNote, Field, Segmented, Select, Textarea } from '@/features/admin/components/ui';

const credits = (n) => `${n} credit${n === 1 ? '' : 's'}`;

function Side({ title, side }) {
  return (
    <div className="min-w-0 rounded-xl border border-white/[0.07] p-3.5 text-[13px] space-y-2.5">
      <div className="flex justify-between gap-2"><h4 className="font-semibold">{title}</h4>{side?.credits !== undefined && <span className="tabular-nums text-white/70">{credits(side.credits)}</span>}</div>
      {!side || side.status === 'working' ? <p className="text-white/45">Working…</p> : <p className={side.status === 'done' ? 'text-white/60' : 'text-rose-300'}>{side.status === 'done' ? `${side.changed} change${side.changed === 1 ? '' : 's'}` : side.error || 'It did not work'}</p>}
      {side?.picture && <img src={side.picture} alt={`What came out, ${title.toLowerCase()}`} className="w-full rounded-lg" />}
      {side?.noPicture && <p className="text-[12px] text-white/40">No picture: {side.noPicture}</p>}
      {side?.steps?.length > 0 && <ul className="list-disc pl-4 text-[12px] text-white/50 space-y-0.5">{side.steps.slice(0, 12).map((s, i) => <li key={i} className="break-words">{s}</li>)}</ul>}
      {side?.reply && <p className="text-[12.5px] text-white/60 break-words">{side.reply}</p>}
      {side?.read > 0 && <p className="text-[12px] text-white/40 tabular-nums">{side.read.toLocaleString()} tokens read, {side.written.toLocaleString()} written, {side.rounds} steps</p>}
    </div>
  );
}

/** The same request with and without the skill, on copies of one of the admin's own projects. */
export function TryPanel({ skill, dirty }) {
  const [projects, setProjects] = useState(null), [projectId, setProjectId] = useState(''), [text, setText] = useState(''), [mode, setMode] = useState(skill.recipe && (skill.draft || skill.content)?.lite ? 'lite' : 'high');
  const [test, setTest] = useState(null), [error, setError] = useState(''), alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    adminApi.aiSkillCall('projects').then((d) => { if (!alive.current) return; setProjects(d.projects); setProjectId(d.projects[0]?.id || ''); }).catch((e) => setError(e.message));
    return () => { alive.current = false; };
  }, []);
  const working = test?.status === 'working', testId = working ? test.id : null;
  useEffect(() => {
    if (!testId) return undefined;
    const t = setInterval(() => adminApi.aiSkillCall(`try/${testId}`).then((d) => setTest(d.test)).catch((e) => { setError(e.message); setTest(null); }), 1500);
    return () => clearInterval(t);
  }, [testId]);
  const start = async () => {
    setError(''); setTest(null);
    try { setTest((await adminApi.aiSkillCall('try', 'POST', { skill: skill.id, projectId, text, mode })).test); } catch (e) { setError(e.message); }
  };
  const c = skill.draft || skill.content;
  return (
    <div className="space-y-4">
      <p className="text-[13px] text-white/55">Runs your request twice on copies of the project, with this skill and without any. The project itself is not touched, the copies are deleted afterwards. It uses the real models, so it costs us a little; nobody&apos;s credits are taken.</p>
      <Field label="Project">{projects?.length === 0 ? <p className="text-[13px] text-white/45">You have no Studio project yet. Make one first.</p> : <Select value={projectId} onChange={(e) => setProjectId(e.target.value)}>{(projects || []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select>}</Field>
      <Field label="Request, as a user would write it"><Textarea rows={3} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} placeholder={c?.words?.[0] ? `For example with "${c.words[0]}"` : ''} /></Field>
      <div className="flex flex-wrap items-center gap-3">
        <Segmented value={mode} onChange={setMode} options={[...(c?.lite ? [['lite', 'Lune Lite']] : []), ['high', 'Lune High']]} />
        {working ? <Button onClick={() => adminApi.aiSkillCall(`try/${test.id}`, 'DELETE').catch((e) => setError(e.message))}>Stop</Button> : <Button variant="primary" onClick={start} disabled={!text.trim() || !projectId || dirty}>Try both</Button>}
        {dirty && <span className="text-[12.5px] text-white/45">Save the draft first.</span>}
      </div>
      <ErrorNote>{error || test?.error}</ErrorNote>
      {test && <div className="grid sm:grid-cols-2 gap-3" aria-live="polite"><Side title="With the skill" side={test.with} /><Side title="Without" side={test.without} /></div>}
      {skill.trials.length > 0 && <div>
        <h3 className="text-[13.5px] font-semibold mb-2">Earlier tests</h3>
        <ul className="divide-y divide-white/[0.06] rounded-xl border border-white/[0.07] text-[12.5px]">{skill.trials.map((t) => <li key={t.at} className="px-3.5 py-2.5"><div className="truncate">{t.text}</div><div className="text-white/45 tabular-nums">{fmtDateTime(t.at)}, {t.mode === 'lite' ? 'Lite' : 'High'}: {credits(t.with.credits)} with it{t.with.ok ? '' : ' (failed)'}, {credits(t.without.credits)} without{t.without.ok ? '' : ' (failed)'}</div></li>)}</ul>
      </div>}
    </div>
  );
}
