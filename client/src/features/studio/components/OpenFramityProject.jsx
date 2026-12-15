'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { editorApi } from '@/features/captions/editor/api';
import { fetchFramityProject, fetchProjectStatus, findStudioEdit, isProcessing, openInStudio, statusLabel } from '../framity';
import { useStudio } from '../store';
import { StudioLoading } from './StudioLoading';
import '../studio.css';
import '../advanced/advanced.css';
import '../refresh.css';
import '../ui-kit/tokens.css';
import '../ui-kit/ui-kit.css';

/**
 * Loading screen between "open project" and the Studio: waits for transcription to finish,
 * downloads the video to this device the first time, then hands over to /studio/<id>.
 */
export function OpenFramityProject({ capflowId }) {
  const router = useRouter();
  const theme = useStudio((s) => s.prefs.theme);
  const [state, setState] = useState({ label: 'Loading project', progress: null });
  const [title, setTitle] = useState(null);
  const [error, setError] = useState(null);
  const [failed, setFailed] = useState(false); // transcription failed on the server (can be retried)

  useEffect(() => {
    const controller = new AbortController();
    let timer = 0;
    (async () => {
      // already edited, here or on another device: open that edit, never a second copy
      try {
        const existing = await findStudioEdit(capflowId);
        if (existing) return router.replace(`/studio/${existing}`);
      } catch {} // offline: the poll below shows the error

      let polls = 0;
      let titled = false;
      const poll = async () => {
        try {
          // the light status call while the worker is busy; the full project (with its transcript) once
          if (!titled || polls % 15 === 0) {
            const p = await fetchFramityProject(capflowId);
            titled = true;
            setTitle(p.title || null);
          }
          const s = await fetchProjectStatus(capflowId);
          if (s.status === 'error') {
            setFailed(true);
            setError(s.errorMessage || 'Transcription failed for this file.');
            return;
          }
          if (isProcessing(s.status)) {
            setState({ label: statusLabel(s.status), progress: s.progress, detail: s.message });
            timer = setTimeout(poll, polls++ < 10 ? 1000 : 2000);
            return;
          }
          const project = await fetchFramityProject(capflowId);
          setTitle(project.title || null);
          const id = await openInStudio(project, (label, progress) => setState({ label, progress }), controller.signal);
          router.replace(`/studio/${id}`);
        } catch (e) {
          if (e.name === 'AbortError') return;
          setError(e.status === 401 ? 'Please sign in to open this project.' : e.status === 404 ? 'This project was not found.' : e.message);
        }
      };
      poll();
    })();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [capflowId, router]);

  if (!error) {
    return <StudioLoading theme={theme} name={title} label={state.label} progress={state.progress} detail={state.detail} note="The first time a project opens, its video is saved on this device, so editing and reopening are instant." />;
  }
  return (
    <div className="studio fixed inset-0 z-30 flex items-center justify-center" data-theme={theme}>
      <div className="st-panel p-6 w-[360px] text-center">
        <p className="mb-4">{error}</p>
        <div className="flex gap-2 justify-center">
          {failed && (
            <button type="button" className="st-btn" onClick={async () => {
              try {
                await editorApi.retryTranscription(capflowId);
                window.location.reload();
              } catch (e) {
                setError(e.message);
              }
            }}>Try again</button>
          )}
          <Link href="/projects" className="st-btn primary">Back to projects</Link>
        </div>
      </div>
    </div>
  );
}
