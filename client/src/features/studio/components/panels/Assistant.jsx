'use client';
/*
 * The Assistant: write or say what should change and it is changed, on this project. The work is done
 * on the server (server/api/src/lib/ai/assistant.js) and arrives here like the edits of any AI
 * assistant; "Undo" goes back to the checkpoint made before the request. The conversation is kept
 * with the project, so a request that runs is found again after a reload.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowUp, Check, ChevronDown, Clock, Cloud, Film, FolderOpen, Layers, Loader2, Mic, MousePointer2, NotebookText, Paperclip, Plus, RotateCcw, Shuffle, Square, SquarePen, Upload, X } from 'lucide-react';
import { api } from '@/lib/api';
import { backTo } from '@framity/shared/studio/checkpoint';
import { notifyUsageChanged } from '@/components/AuthProvider';
import { Orb } from '@/features/ai-editor/Orb';
import { aiApi } from '@/features/ai-editor/api';
import { startRecording } from '@/features/ai-editor/record';
import { CAPTIONS_ID } from '../../captions';
import { useOpenStudio, useStudio } from '../../store';
import { compAt } from '../../advanced/comp';
import { finishMedia, importFiles, playback } from '../../actions';
import { MEDIA_ACCEPT_3D } from '../../formats';
import { formatTime } from '../../model';
import { fetchMissing, syncCurrent } from '../../sync';
import { useT } from '../../i18n';
import { pickMedia } from '../MediaPicker';
import { openMenu, pickFiles } from '../ui';
import { StorageImportDialog } from './StorageImport';
import { DesignNotes } from './DesignNotes';

const S = () => useStudio.getState();
const Open = () => useOpenStudio.getState();

/** What to offer, for what is selected. */
const IDEAS = {
  text: ['Make this bigger and bolder', 'Animate this letter by letter', 'Give this a glow', 'Write this shorter'],
  footage: ['Add a slow zoom to this', 'Give this a warm film look', 'Put this in slow motion', 'Blur the background of this'],
  sound: ['Make this quieter', 'Fade this in and out', 'Lower this when someone speaks'],
  layer: ['Make this bounce in', 'Let this move a little all the time', 'Give this a soft shadow'],
  captions: ['Make the captions bigger', 'Highlight the important words', 'Move the captions higher'],
  comp: ['Make everything in here move in one after the other', 'Give this composition a cleaner look', 'Change the colours in here to match the video'],
};
/** Nothing is selected: what this video still misses, then what fits what it has. */
function ideasFor(doc) {
  const has = (test) => doc.clips.some(test), footage = doc.clips.filter((c) => c.kind === 'video' || c.kind === 'image'), text = has((c) => c.kind === 'text'), music = has((c) => c.kind === 'audio'), spoken = doc.captions?.segments?.length > 0;
  if (!doc.clips.length) return ['Make a 10 second intro with my name', 'Make a countdown from 5', 'Make a sale poster that moves'];
  return [
    !text && 'Add a title that fits this video',
    spoken && 'Show the most important words large',
    spoken && 'Cut the pauses and add small zooms',
    footage.length > 1 && !has((c) => c.transitionIn) && 'Give every cut a smooth transition',
    !music && 'Add calm music, quiet',
    text && 'Animate all titles, one after the other',
    !has((c) => c.kind === 'motion') && 'Add a follow button at the end',
    music && 'Make the music a little quieter',
    text && 'Make the titles bigger and bolder',
    footage.length > 0 && 'Give all of it a warm film look',
  ].filter(Boolean);
}
const kindOf = (clip) => (clip.kind === 'text' ? 'text' : clip.kind === 'audio' ? 'sound' : ['video', 'image', 'gif'].includes(clip.kind) ? 'footage' : 'layer');
const MODES = [['auto', 'Auto', 'The right one for each request'], ['lite', 'Lune Lite', 'Everyday changes, uses the fewest credits'], ['high', 'Lune High', 'Large or difficult changes. It looks at the picture and uses more credits']];
const credits = (n, t) => `${Math.round(n)} ${t(n === 1 ? 'credit' : 'credits')}`;
const OTHER = 'Another way than before:';
const MODEL = { lite: 'Lune Lite', high: 'Lune High' };
const isOver = (r) => r.status !== 'working' && r.status !== 'ask';
const PHASES = [['look', 'Looking'], ['plan', 'Planning'], ['edit', 'Editing'], ['check', 'Checking']];
const drafts = new Map(); // what was typed, per project, while the panel is closed

