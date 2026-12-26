'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Download, Loader2 } from 'lucide-react';
import { Button, buttonVariants } from '@/components/ui/button';
import { toast } from '@/components/ui/dialogs';
import { askForStorage, useUpgrade } from '@/features/billing/UpgradeDialog';
import { isStorageFull } from '@/lib/api';
import { createStudioProject, importsApi, MOVING, studioProjects } from './api';
import { LocalDownloader, useLocalDownloader } from './LocalDownloader';
import { bytes, Choices, ClipPicker, clipLabel, clipShare, DownloadRow, FIELD, FoundVideo, length, LinkField, linksIn, List, Mine, refusedServer, Setting } from './parts';
import { RefusedHelp } from './RefusedHelp';

const POLL_MS = 2000;

const STEP_LABEL = {
  checking: 'Looking at the link',
  queued: 'Waiting to start',
  downloading: 'Downloading',
  joining: 'Joining picture and sound',
  saving: 'Saving',
};

// what was chosen last time is chosen again
const LAST = 'framity:downloader:last';
const last = () => {
  try {
    return JSON.parse(localStorage.getItem(LAST) || '{}');
  } catch {
    return {};
  }
};
const remember = (choice) => {
  try {
    localStorage.setItem(LAST, JSON.stringify(choice));
  } catch {}
};

