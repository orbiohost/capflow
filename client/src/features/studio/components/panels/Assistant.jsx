'use client';
/*
 * The Assistant: write or say what should change and it is changed, on this project. The work is done
 * on the server (server/api/src/lib/ai/assistant.js) and arrives here like the edits of any AI
 * assistant; "Undo" goes back to the checkpoint made before the request. The conversation is kept
 * with the project, so a request that runs is found again after a reload.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowUp, Check, Clock, Layers, Loader2, Mic, MousePointer2, RotateCcw, Square, SquarePen, X } from 'lucide-react';
import { api } from '@/lib/api';
import { backTo } from '@framity/shared/studio/checkpoint';
import { notifyUsageChanged } from '@/components/AuthProvider';
import { Orb } from '@/features/ai-editor/Orb';
import { aiApi } from '@/features/ai-editor/api';
import { startRecording } from '@/features/ai-editor/record';
import { CAPTIONS_ID } from '../../captions';
import { useOpenStudio, useStudio } from '../../store';
import { compAt } from '../../advanced/comp';
import { finishMedia, playback } from '../../actions';
import { fetchMissing, syncCurrent } from '../../sync';
import { useT } from '../../i18n';

const S = () => useStudio.getState();
const Open = () => useOpenStudio.getState();

/** What to offer, for what is selected. */
const IDEAS = {
  none: ['Make the titles bigger and bolder', 'Cut the pauses and add small zooms', 'Give every cut a smooth transition', 'Calmer music, a little quieter'],
  text: ['Make this bigger and bolder', 'Animate this letter by letter', 'Give this a glow', 'Write this shorter'],
  footage: ['Add a slow zoom to this', 'Give this a warm film look', 'Put this in slow motion', 'Blur the background of this'],
  sound: ['Make this quieter', 'Fade this in and out', 'Lower this when someone speaks'],
  layer: ['Make this bounce in', 'Let this move a little all the time', 'Give this a soft shadow'],
  captions: ['Make the captions bigger', 'Highlight the important words', 'Move the captions higher'],
  comp: ['Make everything in here move in one after the other', 'Give this composition a cleaner look', 'Change the colours in here to match the video'],
};
const kindOf = (clip) => (clip.kind === 'text' ? 'text' : clip.kind === 'audio' ? 'sound' : ['video', 'image', 'gif'].includes(clip.kind) ? 'footage' : 'layer');
const MODES = [['auto', 'Auto', 'The right one for each request'], ['lite', 'Lune Lite', 'Everyday changes, uses the fewest credits'], ['high', 'Lune High', 'Large or difficult changes. It looks at the picture and uses more credits']];
const credits = (n, t) => `${Math.round(n)} ${t(n === 1 ? 'credit' : 'credits')}`;
const MODEL = { lite: 'Lune Lite', high: 'Lune High' };
const isOver = (r) => r.status !== 'working' && r.status !== 'ask';
const drafts = new Map(); // what was typed, per project, while the panel is closed

