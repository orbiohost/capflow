'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clapperboard,
  Download,
  FolderOpen,
  HardDrive,
  Link2,
  Loader2,
  Lock,
  Music,
  RotateCw,
  Smartphone,
  X,
} from 'lucide-react';
import { formatMb } from '@framity/shared';
import { Button, buttonVariants } from '@/components/ui/button';
import { toast } from '@/components/ui/dialogs';
import { askForStorage, useUpgrade } from '@/features/billing/UpgradeDialog';
import { isStorageFull } from '@/lib/api';
import { cn } from '@/lib/cn';
import { createStudioProject, importsApi, MOVING, studioProjects } from './api';
import { LocalDownloader, useLocalDownloader } from './LocalDownloader';
import { bytes, ClipPicker, clipLabel, clipShare, length, linksIn, Thumb } from './parts';

const POLL_MS = 2000;

// the site blocks our server's address, not the video (importer/framity_importer/errors.py):
// the same link usually works over the user's own internet
const refusedServer = (job) => job.status === 'failed' && /refused the download from our server/i.test(job.error || '');

const STEP_LABEL = {
  checking: 'Checking the link…',
  queued: 'Waiting to start…',
  downloading: 'Downloading…',
  joining: 'Joining picture and sound…',
  saving: 'Saving…',
};