export function Assistant() {
  const t = useT();
  const id = useStudio((s) => s.doc?.id);
  const saved = useStudio((s) => s.prefs.assistantMode || 'auto');
  const [talk, setTalk] = useState(null), [home, setHome] = useState(null), [problem, setProblem] = useState('');
  const [text, setText] = useState(() => drafts.get(id) || ''), [busy, setBusy] = useState(false), [failed, setFailed] = useState(null);
  const [rec, setRec] = useState(null), [hearing, setHearing] = useState(false), [level, setLevel] = useState(0);
  const [files, setFiles] = useState([]), [storage, setStorage] = useState(false), [notes, setNotes] = useState(false);
  const end = useRef(null), box = useRef(null), here = useRef(true);
  const about = useAbout();
  // Free has Lune Lite only (the server checks it too); the names of before 2026-12 still count
  const named = { quick: 'lite', smart: 'high' }[saved] || saved, mode = home?.high === false ? 'lite' : named;
  const running = talk?.find((r) => !isOver(r));

  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);
  useEffect(() => { drafts.set(id, text); }, [id, text]);
  const load = useCallback(async () => {
    setProblem('');
    try {
      const { talk: rows, ...rest } = await api(`/api/ai/assist?project=${encodeURIComponent(id)}`);
      if (!here.current) return;
      setTalk(rows);
      setHome(rest);
    } catch (e) { if (here.current) setProblem(e.message); }
  }, [id]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }); }, [talk, busy, failed]);
  useEffect(() => { const el = box.current; if (el) { el.style.height = 'auto'; el.style.height = `${Math.min(180, el.scrollHeight)}px`; } }, [text]);

  const put = useCallback((r) => setTalk((l) => (l?.some((x) => x.id === r.id) ? l.map((x) => (x.id === r.id ? r : x)) : [...(l || []), r])), []);
  const watching = running?.id;
  useEffect(() => {
    if (!watching) return undefined;
    let live = true, timer, misses = 0;
    const look = async () => {
      try {
        const { request } = await api(`/api/ai/assist/${watching}`);
        if (!live) return;
        misses = 0;
        put(request);
        if (isOver(request)) {
          if (request.credits) notifyUsageChanged();
          api(`/api/ai/assist?project=${encodeURIComponent(id)}`).then(({ talk: _t, ...rest }) => here.current && setHome(rest)).catch(() => {});
          return;
        }
        timer = setTimeout(look, 900);
      } catch (e) {
        if (!live) return;
        if (e.status === 404 || ++misses > 8) { setTalk((l) => l.map((x) => (x.id === watching ? { ...x, status: 'failed', error: e.message } : x))); } else timer = setTimeout(look, 2500);
      }
    };
    timer = setTimeout(look, 500);
    return () => { live = false; clearTimeout(timer); };
  }, [watching, id, put]);

  /** "+": files for this request, from here, the project or Storage. They are shown as chips over the field. */
  const give = (list) => setFiles((was) => [...was, ...list.filter((m) => m && !was.some((x) => x.id === m.id))].slice(0, 10));
  const attach = (e) => openMenu(e, [
    { label: t('From this device'), icon: Upload, onClick: async () => { const picked = await pickFiles({ accept: MEDIA_ACCEPT_3D, multiple: true }); if (picked?.length) give((await importFiles(picked)) || []); } },
    { label: t('From Storage'), icon: Cloud, onClick: () => setStorage(true) },
    { label: t('From this project'), icon: FolderOpen, onClick: async () => give([await pickMedia({ title: t('Which file is it about?'), confirmLabel: t('Add') })]) },
  ]);
  const send = async (wish, how = mode) => {
    const ask = wish.trim();
    if (!ask || running || busy || !home) return;
    setBusy(true);
    setFailed(null);
    setText('');
    try {
      S().flushEdits();
      await syncCurrent({ auto: true }); // it works on the server's copy: that has to be this one
      const { request } = await api('/api/ai/assist', { method: 'POST', body: { projectId: id, text: ask, mode: how, selected: about.ids, time: Open().time, comp: about.comp?.id, range: about.range, files: files.map((m) => m.id) } });
      setFiles([]);
      put(request);
    } catch (e) {
      setFailed({ text: ask, error: e.message, more: e.code === 'CREDITS' || e.status === 402 ? 'Get more credits' : e.code === 'UPGRADE' ? 'See the plans' : '' });
      setText(ask);
    } finally { setBusy(false); }
  };
  const undo = async (r) => {
    setBusy(true);
    try {
      const { doc: then, media } = await api(`/api/studio/projects/${encodeURIComponent(id)}/checkpoints/${r.checkpoint}`);
      await fetchMissing(then, media);
      if (S().doc?.id !== id) return;
      S().flushEdits();
      S().restore(backTo(S().doc, then));
      finishMedia();
      put({ ...r, undone: true });
      await api(`/api/ai/assist/${r.id}/undone`, { method: 'POST' }).catch(() => {}); // (before the next request is read)
      return true;
    } catch (e) { S().notify(e.message, 'error'); return false; } finally { setBusy(false); }
  };
  // (the words stay the user's own; the server tells the model what was undone)
  const again = useRef(null);
  again.current = send;
  const another = async (r) => { if (await undo(r)) setTimeout(() => again.current(r.text.startsWith(OTHER) ? r.text : `${OTHER} ${r.text}`)); };
  const fresh = async () => {
    try {
      await api(`/api/ai/assist?project=${encodeURIComponent(id)}`, { method: 'DELETE' });
      setTalk([]);
      setFailed(null);
      box.current?.focus();
    } catch (e) { S().notify(e.message, 'error'); }
  };
  const stop = (r) => api(`/api/ai/assist/${r.id}`, { method: 'DELETE' }).catch((e) => S().notify(e.message, 'error'));
  const speak = async () => {
    if (rec) {
      setRec(null);
      setHearing(true);
      try {
        const said = await aiApi.listen(await rec.stop());
        if (said) setText((v) => (v ? `${v} ${said}` : said).slice(0, 1000)); else S().notify('I heard nothing. Try again a little closer to the microphone.');
        box.current?.focus();
      } catch (e) { S().notify(e.message, 'error'); } finally { setHearing(false); }
      return;
    }
    if (S().playing) S().setPlaying(false);
    try { setRec(await startRecording({ onLevel: (v) => here.current && setLevel(v), onEnd: () => stopRec.current?.() })); } catch (e) { S().notify(e.message, 'error'); }
  };
  const stopRec = useRef(null), recRef = useRef(null);
  stopRec.current = speak;
  recRef.current = rec;
  useEffect(() => () => recRef.current?.cancel(), []);

  /** Go to what a step changed. */
  const show = (s) => {
    const open = compAt(S().doc, S().compPath).chain.at(-1)?.compId || null;
    if ((s.comp || null) !== open) S().setCompPath(s.comp ? [s.comp] : []);
    const clip = Open().doc.clips.find((c) => c.id === s.clip);
    if (clip) Open().select([clip.id]);
    const time = clip ? (s.time >= clip.start && s.time < clip.start + clip.duration ? s.time : clip.start + Math.min(0.5, clip.duration / 2)) : s.time;
    if (Number.isFinite(time)) playback.seek(time);
  };

  if (problem) return <div className="st-as"><div className="st-as-hi"><p>{problem}</p><button type="button" className="st-as-idea" onClick={load}>{t('Try again')}</button></div></div>;
  const last = talk?.findLast((r) => isOver(r) && r.changed > 0 && r.checkpoint && !r.undone);
  const canUndo = last && !talk.slice(talk.indexOf(last) + 1).some((r) => r.changed > 0 && !r.undone);
  const left = !home ? '' : home.unlimited ? '' : credits(home.left, t) + ` ${t('left')}`;

  return (
    <div className="st-as">
      <div className="st-as-top">
        <button type="button" className="st-as-act" onClick={() => setNotes(true)} title={t('What the AI knows about this project, and your own rules')}><NotebookText className="w-3.5 h-3.5" />{t('Design notes')}</button>
        {talk?.length > 0 && !running && <button type="button" className="st-as-act" onClick={fresh}><SquarePen className="w-3.5 h-3.5" />{t('New conversation')}</button>}
      </div>
      {notes && <DesignNotes id={id} onClose={() => setNotes(false)} />}
      {storage && <StorageImportDialog onAdded={give} onClose={() => setStorage(false)} />}
      <div className="st-as-talk st-scroll" aria-live="polite" aria-busy={!talk}>
        {talk && !talk.length && !busy && (
          <div className="st-as-hi">
            <Orb size={76} mood={rec ? 'listen' : 'idle'} />
            <b>{t('What should change?')}</b>
            <p>{t('Say it in your own words. Select a clip first to talk about that one.')}</p>
          </div>
        )}
        {talk?.map((r) => (
          <Exchange key={r.id} r={r} t={t} show={show} high={home?.high} onHigh={() => send(r.text, 'high')} onStop={() => stop(r)}
            onGo={() => { put({ ...r, status: 'working' }); api(`/api/ai/assist/${r.id}/go-on`, { method: 'POST' }).catch((e) => S().notify(e.message, 'error')); }}
            latest={r === last} undo={canUndo && r === last ? (
              <>
                <button type="button" className="st-as-act" disabled={busy || !!running} onClick={() => undo(r)}><RotateCcw className="w-3.5 h-3.5" />{t('Undo')}</button>
                <button type="button" className="st-as-act" disabled={busy || !!running} title={t('Undo this and do it differently')} onClick={() => another(r)}><Shuffle className="w-3.5 h-3.5" />{t('Try another way')}</button>
              </>
            ) : null} />
        ))}
        {busy && !running && text === '' && <div className="st-as-work"><Orb size={26} mood="think" /><span>{t('Saving your project')}…</span></div>}
        {failed && <div className="st-as-msg" data-who="ai" data-bad>{failed.error}{failed.more && <Link href="/billing" className="st-as-undo">{t(failed.more)}</Link>}</div>}
        <span ref={end} />
      </div>

      {!running && talk && !text && (
        <div className="st-as-ideas" data-talk={talk.length > 0 || undefined} aria-label={t('Ideas')}>
          {(about.kind === 'none' ? about.ideas : IDEAS[about.kind]).slice(0, talk.length ? 2 : 4).map((x) => <button key={x} type="button" className="st-as-idea" disabled={busy} onClick={() => send(t(x))}>{t(x)}</button>)}
        </div>
      )}

      <form className="st-as-box" onSubmit={(e) => { e.preventDefault(); send(text); }}>
        {(about.chips.length > 0 || files.length > 0) && (
          <div className="st-as-about">
            {about.chips.map(({ key, Icon, label, off }) => <span key={key} title={label}><Icon className="w-3 h-3 shrink-0" /><i>{label}</i><button type="button" aria-label={`${t('Not about')} ${label}`} onClick={off}><X className="w-3 h-3" /></button></span>)}
            {files.map((m) => <span key={m.id} title={m.name}><Paperclip className="w-3 h-3 shrink-0" /><i>{m.name}</i><button type="button" aria-label={`${t('Not with')} ${m.name}`} onClick={() => setFiles(files.filter((x) => x !== m))}><X className="w-3 h-3" /></button></span>)}
          </div>
        )}
        <textarea ref={box} value={text} rows={2} maxLength={1000} placeholder={rec ? t('Listening…') : t('What should change?')} aria-label={t('What should change?')} onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(text); } }} />
        <div className="st-as-row">
          <button type="button" className="st-btn ghost icon" disabled={!!running || !home} aria-label={t('Add files')} title={t('Add files')} onClick={attach}><Plus className="w-4 h-4" /></button>
          <select value={mode} aria-label={t('AI model')} title={t(MODES.find(([v]) => v === mode)[2])} onChange={(e) => S().setPref('assistantMode', e.target.value)}>
            {MODES.filter(([v]) => v !== 'auto' || home?.high !== false).map(([v, l, tip]) => { const locked = v === 'high' && home?.high === false; return <option key={v} value={v} disabled={locked} title={t(tip)}>{t(l)}{locked ? ` · ${t('paid plans')}` : ''}</option>; })}
          </select>
          <span className="st-as-left" title={home && !home.unlimited ? `${t(home.high ? 'Lune Lite usually takes 1 to 5 credits, Lune High 15 to 40.' : 'A change usually takes 1 to 5 credits.')}${home.high ? ` ${t('It asks before it uses more than')} ${home.askAt}.` : ''}` : undefined}>{left}</span>
          <button type="button" className="st-btn ghost icon" data-rec={rec ? '' : undefined} style={rec ? { '--level': level } : undefined} disabled={hearing || !!running || !home} aria-label={rec ? t('Stop recording') : t('Speak instead of typing')} title={rec ? t('Stop recording') : t('Speak instead of typing')} onClick={speak}>
            {hearing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : rec ? <Square className="w-3.5 h-3.5 fill-current" /> : <Mic className="w-3.5 h-3.5" />}
          </button>
          {running ? <button type="button" className="st-btn icon" aria-label={t('Stop')} title={t('Stop')} onClick={() => stop(running)}><Square className="w-3 h-3 fill-current" /></button> : <button className="st-btn primary icon" aria-label={t('Send')} title={t('Send')} disabled={!text.trim() || busy || !home}>{busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ArrowUp className="w-3.5 h-3.5" />}</button>}
        </div>
      </form>
    </div>
  );
}

