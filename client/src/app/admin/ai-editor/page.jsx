'use client';

import { useEffect, useState } from 'react';
import { RotateCcw, Save } from 'lucide-react';
import { adminApi, fmtDateTime } from '@/features/admin/api';
import { Button, Card, ErrorNote, Field, Input, NumberInput, PageHeader, Spinner, Toggle } from '@/features/admin/components/ui';

const usd = (n) => `$${(n || 0).toFixed(n >= 1 ? 2 : 3)}`;

/** The AI Editor: on or off, its models, what it costs the user and us. */
export default function AdminAiEditorPage() {
  const [data, setData] = useState(null), [form, setForm] = useState(null), [error, setError] = useState(''), [state, setState] = useState('');
  useEffect(() => { adminApi.aiEditor().then((d) => { setData(d); setForm(d.settings); }).catch((e) => setError(e.message)); }, []);
  if (!form) return error ? <ErrorNote>{error}</ErrorNote> : <Spinner />;
  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v?.target ? v.target.value : v }));
  const save = async () => {
    setError('');
    setState('saving');
    try {
      await adminApi.saveAiEditor(form);
      const d = await adminApi.aiEditor();
      setData(d);
      setForm(d.settings);
      setState('saved');
      setTimeout(() => setState(''), 2000);
    } catch (e) { setError(e.message); setState(''); }
  };
  const today = data.days.find((d) => d.id === data.today), dollars = data.days.reduce((n, d) => n + d.dollars, 0), videos = data.days.reduce((n, d) => n + d.videos, 0);
  return (
    <div className="max-w-3xl">
      <PageHeader title="AI Editor" subtitle="Users add files and a wish and get a finished edit. While it is off, only admins see it."
        actions={<>
          {state === 'saved' && <span className="text-xs text-emerald-400">Saved</span>}
          <Button onClick={() => setForm({ ...data.defaults, enabled: form.enabled })}><RotateCcw className="w-4 h-4" /> Defaults</Button>
          <Button variant="primary" onClick={save} disabled={state === 'saving'}><Save className="w-4 h-4" /> {state === 'saving' ? 'Saving…' : 'Save'}</Button>
        </>} />
      <div className="space-y-6">
        <ErrorNote>{error}</ErrorNote>
        <Card title="Switch">
          <div className="p-5 space-y-3">
            <Toggle checked={form.enabled} onChange={set('enabled')} label="On for everybody (page, dashboard, home page, Assistant in the Studio)" />
            {!data.hasKey && <p className="text-xs text-amber-400">GEMINI_API_KEY is not set in server/.env, so it stays hidden for everybody.</p>}
            {[data.models.watch, data.models.plan].map((m) => data.hasKey && !m.ok && <p key={m.model} className="text-xs text-amber-400" role="alert">Gemini does not accept &quot;{m.model}&quot; right now: {m.error}</p>)}
          </div>
        </Card>
        <Card title="Price for the user" description="In AI minutes, taken when the video is ready. The AI voice is included.">
          <div className="p-5 grid grid-cols-2 sm:grid-cols-4 gap-4">
            <Field label="A video"><NumberInput value={form.videoMinutes} onChange={set('videoMinutes')} /></Field>
            <Field label="Another version"><NumberInput value={form.versionMinutes} onChange={set('versionMinutes')} /></Field>
            <Field label="A change in the Studio"><NumberInput value={form.changeMinutes} onChange={set('changeMinutes')} /></Field>
            <Field label="Free videos per account"><NumberInput value={form.freeVideos} onChange={set('freeVideos')} /></Field>
          </div>
        </Card>
        <Card title="Models and limit">
          <div className="p-5 grid sm:grid-cols-3 gap-4">
            <Field label="Looks at the files"><Input value={form.watchModel} onChange={set('watchModel')} /></Field>
            <Field label="Plans, checks, changes"><Input value={form.planModel} onChange={set('planModel')} /></Field>
            <Field label="Most per day, in dollars"><NumberInput value={form.dailyDollars} onChange={set('dailyDollars')} /></Field>
          </div>
        </Card>
        <Card title="What Gemini cost" description="Days are counted in UTC.">
          <div className="p-5 grid grid-cols-3 gap-4 text-sm">
            <div><div className="text-white/45 text-xs">Today</div><div className="mt-1 text-lg font-semibold tabular-nums">{usd(today?.dollars)}</div></div>
            <div><div className="text-white/45 text-xs">30 days</div><div className="mt-1 text-lg font-semibold tabular-nums">{usd(dollars)}</div></div>
            <div><div className="text-white/45 text-xs">Per finished video</div><div className="mt-1 text-lg font-semibold tabular-nums">{videos ? usd(dollars / videos) : 'No videos yet'}</div></div>
          </div>
        </Card>
        <Card title="Latest videos">
          <ul className="divide-y divide-white/[0.06]">
            {data.recent.map((r) => (
              <li key={r.id} className="px-5 py-3 flex items-center gap-4 text-[13px]">
                <div className="flex-1 min-w-0"><div className="truncate">{r.title || 'AI video'}</div>{r.error && <div className="truncate text-xs text-rose-400/90">{r.error}</div>}</div>
                <span className="text-white/50">{r.status === 'working' ? `working: ${r.step}` : r.status}</span>
                <span className="tabular-nums text-white/50">{usd(r.cost)}</span>
                <span className="tabular-nums text-white/50 w-14 text-right">{r.free ? 'free' : r.charged ? `${r.minutes} min` : ''}</span>
                <span className="text-white/40 hidden sm:block">{fmtDateTime(r.createdAt)}</span>
              </li>
            ))}
            {!data.recent.length && <li className="px-5 py-6 text-center text-[13px] text-white/45">None yet</li>}
          </ul>
        </Card>
      </div>
    </div>
  );
}
