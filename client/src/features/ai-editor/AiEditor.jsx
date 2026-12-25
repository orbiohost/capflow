'use client';
/*
 * The AI Editor: one page that changes its shape. The orb is the same one in every step, large while
 * nothing has started and small beside the work.
 *   start (files, wish, style) -> working -> check (the plan) -> working -> ready
 * The address keeps the video (?v=<id>), so a reload or a link comes back to it.
 */
import dynamic from 'next/dynamic';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { AnimatePresence, LayoutGroup, motion, MotionConfig } from 'motion/react';
import { ArrowLeft, Trash2 } from 'lucide-react';
import { AI_DEFAULTS, AI_LIMITS, roleFor, styleOf } from '@framity/shared/studio/aiEditor';
import { uid } from '@framity/shared/studio/model';
import { useAuth } from '@/components/AuthProvider';
import { confirmDialog, toast } from '@/components/ui/dialogs';
import { aiApi, draftStore, kindOf, peek, sendFile, takeCarried, takeShared } from './api';
import { Making } from './Making';
import { Orb } from './Orb';
import { clock } from './parts';
import { Plan } from './Plan';
import { photoFor } from './productList';
import { Result } from './Result';
import { modelFor, Start } from './Start';
import './aiEditor.css';

// only when the server could not add the music and the preview by itself
const HiddenEditor = dynamic(() => import('@/features/studio/agent/HiddenEditor').then((m) => m.HiddenEditor), { ssr: false });

const EMPTY = { wish: '', link: '', style: 'auto', options: AI_DEFAULTS, rights: false, products: [] };
const HEAD = {
  start: ['What shall we make?', 'Add your clips, voice or product photos and say what you want. I do the edit, you keep every layer.'],
  working: ['I am on it', ''],
  check: ['Here is my plan', 'Change anything you like. Nothing is made or charged yet.'],
  ready: ['Your video is ready', ''],
  failed: ['That did not work', ''],
  cancelled: ['Stopped', 'Nothing was charged. Your files are still here.'],
};
const MODEL = 'framity:ai-model';
const readModel = () => { try { return localStorage.getItem(MODEL) || undefined; } catch { return undefined; } };
const THUMBS = 'framity:ai-thumbs';
const readThumbs = () => { try { return JSON.parse(sessionStorage.getItem(THUMBS)) || {}; } catch { return {}; } };

