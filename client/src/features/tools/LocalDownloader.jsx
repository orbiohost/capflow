'use client';

import { useEffect, useRef, useState } from 'react';
import { Download, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/dialogs';
import { chooseSaveTarget, desktop, isDesktopApp } from '@/features/platform';
import { planOptions, plainReason } from './localPlan';
import { bytes, DownloadRow, FIELD, FoundVideo, length, LinkField, linksIn, List, Mine, PANEL, Setting } from './parts';

/*
 * Tools -> Video downloader, "On this PC" (the Windows app only): yt-dlp runs on the user's own
 * computer and connection (apps/desktop/src-tauri/src/downloader.rs) and saves where they choose.
 * The server only decides who may use it, which sites are on and the best quality (/access).
 * The list lives on this page: it is gone after a reload, the files stay where they were saved.
 */

const WHERE_KEY = 'framity:downloader:where';

/**
 * 'server' | 'pc', and whether this app can run downloads itself (Windows app 1.4 and later).
 * Our servers unless they chose this PC: only those can save to Storage or a project.
 */
export function useLocalDownloader() {
  const [canRunHere, setCanRunHere] = useState(false);
  const [where, setWhereState] = useState('server');
  useEffect(() => {
    if (!isDesktopApp()) return;
    desktop()
      .localDownloader.available()
      .then((ok) => {
        setCanRunHere(ok);
        if (ok && localStorage.getItem(WHERE_KEY) === 'pc') setWhereState('pc');
      });
  }, []);
  const setWhere = (w) => {
    setWhereState(w);
    try {
      localStorage.setItem(WHERE_KEY, w);
    } catch {}
  };
  return { canRunHere, where: canRunHere ? where : 'server', setWhere };
}

const safeName = (title, ext) =>
  `${
    String(title || 'video')
      // eslint-disable-next-line no-control-regex
      .replace(/[<>:"/\\|?*\u0000-\u001f]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 120) || 'video'
  }.${ext}`;

let counter = 0;
const newId = () => `pc_${Date.now().toString(36)}_${(counter += 1)}`;

/** link: one to check as soon as the tools are ready (a site refused it to our server). */
export function LocalDownloader({ access, link, onLinkTaken }) {
  const dl = desktop().localDownloader;
  const [tools, setTools] = useState(null); // null = looking, { ready }
  const [setup, setSetup] = useState(null); // { step, done, total } while fetching the tools
  const [jobs, setJobs] = useState([]);
  const [text, setText] = useState('');
  const jobsRef = useRef(jobs);
  jobsRef.current = jobs;

  const patch = (id, fields) => setJobs((list) => list.map((j) => (j.id === id ? { ...j, ...fields } : j)));

  useEffect(() => {
    dl.tools().then(setTools, () => setTools({ ready: false }));
    const offSetup = dl.onSetup(setSetup);
    const offProgress = dl.onProgress((e) => {
      const job = jobsRef.current.find((j) => j.id === e.id);
      if (!job) return;
      if (e.done) patch(e.id, { status: 'done', progress: 1 });
      else if (e.cancelled) patch(e.id, { status: 'cancelled' });
      else if (e.error)
        patch(e.id, {
          status: 'failed',
          error: plainReason(e.error, job.siteName),
        });
      else if (typeof e.fraction === 'number') patch(e.id, { progress: Math.max(job.progress || 0, e.fraction) });
    });
    return () => {
      offSetup();
      offProgress();
    };
  }, [dl]);

  // closing the page while something downloads would leave yt-dlp running: stop them
  useEffect(
    () => () => {
      for (const j of jobsRef.current) if (j.status === 'downloading') dl.cancel(j.id);
    },
    [dl],
  );

  const installTools = async () => {
    setSetup({ step: 'yt-dlp', done: 0, total: 0 });
    try {
      await dl.setup();
      setTools({ ready: true });
    } catch (e) {
      toast.error(plainReason(e?.message || e));
    } finally {
      setSetup(null);
    }
  };

  const siteNames = Object.fromEntries(access.sites.map((s) => [s.id, s.name]));
  const siteOn = Object.fromEntries(access.sites.map((s) => [s.id, s.on]));

  const probe = async (job) => {
    patch(job.id, { status: 'checking', error: null });
    try {
      const info = await dl.probe(job.url);
      if (!siteOn[info.site]) throw new Error(`${siteNames[info.site] || 'This site'} is switched off for the downloader right now.`);
      const options = planOptions(info, access.maxQuality);
      if (!options.length) throw new Error('This video has no downloadable versions.');
      patch(job.id, {
        status: 'ready',
        url: info.url || job.url,
        siteName: siteNames[info.site],
        title: info.title,
        thumbnail: info.thumbnail,
        duration: info.duration,
        uploader: info.uploader,
        options,
      });
    } catch (e) {
      const message = e?.message || String(e);
      patch(job.id, {
        status: 'failed',
        error: /switched off|no downloadable/.test(message) ? message : plainReason(message),
      });
    }
  };

  const check = (value) => {
    const urls = linksIn(value);
    if (!urls.length) return toast.error('That does not look like a link to a video.');
    const added = urls.slice(0, 10).map((url) => ({ id: newId(), url, status: 'checking', progress: 0 }));
    setJobs((list) => [...added, ...list]);
    setText('');
    added.forEach(probe);
  };

  const taken = useRef(null);
  useEffect(() => {
    if (!link || !tools?.ready || taken.current === link) return;
    taken.current = link;
    const job = { id: newId(), url: link, status: 'checking', progress: 0 };
    setJobs((list) => [job, ...list]);
    probe(job);
    onLinkTaken?.();
    // probe is made anew on each render; the link is what starts this
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [link, tools?.ready]);

  const start = async (job, option) => {
    const target = await chooseSaveTarget(safeName(job.title, option.ext), {
      types: [
        {
          description: option.kind === 'audio' ? 'Sound' : 'Video',
          ext: `.${option.ext}`,
        },
      ],
    });
    if (!target) return;
    patch(job.id, {
      status: 'downloading',
      progress: 0,
      error: null,
      chosen: option,
      path: target.path,
    });
    try {
      await dl.start(job.id, job.url, option.format, target.path);
    } catch (e) {
      patch(job.id, {
        status: 'failed',
        error: plainReason(e?.message || e, job.siteName),
      });
    }
  };

  if (!tools) {
    return (
      <div className="py-16 flex justify-center">
        <Loader2 className="w-5 h-5 text-white/40 animate-spin" />
      </div>
    );
  }

  if (!tools.ready) {
    const pct = setup?.total ? Math.round((setup.done / setup.total) * 100) : null;
    return (
      <div className={`${PANEL} p-5`}>
        <h2 className="text-[15px] font-semibold text-white">Set up downloads on this PC</h2>
        <p className="mt-1 text-[13px] text-white/55 max-w-xl">
          Framity needs two free tools on this computer to download and join videos: yt-dlp and FFmpeg (about 200 MB, once). They are checked against their
          published checksums and kept up to date.
        </p>
        {setup ? (
          <p className="mt-4 text-[13px] text-white/70 flex items-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin" />
            {setup.step === 'unpack' ? 'Unpacking FFmpeg…' : `Getting ${setup.step === 'ffmpeg' ? 'FFmpeg' : 'yt-dlp'}…${pct !== null ? ` ${pct}%` : ''}`}
          </p>
        ) : (
          <Button variant="primary" className="mt-4" onClick={installTools}>
            <Download /> Set up
          </Button>
        )}
      </div>
    );
  }

  const found = jobs.find((j) => j.status === 'ready' && j.open) || jobs.find((j) => j.status === 'ready');
  const rest = jobs.filter((j) => j !== found);
  const drop = (job) => setJobs((list) => list.filter((j) => j.id !== job.id));
  return (
    <>
      <LinkField
        id="pc-links"
        value={text}
        onChange={setText}
        onCheck={check}
        note={`Downloads over your own internet and saves where you choose. Up to ${access.maxQuality >= 2160 ? '4K' : `${access.maxQuality}p`} on your plan.`}
      />
      {found && (
        <div className="mt-5">
          <FoundVideo job={found} meta={[found.siteName, found.uploader, length(found.duration)].filter(Boolean).join(' · ')} onRemove={() => drop(found)}>
            <LocalChoose key={found.id} job={found} onStart={(option) => start(found, option)} />
          </FoundVideo>
        </div>
      )}
      {rest.length > 0 && (
        <List title="Downloads on this PC">
          {rest.map((job) => (
            <LocalRow
              key={job.id}
              job={job}
              onChoose={() => setJobs((list) => list.map((j) => ({ ...j, open: j.id === job.id })))}
              onCancel={() => dl.cancel(job.id)}
              onRetry={() => (job.options ? patch(job.id, { status: 'ready', error: null }) : probe(job))}
              onRemove={() => drop(job)}
            />
          ))}
        </List>
      )}
    </>
  );
}

function LocalRow({ job, onChoose, onCancel, onRetry, onRemove }) {
  const pct = Math.round((job.progress || 0) * 100);
  const moving = job.status === 'checking' || job.status === 'downloading';
  const state = {
    checking: 'Looking at the link',
    ready: 'Not downloaded yet',
    downloading: job.progress >= 0.95 ? 'Joining picture and sound' : `Downloading ${pct}%`,
    done: 'Saved to this PC',
    cancelled: 'Cancelled',
    failed: job.error || 'The download failed.',
  }[job.status];
  const action =
    job.status === 'downloading' ? <Button size="sm" onClick={onCancel}>Cancel</Button>
    : job.status === 'ready' ? <Button size="sm" onClick={onChoose}>Choose</Button>
    : job.status === 'done' && job.path ? <Button size="sm" onClick={() => desktop().revealFile(job.path)}>Show in folder</Button>
    : job.status === 'failed' || job.status === 'cancelled' ? <Button size="sm" onClick={onRetry}>Try again</Button>
    : null;
  return (
    <DownloadRow
      job={job}
      meta={[job.chosen?.label, length(job.duration)].filter(Boolean).join(' · ')}
      state={state}
      bad={job.status === 'failed'}
      progress={job.status === 'downloading' ? job.progress || 0 : null}
      action={action}
      onRemove={moving ? null : onRemove}
    />
  );
}

function LocalChoose({ job, onStart }) {
  const [quality, setQuality] = useState(job.options.find((o) => o.kind === 'video')?.id || job.options[0]?.id);
  const [confirmed, setConfirmed] = useState(false);
  const option = job.options.find((o) => o.id === quality);
  return (
    <>
      <div className="mt-5">
        <Setting label="Quality">
          <select aria-label="Quality" value={quality} onChange={(e) => setQuality(e.target.value)} className={FIELD}>
            {job.options.map((o) => (
              <option key={o.id} value={o.id}>
                {[o.label, o.codec, bytes(o.sizeBytes)].filter(Boolean).join(', ')}
              </option>
            ))}
          </select>
        </Setting>
      </div>
      <div className="mt-auto pt-5">
        <Mine checked={confirmed} onChange={setConfirmed} />
        <Button variant="primary" size="lg" className="mt-3 w-full" onClick={() => onStart(option)} disabled={!confirmed || !option}>
          <Download /> Save to this PC
        </Button>
      </div>
    </>
  );
}