/** After "this is a job for Lune High": do it with that, or see the plans that have it. */
const NextStep = ({ high, t, onHigh }) => (high ? <button type="button" className="st-as-undo" onClick={onHigh}>{t('Do it with Lune High')}</button> : <Link href="/billing" className="st-as-undo">{t('See the plans')}</Link>);

const shots = new Map(); // request -> [before, after], as pictures

// pictures come a moment after the answer: whoever was at its end still sees Undo below them
const stay = (e) => { const el = e.currentTarget.closest('.st-as-talk'); if (el && el.scrollHeight - el.scrollTop - el.clientHeight < 260) el.scrollTop = el.scrollHeight; };

/** The moment that shows the change, before it and now. Drawn here from the checkpoint, so it costs nothing. */
function BeforeAfter({ r, now, t }) {
  const [pair, setPair] = useState(() => shots.get(r.id) || null), [busy, setBusy] = useState(false), [off, setOff] = useState(false);
  const id = useStudio((s) => s.doc?.id), working = useRef(false);
  const make = useCallback(async () => {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    try {
      const { doc: then, media } = await api(`/api/studio/projects/${encodeURIComponent(id)}/checkpoints/${r.checkpoint}`);
      await fetchMissing(then, media);
      const { captureFrames } = await import('../../agent/capture');
      const one = async (doc) => { const p = await captureFrames(doc, { times: [r.moment], size: 420 }); return `data:${p.mimeType};base64,${p.image}`; };
      const before = await one(then), after = await one(S().doc);
      if (S().doc?.id !== id) return;
      shots.set(r.id, [before, after]);
      setPair([before, after]);
    } catch { setOff(true); } finally { working.current = false; setBusy(false); }
  }, [id, r]);
  // by itself for the newest one, where there is power to spare; else on request
  useEffect(() => {
    if (!now || shots.has(r.id) || matchMedia('(pointer: coarse)').matches) return undefined;
    const timer = setTimeout(make, 1200); // the change arrives in the editor first
    return () => clearTimeout(timer);
  }, [now, make, r.id]);
  if (off || (!pair && !now)) return null;
  if (!pair) return <button type="button" className="st-as-act" disabled={busy} onClick={make}>{busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Film className="w-3.5 h-3.5" />}{t('Before and after')}</button>;
  return (
    <button type="button" className="st-as-pair" title={t('Show it')} onClick={() => playback.seek(r.moment)}>
      {pair.map((src, i) => <span key={i}><img src={src} alt={t(i ? 'After' : 'Before')} onLoad={now ? stay : undefined} /><em>{t(i ? 'After' : 'Before')}</em></span>)}
    </button>
  );
}