export function AiEditor() {
  const router = useRouter(), id = useSearchParams().get('v');
  const { user, refresh } = useAuth();
  const [home, setHome] = useState(null), [draft, setDraft] = useState(() => ({ ...EMPTY, model: readModel() })), [files, setFiles] = useState([]), [edit, setEdit] = useState(null);
  const [busy, setBusy] = useState(false), [over, setOver] = useState(false), [mood, setMood] = useState(null), [thumbs, setThumbs] = useState({}), [ask, setAsk] = useState(false);
  useEffect(() => { try { if (draft.model) localStorage.setItem(MODEL, draft.model); } catch { /* only not remembered */ } }, [draft.model]);
  const level = useRef(0), making = useRef(null), filesNow = useRef(files), notify = useRef(false);
  filesNow.current = files;

  const reload = useCallback(() => aiApi.home().then(setHome).catch((e) => toast.error(e.message)), []);
  const patch = (fid, change) => setFiles((list) => list.map((f) => (f.id === fid ? { ...f, ...change } : f)));

  /** The project the files go into, made with the first file. */
  const project = useCallback(() => (making.current ||= aiApi.create(uid('p_')).catch((e) => { making.current = null; throw e; })), []);

  const addFiles = useCallback(async (list) => {
    const now = [...filesNow.current], added = [];
    for (const file of list) {
      const kind = kindOf(file);
      if (!kind) { toast.error(`"${file.name}" can't be used. Videos, sound, JPG, PNG and WebP can.`); continue; }
      if (now.length >= AI_LIMITS.files) { toast.error(`At most ${AI_LIMITS.files} files`); break; }
      const f = { id: uid('m_'), name: file.name, kind, mime: file.type, size: file.size, duration: 0, progress: 0, role: roleFor({ kind, name: file.name }, now), file };
      now.push(f);
      added.push(f);
    }
    if (!added.length) return;
    filesNow.current = now;
    setFiles(now);
    added.forEach(async (f) => {
      const seen = await peek(f.file, f.kind);
      patch(f.id, seen);
      if (seen.thumb) setThumbs((t) => ({ ...t, [f.id]: seen.thumb }));
    });
    for (const f of added) {
      try {
        const { projectId } = await project();
        await sendFile(projectId, f.id, f.file, (progress) => patch(f.id, { progress }));
      } catch (e) { patch(f.id, { error: e.code === 'STORAGE_FULL' ? 'Your storage is full' : e.message?.slice(0, 60) || 'Could not be sent' }); }
    }
  }, [project]);

  // arriving: the draft of before, what was typed on the dashboard, files shared from the phone
  useEffect(() => {
    reload();
    setThumbs(readThumbs());
    if (id) return;
    const kept = draftStore.read(), carried = takeCarried();
    if (kept) {
      setDraft({ ...EMPTY, model: readModel(), ...kept.draft, rights: false });
      if (kept.at) { making.current = Promise.resolve(kept.at); setFiles(kept.files); }
    }
    if (carried?.wish) setDraft((d) => ({ ...d, wish: carried.wish }));
    if (carried?.files?.length) addFiles(carried.files);
    takeShared().then((shared) => shared.length && addFiles(shared));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on arrival
  }, []);
  useEffect(() => { try { sessionStorage.setItem(THUMBS, JSON.stringify(Object.fromEntries(Object.entries(thumbs).slice(-60)))); } catch { /* only pictures */ } }, [thumbs]);
  useEffect(() => {
    if (id) return;
    const sent = files.filter((f) => f.progress >= 1 && !f.error).map(({ file: _f, thumb: _t, ...f }) => ({ ...f, thumb: thumbs[f.id] }));
    if (!draft.wish && !draft.link && !sent.length) return;
    let live = true;
    Promise.resolve(making.current).catch(() => null).then((at) => live && draftStore.write({ draft: { ...draft, products: [] }, files: at ? sent : [], at }));
    return () => { live = false; };
  }, [draft, files, id, thumbs]);

  // files dropped or pasted anywhere on the page
  useEffect(() => {
    if (id) return undefined;
    let depth = 0;
    const has = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
    const on = {
      dragenter: (e) => { if (has(e)) { depth++; setOver(true); } },
      dragleave: (e) => { if (has(e) && --depth <= 0) { depth = 0; setOver(false); } },
      dragover: (e) => { if (has(e)) e.preventDefault(); },
      drop: (e) => { if (!has(e)) return; e.preventDefault(); depth = 0; setOver(false); addFiles([...e.dataTransfer.files]); },
      paste: (e) => { const list = [...(e.clipboardData?.files || [])]; if (list.length) { e.preventDefault(); addFiles(list); } },
    };
    for (const k in on) window.addEventListener(k, on[k]);
    return () => { for (const k in on) window.removeEventListener(k, on[k]); };
  }, [id, addFiles]);

  // the video of the address: read it, and again while it is being made
  useEffect(() => {
    if (!id) { setEdit(null); return undefined; }
    let live = true, timer;
    const look = async () => {
      try {
        const next = await aiApi.get(id);
        if (!live) return;
        setEdit(next);
        if (next.status === 'working') timer = setTimeout(look, document.hidden ? 5000 : 1600);
      } catch (e) {
        if (!live) return;
        if (e.status === 404) { toast.error(e.message); router.replace('/ai-editor'); } else timer = setTimeout(look, 5000);
      }
    };
    look();
    return () => { live = false; clearTimeout(timer); };
  }, [id, edit?.status, router]);

  const status = id ? edit?.status : 'start', was = useRef(status);
  useEffect(() => {
    if (was.current === 'working' && ['ready', 'check', 'failed'].includes(status)) {
      if (status === 'ready') { refresh?.(); reload(); }
      if (notify.current && document.hidden) try { new Notification(HEAD[status][0], { body: edit?.title, icon: '/icons/icon-192.png' }); } catch { /* phones only show these through a service worker */ }
    }
    was.current = status;
  }, [status, edit?.title, refresh, reload]);
  useEffect(() => { setAsk('Notification' in window && Notification.permission === 'default'); notify.current = 'Notification' in window && Notification.permission === 'granted'; }, []);

  const open = (next) => { setEdit(next); router.push(next ? `/ai-editor?v=${next.id}` : '/ai-editor'); window.scrollTo({ top: 0 }); };
  const fresh = () => { making.current = null; setFiles([]); setDraft((d) => ({ ...EMPTY, options: d.options, model: d.model })); draftStore.write(null); };
  const bodyOf = (list, extra) => ({ model: modelFor(draft, home), wish: draft.wish, link: draft.link, style: draft.style, options: draft.options, rights: draft.rights, files: list.map(({ id: fid, name, kind, role, mime, size, duration }) => ({ id: fid, name, kind, role, mime, size, duration })), ...extra });

  const start = async (direct) => {
    setBusy(true);
    try {
      const at = await project();
      const next = await aiApi.start(at.id, bodyOf(files, { direct }));
      fresh();
      open(next);
      reload();
    } catch (e) { toast.error(e.message); } finally { setBusy(false); }
  };

  /** One video per product: each gets its own project, its photo and the files that are for all. */
  const batch = async () => {
    const { products } = draft, photos = files.filter((f) => f.role === 'photo'), shared = files.filter((f) => f.role !== 'photo');
    if (files.some((f) => !f.file)) { toast.error('Add the photos again: they were lost with the reload'); return; }
    const without = products.filter((p) => !photoFor(p, photos)).length;
    if (without && !(await confirmDialog(`${without} of ${products.length} products have no photo with a matching name. Their videos will use words and colours only.`, { title: 'Go on without those photos?', confirmLabel: 'Make the videos' }))) return;
    setBusy(true);
    const batchId = uid('b_');
    let made = 0;
    try {
      for (const p of products) {
        const at = await aiApi.create(uid('p_'), batchId), photo = photoFor(p, photos);
        const own = [photo, ...shared].filter(Boolean).map((f) => ({ ...f, id: uid('m_') }));
        for (const f of own) await sendFile(at.projectId, f.id, f.file, () => {});
        await aiApi.start(at.id, bodyOf(own, { direct: true, products: [p] }));
        made++;
      }
      fresh();
      toast.success(`${made} videos are being made. They appear below, one after the other.`);
    } catch (e) { toast.error(`${made ? `${made} of ${products.length} videos were started. ` : ''}${e.message}`); } finally { setBusy(false); reload(); }
  };

  const act = async (work) => { setBusy(true); try { setEdit(await work()); } catch (e) { toast.error(e.message); } finally { setBusy(false); } };
  // while others are being made, the list below keeps itself up to date
  const waiting = !id && home?.edits?.some((e) => e.status === 'working');
  useEffect(() => { if (!waiting) return undefined; const t = setInterval(reload, 6000); return () => clearInterval(t); }, [waiting, reload]);

  if (!home) return <div className="grid place-items-center min-h-[60vh]"><Orb size={96} mood="think" /></div>;
  if (!home.on) return <div className="grid place-items-center min-h-[60vh] text-center"><div><Orb size={120} /><h1 className="mt-8 text-[24px] font-semibold">The AI Editor is coming soon</h1><p className="mt-2 text-[14px] text-white/55">It is not switched on yet.</p></div></div>;
  if (id && !edit) return <div className="grid place-items-center min-h-[60vh]"><Orb size={96} mood="think" /></div>;

  const [title, sub] = HEAD[status] || HEAD.start, big = ['start', 'working'].includes(status);
  const orbMood = over ? 'drag' : mood || (status === 'working' || busy ? 'think' : status === 'ready' ? 'done' : 'idle');
  const first = (user?.name || '').split(' ')[0];

  return (
    <MotionConfig reducedMotion="user">
      <LayoutGroup>
        <div className="aie max-w-[1080px] mx-auto pb-16">
          {id && <button type="button" className="mb-4 inline-flex items-center gap-1.5 text-[13px] text-white/50 hover:text-white" onClick={() => open(null)}><ArrowLeft className="w-4 h-4" />All AI videos</button>}
          <motion.header layout className={big ? 'flex flex-col items-center text-center' : 'flex items-center gap-5'}>
            <motion.div layout><Orb size={big ? 132 : 64} mood={orbMood} level={level} /></motion.div>
            <motion.div layout className={big ? 'mt-6' : ''}>
              <h1 className={`${big ? 'text-[30px] sm:text-[38px]' : 'text-[24px] sm:text-[28px]'} leading-tight font-semibold tracking-[-0.025em]`}>{status === 'start' && first ? `${title.replace('?', '')}, ${first}?` : title}</h1>
              {(sub || edit?.error) && <p className="mt-2 max-w-[520px] text-[14px] sm:text-[15px] leading-relaxed text-white/55">{status === 'failed' ? edit.error : sub}</p>}
              {home.testing && <p className="mt-2 text-[12px] text-brand-amber">Only admins can see this page until it is switched on in Admin, AI Editor.</p>}
            </motion.div>
          </motion.header>

          <AnimatePresence mode="wait" initial={false}>
            <motion.div key={status + (id || '')} className="mt-8" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.22 }}>
              {status === 'start' && (
                <div className="max-w-[860px] mx-auto" data-drag={over || undefined}>
                  <Start home={home} draft={draft} setDraft={setDraft} files={files} addFiles={addFiles} busy={busy} level={level} setMood={setMood}
                    setRole={(fid, role) => patch(fid, { role })} removeFile={(fid) => setFiles((l) => l.filter((f) => f.id !== fid))}
                    onStart={start} onBatch={batch} onShop={(shop) => setHome((h) => ({ ...h, shop }))} onStyles={(styles) => setHome((h) => ({ ...h, styles }))} />
                </div>
              )}
              {status === 'working' && <Making edit={edit} thumbs={thumbs} canNotify={ask} onNotify={async () => { notify.current = (await Notification.requestPermission()) === 'granted'; setAsk(false); }} onCancel={() => act(() => aiApi.cancel(id))} />}
              {status === 'check' && <Plan edit={edit} setEdit={setEdit} thumbs={thumbs} home={home} onCancel={async () => { if (await confirmDialog('This plan will be thrown away. Nothing was charged.', { title: 'Start over?', confirmLabel: 'Start over' })) { await aiApi.cancel(id).catch(() => {}); open(null); } }} />}
              {status === 'ready' && <Result key={id} edit={edit} home={home} onVersion={async (body) => { open(await aiApi.version(id, body)); reload(); }} onStyle={(s) => setHome((h) => ({ ...h, styles: [...h.styles, s] }))} onNew={() => open(null)} onFinish={() => act(() => aiApi.finish(id))} />}
              {['failed', 'cancelled'].includes(status) && <div className="flex gap-2"><button type="button" className="aie-btn aie-main" disabled={busy} onClick={() => act(() => aiApi.retry(id))}>Try again</button><button type="button" className="aie-btn" onClick={() => open(null)}>New video</button></div>}
            </motion.div>
          </AnimatePresence>

          {!id && home.edits.length > 0 && <Mine edits={home.edits} onOpen={(e) => open({ ...e, id: e.id })} onGone={reload} />}
          {edit?.result?.needsEditor && status === 'working' && <Helper id={edit.projectId} />}
        </div>
      </LayoutGroup>
    </MotionConfig>
  );
}

