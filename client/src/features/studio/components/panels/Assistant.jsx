'use client';
/*
 * The Assistant: write what should change and it is changed, on this project. The work is done on
 * the server (server/api/src/lib/ai/assistant.js) and arrives here like the edits of any AI
 * assistant; "Undo" goes back to the checkpoint made before the request.
 */
import { useEffect, useRef, useState } from 'react';
import { ArrowUp, Loader2, RotateCcw, Square } from 'lucide-react';
import { api } from '@/lib/api';
import { backTo } from '@framity/shared/studio/checkpoint';
import { notifyUsageChanged } from '@/components/AuthProvider';
import { Orb } from '@/features/ai-editor/Orb';
import { useOpenStudio as useStudio } from '../../store';
import { finishMedia } from '../../actions';
import { fetchMissing, syncCurrent } from '../../sync';

const S = () => useStudio.getState();
const IDEAS = ['Make the titles bigger and bolder', 'Cut the pauses and add small zooms', 'Give every cut a smooth transition', 'Calmer music, a little quieter'];
// per project, until the tab closes: a request that runs is found again when the panel is opened later
const talks = new Map();

export function Assistant() {
  const id = useStudio((s) => s.doc?.id);
  const [messages, setMessages] = useState(() => talks.get(id)?.messages || []);
  const [job, setJob] = useState(() => talks.get(id)?.job || null);
  const [steps, setSteps] = useState([]), [text, setText] = useState(''), [busy, setBusy] = useState(false);
  const end = useRef(null);
  useEffect(() => { talks.set(id, { messages, job }); }, [id, messages, job]);
  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }); }, [messages, steps, job]);

  useEffect(() => {
    if (!job) return undefined;
    let live = true, timer, misses = 0;
    const say = (m) => { setJob(null); setSteps([]); setMessages((l) => [...l, { who: 'ai', ...m }]); };
    const look = async () => {
      try {
        const { job: j } = await api(`/api/ai/assist/${job}`);
        if (!live) return;
        misses = 0;
        if (j.status === 'working') { setSteps(j.steps); timer = setTimeout(look, 900); return; }
        say({ text: j.status === 'failed' ? j.error : j.reply, bad: j.status === 'failed', checkpoint: j.changed ? j.checkpoint : null });
        if (j.changed) notifyUsageChanged();
      } catch (e) {
        if (!live) return;
        if (e.status === 404 || ++misses > 8) say({ text: e.message, bad: true }); else timer = setTimeout(look, 2500);
      }
    };
    look();
    return () => { live = false; clearTimeout(timer); };
  }, [job]);

  const send = async (wish) => {
    const ask = wish.trim();
    if (!ask || job || busy) return;
    setBusy(true);
    setText('');
    setMessages((l) => [...l, { who: 'user', text: ask }]);
    try {
      S().flushEdits();
      await syncCurrent({ auto: true }); // it works on the server's copy: that has to be this one
      const { id: started } = await api('/api/ai/assist', { method: 'POST', body: { projectId: id, text: ask, selected: S().selection, time: S().time, history: messages.slice(-8).map(({ who, text: t }) => ({ who, text: t })) } });
      setJob(started);
    } catch (e) {
      setMessages((l) => [...l, { who: 'ai', text: e.message, bad: true }]);
    } finally { setBusy(false); }
  };
  const undo = async (i, checkpoint) => {
    setBusy(true);
    try {
      const { doc: then, media } = await api(`/api/studio/projects/${encodeURIComponent(id)}/checkpoints/${checkpoint}`);
      await fetchMissing(then, media);
      if (S().doc?.id !== id) return;
      S().flushEdits();
      S().restore(backTo(S().doc, then));
      finishMedia();
      setMessages((l) => l.map((m, n) => (n === i ? { ...m, checkpoint: null, undone: true } : m)));
    } catch (e) { S().notify(e.message, 'error'); } finally { setBusy(false); }
  };
  const last = messages.findLastIndex((m) => m.checkpoint);

  return (
    <div className="st-as">
      <div className="st-as-talk st-scroll" aria-live="polite">
        {!messages.length && (
          <div className="st-as-hi">
            <Orb size={84} mood={job ? 'think' : 'idle'} />
            <b>What should change?</b>
            <p>Say it in your own words. Select a clip first to talk about that one.</p>
            {IDEAS.map((x) => <button key={x} type="button" onClick={() => send(x)}>{x}</button>)}
          </div>
        )}
        {messages.map((m, i) => (
          <div key={i} className="st-as-msg" data-who={m.who} data-bad={m.bad || undefined}>
            {m.text}
            {m.undone && <span className="st-as-undo">Undone</span>}
            {i === last && <button type="button" className="st-as-undo" disabled={busy || !!job} onClick={() => undo(i, m.checkpoint)}><RotateCcw className="w-3 h-3" />Undo all of this</button>}
          </div>
        ))}
        {(job || busy) && messages.length > 0 && <div className="st-as-work"><Orb size={30} mood="think" /><span>{steps.at(-1) || 'Looking at your video'}…</span></div>}
        <span ref={end} />
      </div>
      <form className="st-as-box" onSubmit={(e) => { e.preventDefault(); send(text); }}>
        <textarea value={text} rows={2} maxLength={1000} placeholder="Make the price bigger…" aria-label="What should change?" onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(text); } }} />
        {job ? <button type="button" className="st-btn icon" aria-label="Stop" title="Stop" onClick={() => api(`/api/ai/assist/${job}`, { method: 'DELETE' }).catch(() => {})}><Square className="w-3.5 h-3.5 fill-current" /></button>
          : <button className="st-btn primary icon" aria-label="Send" title="Send" disabled={!text.trim() || busy}>{busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ArrowUp className="w-3.5 h-3.5" />}</button>}
      </form>
    </div>
  );
}
