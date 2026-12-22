'use client';

import { useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Download, FolderOpen, Link2, Loader2, Music, RotateCw, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/dialogs';
import { chooseSaveTarget, desktop, isDesktopApp } from '@/features/platform';
import { cn } from '@/lib/cn';
import { planOptions, plainReason } from './localPlan';
import { bytes, length, linksIn, Thumb } from './parts';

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

  const check = (e) => {
    e?.preventDefault();
    const urls = linksIn(text);
    if (!urls.length) return toast.error('Paste a link to a video.');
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
      <div className="rounded-[18px] border border-white/[0.08] bg-white/[0.02] p-5">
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

  return (
    <>
      <form onSubmit={check} className="rounded-[18px] border border-white/[0.08] bg-white/[0.02] p-3 sm:p-4">
        <label htmlFor="pc-links" className="sr-only">
          Video links
        </label>
        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Link2 className="w-4 h-4 text-white/35 absolute left-3.5 top-3.5 pointer-events-none" />
            <textarea
              id="pc-links"
              rows={1}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && !e.shiftKey && check(e)}
              placeholder="https://… (paste one or more links)"
              className="w-full min-h-[44px] max-h-40 resize-y pl-10 pr-3 py-[11px] rounded-[12px] bg-black/30 border border-white/[0.1] text-[14px] text-white placeholder:text-white/30 focus:outline-none focus:border-white/30"
            />
          </div>
          <Button type="submit" variant="primary" size="lg" disabled={!text.trim()} className="shrink-0">
            <Download /> Check
          </Button>
        </div>
        <p className="mt-2.5 px-1 text-[12px] text-white/40">
          Downloads on this computer, over your own internet, and saves where you choose. Public videos only, up to{' '}
          {access.maxQuality >= 2160 ? '4K' : `${access.maxQuality}p`} on your plan.
        </p>
      </form>

      <div className="mt-7 space-y-3">
        {jobs.length ? (
          jobs.map((job) => (
            <LocalJob
              key={job.id}
              job={job}
              onStart={(option) => start(job, option)}
              onCancel={() => dl.cancel(job.id)}
              onRetry={() => (job.options ? patch(job.id, { status: 'ready', error: null }) : probe(job))}
              onRemove={() => setJobs((list) => list.filter((j) => j.id !== job.id))}
            />
          ))
        ) : (
          <p className="py-10 text-center text-[13.5px] text-white/40">Videos you download on this PC show up here until you close the page.</p>
        )}
      </div>
    </>
  );
}

function LocalJob({ job, onStart, onCancel, onRetry, onRemove }) {
  const removable = !['checking', 'downloading'].includes(job.status);
  return (
    <article className="rounded-[16px] border border-white/[0.08] bg-white/[0.015] p-3.5 sm:p-4">
      <div className="flex gap-3.5">
        <Thumb job={job} />
        <div className="min-w-0 flex-1">
          <div className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <h2 className="text-[14.5px] font-semibold text-white leading-snug line-clamp-2">{job.title || job.url}</h2>
              <p className="mt-0.5 text-[12px] text-white/45 truncate">
                {[job.siteName, job.uploader, length(job.duration), job.chosen && job.status !== 'ready' ? job.chosen.label : null].filter(Boolean).join(' · ')}
              </p>
            </div>
            {removable && (
              <button
                type="button"
                onClick={onRemove}
                title="Remove from the list"
                aria-label="Remove from the list"
                className="p-1.5 -m-1 rounded-lg text-white/35 hover:text-white hover:bg-white/[0.07]"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {job.status === 'checking' && (
            <p className="mt-3 text-[12.5px] text-white/60 flex items-center gap-1.5">
              <Loader2 className="w-3.5 h-3.5 animate-spin" /> Checking the link…
            </p>
          )}
          {job.status === 'downloading' && (
            <div className="mt-3">
              <div className="flex items-center justify-between gap-3 text-[12.5px]">
                <span className="text-white/75 flex items-center gap-1.5">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-brand-soft" />
                  {job.progress >= 0.95 ? 'Joining picture and sound…' : 'Downloading…'}
                </span>
                <span className="flex items-center gap-3">
                  <span className="text-white/45 tabular-nums">{Math.round((job.progress || 0) * 100)}%</span>
                  <button type="button" onClick={onCancel} className="text-white/55 hover:text-white">
                    Cancel
                  </button>
                </span>
              </div>
              <div className="mt-2 h-1.5 rounded-full bg-white/[0.07] overflow-hidden">
                <div className="h-full bg-brand-gradient transition-[width] duration-500" style={{ width: `${Math.round((job.progress || 0) * 100)}%` }} />
              </div>
            </div>
          )}
          {job.status === 'done' && (
            <div className="mt-3 flex flex-wrap items-center gap-2.5">
              <p className="text-[12.5px] text-emerald-300 flex items-center gap-1.5 flex-1">
                <CheckCircle2 className="w-3.5 h-3.5" /> Saved to this PC.
              </p>
              {job.path && (
                <Button size="sm" onClick={() => desktop().revealFile(job.path)}>
                  <FolderOpen /> Show in folder
                </Button>
              )}
            </div>
          )}
          {(job.status === 'failed' || job.status === 'cancelled') && (
            <div className="mt-3 flex flex-wrap items-center gap-2.5">
              <p className={cn('text-[12.5px] flex items-start gap-1.5 flex-1 min-w-[200px]', job.status === 'failed' ? 'text-rose-300' : 'text-white/50')}>
                {job.status === 'failed' && <AlertCircle className="w-3.5 h-3.5 mt-[2px] shrink-0" />}
                {job.status === 'failed' ? job.error || 'The download failed.' : 'Cancelled.'}
              </p>
              <Button size="sm" onClick={onRetry}>
                <RotateCw /> Try again
              </Button>
            </div>
          )}
        </div>
      </div>
      {job.status === 'ready' && <LocalChoose job={job} onStart={onStart} />}
    </article>
  );
}

function LocalChoose({ job, onStart }) {
  const [quality, setQuality] = useState(job.options.find((o) => o.kind === 'video')?.id || job.options[0]?.id);
  const [confirmed, setConfirmed] = useState(false);
  const option = job.options.find((o) => o.id === quality);
  return (
    <div className="mt-4 pt-4 border-t border-white/[0.06]">
      <div className="flex flex-wrap gap-2">
        {job.options.map((o) => (
          <button
            key={o.id}
            type="button"
            onClick={() => setQuality(o.id)}
            className={cn(
              'px-3 py-2 rounded-[11px] border text-left transition-colors',
              quality === o.id ? 'border-white/60 bg-white/[0.08]' : 'border-white/[0.1] hover:border-white/25',
            )}
          >
            <span className="block text-[13px] font-semibold text-white flex items-center gap-1.5">
              {o.kind === 'audio' && <Music className="w-3.5 h-3.5" />}
              {o.label}
            </span>
            <span className="block text-[11.5px] text-white/45">{[o.codec, bytes(o.sizeBytes)].filter(Boolean).join(' · ')}</span>
          </button>
        ))}
      </div>
      <div className="mt-4 flex flex-col sm:flex-row sm:items-center gap-3">
        <label className="flex items-start gap-2 text-[12.5px] text-white/65 flex-1 cursor-pointer">
          <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} className="mt-0.5 accent-[#ff6b35]" />
          This is my video, or I have permission to use it.
        </label>
        <Button variant="primary" onClick={() => onStart(option)} disabled={!confirmed || !option} className="shrink-0">
          <Download /> Save to this PC
        </Button>
      </div>
    </div>
  );
}
