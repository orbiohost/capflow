'use client';

import { useState } from 'react';
import { CheckCircle2, Download, FolderOpen, Loader2, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/dialogs';
import { askForStorage } from '@/features/billing/UpgradeDialog';
import { pickFiles } from '@/features/platform';
import { storageApi } from '@/features/storage/api';
import { isStorageFull } from '@/lib/api';
import { onWindows } from './parts';

/** The importer keeps its files in a Storage folder of this name (server/api/src/lib/imports.js). */
const FOLDER = 'Downloads';

async function downloadsFolder() {
  const { folders } = await storageApi.list();
  return folders.find((f) => f.kind !== 'project' && f.name === FOLDER) || storageApi.createFolder(FOLDER);
}

/**
 * What to do when a site refuses our server: on any device, get the file and upload it here; on
 * Windows, also the app, which downloads over the user's own internet.
 * onRunHere: set inside that app, checks the same link on this PC.
 */
export function RefusedHelp({ job, windowsApp, onRunHere }) {
  const [progress, setProgress] = useState(null); // null = not uploading, else 0..1
  const [saved, setSaved] = useState(null);

  const upload = async () => {
    const [file] = await pickFiles({ accept: 'video/*,audio/*', multiple: false });
    if (!file) return;
    setProgress(0);
    try {
      const folder = await downloadsFolder();
      for (;;) {
        try {
          setSaved(await storageApi.upload(folder.id, file, setProgress));
          return;
        } catch (e) {
          // no room: the upgrade window, and after payment the same upload carries on
          if (!isStorageFull(e)) throw e;
          if (!(await askForStorage(e))) return;
        }
      }
    } catch (e) {
      toast.error(e.message);
    } finally {
      setProgress(null);
    }
  };

  if (saved) {
    return (
      <div className="mt-3.5 flex flex-wrap items-center gap-2.5">
        <p className="text-[12.5px] text-emerald-300 flex items-center gap-1.5 flex-1 min-w-[200px]">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" /> Uploaded to Storage › {FOLDER}
        </p>
        <Button size="sm" href="/storage">
          <FolderOpen /> Open Storage
        </Button>
      </div>
    );
  }

  return (
    <div className="mt-3.5 rounded-[12px] border border-white/[0.08] bg-white/[0.03] p-3">
      <p className="text-[12.5px] leading-relaxed text-white/60">
        If you have the video file, upload it here. If the video is yours, {job.siteName || 'the site'} may let you save it from your own account.
      </p>
      <div className="mt-2.5 flex flex-wrap gap-2">
        {onRunHere && (
          <Button size="sm" variant="primary" onClick={onRunHere} title="Over your own internet, saved where you choose">
            <Download /> Download on this PC
          </Button>
        )}
        <Button size="sm" variant={onRunHere ? undefined : 'primary'} onClick={upload} disabled={progress !== null}>
          {progress !== null ? <Loader2 className="animate-spin" /> : <Upload />}
          {progress !== null ? `Uploading… ${Math.round(progress * 100)}%` : 'Upload the file'}
        </Button>
      </div>
      {windowsApp && onWindows() && (
        <p className="mt-2.5 text-[12px] text-white/45">
          Or use the{' '}
          <a href={windowsApp} target="_blank" rel="noreferrer" className="text-white/75 underline underline-offset-2 hover:text-white">
            Framity app for Windows
          </a>
          : it downloads over your own internet, which usually works for these videos.
        </p>
      )}
    </div>
  );
}
