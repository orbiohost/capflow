'use client';

import { useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Link2, Loader2, RotateCw, X } from 'lucide-react';
import { askForStorage, useUpgrade } from '@/features/billing/UpgradeDialog';
import { importsApi, MOVING } from '@/features/tools/api';
import { pickFiles } from '@/features/platform';
import { ClipPicker, clipLabel, clipShare, linksIn, refusedServer } from '@/features/tools/parts';
import { isStorageFull } from '@/lib/api';
import { importFiles } from '../../actions';
import { useOpenStudio as useStudio } from '../../store';
import { formatBytes } from '../../media';
import { syncStorage } from '../../storage';
import { Btn, Modal } from '../ui';

const POLL_MS = 2000;
const STEP = {
  checking: 'Checking the link…',
  queued: 'Waiting to start…',
  downloading: 'Downloading',
  joining: 'Joining picture and sound…',
  saving: 'Saving…',
};

/**
 * Import from link: the Video downloader, straight into this project. The video goes to the
 * project's Storage folder, and the editor takes it into Media from there (no second copy).
 * Downloads carry on when this closes; the project picks them up on its next look at the folder.
 */
export function LinkImportDialog({ onClose }) {
  const doc = useStudio((s) => s.doc);
  const [text, setText] = useState('');
  const [jobs, setJobs] = useState(null);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState(null);
  const finished = useRef(new Set());

  useEffect(() => {
    importsApi
      .list(doc.id)
      .then((list) => {
        list.filter((j) => j.status === 'done').forEach((j) => finished.current.add(j.id));
        setJobs(list.slice(0, 10));
      })
      .catch((e) => {
        setError(e.message);
        setJobs([]);
      });
  }, [doc.id]);

  // follow what is moving; a finished download is taken into Media right away
  const moving = (jobs || []).filter((j) => MOVING.has(j.status));
  useEffect(() => {
    if (!moving.length) return undefined;
    const timer = setTimeout(async () => {
      const fresh = await Promise.all(moving.map((j) => importsApi.get(j.id).catch(() => j)));
      setJobs((list) => list.map((j) => fresh.find((f) => f.id === j.id) || j));
      if (fresh.some((j) => j.status === 'done' && !finished.current.has(j.id))) {
        fresh.filter((j) => j.status === 'done').forEach((j) => finished.current.add(j.id));
        syncStorage();
      }
    }, POLL_MS);
    return () => clearTimeout(timer);
  }, [jobs]); // eslint-disable-line react-hooks/exhaustive-deps

  const replace = (job) => setJobs((list) => list.map((j) => (j.id === job.id ? job : j)));

  const check = async (value = text) => {
    const urls = linksIn(value);
    if (!urls.length) return;
    setChecking(true);
    setError(null);
    try {
      const created = await importsApi.check(urls);
      setJobs((list) => [...created, ...(list || [])]);
      setText('');
    } catch (e) {
      setError(e.message);
    } finally {
      setChecking(false);
    }
  };

  return (
    <Modal
      title="Import from link"
      onClose={onClose}
      width={600}
      footer={
        <>
          <span className="st-label mr-auto">Downloads carry on if you close this. Public videos only.</span>
          <Btn onClick={onClose}>Close</Btn>
        </>
      }
    >
      <div className="flex gap-2">
        <label className="st-media-search flex-1">
          <Link2 className="w-3.5 h-3.5 shrink-0" />
          <input
            autoFocus
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && check()}
            onPaste={(e) => {
              const pasted = e.clipboardData?.getData('text') || '';
              if (text.trim() || !linksIn(pasted).length) return;
              e.preventDefault();
              setText(pasted);
              check(pasted);
            }}
            placeholder="Paste an Instagram link"
            aria-label="Video link"
          />
        </label>
        <Btn variant="primary" disabled={checking || !text.trim()} onClick={() => check()}>
          {checking ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
          Find video
        </Btn>
      </div>
      {error && (
        <p className="st-label mt-2 flex items-center gap-1.5" style={{ color: 'var(--s-danger, #ef4444)' }}>
          <AlertCircle className="w-3.5 h-3.5" /> {error}
        </p>
      )}

      <div style={{ minHeight: 160, maxHeight: '52vh' }} className="st-scroll mt-3 -mx-1 px-1 flex flex-col gap-2">
        {jobs === null ? (
          <p className="st-label text-center mt-8">Loading…</p>
        ) : jobs.length === 0 ? (
          <p className="st-label text-center mt-8">Paste a link to bring a video into this project&apos;s Media.</p>
        ) : (
          jobs.map((job) => <Row key={job.id} job={job} doc={doc} onChange={replace} />)
        )}
      </div>
    </Modal>
  );
}

