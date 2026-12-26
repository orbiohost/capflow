'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ExternalLink, Upload } from 'lucide-react';
import { adminApi } from '@/features/admin/api';
import { Badge, Button, Card, Empty, ErrorNote, Input, Spinner } from '@/features/admin/components/ui';

/** Skills other people wrote: choose a library, look at what is in it, install one as a draft. */
export function LibrariesPanel({ onInstalled }) {
  const [list, setList] = useState(null), [found, setFound] = useState(null), [address, setAddress] = useState(''), [busy, setBusy] = useState(''), [error, setError] = useState('');
  const file = useRef(null);
  useEffect(() => { adminApi.aiSkillCall('libraries').then((d) => setList(d.libraries)).catch((e) => setError(e.message)); }, []);
  const run = async (name, fn) => { setBusy(name); setError(''); try { await fn(); } catch (e) { setError(e.message); } finally { setBusy(''); } };
  const look = (a) => run(a, async () => setFound(await adminApi.aiSkillCall('libraries/look', 'POST', { address: a })));
  const install = (s) => run(s.path, async () => {
    const { id } = await adminApi.aiSkillCall('libraries/install', 'POST', { repo: found.repo, commit: found.commit, branch: found.branch, path: s.path });
    setFound((f) => ({ ...f, skills: f.skills.map((x) => (x.path === s.path ? { ...x, installed: id } : x)) }));
    onInstalled(id);
  });
  const upload = (f) => f && run('upload', async () => { if (f.size > 600_000) throw new Error('This file is too large for a skill'); onInstalled((await adminApi.aiSkillCall('upload', 'POST', { text: await f.text() })).id); });
  if (!list && !error) return <Spinner />;
  if (found) return (
    <Card title={found.repo} description={`${found.author}. Licence: ${found.licence || 'none found'}`} actions={<Button size="sm" onClick={() => setFound(null)}><ArrowLeft className="w-3.5 h-3.5" /> Libraries</Button>}>
      <div className="p-5 space-y-3">
        <ErrorNote>{error}</ErrorNote>
        {!found.free && <p role="alert" className="text-[13px] text-amber-300">No free licence was found. You can read these, but to publish one you need the author&apos;s permission.</p>}
        <p className="text-[13px] text-white/55">Installing brings in the text only, never scripts, as a draft that users don&apos;t get. Next to it you can then have it written for our tools.</p>
        {found.cut && <p className="text-[12.5px] text-white/45">This project is very large: some files may be missing here.</p>}
      </div>
      <ul className="divide-y divide-white/[0.06] border-t border-white/[0.06]">
        {found.skills.map((s) => (
          <li key={s.path} className="flex items-center gap-3 px-5 py-2.5 text-[13px]">
            <div className="flex-1 min-w-0"><div className="flex items-center gap-2"><span className="truncate">{s.name.replace(/[-_]+/g, ' ')}</span>{s.installed ? <Badge tone="emerald">Installed</Badge> : s.good && <Badge tone="emerald">Fits video</Badge>}</div>{s.no && !s.installed && <p className="text-[12px] text-white/50">Not for video: {s.no}</p>}<a href={`https://github.com/${found.repo}/blob/${found.commit}/${s.path}`} target="_blank" rel="noreferrer noopener" className="block truncate text-[12px] text-white/40 hover:text-white">{s.path}, {s.kb} kB</a></div>
            {s.installed ? <Button size="sm" onClick={() => onInstalled(s.installed)}>Open</Button> : <Button size="sm" disabled={!!busy} onClick={() => install(s)}>{busy === s.path ? 'Installing…' : 'Install'}</Button>}
          </li>
        ))}
        {!found.skills.length && <li><Empty>There is no SKILL.md in this project.</Empty></li>}
      </ul>
    </Card>
  );
  return (
    <div className="space-y-6">
      <ErrorNote>{error}</ErrorNote>
      <Card title="Libraries we looked at" description="Read at a fixed version, so nothing changes by itself.">
        <ul className="divide-y divide-white/[0.06]">
          {(list || []).map((l) => (
            <li key={l.repo} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3.5 text-[13px]">
              <div className="flex-1 min-w-[220px]"><div className="flex flex-wrap items-center gap-2"><span className="font-medium">{l.name}</span><Badge tone={l.free ? 'slate' : 'amber'}>{l.licence}</Badge>{l.installed > 0 && <Badge tone="emerald">{l.installed} installed</Badge>}{l.others > 0 && <Badge>{l.others} not for video</Badge>}</div><p className="mt-0.5 text-white/50">{l.about}. By {l.by}.</p></div>
              <a href={l.url} target="_blank" rel="noreferrer noopener" aria-label={`${l.name} on GitHub`} className="p-2 text-white/45 hover:text-white"><ExternalLink className="w-4 h-4" /></a>
              <Button size="sm" disabled={!!busy} onClick={() => look(l.repo)}>{busy === l.repo ? 'Looking…' : 'See skills'}</Button>
            </li>
          ))}
        </ul>
      </Card>
      <Card title="Another one" description="A project or folder on GitHub with SKILL.md files, or a SKILL.md from your computer.">
        <form className="p-5 flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); if (address.trim()) look(address.trim()); }}>
          <Input className="flex-1 min-w-[220px]" aria-label="GitHub address" placeholder="https://github.com/owner/name" value={address} onChange={(e) => setAddress(e.target.value)} />
          <Button type="submit" variant="primary" disabled={!!busy || !address.trim()}>Look</Button>
          <input ref={file} type="file" accept=".md,text/markdown,text/plain" className="hidden" onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ''; }} />
          <Button disabled={!!busy} onClick={() => file.current?.click()}><Upload className="w-4 h-4" /> Upload a file</Button>
        </form>
      </Card>
    </div>
  );
}
