'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Check, Grid3x3, Image as ImageIcon, Loader2, Redo2, ScanLine, Undo2, UploadCloud } from 'lucide-react';
import { CaptionFontFaces } from '@/features/captions/CaptionText';
import { registerDraft } from '@/features/motion/registry';
import { cn } from '@/lib/cn';
import { designsApi } from '../api';
import { IconButton } from './controls';
import { Inspector } from './Inspector';
import { LayersPanel } from './LayersPanel';
import { BACKDROPS, FRAMES, Stage, useSample } from './Stage';
import { Timeline } from './Timeline';
import { shallow } from 'zustand/shallow';
import { useDesigner } from './store';
import './designer.css';

function StatusPill({ status, dirty, version, unpublished }) {
  if (status === 'published') {
    return (
      <span className={cn('h-5 px-2 rounded-full text-[10.5px] font-semibold flex items-center gap-1', unpublished || dirty ? 'bg-amber-400/15 text-amber-300' : 'bg-emerald-400/15 text-emerald-300')}>
        <span className="w-1.5 h-1.5 rounded-full bg-current" />
        {unpublished || dirty ? `Live v${version} · changes not published` : `Live v${version}`}
      </span>
    );
  }
  if (status === 'archived') return <span className="h-5 px-2 rounded-full text-[10.5px] font-semibold flex items-center bg-white/[0.07] text-white/55">Unpublished</span>;
  return <span className="h-5 px-2 rounded-full text-[10.5px] font-semibold flex items-center bg-white/[0.07] text-white/55">Draft</span>;
}