export function Downloader() {
  const [access, setAccess] = useState(undefined); // undefined = loading, null = failed
  const [jobs, setJobs] = useState(null);
  const [text, setText] = useState('');
  const [checking, setChecking] = useState(false);
  const timer = useRef(null);
  const local = useLocalDownloader(); // the Windows app can also download on this PC
  const [picked, setPicked] = useState(null); // an older video whose choices are open again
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

  const check = async (value) => {
    const urls = linksIn(value);
    if (!urls.length) return toast.error('That does not look like a link to a video.');
    setChecking(true);
    try {
      const created = await importsApi.check(urls);
      setJobs((list) => [...created, ...(list || [])]);
      setText('');
      setPicked(null);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setChecking(false);
    }
  };

  if (access === undefined) {
    return (
      <div className="py-24 flex justify-center">
        <Loader2 className="w-5 h-5 text-white/40 animate-spin" />
      </div>
    );
  }
  if (!access?.allowed) {
    return (
      <div className="max-w-[880px]">
        <h1 className="text-[22px] leading-tight font-semibold tracking-[-0.015em] text-white">Video downloader</h1>
        <p className="mt-2 text-[13.5px] text-white/50">{access ? 'This tool is not available on your account yet.' : 'The downloader could not be reached. Reload the page to try again.'}</p>
      </div>
    );
  }

  const sitesOn = access.sites.filter((s) => s.on).map((s) => s.name);
  const from = sitesOn.length > 1 ? `${sitesOn.slice(0, -1).join(', ')} or ${sitesOn.at(-1)}` : sitesOn[0] || 'a supported site';
  const best = access.maxQuality >= 2160 ? '4K' : `${access.maxQuality}p`;
  const ready = (jobs || []).filter((j) => j.status === 'ready');
  const found = ready.find((j) => j.id === picked) || ready[0];
  const rest = (jobs || []).filter((j) => j !== found);
  const removed = (id) => setJobs((l) => l.filter((j) => j.id !== id));
  const remove = async (job) => {
    try {
      await importsApi.remove(job.id);
      removed(job.id);
    } catch (e) {
      toast.error(e.message);
    }
  };

  return (
    <div className="max-w-[880px]">
      <header className="mb-5 flex flex-wrap items-end gap-x-6 gap-y-3">
        <div className="flex-1 min-w-[240px]">
          <h1 className="text-[22px] leading-tight font-semibold tracking-[-0.015em] text-white">Video downloader</h1>
          <p className="mt-1 text-[13.5px] text-white/50">Save a public {from} video to a project, to Storage or to this device.</p>
        </div>
        {local.canRunHere && (
          <div className="w-full sm:w-[260px]">
            <Choices label="Where the download runs" value={local.where} onChange={local.setWhere} options={[['server', 'Our servers'], ['pc', 'This PC']]} />
          </div>
        )}
      </header>

      {local.where === 'pc' ? (
        <LocalDownloader access={access} link={handOver} onLinkTaken={() => setHandOver(null)} />
      ) : (
        <>
          <LinkField id="links" value={text} onChange={setText} onCheck={check} busy={checking} note={`Up to ${best} on your plan.`} />

          {jobs === null ? (
            <div className="py-10 flex justify-center">
              <Loader2 className="w-5 h-5 text-white/40 animate-spin" />
            </div>
          ) : (
            <>
              {found && (
                <div className="mt-5">
                  <FoundVideo job={found} meta={[found.siteName, found.uploader, length(found.duration)].filter(Boolean).join(' · ')} onRemove={() => remove(found)}>
                    <Choose key={found.id} job={found} onStarted={replace} />
                  </FoundVideo>
                </div>
              )}
              {rest.length > 0 && (
                <List title="Your downloads">
                  {rest.map((job) => (
                    <JobRow
                      key={job.id}
                      job={job}
                      onChange={replace}
                      onChoose={() => {
                        setPicked(job.id);
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                      onRemove={() => remove(job)}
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
                  ))}
                </List>
              )}
            </>
          )}
        </>
      )}

      <p className="mt-8 text-[12px] leading-relaxed text-white/40">
        Only for videos you own or may use. Copied videos are removed when their owner reports them, and accounts that repeat it lose this tool.
        {access.reportEmail && (
          <>
            {' '}
            <a href={`mailto:${access.reportEmail}?subject=${encodeURIComponent('Copyright report: Video downloader')}`} className="underline underline-offset-2 hover:text-white">
              Report a video
            </a>
          </>
        )}
      </p>
    </div>
  );
}

const CAN_CANCEL = ['checking', 'queued', 'downloading', 'joining'];

/** How a download stands, in words. */
function stateOf(job) {
  const moving = MOVING.has(job.status);
  if (moving) return `${STEP_LABEL[job.status] || 'Working'}${job.status === 'downloading' ? ` ${Math.round((job.progress || 0) * 100)}%` : ''}`;
  if (job.status === 'ready') return 'Not downloaded yet';
  if (job.status === 'cancelled') return 'Cancelled';
  if (job.status === 'removed') return job.error || 'Removed after a copyright complaint.';
  if (job.status === 'failed') return job.error || 'The download failed.';
  if (job.destination === 'project') return job.arrived ? `In your project ${job.projectName || ''}` : `Ready. It goes into ${job.projectName || 'your project'} when you open it.`;
  if (job.destination === 'storage') return 'In Storage, folder Downloads';
  if (!job.fileReady) return 'Our copy was deleted after 24 hours. Get it again with the same link.';
  return `Ready to save. Our copy is deleted in about ${plural(job.expiresAt ? Math.max(1, Math.round((new Date(job.expiresAt).getTime() - Date.now()) / 3600e3)) : 24, 'hour')}.`;
}
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

function JobRow({ job, onChange, onChoose, onRemove, onRunHere, windowsApp }) {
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
  const moving = MOVING.has(job.status);
  const chosen = job.options.find((o) => o.id === job.quality);
  const meta = [chosen?.label, job.bytes ? bytes(job.bytes) : null, length(job.duration), clipLabel(job)].filter(Boolean).join(' · ');
  const action = CAN_CANCEL.includes(job.status) ? (
    <Button size="sm" disabled={busy} onClick={() => act(() => importsApi.cancel(job.id))}>Cancel</Button>
  ) : job.status === 'ready' ? (
    <Button size="sm" onClick={onChoose}>Choose</Button>
  ) : job.status === 'failed' || job.status === 'cancelled' ? (
    <Button size="sm" disabled={busy} onClick={() => act(() => importsApi.retry(job.id))}>Try again</Button>
  ) : job.status === 'done' && job.destination === 'project' && job.studioId ? (
    <Button size="sm" href={`/studio/${encodeURIComponent(job.studioId)}`}>Open project</Button>
  ) : job.status === 'done' && job.destination === 'storage' ? (
    <Button size="sm" href="/storage">Open Storage</Button>
  ) : job.fileReady ? (
    // a plain link: the server answers with the file, named after the video
    <a href={importsApi.fileUrl(job.id)} download className={buttonVariants({ size: 'sm' })}>Save to device</a>
  ) : null;
  return (
    <DownloadRow job={job} meta={meta} state={stateOf(job)} bad={job.status === 'failed'} progress={moving && job.status !== 'checking' ? job.progress || 0 : null} action={action} onRemove={moving ? null : onRemove}>
      {refusedServer(job) && <RefusedHelp job={job} windowsApp={windowsApp} onRunHere={onRunHere} />}
    </DownloadRow>
  );
}

function Choose({ job, onStarted }) {
  const { openUpgrade } = useUpgrade();
  const open = job.options.filter((o) => !o.locked);
  const [was] = useState(last);
  const [quality, setQuality] = useState(() => (open.find((o) => o.label === was.quality) || open.find((o) => o.kind === 'video') || open[0])?.id || '');
  const [destination, setDestination] = useState(['project', 'storage', 'device'].includes(was.destination) ? was.destination : 'project');
  const [clip, setClip] = useState(null); // null = the whole video, else { start, end } in seconds
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [projects, setProjects] = useState(null);
  const [project, setProject] = useState('new'); // a project id, or 'new'
  const [place, setPlace] = useState(null); // on the timeline too? null: yes in a new project, no in one that has things in it
  const onTimeline = place ?? project === 'new';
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
      const option = job.options.find((o) => o.id === quality);
      // a new project is made on this device first, so the video has somewhere to go
      let target = null;
      if (destination === 'project') {
        if (project === 'new') target = made = await createStudioProject(job.title || 'Downloaded video', { portrait: option?.portrait });
        else target = projects.find((p) => p.id === project);
      }
      for (;;) {
        try {
          const started = await importsApi.start(job.id, { quality, destination, studioId: target?.id, projectName: target?.name, onTimeline, clip });
          remember({ quality: option?.label, destination });
          // the account has it from now on, so it is on the other devices too
          if (made) await import('@/features/studio/sync').then((m) => m.pushProject(made.id)).catch(() => {});
          onStarted(started);
          // the new project opens in Studio, which shows the video on its way and takes it when it is there
          if (made) router.push(`/studio/${encodeURIComponent(made.id)}`);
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

  const choose = (id) => (job.options.find((o) => o.id === id)?.locked ? openUpgrade() : setQuality(id));
  const label = { project: project === 'new' ? 'Download to a new project' : 'Download to the project', storage: 'Download to Storage', device: 'Download' }[destination];
  return (
    <>
      <div className="mt-5 space-y-4">
        <Setting label="Quality">
          <select aria-label="Quality" value={quality} onChange={(e) => choose(e.target.value)} className={FIELD}>
            {job.options.map((o) => (
              <option key={o.id} value={o.id}>
                {[o.label, o.sizeBytes ? `about ${bytes(o.sizeBytes * clipShare(clip, job.duration))}` : null, o.locked ? 'needs a bigger plan' : null].filter(Boolean).join(', ')}
              </option>
            ))}
          </select>
        </Setting>
        <Setting label="Length">
          <ClipPicker duration={job.duration} value={clip} onChange={setClip} className="text-white" />
        </Setting>
        <Setting label="Save to">
          <Choices label="Save to" value={destination} onChange={setDestination} options={[['project', 'Project'], ['storage', 'Storage'], ['device', 'This device']]} />
          {destination === 'project' && (
            <div className="mt-2.5 space-y-2.5">
              <select aria-label="Project" value={project} onChange={(e) => setProject(e.target.value)} className={FIELD}>
                <option value="new">New project</option>
                {(projects || []).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              <label className="flex items-center gap-2.5 text-[13px] text-white/70 cursor-pointer">
                <input type="checkbox" checked={onTimeline} onChange={(e) => setPlace(e.target.checked)} className="w-4 h-4 accent-[#ff6b35]" />
                Put it on the timeline
              </label>
            </div>
          )}
        </Setting>
      </div>
      <div className="mt-auto pt-5 max-sm:sticky max-sm:bottom-0 max-sm:-mx-4 max-sm:px-4 max-sm:pb-4 max-sm:-mb-4 max-sm:bg-[#131111] max-sm:rounded-b-xl">
        <Mine checked={confirmed} onChange={setConfirmed} />
        <Button variant="primary" size="lg" className="mt-3 w-full" onClick={start} disabled={!confirmed || !quality || busy}>
          {busy ? <Loader2 className="animate-spin" /> : <Download />}
          {label}
        </Button>
      </div>
    </>
  );
}