export function Assistant() {
  const t = useT();
  const id = useStudio((s) => s.doc?.id);
  const saved = useStudio((s) => s.prefs.assistantMode || 'auto');
  const [talk, setTalk] = useState(null), [home, setHome] = useState(null), [problem, setProblem] = useState('');
  const [text, setText] = useState(() => drafts.get(id) || ''), [busy, setBusy] = useState(false), [failed, setFailed] = useState(null);
  const [rec, setRec] = useState(null), [hearing, setHearing] = useState(false), [level, setLevel] = useState(0);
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
  useEffect(() => { const el = box.current; if (el) { el.style.height = 'auto'; el.style.height = `${Math.min(130, el.scrollHeight)}px`; } }, [text]);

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

  const send = async (wish, how = mode) => {
    const ask = wish.trim();
    if (!ask || running || busy || !home) return;
    setBusy(true);
    setFailed(null);
    setText('');
    try {
      S().flushEdits();
      await syncCurrent({ auto: true }); // it works on the server's copy: that has to be this one
      const { request } = await api('/api/ai/assist', { method: 'POST', body: { projectId: id, text: ask, mode: how, selected: about.ids, time: Open().time, comp: about.comp?.id, range: about.range } });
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
      api(`/api/ai/assist/${r.id}/undone`, { method: 'POST' }).catch(() => {});
    } catch (e) { S().notify(e.message, 'error'); } finally { setBusy(false); }
  };
  const fresh = async () => {
    try {
      await api(`/api/ai/assist?project=${encodeURIComponent(id)}`, { method: 'DELETE' });
      setTalk([]);
      setFailed(null);
      box.current?.focus();
    } catch (e) { S().notify(e.message, 'error'); }
  };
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
      <div className="st-as-talk st-scroll" aria-live="polite" aria-busy={!talk}>
        {talk && !talk.length && !busy && (
          <div className="st-as-hi">
            <Orb size={76} mood={rec ? 'listen' : 'idle'} />
            <b>{t('What should change?')}</b>
            <p>{t('Say it in your own words. Select a clip first to talk about that one.')}</p>
          </div>
        )}
        {talk?.map((r) => (
          <Exchange key={r.id} r={r} t={t} show={show} high={home?.high} onHigh={() => send(r.text, 'high')} onStop={() => api(`/api/ai/assist/${r.id}`, { method: 'DELETE' }).catch((e) => S().notify(e.message, 'error'))}
            onGo={() => { put({ ...r, status: 'working' }); api(`/api/ai/assist/${r.id}/go-on`, { method: 'POST' }).catch((e) => S().notify(e.message, 'error')); }}
            undo={canUndo && r === last ? <button type="button" className="st-as-undo" disabled={busy || !!running} onClick={() => undo(r)}><RotateCcw className="w-3 h-3" />{t('Undo all of this')}</button> : null} />
        ))}
        {busy && !running && text === '' && <div className="st-as-work"><Orb size={26} mood="think" /><span>{t('Saving your project')}…</span></div>}
        {failed && <div className="st-as-msg" data-who="ai" data-bad>{failed.error}{failed.more && <Link href="/billing" className="st-as-undo">{t(failed.more)}</Link>}</div>}
        <span ref={end} />
      </div>

      {!running && talk && !text && (
        <div className="st-as-ideas" aria-label={t('Ideas')}>
          {IDEAS[about.kind].slice(0, talk.length ? 3 : 4).map((x) => <button key={x} type="button" className="st-as-idea" disabled={busy} onClick={() => send(t(x))}>{t(x)}</button>)}
        </div>
      )}

      <form className="st-as-box" onSubmit={(e) => { e.preventDefault(); send(text); }}>
        {about.chips.length > 0 && (
          <div className="st-as-about">
            {about.chips.map(({ key, Icon, label, off }) => <span key={key} title={label}><Icon className="w-3 h-3 shrink-0" /><i>{label}</i><button type="button" aria-label={`${t('Not about')} ${label}`} onClick={off}><X className="w-3 h-3" /></button></span>)}
          </div>
        )}
        <textarea ref={box} value={text} rows={1} maxLength={1000} placeholder={rec ? t('Listening…') : t('Make the price bigger…')} aria-label={t('What should change?')} onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(text); } }} />
        <div className="st-as-row">
          <select value={mode} aria-label={t('AI model')} title={t(MODES.find(([v]) => v === mode)[2])} onChange={(e) => S().setPref('assistantMode', e.target.value)}>
            {MODES.filter(([v]) => v !== 'auto' || home?.high !== false).map(([v, l, tip]) => { const locked = v === 'high' && home?.high === false; return <option key={v} value={v} disabled={locked} title={t(tip)}>{t(l)}{locked ? ` · ${t('paid plans')}` : ''}</option>; })}
          </select>
          <span className="st-as-left" title={home && !home.unlimited ? `${t(home.high ? 'Lune Lite usually takes 1 to 5 credits, Lune High 15 to 40.' : 'A change usually takes 1 to 5 credits.')}${home.high ? ` ${t('It asks before it uses more than')} ${home.askAt}.` : ''}` : undefined}>{left}</span>
          {talk?.length > 0 && !running && <button type="button" className="st-btn ghost icon" aria-label={t('New conversation')} title={t('New conversation')} onClick={fresh}><SquarePen className="w-3.5 h-3.5" /></button>}
          <button type="button" className="st-btn ghost icon" data-rec={rec ? '' : undefined} style={rec ? { '--level': level } : undefined} disabled={hearing || !!running || !home} aria-label={rec ? t('Stop recording') : t('Speak instead of typing')} title={rec ? t('Stop recording') : t('Speak instead of typing')} onClick={speak}>
            {hearing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : rec ? <Square className="w-3.5 h-3.5 fill-current" /> : <Mic className="w-3.5 h-3.5" />}
          </button>
          <button className="st-btn primary icon" aria-label={t('Send')} title={t('Send')} disabled={!text.trim() || busy || !!running || !home}>{busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ArrowUp className="w-3.5 h-3.5" />}</button>
        </div>
      </form>
    </div>
  );
}