export function CaptionDesigner({ id }) {
  // no `time` here: playback must not re-render the whole designer every frame
  const s = useDesigner(
    (x) => ({
      design: x.design, meta: x.meta, status: x.status, dirty: x.dirty, version: x.version, playing: x.playing,
      past: x.past, future: x.future, edit: x.edit, undo: x.undo, redo: x.redo,
    }),
    shallow,
  );
  const [loadError, setLoadError] = useState(null);
  const [frame, setFrame] = useState(FRAMES[0]);
  const [backdrop, setBackdrop] = useState(BACKDROPS[0]);
  const [image, setImage] = useState(null);
  const [safeZones, setSafeZones] = useState(true);
  const [guides, setGuides] = useState(false);
  const [busy, setBusy] = useState(null); // 'save' | 'publish'
  const [notice, setNotice] = useState(null);
  const [unpublished, setUnpublished] = useState(false);
  const [panel, setPanel] = useState('settings'); // phones and tablets show one of them at a time
  const { duration } = useSample();
  const fileInput = useRef(null);

  useEffect(() => {
    let ok = true;
    designsApi.get(id).then((entry) => {
      if (!ok) return;
      useDesigner.getState().load(entry);
      setUnpublished(entry.hasUnpublishedChanges);
    }).catch((e) => ok && setLoadError(e.message));
    return () => { ok = false; };
  }, [id]);

  useEffect(() => {
    if (s.design) registerDraft(`draft:${id}`, s.design);
  }, [s.design, id]);

  const save = useCallback(async () => {
    const st = useDesigner.getState();
    if (!st.design) return null;
    setBusy('save');
    try {
      const entry = await designsApi.save(id, { design: st.design, meta: st.meta, updatedAt: st.updatedAt });
      useDesigner.setState({ updatedAt: entry.updatedAt, dirty: false, status: entry.status, version: entry.version });
      setUnpublished(entry.hasUnpublishedChanges);
      setNotice({ tone: 'ok', text: 'Saved' });
      return entry;
    } catch (e) {
      setNotice({ tone: 'error', text: e.message });
      return null;
    } finally {
      setBusy(null);
    }
  }, [id]);

  const publish = async () => {
    if (useDesigner.getState().dirty && !(await save())) return;
    setBusy('publish');
    try {
      const entry = await designsApi.publish(id);
      useDesigner.setState({ status: entry.status, version: entry.version, updatedAt: entry.updatedAt });
      setUnpublished(false);
      setNotice({ tone: 'ok', text: `Published v${entry.version}. Users see it in the template picker now.` });
    } catch (e) {
      setNotice({ tone: 'error', text: e.message });
    } finally {
      setBusy(null);
    }
  };

  useEffect(() => {
    if (!notice) return undefined;
    const t = setTimeout(() => setNotice(null), notice.tone === 'error' ? 6000 : 2400);
    return () => clearTimeout(t);
  }, [notice]);

  // playback clock
  useEffect(() => {
    if (!s.playing) return undefined;
    let raf = 0, last = performance.now();
    const tick = (now) => {
      const st = useDesigner.getState();
      let t = st.time + (now - last) / 1000;
      last = now;
      if (t > duration) {
        if (st.loop) t = 0;
        else { st.setPlaying(false); t = duration; }
      }
      st.setTime(t);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [s.playing, duration]);

  // shortcuts
  useEffect(() => {
    const onKey = (e) => {
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable;
      const mod = e.metaKey || e.ctrlKey;
      const st = useDesigner.getState();
      if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); save(); return; }
      if (typing) return;
      if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? st.redo() : st.undo(); }
      else if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); st.redo(); }
      else if (e.code === 'Space') { e.preventDefault(); st.setPlaying(!st.playing); }
      else if (e.key === 'Home') st.setTime(0);
      else if (e.key === 'ArrowRight' && !mod) st.setTime(st.time + (e.shiftKey ? 0.1 : 1 / 30));
      else if (e.key === 'ArrowLeft' && !mod) st.setTime(Math.max(0, st.time - (e.shiftKey ? 0.1 : 1 / 30)));
      else if ((e.key === 'Delete' || e.key === 'Backspace') && st.selection.kind !== 'design') {
        if (st.selection.kind === 'motion' && st.keyIndex !== null) {
          st.edit((d) => { const t = d.motion.find((m) => m.id === st.selection.id); if (t && t.keys.length > 1) t.keys.splice(st.keyIndex, 1); });
          st.selectKey(null);
        } else st.remove(st.selection.kind, st.selection.id);
      } else if (e.key === 'Escape') { st.select('design'); st.pickWord(null); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [save]);

  // don't lose work
  useEffect(() => {
    const warn = (e) => { if (useDesigner.getState().dirty) { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);

  if (loadError) {
    return (
      <div className="h-screen flex flex-col items-center justify-center gap-3 bg-[#0f0e0d] text-white">
        <p className="text-[14px] text-white/70">{loadError}</p>
        <Link href="/admin/design-studio/captions" className="text-[13px] text-brand-soft hover:underline">Back to caption styles</Link>
      </div>
    );
  }
  if (!s.design) {
    return <div className="h-screen flex items-center justify-center bg-[#0f0e0d]"><Loader2 className="w-5 h-5 text-white/40 animate-spin" /></div>;
  }

  return (
    <div className="ds-root h-dvh flex flex-col bg-[#0f0e0d] text-white font-apple antialiased">
      <CaptionFontFaces />
      {/* top bar */}
      <header className="lg:h-12 shrink-0 flex flex-wrap lg:flex-nowrap items-center gap-x-2 gap-y-1 px-2 py-1.5 lg:py-0 border-b border-white/[0.07] bg-[#141312]">
        <Link href="/admin/design-studio/captions" title="All caption styles" aria-label="All caption styles" className="w-8 h-8 max-lg:w-10 max-lg:h-10 shrink-0 rounded-[8px] flex items-center justify-center text-white/55 hover:text-white hover:bg-white/[0.07]">
          <ArrowLeft className="w-4 h-4" />
        </Link>
        <div className="max-lg:hidden w-px h-5 bg-white/[0.08]" />
        <input
          value={s.meta.name}
          onChange={(e) => s.edit((_, m) => { m.name = e.target.value.slice(0, 60); }, { merge: 'name' })}
          onBlur={(e) => !e.target.value.trim() && s.edit((_, m) => { m.name = 'Untitled style'; })}
          className="h-8 px-2 rounded-[7px] bg-transparent hover:bg-white/[0.05] focus:bg-white/[0.07] outline-none text-[13.5px] font-semibold text-white max-lg:flex-1 max-lg:min-w-0 lg:w-[220px]"
          aria-label="Design name"
        />
        <StatusPill status={s.status} dirty={s.dirty} version={s.version} unpublished={unpublished} />

        <div className="max-lg:order-last max-lg:basis-full max-lg:min-w-0 max-lg:overflow-x-auto scrollbar-none max-lg:py-1 lg:flex-1 flex items-center lg:justify-center gap-1 max-lg:gap-1.5 [&>*]:shrink-0">
          <div className="flex p-0.5 rounded-[8px] bg-white/[0.05]">
            {FRAMES.map((f) => (
              <button key={f.id} onClick={() => setFrame(f)} className={cn('h-7 max-lg:h-8 px-2.5 rounded-[6px] text-[11px] font-medium', frame.id === f.id ? 'bg-white/[0.12] text-white' : 'text-white/45 hover:text-white/80')}>{f.label}</button>
            ))}
          </div>
          <div className="w-px h-5 bg-white/[0.08] mx-1" />
          {BACKDROPS.map((b) => (
            <button key={b.id} title={b.label} onClick={() => { setBackdrop(b); setImage(null); }} aria-label={b.label} className={cn('w-6 h-6 max-lg:w-8 max-lg:h-8 rounded-[6px] ring-1 ring-inset', !image && backdrop.id === b.id ? 'ring-white/70' : 'ring-white/10 hover:ring-white/30')} style={{ background: b.css }} />
          ))}
          <IconButton icon={ImageIcon} title="Use your own image as backdrop" active={!!image} onClick={() => fileInput.current?.click()} />
          <input ref={fileInput} type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) setImage(URL.createObjectURL(f)); e.target.value = ''; }} />
          <div className="w-px h-5 bg-white/[0.08] mx-1" />
          <IconButton icon={ScanLine} title="Dummy app screen (9:16)" active={safeZones} onClick={() => setSafeZones((v) => !v)} />
          <IconButton icon={Grid3x3} title="Centre guides" active={guides} onClick={() => setGuides((v) => !v)} />
        </div>

        <div className="max-lg:basis-full max-lg:justify-end flex items-center gap-1 lg:gap-2">
        <IconButton icon={Undo2} title="Undo (Ctrl+Z)" disabled={!s.past.length} onClick={s.undo} size="md" />
        <IconButton icon={Redo2} title="Redo (Ctrl+Shift+Z)" disabled={!s.future.length} onClick={s.redo} size="md" />
        <div className="w-px h-5 bg-white/[0.08] mx-1 max-lg:ml-auto max-lg:bg-transparent" />
        <button
          onClick={save}
          disabled={busy !== null || !s.dirty}
          className="h-8 max-lg:h-10 px-3 rounded-[8px] text-[12.5px] font-medium bg-white/[0.07] hover:bg-white/[0.11] text-white disabled:opacity-40 flex items-center gap-1.5"
        >
          {busy === 'save' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : !s.dirty ? <Check className="w-3.5 h-3.5" /> : null}
          {s.dirty ? 'Save draft' : 'Saved'}
        </button>
        <button
          onClick={publish}
          disabled={busy !== null || (s.status === 'published' && !s.dirty && !unpublished)}
          className="h-8 max-lg:h-10 px-3.5 rounded-[8px] text-[12.5px] font-semibold bg-brand hover:brightness-110 text-white disabled:opacity-40 flex items-center gap-1.5"
        >
          {busy === 'publish' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <UploadCloud className="w-3.5 h-3.5" />}
          {s.status === 'published' ? 'Publish update' : 'Publish'}
        </button>
        </div>
      </header>

      <div className="flex-1 min-h-0 flex flex-col lg:flex-row">
        <aside className={cn('order-2 lg:order-none h-[42dvh] lg:h-auto lg:w-[256px] shrink-0 border-t lg:border-t-0 lg:border-r border-white/[0.07] bg-[#141312]', panel !== 'layers' && 'max-lg:hidden')}>
          <LayersPanel />
        </aside>
        <main className="flex-1 min-w-0 min-h-0 flex flex-col">
          <Stage frame={frame} backdrop={backdrop} image={image} safeZones={safeZones && frame.id === '9:16'} guides={guides} />
          <div className={cn('h-[232px] shrink-0 border-t border-white/[0.07] bg-[#141312]', panel !== 'timeline' && 'max-lg:hidden')}>
            <Timeline />
          </div>
        </main>
        <aside className={cn('order-2 lg:order-none h-[42dvh] lg:h-auto lg:w-[312px] shrink-0 border-t lg:border-t-0 lg:border-l border-white/[0.07] bg-[#141312]', panel !== 'settings' && 'max-lg:hidden')}>
          <Inspector />
        </aside>
        <nav aria-label="Panels" className="order-3 lg:hidden shrink-0 flex gap-1 p-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom))] border-t border-white/[0.07] bg-[#141312]">
          {[['layers', 'Layers'], ['settings', 'Settings'], ['timeline', 'Timeline']].map(([k, label]) => (
            <button key={k} type="button" aria-pressed={panel === k} onClick={() => setPanel(k)} className={cn('flex-1 h-10 rounded-[9px] text-[13px] font-medium', panel === k ? 'bg-white/[0.12] text-white' : 'text-white/50')}>{label}</button>
          ))}
        </nav>
      </div>

      {notice && (
        <div role="status" className={cn('fixed z-20 max-lg:w-max max-lg:max-w-[calc(100%-1.5rem)] bottom-[calc(42dvh+4.5rem)] lg:bottom-[252px] left-1/2 -translate-x-1/2 px-3.5 h-9 rounded-[10px] flex items-center text-[12.5px] shadow-xl border', notice.tone === 'error' ? 'bg-[#2a1414] border-rose-400/30 text-rose-200' : 'bg-[#1c1b1a] border-white/10 text-white/85')}>
          {notice.text}
        </div>
      )}
    </div>
  );
}