/** Where it is: looking, planning, editing, checking. */
function Progress({ phase, t }) {
  const at = Math.max(0, PHASES.findIndex(([id]) => id === phase));
  return <ol className="st-as-phases">{PHASES.map(([id, name], i) => <li key={id} data-on={i === at || undefined} data-done={i < at || undefined} aria-current={i === at ? 'step' : undefined}>{t(name)}</li>)}</ol>;
}

/** One request and what became of it. */
function Exchange({ r, t, show, undo, latest, onStop, onGo, high, onHigh }) {
  const [all, setAll] = useState(false);
  const works = r.status === 'working', done = r.steps.filter((s) => s.done && (works || s.clip || Number.isFinite(s.time))), steps = works ? r.steps.slice(-4) : all ? done : done.slice(0, 4);
  return (
    <>
      <div className="st-as-msg" data-who="user">{r.text}</div>
      {works && (
        <div className="st-as-work">
          <div><Orb size={26} mood="think" /><Progress phase={r.phase} t={t} /><button type="button" className="st-btn ghost sm" onClick={onStop}>{t('Stop')}</button></div>
        </div>
      )}
      {works && r.plan?.length > 0 && <ol className="st-as-plan">{r.plan.map((p) => <li key={p}>{p}</li>)}</ol>}
      {r.status === 'ask' && (
        <div className="st-as-msg st-as-ask" data-who="ai">
          <p>{`${t('This is a bigger change. So far it has used')} ${credits(r.ask.used, t)}. ${t('To finish it may take up to')} ${credits(r.ask.most, t)} ${t('in total.')}`}</p>
          <div><button type="button" className="st-btn primary sm" onClick={onGo}>{t('Go on')}</button><button type="button" className="st-btn sm" onClick={onStop}>{t('Stop here')}</button></div>
        </div>
      )}
      {isOver(r) && <div className="st-as-msg" data-who="ai" data-bad={r.status === 'failed' || undefined}>{r.status === 'failed' ? r.error : r.reply}</div>}
      {isOver(r) && r.changed > 0 && !r.undone && r.checkpoint && Number.isFinite(r.moment) && <BeforeAfter r={r} now={latest} t={t} />}
      {steps.length > 0 && (
        <ul className="st-as-steps">
          {steps.map((s, i) => {
            const busy = works && i === steps.length - 1 && !s.done, can = !busy && (s.clip || Number.isFinite(s.time));
            const inside = <>{busy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Check className="w-3 h-3" />}<span>{s.text}</span>{can && Number.isFinite(s.time) && <time>{formatTime(s.time)}</time>}</>;
            return <li key={`${i}${s.text}`}>{can ? <button type="button" title={t('Show it')} onClick={() => show(s)}>{inside}</button> : <span>{inside}</span>}</li>;
          })}
          {!works && done.length > 4 && <li><button type="button" onClick={() => setAll(!all)}><ChevronDown className="w-3 h-3" data-up={all || undefined} /><span>{all ? t('Show less') : `${done.length - 4} ${t('more')}`}</span></button></li>}
        </ul>
      )}
      {isOver(r) && (undo || r.undone || r.needsHigh || r.credits > 0) && (
        <div className="st-as-foot">
          {r.undone ? <em>{t('Undone')}</em> : undo}{r.needsHigh && <NextStep high={high} t={t} onHigh={onHigh} />}
          {r.credits > 0 && <em className="cost" title={t('Undo does not give credits back')}>{`${MODEL[r.model] || ''} · ${credits(r.credits, t)}`}</em>}
        </div>
      )}
    </>
  );
}