/** Music, sounds and the preview are made by this browser when the server has no editor free. */
function Helper({ id }) {
  return <div aria-hidden className="fixed left-0 top-0 w-px h-px overflow-hidden opacity-0 pointer-events-none"><HiddenEditor id={id} /></div>;
}

const STATE = { working: 'Being made', check: 'Plan is ready', failed: 'Did not work', cancelled: 'Stopped' };
function Mine({ edits, onOpen, onGone }) {
  return (
    <section className="mt-14" aria-labelledby="aie-mine">
      <h2 id="aie-mine" className="mb-3 text-[15px] font-semibold">My AI videos</h2>
      <ul className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
        {edits.map((e) => {
          const s = styleOf(e.style);
          return (
            <li key={e.id} className="group relative">
              <button type="button" className="aie-style w-full" onClick={() => onOpen(e)}>
                <span className="aie-pic !rounded-none !h-[150px]" style={{ background: e.cover ? `url(/api/media/${e.cover}) center / cover` : `linear-gradient(140deg, ${s.colors[0]}, ${s.colors[1]})` }}>
                  {e.status !== 'ready' && <span className="px-2.5 py-1 rounded-full bg-black/60 text-white text-[11.5px] font-medium">{STATE[e.status]}</span>}
                </span>
                <span className="block p-2.5"><span className="block truncate text-[13px] font-medium">{e.title}</span><span className="block mt-0.5 truncate text-[11.5px] text-white/45">{s.name}{e.duration > 0 && ` · ${clock(e.duration)}`}</span></span>
              </button>
              <button type="button" className="aie-icon absolute top-1.5 right-1.5 !bg-black/55 !text-white opacity-0 group-hover:opacity-100 focus:opacity-100 [@media(hover:none)]:opacity-100" aria-label={`Take ${e.title} off this list`}
                onClick={async () => { if (await confirmDialog(e.status === 'ready' ? 'It goes off this list. The video stays among your projects.' : 'It stops, and its files are deleted.', { title: 'Remove this AI video?', confirmLabel: 'Remove', danger: e.status !== 'ready' })) { await aiApi.remove(e.id).catch((x) => toast.error(x.message)); onGone(); } }}>
                <Trash2 className="w-4 h-4" />
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