function Row({ job, doc, onChange }) {
  const { openUpgrade } = useUpgrade();
  const [busy, setBusy] = useState(false);
  const firstOpen = job.options.find((o) => !o.locked && o.kind === 'video') || job.options.find((o) => !o.locked);
  const [quality, setQuality] = useState(firstOpen?.id || '');
  const [clip, setClip] = useState(null); // null = the whole video, else { start, end } in seconds
  const [confirmed, setConfirmed] = useState(false);
  const [onTimeline, setOnTimeline] = useState(() => !doc.clips.length);

  const act = async (fn) => {
    setBusy(true);
    try {
      onChange(await fn());
    } catch (e) {
      useStudio.getState().notify(e.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const start = () =>
    act(async () => {
      for (;;) {
        try {
          const started = await importsApi.start(job.id, { quality, destination: 'project', studioId: doc.id, projectName: doc.name, onTimeline, clip });
          syncStorage(); // from now on Media shows it on its way
          return started;
        } catch (e) {
          // no room: the upgrade window; after payment the download starts by itself
          if (isStorageFull(e) && (await askForStorage(e))) continue;
          if (e.code === 'PLAN_QUALITY') openUpgrade();
          throw e;
        }
      }
    });

  // the site refused our server: the user's own copy goes straight into Media
  const importOwn = async () => {
    const files = await pickFiles({ accept: 'video/*,audio/*' });
    if (files.length) await importFiles(files);
  };

  const pct = Math.round((job.progress || 0) * 100);
  return (
    <div className="st-storage-row !items-start !cursor-default" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
      <div className="flex gap-2.5 items-start">
        <span className="st-storage-thumb shrink-0" style={{ width: 72, aspectRatio: '16 / 9' }}>
          {job.thumbnail ? <img src={job.thumbnail} alt="" referrerPolicy="no-referrer" draggable={false} /> : <Link2 className="w-4 h-4 opacity-50" />}
        </span>
        <span className="flex-1 min-w-0">
          <span className="block truncate font-medium text-[12.5px]">{job.title || job.url}</span>
          <span className="st-label block truncate">{[job.siteName, job.uploader, job.status !== 'ready' ? clipLabel(job) : null].filter(Boolean).join(' · ')}</span>
          {MOVING.has(job.status) && (
            <span className="st-label flex items-center gap-1.5 mt-1">
              <Loader2 className="w-3 h-3 animate-spin" />
              {STEP[job.status]}
              {job.status !== 'checking' ? ` · ${pct}%` : ''}
            </span>
          )}
          {job.status === 'done' && (
            <span className="st-label flex items-center gap-1.5 mt-1" style={{ color: 'var(--s-ok)' }}>
              <CheckCircle2 className="w-3 h-3" />
              {job.studioId === doc.id ? 'In this project' : job.destination === 'project' ? `Added to ${job.projectName}` : 'Downloaded'}
            </span>
          )}
          {job.status === 'failed' && (
            <span className="st-label block mt-1" style={{ color: 'var(--s-danger, #ef4444)' }}>
              {job.error || 'The download failed.'}
            </span>
          )}
          {job.status === 'cancelled' && <span className="st-label block mt-1">Cancelled.</span>}
          {job.status === 'removed' && <span className="st-label block mt-1">Removed after a copyright complaint.</span>}
        </span>
        {['checking', 'queued', 'downloading', 'joining'].includes(job.status) && (
          <Btn variant="ghost" icon size="sm" title="Cancel" disabled={busy} onClick={() => act(() => importsApi.cancel(job.id))}>
            <X className="w-3.5 h-3.5" />
          </Btn>
        )}
        {(job.status === 'failed' || job.status === 'cancelled') && (
          <Btn size="sm" disabled={busy} onClick={() => act(() => importsApi.retry(job.id))}>
            <RotateCw className="w-3 h-3" /> Try again
          </Btn>
        )}
      </div>

      {MOVING.has(job.status) && job.status !== 'checking' && (
        <div className="mt-2 h-1 rounded-full overflow-hidden" style={{ background: 'var(--s-line, rgba(255,255,255,0.1))' }}>
          <div className="h-full rounded-full transition-all duration-500" style={{ width: `${Math.max(pct, 2)}%`, background: 'var(--s-accent)' }} />
        </div>
      )}

      {refusedServer(job) && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <span className="st-label flex-1" style={{ minWidth: 180 }}>
            If you have the video file, import it here.
          </span>
          <Btn variant="primary" size="sm" onClick={importOwn}>
            Import the file
          </Btn>
        </div>
      )}

      {job.status === 'ready' && (
        <div className="mt-2.5 flex flex-col gap-2">
          <select className="st-input w-full" aria-label="Quality" value={quality} onChange={(e) => (job.options.find((o) => o.id === e.target.value)?.locked ? openUpgrade() : setQuality(e.target.value))}>
            {job.options.map((o) => (
              <option key={o.id} value={o.id}>
                {[o.label, o.sizeBytes ? formatBytes(o.sizeBytes * clipShare(clip, job.duration)) : null, o.locked ? 'needs a bigger plan' : null].filter(Boolean).join(', ')}
              </option>
            ))}
          </select>
          <ClipPicker duration={job.duration} value={clip} onChange={setClip} className="text-[12px]" style={{ '--clip-accent': 'var(--s-accent)' }} />
          <label className="st-label flex items-center gap-1.5 cursor-pointer">
            <input type="checkbox" checked={onTimeline} onChange={(e) => setOnTimeline(e.target.checked)} />
            Put it on the timeline too
          </label>
          <div className="flex flex-wrap items-center gap-2 justify-between">
            <label className="st-label flex items-center gap-1.5 cursor-pointer">
              <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
              This is my video, or I have permission to use it.
            </label>
            <Btn variant="primary" size="sm" disabled={!confirmed || !quality || busy} onClick={start}>
              {busy ? <Loader2 className="w-3 h-3 animate-spin" /> : null}
              Add to project
            </Btn>
          </div>
        </div>
      )}
    </div>
  );
}
