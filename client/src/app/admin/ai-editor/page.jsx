'use client';

import { useEffect, useState } from 'react';
import { RotateCcw, Save } from 'lucide-react';
import { adminApi, fmtDateTime } from '@/features/admin/api';
import { Button, Card, ErrorNote, Field, Input, NumberInput, PageHeader, Spinner, Textarea, Toggle } from '@/features/admin/components/ui';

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
      <PageHeader title="AI Editor" subtitle="Users add files and a wish and get a finished edit. While it is off, only admins and the accounts below see it."
        actions={<>
          {state === 'saved' && <span className="text-xs text-emerald-400">Saved</span>}
          <Button onClick={() => setForm({ ...data.defaults, enabled: form.enabled })}><RotateCcw className="w-4 h-4" /> Defaults</Button>
          <Button variant="primary" onClick={save} disabled={state === 'saving'}><Save className="w-4 h-4" /> {state === 'saving' ? 'Saving…' : 'Save'}</Button>
        </>} />
      <div className="space-y-6">
        <ErrorNote>{error}</ErrorNote>
        <Card title="Switch">
          <div className="p-5 space-y-3">
            <Toggle checked={form.enabled} onChange={set('enabled')} label="On for everybody (page, dashboard, home page, Assistant panel in the Studio)" />
            {!form.enabled && <Field label="Try it with these accounts first" hint="One email per line. They get the AI Editor and the Assistant while it is off for everybody else."><Textarea rows={3} value={Array.isArray(form.emails) ? form.emails.join('\n') : form.emails} placeholder="name@example.com" onChange={(e) => set('emails')(e.target.value)} /></Field>}
            <p className="text-xs text-white/45">Before customers use it, the Google project of the key needs billing switched on. On Google&apos;s free tier there are only a few requests a minute, and Google may use what is sent to improve its products.</p>
            {!data.hasKey && <p className="text-xs text-amber-400">GEMINI_API_KEY is not set in server/.env, so it stays hidden for everybody.</p>}
            {[data.models.lite, data.models.google].map((m, i) => (data.hasKey || !i) && !m.ok && <p key={i} className="text-xs text-amber-400" role="alert">{m.model === 'lune' ? 'Cueito' : 'Google'} does not accept &quot;{m.model}&quot; right now: {m.error}</p>)}
          </div>
        </Card>
        <Card title="Price for the user" description="In credits, taken when the video is ready. The AI voice is included.">
          <div className="p-5 grid grid-cols-2 sm:grid-cols-4 gap-4">
            <Field label="A video, Lune High"><NumberInput value={form.videoCredits} onChange={set('videoCredits')} /></Field>
            <Field label="Another version, High"><NumberInput value={form.versionCredits} onChange={set('versionCredits')} /></Field>
            <Field label="Another plan, High"><NumberInput value={form.replanCredits} onChange={set('replanCredits')} /></Field>
            <Field label="A scene again, High"><NumberInput value={form.sceneCredits} onChange={set('sceneCredits')} /></Field>
            <Field label="A video, Lune Lite"><NumberInput value={form.liteVideoCredits} onChange={set('liteVideoCredits')} /></Field>
            <Field label="Another version, Lite"><NumberInput value={form.liteVersionCredits} onChange={set('liteVersionCredits')} /></Field>
            <Field label="Another plan, Lite"><NumberInput value={form.liteReplanCredits} onChange={set('liteReplanCredits')} /></Field>
            <Field label="A scene again, Lite"><NumberInput value={form.liteSceneCredits} onChange={set('liteSceneCredits')} /></Field>
            <Field label="Free videos per account"><NumberInput value={form.freeVideos} onChange={set('freeVideos')} /></Field>
            <Field label="Free plans per video"><NumberInput value={form.freeReplans} onChange={set('freeReplans')} /></Field>
            <Field label="Free scenes per video"><NumberInput value={form.freeScenes} onChange={set('freeScenes')} /></Field>
          </div>
        </Card>
        <Card title="The Assistant in the Studio" description="Paid by what it really cost, in whole credits. The Free plan has Lune Lite only: see Plans, AI models.">
          <div className="p-5 grid grid-cols-2 sm:grid-cols-3 gap-4">
            <Field label="Cost behind one credit (₹)"><NumberInput value={form.rupeesPerCredit} step="any" onChange={set('rupeesPerCredit')} /></Field>
            <Field label="Most for one request, Lune High"><NumberInput value={form.requestCredits} step="any" onChange={set('requestCredits')} /></Field>
            <Field label="Asks above"><NumberInput value={form.askCredits} step="any" onChange={set('askCredits')} /></Field>
            <Field label="Most for one request, Lune Lite"><NumberInput value={form.liteCredits} onChange={set('liteCredits')} /></Field>
            <Field label="Most per user a day ($)"><NumberInput value={form.userDailyDollars} step="any" onChange={set('userDailyDollars')} /></Field>
          </div>
        </Card>
        <Card title="Models and limit">
          <div className="p-5 grid sm:grid-cols-3 gap-4">
            <Field label="Lune Lite" hint={`lune = Cueito; anything else = ${data.googleModel}`}><Input value={form.liteModel} onChange={set('liteModel')} /></Field>
            <Field label="Lune High, looks at files and pictures" hint="Google's only model here"><Input value={data.googleModel} disabled /></Field>
            <Field label="Most per day, in dollars"><NumberInput value={form.dailyDollars} onChange={set('dailyDollars')} /></Field>
          </div>
          <div className="px-5 pb-5 space-y-3">
            <p className="text-xs text-white/45">Cueito&apos;s and Google&apos;s prices in dollars per million tokens. Change them when a model or its price changes: what users pay for the Assistant follows from them.</p>
            {[['lite', form.liteModel], ['google', data.googleModel]].map(([k, name]) => (
              <div key={k} className="grid grid-cols-3 gap-4">
                {[['In', 'read'], ['Again', 'read again'], ['Out', 'written']].map(([part, label]) => <Field key={part} label={`${name}: ${label}`}><NumberInput value={form[`${k}${part}`]} step="any" onChange={set(`${k}${part}`)} /></Field>)}
              </div>
            ))}
          </div>
        </Card>
        {(today?.dollars || 0) >= form.dailyDollars * 0.7 && <p className="rounded-xl border border-amber-400/40 px-4 py-3 text-sm text-amber-300" role="alert">{Math.round((today.dollars / Math.max(form.dailyDollars, 0.01)) * 100)}% of today&apos;s limit is used. At 100% the AI stops for everybody until midnight UTC.</p>}
        <Card title="What the AI cost" description="Days are counted in UTC.">
          <div className="p-5 grid grid-cols-3 gap-4 text-sm">
            <div><div className="text-white/45 text-xs">Today</div><div className="mt-1 text-lg font-semibold tabular-nums">{usd(today?.dollars)}</div></div>
            <div><div className="text-white/45 text-xs">30 days</div><div className="mt-1 text-lg font-semibold tabular-nums">{usd(dollars)}</div></div>
            <div><div className="text-white/45 text-xs">Per finished video</div><div className="mt-1 text-lg font-semibold tabular-nums">{videos ? usd(dollars / videos) : 'No videos yet'}</div></div>
          </div>
        </Card>
        <Card title="The Assistant, 30 days" description={`${data.users} user${data.users === 1 ? '' : 's'}. "Cost a credit" counts only requests that were paid for, and should stay under ${form.rupeesPerCredit} rupees.`}>
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead className="text-xs text-white/45"><tr>{['Model', 'Requests', 'Free', 'Failed', 'Read again', 'Cost', 'Credits', 'Cost a credit'].map((h, i) => <th key={h} className={`font-medium px-4 py-2.5 ${i ? 'text-right' : 'text-left'}`}>{h}</th>)}</tr></thead>
              <tbody className="divide-y divide-white/[0.06] tabular-nums">
                {data.assistant.map((a) => {
                  const each = a.credits ? (a.paidDollars * data.usdToInr) / a.credits : 0;
                  return <tr key={a.model}><td className="px-4 py-2.5">{a.model}</td>{[a.requests, a.free, a.failed, `${Math.round(a.again * 100)}%`, usd(a.dollars), Math.round(a.credits)].map((v, i) => <td key={i} className="px-4 text-right text-white/60">{v}</td>)}<td className={`px-4 text-right ${each > form.rupeesPerCredit ? 'text-rose-400' : ''}`}>{a.credits ? `₹${each.toFixed(2)}` : ''}</td></tr>;
                })}
                {!data.assistant.length && <tr><td colSpan={8} className="px-4 py-6 text-center text-white/45">No requests yet</td></tr>}
              </tbody>
            </table>
          </div>
        </Card>
        <Card title="Latest videos">
          <ul className="divide-y divide-white/[0.06]">
            {data.recent.map((r) => (
              <li key={r.id} className="px-5 py-3 flex items-center gap-4 text-[13px]">
                <div className="flex-1 min-w-0"><div className="truncate">{r.title || 'AI video'}</div>{r.error && <div className="truncate text-xs text-rose-400/90">{r.error}</div>}</div>
                <span className="text-white/50">{r.status === 'working' ? `working: ${r.step}` : r.status}</span>
                <span className="tabular-nums text-white/50">{usd(r.cost)}</span>
                <span className="tabular-nums text-white/50 w-14 text-right">{r.free ? 'free' : r.charged ? `${r.credits} cr` : ''}</span>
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
