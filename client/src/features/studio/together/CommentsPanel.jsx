'use client';

/* Comments pinned to moments of the video: write one at the playhead, point at a spot, answer, tick off. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Loader2, MapPin, MessageCircle, MoreHorizontal, Send, X } from 'lucide-react';
import { useStudio } from '../store';
import { formatTime } from '../model';
import { askConfirm, askText, openMenu } from '../components/ui';
import { colourOf, initials, useTogether } from './store';
import { changeComment, deleteComment, sendComment } from './live';
import './together.css';

const S = useStudio.getState;
const T = useTogether.getState;

const ago = (at) => {
  const s = Math.max(0, (Date.now() - new Date(at).getTime()) / 1000);
  return s < 60 ? 'just now' : s < 3600 ? `${Math.floor(s / 60)} min ago` : s < 86400 ? `${Math.floor(s / 3600)} h ago` : new Date(at).toLocaleDateString();
};
const oops = (e) => S().notify(e.message, 'error');

/** Show a comment: its moment of the video, and its pin. */
export function showComment(c) {
  T().set({ active: c.id });
  S().setPlaying(false);
  if (S().compPath.length && c.x !== null) S().setCompPath([]);
  S().setTime(c.time);
}

function Box({ placeholder, onSend, children, autoFocus, onFocus }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const send = async () => {
    if (!text.trim() || busy) return;
    setBusy(true);
    try {
      await onSend(text);
      setText('');
    } catch (e) {
      oops(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="tg-box">
      <textarea className="st-input" rows={2} maxLength={2000} value={text} placeholder={placeholder} autoFocus={autoFocus} onFocus={onFocus} onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) (e.preventDefault(), send());
        }} />
      <div className="tg-box-row">
        {children}
        <span className="flex-1" />
        <button type="button" className="st-btn primary sm" disabled={!text.trim() || busy} onClick={send}>{busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}Send</button>
      </div>
    </div>
  );
}

function Words({ c, me, mine }) {
  const menu = (e) => openMenu(e, [
    c.authorId === me && { label: 'Change…', onClick: async () => {
      const text = await askText({ title: 'Change comment', label: 'Comment', value: c.text });
      if (text?.trim() && text !== c.text) changeComment(c.id, { text }).catch(oops);
    } },
    { label: 'Delete', danger: true, onClick: async () => {
      if (c.parentId || await askConfirm({ title: 'Delete this comment?', message: 'Its answers go too.', confirmLabel: 'Delete', danger: true })) deleteComment(c.id).catch(oops);
    } },
  ].filter(Boolean));
  return (
    <div className="tg-words">
      <span className="tg-face" style={{ '--tg': colourOf(c.authorId) }}>{initials(c.author)}</span>
      <div>
        <header><b>{c.author}</b><small>{ago(c.createdAt)}</small></header>
        <p>{c.text}</p>
      </div>
      {(c.authorId === me || mine) && <button type="button" className="st-btn ghost icon sm" aria-label="More" title="More" onClick={menu}><MoreHorizontal className="w-3.5 h-3.5" /></button>}
    </div>
  );
}

function Thread({ c, answers, fps, active, me, mine }) {
  const ref = useRef(null);
  useEffect(() => {
    if (active) ref.current?.scrollIntoView({ block: 'nearest' });
  }, [active]);
  return (
    <li ref={ref} className="tg-thread" data-active={active || undefined} data-done={c.done || undefined} onClick={(e) => !e.target.closest('button,textarea,input') && showComment(c)}>
      <div className="tg-top">
        <button type="button" className="tg-time" title="Go to this moment" onClick={() => showComment(c)}>{c.x !== null && <MapPin className="w-3 h-3" />}{formatTime(c.time, fps)}</button>
        <span className="flex-1" />
        <button type="button" className="tg-done" aria-pressed={c.done} title={c.done ? 'Not done after all' : 'Mark as done'} onClick={() => changeComment(c.id, { done: !c.done }).catch(oops)}><Check className="w-3.5 h-3.5" />{c.done ? 'Done' : 'Mark done'}</button>
      </div>
      <Words c={c} me={me} mine={mine} />
      {answers.map((a) => <Words key={a.id} c={a} me={me} mine={mine} />)}
      {active && <Box placeholder={`Answer ${c.author}…`} onSend={(text) => sendComment({ text, parentId: c.id })} />}
    </li>
  );
}

export function CommentsPanel() {
  const { comments, me, mine, state, draft, active, showDone } = useTogether();
  const fps = useStudio((s) => s.doc?.settings.fps || 30);
  const { threads, answers, done } = useMemo(() => {
    const ids = new Set(comments.map((c) => c.id)), by = new Map();
    for (const c of comments) if (c.parentId && ids.has(c.parentId)) by.set(c.parentId, [...(by.get(c.parentId) || []), c]);
    const tops = comments.filter((c) => !c.parentId || !ids.has(c.parentId)).sort((a, b) => a.time - b.time);
    return { threads: tops, answers: by, done: tops.filter((c) => c.done).length };
  }, [comments]);
  useEffect(() => () => T().set({ draft: null }), []);
  const set = T().set;
  const start = () => {
    if (draft) return;
    S().setPlaying(false);
    set({ draft: { time: S().time, x: null, y: null, placing: false }, active: null });
  };
  const place = () => {
    if (S().compPath.length) S().setCompPath([]);
    S().setPlaying(false);
    set({ draft: { ...(draft || { x: null, y: null }), time: S().time, placing: !draft?.placing }, active: null });
  };

  if (state === 'signedOut') return <div className="st-es-empty"><MessageCircle className="w-6 h-6" /><p>Sign in to comment on this project and share it.</p></div>;
  const shown = threads.filter((c) => showDone || !c.done || c.id === active);
  return (
    <div className="tg-panel">
      <Box placeholder="Comment on this moment…" onFocus={start} onSend={async (text) => {
        const d = T().draft || { time: S().time, x: null, y: null };
        const c = await sendComment({ text, time: d.time, x: d.x, y: d.y });
        set({ draft: null, active: c.id });
      }}>
        <button type="button" className="tg-time" title="The moment this comment is about. Click to take the playhead's." onClick={() => set({ draft: { x: null, y: null, placing: false, ...draft, time: S().time } })}>{draft ? formatTime(draft.time, fps) : 'At the playhead'}</button>
        <button type="button" className="st-btn ghost sm" aria-pressed={!!draft?.placing} onClick={place} title="Click a spot in the picture this comment is about"><MapPin className="w-3.5 h-3.5" />{draft?.placing ? 'Click the picture' : draft?.x != null ? 'Spot set' : 'Point at a spot'}</button>
        {draft?.x != null && <button type="button" className="st-btn ghost icon sm" aria-label="No spot" title="No spot" onClick={() => set({ draft: { ...draft, x: null, y: null } })}><X className="w-3.5 h-3.5" /></button>}
      </Box>
      {done > 0 && <button type="button" className="tg-show" onClick={() => set({ showDone: !showDone })}>{showDone ? 'Hide' : 'Show'} {done} done</button>}
      {shown.length ? (
        <ul className="tg-list">{shown.map((c) => <Thread key={c.id} c={c} answers={answers.get(c.id) || []} fps={fps} active={active === c.id} me={me} mine={mine} />)}</ul>
      ) : (
        <div className="st-es-empty"><MessageCircle className="w-6 h-6" /><p>{state === 'error' ? 'The comments could not be loaded. Check your connection.' : done ? 'Everything is done.' : 'No comments yet. To get some, share the project: File > Share, or the ••• menu on a phone.'}</p></div>
      )}
    </div>
  );
}
