'use client';

import { useMemo, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { confirmDialog, toast } from '@/components/ui/dialogs';
import { Button, Field, Textarea } from '@/features/admin/components/ui';

/** The lines that differ, with a longest common subsequence; whole blocks when the texts are very long. */
function linesOf(a, b) {
  const x = a.split('\n'), y = b.split('\n');
  if (x.length * y.length > 1_500_000) return [...x.map((t) => ['-', t]), ...y.map((t) => ['+', t])];
  const best = Array.from({ length: x.length + 1 }, () => new Uint16Array(y.length + 1));
  for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) best[i][j] = x[i] === y[j] ? best[i + 1][j + 1] + 1 : Math.max(best[i + 1][j], best[i][j + 1]);
  const out = [];
  let i = 0, j = 0;
  while (i < x.length || j < y.length) {
    if (i < x.length && j < y.length && x[i] === y[j]) { i++; j++; } else if (j >= y.length || (i < x.length && best[i + 1][j] >= best[i][j + 1])) out.push(['-', x[i++]]); else out.push(['+', y[j++]]);
  }
  return out;
}

/** Where a skill came from: the original beside ours, its licence, Adapt and newer versions. */
export function SourcePanel({ skill, busy, dirty, act, onAdapted }) {
  const s = skill.source || {}, [permission, setPermission] = useState(s.permission || '');
  const changes = useMemo(() => (skill.newer ? linesOf(skill.original || '', skill.newer.text) : []), [skill.newer, skill.original]);
  const adapt = async () => {
    if (skill.draft?.text && !(await confirmDialog('The draft is written new. What users get stays as it is.', { title: 'Replace the draft?', confirmLabel: 'Write it new' }))) return;
    const r = await act('adapt', 'POST');
    if (!r) return;
    if (r.usable) { toast.success(`Written for ₹${r.rupees}. ${r.why}`); onAdapted(); } else toast.info(`Nothing in it helps with video: ${r.why}`);
  };
  return (
    <div className="space-y-5 text-[13px]">
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5">
        <dt className="text-white/45">From</dt><dd className="min-w-0 break-words">{s.url ? <a href={s.url} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1.5 hover:underline">{s.repo}<ExternalLink className="w-3.5 h-3.5" /></a> : 'An uploaded file'}</dd>
        {s.also?.length > 0 && <><dt className="text-white/45">Also from</dt><dd className="min-w-0 break-words">{s.also.map((a) => <a key={a.url} href={a.url} target="_blank" rel="noreferrer noopener" className="block hover:underline">{a.repo}, {a.path.split('/').at(-2)} ({a.author}, {a.licence})</a>)}</dd></>}
        {s.author && <><dt className="text-white/45">Author</dt><dd>{s.author}</dd></>}
        <dt className="text-white/45">Licence</dt><dd>{s.licence || 'None found'}</dd>
        {s.commit && <><dt className="text-white/45">Version</dt><dd className="font-mono text-[12px]">{s.commit.slice(0, 10)}</dd></>}
      </dl>
      {s.ready ? <p className="text-white/50">It came with Framity, already written for our tools. The original is on GitHub, at the address above. You can change our text, or switch it off.</p> : <>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="primary" onClick={adapt} disabled={!!busy || dirty}>{busy === 'adapt' ? 'Writing…' : 'Adapt to Framity'}</Button>
        {s.kind === 'github' && <Button onClick={async () => { const r = await act('newer', 'POST'); if (r && !r.skill.newer) toast.success('This is the newest version'); }} disabled={!!busy || dirty}>{busy === 'newer' ? 'Looking…' : 'Look for a newer version'}</Button>}
      </div>
      <p className="text-white/50">The original was written for other software. Adapt has Google&apos;s model write a short draft with our tools from it, for about ₹{Math.max(0.1, skill.adaptPrice || 0).toFixed(1)}. Read it, try it, then publish it.</p>
      </>}
      {(skill.blocked || s.permission) && <Field label="Who allowed us to use it" hint="For example: mail of the author, with the date. Your name and the time are kept with it."><Textarea rows={2} value={permission} onChange={(e) => setPermission(e.target.value)} /><Button size="sm" className="mt-2" disabled={!!busy || permission === (s.permission || '')} onClick={() => act('', 'PATCH', { permission }, 'Saved')}>Save permission</Button></Field>}
      {skill.newer && <section className="space-y-2">
        <h3 className="font-semibold">There is a newer version</h3>
        <pre className="max-h-72 overflow-auto rounded-xl border border-white/[0.07] p-3 font-mono text-[11.5px] leading-relaxed whitespace-pre-wrap break-words">{changes.map(([k, t], i) => <div key={i} className={k === '+' ? 'text-emerald-300' : 'text-rose-300'}>{k} {t}</div>)}</pre>
        <Button disabled={!!busy || dirty} onClick={() => act('take-newer', 'POST', undefined, 'Taken over. Adapt it again to use it.')}>Take the new original</Button>
        <p className="text-white/45">Users keep the published text until you adapt and publish again.</p>
      </section>}
      <div className="grid md:grid-cols-2 gap-3">
        {[...(s.ready && !skill.original ? [] : [['Original', skill.original]]), ['Ours', (skill.draft || skill.content)?.text]].map(([t, text]) => <section key={t} className="min-w-0"><h3 className="font-semibold mb-1.5">{t}</h3><pre className="max-h-96 overflow-auto rounded-xl border border-white/[0.07] p-3 text-[12px] leading-relaxed whitespace-pre-wrap break-words font-sans text-white/70">{text || 'Not written yet'}</pre></section>)}
      </div>
      {(s.licenceText || s.notice) && <details><summary className="cursor-pointer text-white/60">Licence text</summary><pre className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap text-[11.5px] text-white/50">{[s.licenceText, s.notice].filter(Boolean).join('\n\n')}</pre></details>}
    </div>
  );
}