/** What the next request is about: the open composition, what is selected, the marked part. Each can be taken off. */
function useAbout() {
  const selection = useOpenStudio((s) => s.selection), doc = useOpenStudio((s) => s.doc);
  const compPath = useStudio((s) => s.compPath), whole = useStudio((s) => s.doc);
  const [noRange, setNoRange] = useState(null);
  const chips = [];
  const top = compPath.length ? compAt(whole, compPath).chain.at(-1) : null, comp = top?.compId ? { id: top.compId, name: top.name } : null;
  if (comp) chips.push({ key: 'comp', Icon: Layers, label: comp.name, off: () => S().setCompPath([]) });
  const clips = selection.map((x) => doc?.clips.find((c) => c.id === x)).filter(Boolean), captions = selection.includes(CAPTIONS_ID);
  const nameOf = (c) => (c.kind === 'text' ? c.text?.content : '') || c.name || doc.media.find((m) => m.id === c.mediaId)?.name || c.kind;
  if (clips.length || captions) chips.push({ key: 'clips', Icon: MousePointer2, label: captions && !clips.length ? 'Captions' : clips.length === 1 ? nameOf(clips[0]) : `${clips.length} clips`, off: () => Open().select([]) });
  const w = doc?.workArea, key = w && `${w.start}-${w.end}`, range = w && key !== noRange && w.end > w.start ? [w.start, w.end] : null;
  if (range) chips.push({ key: 'range', Icon: Clock, label: `${range[0].toFixed(1)}–${range[1].toFixed(1)} s`, off: () => setNoRange(key) });
  return { chips, comp, range, ids: selection.slice(0, 20), kind: clips.length ? kindOf(clips.at(-1)) : captions ? 'captions' : comp ? 'comp' : 'none', ideas: clips.length || comp || !whole ? [] : ideasFor(whole) };
}