export function Downloader() {
  const [access, setAccess] = useState(undefined); // undefined = loading, null = failed
  const [jobs, setJobs] = useState(null);
  const [text, setText] = useState('');
  const [checking, setChecking] = useState(false);
  const timer = useRef(null);
  const local = useLocalDownloader(); // the Windows app can also download on this PC
  const [handOver, setHandOver] = useState(null); // a link our server was refused, to check on this PC

  const load = useCallback(async () => {
    try {
      setJobs(await importsApi.list());
    } catch (e) {
      if (e.status !== 403) toast.error(e.message);
      setJobs((j) => j || []);
    }
  }, []);

  useEffect(() => {
    importsApi
      .access()
      .then((a) => {
        setAccess(a);
        if (a.allowed) load();
      })
      .catch(() => setAccess(null));
  }, [load]);

  // keep the list fresh while anything is moving by itself
  const moving = (jobs || []).some((j) => MOVING.has(j.status));
  useEffect(() => {
    if (!moving) return undefined;
    timer.current = setTimeout(load, POLL_MS);
    return () => clearTimeout(timer.current);
  }, [moving, jobs, load]);

  const replace = (job) => setJobs((list) => (list || []).map((j) => (j.id === job.id ? job : j)));

  const check = async (e) => {
    e?.preventDefault();
    const urls = linksIn(text);
    if (!urls.length) return toast.error('Paste a link to a video.');
    setChecking(true);
    try {
      const created = await importsApi.check(urls);
      setJobs((list) => [...created, ...(list || [])]);
      setText('');
    } catch (err) {
      toast.error(err.message);
    } finally {
      setChecking(false);
    }
  };

  if (access === undefined) {
    return (
      <div className="py-24 flex justify-center">
        <Loader2 className="w-6 h-6 text-white/40 animate-spin" />
      </div>
    );
  }
  if (!access?.allowed) {
    return (
      <div className="max-w-lg mx-auto py-20 text-center">
        <Download className="w-8 h-8 text-white/30 mx-auto" />
        <h1 className="mt-4 text-[20px] font-semibold text-white">Video downloader</h1>
        <p className="mt-2 text-[14px] text-white/50">This tool is not available on your account yet.</p>
      </div>
    );
  }

  const sitesOn = access.sites.filter((s) => s.on).map((s) => s.name);

  return (
    <div className="max-w-4xl">
      <div className="mb-6">
        <h1 className="text-[30px] sm:text-[34px] leading-tight font-bold tracking-[-0.025em] text-white">Video downloader</h1>
        <p className="text-white/50 text-[15px] mt-1">
          Paste a link from {sitesOn.length > 1 ? `${sitesOn.slice(0, -1).join(', ')} or ${sitesOn.at(-1)}` : sitesOn[0] || 'a supported site'}, pick a
          quality, take the whole video or just a part, and save it to Storage, a project or your device.
        </p>
      </div>

      {local.canRunHere && (
        <div role="tablist" aria-label="Where the download runs" className="mb-4 inline-flex p-1 rounded-[12px] bg-white/[0.04] border border-white/[0.08]">
          {[
            ['server', 'On our servers', 'Into Storage, a project or your device'],
            ['pc', 'On this PC', 'Over your own internet, saved where you choose'],
          ].map(([id, label, hint]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={local.where === id}
              title={hint}
              onClick={() => local.setWhere(id)}
              className={cn('px-3.5 h-8 rounded-[9px] text-[13px] font-semibold transition-colors', local.where === id ? 'bg-white text-black' : 'text-white/60 hover:text-white')}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {local.where === 'pc' ? (
        <LocalDownloader access={access} link={handOver} onLinkTaken={() => setHandOver(null)} />
      ) : (
        <>
          <form onSubmit={check} className="rounded-[18px] border border-white/[0.08] bg-white/[0.02] p-3 sm:p-4">
            <label htmlFor="links" className="sr-only">
              Video links
            </label>
            <div className="flex flex-col sm:flex-row gap-2.5">
              <div className="relative flex-1">
                <Link2 className="w-4 h-4 text-white/35 absolute left-3.5 top-3.5 pointer-events-none" />
                <textarea
                  id="links"
                  rows={1}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && !e.shiftKey && check(e)}
                  placeholder="https://… (paste one or more links)"
                  className="w-full min-h-[44px] max-h-40 resize-y pl-10 pr-3 py-[11px] rounded-[12px] bg-black/30 border border-white/[0.1] text-[14px] text-white placeholder:text-white/30 focus:outline-none focus:border-white/30"
                />
              </div>
              <Button type="submit" variant="primary" size="lg" disabled={checking || !text.trim()} className="shrink-0">
                {checking ? <Loader2 className="animate-spin" /> : <Download />}
                Check
              </Button>
            </div>
            <p className="mt-2.5 px-1 text-[12px] text-white/40">
              Public videos only. Your plan downloads up to {access.maxQuality >= 2160 ? '4K' : `${access.maxQuality}p`}, {access.concurrent} at a time.
            </p>
          </form>

          <div className="mt-7 space-y-3">
            {jobs === null ? (
              <div className="py-10 flex justify-center">
                <Loader2 className="w-5 h-5 text-white/40 animate-spin" />
              </div>
            ) : jobs.length ? (
              jobs.map((job) => (
                <JobCard
                  key={job.id}
                  job={job}
                  onChange={replace}
                  onRemoved={(id) => setJobs((l) => l.filter((j) => j.id !== id))}
                  windowsApp={local.canRunHere ? null : access.windowsApp}
                  onRunHere={
                    local.canRunHere
                      ? () => {
                          setHandOver(job.url);
                          local.setWhere('pc');
                        }
                      : null
                  }
                />
              ))
            ) : (
              <p className="py-10 text-center text-[13.5px] text-white/40">Videos you download show up here.</p>
            )}
          </div>
        </>
      )}

      <p className="mt-10 px-1 text-[11.5px] leading-relaxed text-white/35">
        Download only videos you own or have permission to use. Files are removed when a rights holder shows they were copied without permission, and
        accounts that do it again lose the downloader.
        {access.reportEmail && (
          <>
            {' '}Report a copyright problem:{' '}
            <a href={`mailto:${access.reportEmail}?subject=${encodeURIComponent('Copyright report: Video downloader')}`} className="text-white/55 underline underline-offset-2 hover:text-white">
              {access.reportEmail}
            </a>
          </>
        )}
      </p>
    </div>
  );
}

function JobCard({ job, onChange, onRemoved, onRunHere, windowsApp }) {
  const [busy, setBusy] = useState(false);
  const act = async (fn) => {
    setBusy(true);
    try {
      const updated = await fn();
      if (updated) onChange(updated);
    } catch (e) {
      toast.error(e.message);
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    setBusy(true);
    try {
      await importsApi.remove(job.id);
      onRemoved(job.id);
    } catch (e) {
      toast.error(e.message);
      setBusy(false);
    }
  };

  const moving = MOVING.has(job.status);
  const canRemove = ['ready', 'done', 'failed', 'cancelled', 'removed'].includes(job.status);
  const chosen = job.options.find((o) => o.id === job.quality);

  return (
    <article className="rounded-[16px] border border-white/[0.08] bg-white/[0.015] p-3.5 sm:p-4">
      <div className="flex gap-3.5">
        <Thumb job={job} />
        <div className="min-w-0 flex-1">
          <div className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <h2 className="text-[14.5px] font-semibold text-white leading-snug line-clamp-2">{job.title || job.url}</h2>
              <p className="mt-0.5 text-[12px] text-white/45 truncate">
                {[job.siteName, job.uploader, length(job.duration), chosen && job.status !== 'ready' ? chosen.label : null, job.status !== 'ready' ? clipLabel(job) : null]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            </div>
            {canRemove && (
              <button
                type="button"
                onClick={remove}
                disabled={busy}
                title="Remove from the list"
                aria-label="Remove from the list"
                className="p-1.5 -m-1 rounded-lg text-white/35 hover:text-white hover:bg-white/[0.07] disabled:opacity-40"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {moving && <Progress job={job} onCancel={() => act(() => importsApi.cancel(job.id))} busy={busy} />}
          {job.status === 'done' && <Done job={job} />}
          {job.status === 'removed' && (
            <p className="mt-3 text-[12.5px] text-white/50 flex items-start gap-1.5">
              <AlertCircle className="w-3.5 h-3.5 mt-[2px] shrink-0" />
              {job.error || 'This file was removed after a copyright complaint.'}
            </p>
          )}
          {(job.status === 'failed' || job.status === 'cancelled') && (
            <div className="mt-3 flex flex-wrap items-center gap-2.5">
              <p className={cn('text-[12.5px] flex items-start gap-1.5 flex-1 min-w-[200px]', job.status === 'failed' ? 'text-rose-300' : 'text-white/50')}>
                {job.status === 'failed' && <AlertCircle className="w-3.5 h-3.5 mt-[2px] shrink-0" />}
                {job.status === 'failed' ? job.error || 'The download failed.' : 'Cancelled.'}
              </p>
              {onRunHere && refusedServer(job) && (
                <Button size="sm" variant="primary" onClick={onRunHere} disabled={busy} title="Over your own internet, saved where you choose">
                  <Download /> Download on this PC
                </Button>
              )}
              <Button size="sm" onClick={() => act(() => importsApi.retry(job.id))} disabled={busy}>
                <RotateCw /> Try again
              </Button>
              {windowsApp && refusedServer(job) && (
                <p className="basis-full text-[12.5px] text-white/50">
                  The{' '}
                  <a href={windowsApp} target="_blank" rel="noreferrer" className="text-white/80 underline underline-offset-2 hover:text-white">
                    Framity app for Windows
                  </a>{' '}
                  downloads over your own internet, which usually works for these videos.
                </p>
              )}
            </div>
          )}
        </div>
      </div>
      {job.status === 'ready' && <Choose job={job} onStarted={onChange} />}
    </article>
  );
}

function Progress({ job, onCancel, busy }) {
  const pct = Math.round((job.progress || 0) * 100);
  const cancellable = ['checking', 'queued', 'downloading', 'joining'].includes(job.status);
  return (
    <div className="mt-3">
      <div className="flex items-center justify-between gap-3 text-[12.5px]">
        <span className="text-white/75 flex items-center gap-1.5">
          <Loader2 className="w-3.5 h-3.5 animate-spin text-brand-soft" />
          {STEP_LABEL[job.status] || 'Working…'}
        </span>
        <span className="flex items-center gap-3">
          {job.status !== 'checking' && <span className="tabular-nums text-white/50">{pct}%</span>}
          {cancellable && (
            <button type="button" onClick={onCancel} disabled={busy} className="text-white/55 hover:text-white disabled:opacity-40">
              Cancel
            </button>
          )}
        </span>
      </div>
      {job.status !== 'checking' && (
        <div className="mt-1.5 h-1.5 rounded-full bg-white/[0.08] overflow-hidden">
          <div className="h-full bg-brand-gradient rounded-full transition-all duration-500" style={{ width: `${Math.max(pct, 2)}%` }} />
        </div>
      )}
      {job.status !== 'checking' && <p className="mt-1.5 text-[11.5px] text-white/35">You can leave this page: the download carries on.</p>}
    </div>
  );
}

function Done({ job }) {
  if (job.destination === 'project') {
    return (
      <div className="mt-3 flex flex-wrap items-center gap-2.5">
        <p className="text-[12.5px] text-emerald-300 flex items-center gap-1.5 flex-1">
          <CheckCircle2 className="w-3.5 h-3.5" /> Added to {job.projectName || 'your project'}: it appears in the project&apos;s Media
        </p>
        {job.studioId && (
          <Button size="sm" href={`/studio/${encodeURIComponent(job.studioId)}`}>
            <Clapperboard /> Open project
          </Button>
        )}
      </div>
    );
  }
  if (job.destination === 'storage') {
    return (
      <div className="mt-3 flex flex-wrap items-center gap-2.5">
        <p className="text-[12.5px] text-emerald-300 flex items-center gap-1.5 flex-1">
          <CheckCircle2 className="w-3.5 h-3.5" /> Saved in Storage › Downloads{job.bytes ? ` · ${bytes(job.bytes)}` : ''}
        </p>
        <Button size="sm" href="/storage">
          <FolderOpen /> Open Storage
        </Button>
      </div>
    );
  }
  if (!job.fileReady) return <p className="mt-3 text-[12.5px] text-white/45">This copy was deleted after 24 hours. Try again to download it once more.</p>;
  const hours = job.expiresAt ? Math.max(1, Math.round((new Date(job.expiresAt).getTime() - Date.now()) / 3600e3)) : 24;
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2.5">
      <p className="text-[12.5px] text-white/55 flex-1 min-w-[200px]">
        Ready{job.bytes ? ` · ${bytes(job.bytes)}` : ''}. The copy on our server is deleted in about {hours} hour{hours === 1 ? '' : 's'}.
      </p>
      {/* a plain link: the server answers with the file, named after the video */}
      <a href={importsApi.fileUrl(job.id)} download className={buttonVariants({ variant: 'primary', size: 'sm' })}>
        <Download /> Save to device
      </a>
    </div>
  );
}

const DESTINATIONS = [
  { id: 'project', icon: Clapperboard, label: 'Add to project', hint: 'Into a Studio project’s Media. Counts towards your storage.' },
  { id: 'storage', icon: HardDrive, label: 'Save to Storage', hint: 'Kept in a Downloads folder. Counts towards your storage.' },
  { id: 'device', icon: Smartphone, label: 'Download to device', hint: 'Saved to this phone or computer. Uses none of your storage.' },
];

function Choose({ job, onStarted }) {
  const { openUpgrade } = useUpgrade();
  const firstOpen = job.options.find((o) => !o.locked && o.kind === 'video') || job.options.find((o) => !o.locked);
  const [quality, setQuality] = useState(firstOpen?.id || '');
  const [destination, setDestination] = useState('storage');
  const [clip, setClip] = useState(null); // null = the whole video, else { start, end } in seconds
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [projects, setProjects] = useState(null);
  const [project, setProject] = useState('new'); // a project id, or 'new'
  const router = useRouter();

  useEffect(() => {
    if (destination !== 'project' || projects) return;
    studioProjects()
      .then(setProjects)
      .catch(() => setProjects([]));
  }, [destination, projects]);

  const start = async () => {
    setBusy(true);
    let made = null;
    try {
      // a new project is made on this device first, so the video has somewhere to go
      let target = null;
      if (destination === 'project') {
        const option = job.options.find((o) => o.id === quality);
        if (project === 'new') target = made = await createStudioProject(job.title || 'Downloaded video', { portrait: option?.portrait });
        else target = projects.find((p) => p.id === project);
      }
      for (;;) {
        try {
          const started = await importsApi.start(job.id, { quality, destination, studioId: target?.id, projectName: target?.name, clip });
          onStarted(started);
          // the new project opens in Studio; the video joins its Media when the download is done
          if (destination === 'project' && project === 'new') router.push(`/studio/${encodeURIComponent(target.id)}`);
          return;
        } catch (e) {
          // the video does not fit: the upgrade window, and after payment it starts by itself
          if (isStorageFull(e) && (await askForStorage(e))) continue;
          if (e.code === 'PLAN_QUALITY') openUpgrade();
          throw e;
        }
      }
    } catch (e) {
      if (!isStorageFull(e)) toast.error(e.message);
      // the download never started: don't leave an empty project behind
      if (made) import('@/features/studio/db').then(({ db }) => db.deleteProject(made.id)).catch(() => {});
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-4 pt-4 border-t border-white/[0.06] space-y-4">
      <fieldset>
        <legend className="text-[12px] font-medium text-white/55 mb-2">Quality</legend>
        <div className="flex flex-wrap gap-2">
          {job.options.map((o) => {
            const active = quality === o.id;
            return (
              <button
                key={o.id}
                type="button"
                aria-pressed={active}
                onClick={() => (o.locked ? openUpgrade() : setQuality(o.id))}
                title={o.locked ? 'Needs a bigger plan' : o.codec}
                className={cn(
                  'h-10 px-3 rounded-[10px] border text-left text-[12.5px] leading-tight flex items-center gap-2 transition-colors',
                  active ? 'border-white bg-white text-black' : 'border-white/[0.1] bg-white/[0.03] text-white/80 hover:bg-white/[0.07]',
                  o.locked && 'opacity-55',
                )}
              >
                {o.kind === 'audio' ? <Music className="w-3.5 h-3.5" /> : o.locked ? <Lock className="w-3.5 h-3.5" /> : active ? <Check className="w-3.5 h-3.5" /> : null}
                <span>
                  <span className="block font-semibold">{o.label}</span>
                  <span className={cn('block text-[11px]', active ? 'text-black/55' : 'text-white/40')}>
                    {o.sizeBytes ? `≈ ${bytes(o.sizeBytes * clipShare(clip, job.duration))}` : 'size unknown'}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </fieldset>

      <fieldset>
        <legend className="text-[12px] font-medium text-white/55 mb-2">How much</legend>
        <ClipPicker duration={job.duration} value={clip} onChange={setClip} className="text-white" />
      </fieldset>

      <fieldset>
        <legend className="text-[12px] font-medium text-white/55 mb-2">Where it goes</legend>
        <div className="grid sm:grid-cols-3 gap-2">
          {DESTINATIONS.map((d) => (
            <button
              key={d.id}
              type="button"
              aria-pressed={destination === d.id}
              onClick={() => setDestination(d.id)}
              className={cn(
                'p-3 rounded-[12px] border text-left flex gap-2.5 transition-colors',
                destination === d.id ? 'border-white/60 bg-white/[0.07]' : 'border-white/[0.08] hover:bg-white/[0.04]',
              )}
            >
              <d.icon className="w-4 h-4 mt-0.5 text-white/70 shrink-0" />
              <span>
                <span className="block text-[13px] font-semibold text-white">{d.label}</span>
                <span className="block text-[11.5px] text-white/45 leading-snug">{d.hint}</span>
              </span>
            </button>
          ))}
        </div>
        {destination === 'project' && (
          <label className="mt-2.5 flex items-center gap-2 text-[12.5px] text-white/60">
            <span className="shrink-0">Project</span>
            <select
              value={project}
              onChange={(e) => setProject(e.target.value)}
              className="h-9 min-w-0 flex-1 max-w-sm px-2.5 rounded-[9px] bg-white/[0.05] border border-white/[0.1] text-[13px] text-white focus:outline-none focus:border-white/30"
            >
              <option value="new">New project (opens in Studio)</option>
              {(projects || []).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            {!projects && <Loader2 className="w-3.5 h-3.5 animate-spin text-white/40" />}
          </label>
        )}
      </fieldset>

      <div className="flex flex-col sm:flex-row sm:items-center gap-3 justify-between">
        <label className="flex items-start gap-2.5 text-[12.5px] text-white/70 cursor-pointer">
          <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} className="mt-0.5 accent-[#ff6b35]" />
          This is my video, or I have permission to use it.
        </label>
        <Button variant="primary" onClick={start} disabled={!confirmed || !quality || busy} className="shrink-0">
          {busy ? <Loader2 className="animate-spin" /> : <Download />}
          Download
        </Button>
      </div>
    </div>
  );
}