/** After "this is a job for Lune High": do it with that, or see the plans that have it. */
const NextStep = ({ high, t, onHigh }) => (high ? <button type="button" className="st-as-undo" onClick={onHigh}>{t('Do it with Lune High')}</button> : <Link href="/billing" className="st-as-undo">{t('See the plans')}</Link>);

/** One request and what became of it. */
function Exchange({ r, t, show, undo, onStop, onGo, high, onHigh }) {
  const [all, setAll] = useState(false);
  const works = r.status === 'working', done = r.steps.filter((s) => s.done), steps = works ? r.steps.slice(-4) : all ? done : done.slice(-3);
  return (
    <>
      <div className="st-as-msg" data-who="user">{r.text}</div>
      {steps.length > 0 && (
        <ul className="st-as-steps">
          {!works && done.length > 3 && <li><button type="button" onClick={() => setAll(!all)}>{all ? t('Show less') : `${done.length} ${t('changes')}`}</button></li>}
          {steps.map((s, i) => {
            const busy = works && i === steps.length - 1 && !s.done, can = !busy && (s.clip || Number.isFinite(s.time));
            const inside = <>{busy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Check className="w-3 h-3" />}<span>{s.text}</span></>;
            return <li key={`${i}${s.text}`}>{can ? <button type="button" title={t('Show it')} onClick={() => show(s)}>{inside}</button> : <span>{inside}</span>}</li>;
          })}
        </ul>
      )}
      {works && <div className="st-as-work"><Orb size={26} mood="think" /><span>{r.steps.length ? t('Working on it') : t('Looking at your video')}…</span><button type="button" className="st-btn ghost sm" onClick={onStop}>{t('Stop')}</button></div>}
      {r.status === 'ask' && (
        <div className="st-as-msg st-as-ask" data-who="ai">
          <p>{`${t('This is a bigger change. So far it has used')} ${credits(r.ask.used, t)}. ${t('To finish it may take up to')} ${credits(r.ask.most, t)} ${t('in total.')}`}</p>
          <div><button type="button" className="st-btn primary sm" onClick={onGo}>{t('Go on')}</button><button type="button" className="st-btn sm" onClick={onStop}>{t('Stop here')}</button></div>
        </div>
      )}
      {isOver(r) && (
        <div className="st-as-msg" data-who="ai" data-bad={r.status === 'failed' || undefined}>
          {r.status === 'failed' ? r.error : r.reply}
          <span className="st-as-foot">{r.undone ? <em>{t('Undone')}</em> : undo}{r.needsHigh && <NextStep high={high} t={t} onHigh={onHigh} />}{r.credits > 0 && <em title={t('Undo does not give credits back')}>{`${MODEL[r.model] || ''} · ${credits(r.credits, t)}`}</em>}</span>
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
  return { chips, comp, range, ids: selection.slice(0, 20), kind: clips.length ? kindOf(clips.at(-1)) : captions ? 'captions' : comp ? 'comp' : 'none' };
}
