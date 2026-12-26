/*
 * Convert and import: the Media converter's engine, straight into the open project. The file the user picked
 * never enters the project: only the converted one is stored (and so synced), and its temporary copy is deleted
 * as soon as it is in Media. The dialog is components/ConvertImportDialog.jsx.
 */
import { create } from 'zustand';
import { toast } from '@/components/ui/dialogs';
import { backgroundWork, keepAwake } from '@/features/platform';
import { formatOf } from '@/features/tools/convert/formats';
import { isExrFile, isHdrFile, isPdfFile, isPsdFile, isSvgFile, mediaKindOf } from './formats';
import { uid } from './model';
import { useStudio } from './store';

const S = () => useStudio.getState();
const engine = () => import('@/features/tools/convert/convert');
const inWords = async (e) => (await import('@/features/tools/convert/store')).said(e);

/** The dialog: null, or { files, folder }. */
export const useConvertImport = create(() => ({ asked: null }));
export const openConvertImport = (files, folder = '') => files?.length && useConvertImport.setState({ asked: { files: [...files], folder } });

/** Layers, vectors, 3D and moving pictures would lose what they are for: they go in as they are. */
export const staysAsIs = (file) => isPsdFile(file) || isPdfFile(file) || isSvgFile(file) || isHdrFile(file) || isExrFile(file) || !['video', 'audio', 'image'].includes(mediaKindOf(file.name, file.type));

const fileOf = (blob, name, format) => new File([blob], `${name.replace(/\.[a-z0-9]{1,5}$/i, '') || 'file'}.${formatOf(format).ext}`, { type: formatOf(format).mime, lastModified: Date.now() });

let line = Promise.resolve(); // one conversion at a time: the device's encoder does one job best

/** jobs: [{ file, info, settings }], asIs: File[]. Works on while the user edits; progress is in Media. */
export function convertAndImport({ jobs, asIs, folder }) {
  const projectId = S().doc.id, taskId = uid('task_'), stop = new AbortController();
  const items = jobs.map((job) => ({ id: uid('c_'), name: job.file.name, state: 'waiting', progress: 0 }));
  const failed = []; // { file, why }
  let shown = 0;
  const report = (now = true) => {
    if (!now && performance.now() - shown < 200) return;
    shown = performance.now();
    const n = items.filter((x) => x.state === 'done' || x.state === 'failed').length;
    S().updateTask(taskId, {
      label: jobs.length > 1 ? `Converting ${Math.min(n + 1, jobs.length)} of ${jobs.length} files` : `Converting ${items[0].name}`,
      progress: items.reduce((sum, x) => sum + (x.state === 'failed' ? 1 : x.progress), 0) / items.length,
      items: items.map((x) => ({ ...x })),
    });
  };
  // another project (or none) is open: these files belong to the one they were picked for
  const here = () => S().doc?.id === projectId;
  let left = false;
  const unsubscribe = useStudio.subscribe(() => {
    if (left || here()) return;
    left = true;
    stop.abort();
  });
  const warn = (e) => {
    e.preventDefault();
    e.returnValue = '';
  };

  const run = async () => {
    const { autoProxy, importFiles } = await import('./actions');
    if (asIs.length && here() && !stop.signal.aborted) await importFiles(asIs, folder);
    if (!jobs.length || stop.signal.aborted) return;
    const { convert, forget } = await engine();
    keepAwake(true);
    const notice = await backgroundWork('Converting').catch(() => null);
    const added = [], pictures = [];
    // (light copies wait until the end: two encoders at once can run a small device out of memory)
    const take = async (files) => {
      const got = await importFiles(files, folder, { light: false });
      added.push(...got);
      return got.length;
    };
    try {
      for (const [i, { file, info, settings }] of jobs.entries()) {
        if (stop.signal.aborted) break;
        const item = items[i];
        item.state = 'converting';
        report();
        let blob = null;
        try {
          blob = await convert(file, {
            info, settings, trim: null, signal: stop.signal,
            onProgress: (p) => {
              item.progress = Math.min(1, p);
              report(false);
              notice?.update?.((i + item.progress) / jobs.length);
            },
          });
          if (stop.signal.aborted) break;
          const made = fileOf(blob, file.name, settings.format);
          item.state = 'processing';
          report();
          // (pictures go in together, so numbered ones can still become one image sequence)
          if (formatOf(settings.format).kind === 'image') pictures.push(made);
          else if (!(await take([made]))) throw new Error('The converted file could not be opened.');
          item.state = 'done';
          item.progress = 1;
        } catch (e) {
          if (stop.signal.aborted) break;
          console.warn('[convert and import]', e);
          item.state = 'failed';
          failed.push({ file, why: await inWords(e) });
        } finally {
          if (blob) await forget(blob); // the temporary copy
        }
        report();
      }
      if (pictures.length && here()) await take(pictures);
    } finally {
      keepAwake(false);
      notice?.done?.();
      if (here()) added.forEach(autoProxy);
    }
    return added.length;
  };

  if (jobs.length) {
    S().addTask({ id: taskId, kind: 'import', label: 'Converting', progress: 0, items: [], cancel: () => stop.abort() });
    report();
    window.addEventListener('beforeunload', warn);
  }
  const work = line.then(run).catch(async (e) => {
    console.warn('[convert and import]', e);
    const why = await inWords(e);
    if (here()) S().notify(why, 'error');
  }).finally(() => {
    unsubscribe();
    window.removeEventListener('beforeunload', warn);
    S().removeTask(taskId);
  });
  line = work;
  return work.then(async (n) => {
    if (left) return toast.info('Converting stopped because the project was closed. Files that were not ready are not in it.');
    if (n) S().notify(`${n} converted ${n === 1 ? 'file is' : 'files are'} in Media`);
    if (!failed.length || !here()) return undefined;
    const { askConfirm } = await import('./components/ui');
    const one = failed.length === 1;
    const yes = await askConfirm({
      title: one ? `“${failed[0].file.name}” could not be converted` : `${failed.length} files could not be converted`,
      message: `${failed.slice(0, 5).map((f) => (one ? f.why : `• ${f.file.name}: ${f.why}`)).join('\n')}\n\nImport the original${one ? '' : 's'} instead?`,
      confirmLabel: one ? 'Import the original' : 'Import the originals',
    });
    if (yes && here()) await (await import('./actions')).importFiles(failed.map((f) => f.file), folder);
    return undefined;
  });
}
