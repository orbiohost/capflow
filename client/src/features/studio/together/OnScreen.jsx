'use client';

/*
 * Over the editor: the others' pointers in the picture and frames round what they have selected, the
 * pins of the comments at this moment, and the click that places a new one.
 */
import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useStudio } from '../store';
import { portalHost } from '../components/portalHost';
import { canvasRect, timelineRect } from '../agent/AgentPresence';
import { colourOf, initials, useTogether } from './store';
import { frameRect } from './live';
import { showComment } from './CommentsPanel';
import './together.css';

const S = useStudio.getState;
const samePath = (a = [], b = []) => a.length === b.length && a.every((x, i) => x === b[i]);

/** Runs `read` a few times a second while there is something to show, and gives its last answer. */
function useWatched(on, read) {
  const [value, setValue] = useState(null);
  useEffect(() => {
    if (!on) return undefined;
    let last = '';
    const look = () => {
      const v = read(), text = JSON.stringify(v);
      if (text !== last) (last = text), setValue(v);
    };
    look();
    const timer = setInterval(look, 120);
    return () => clearInterval(timer);
  }, [on, read]);
  return on ? value : null;
}

export function OnScreen() {
  const people = useTogether((s) => s.people);
  const comments = useTogether((s) => s.comments);
  const draft = useTogether((s) => s.draft);
  const active = useTogether((s) => s.active);
  const role = useTogether((s) => s.role);
  const path = useStudio((s) => s.compPath);
  const playing = useStudio((s) => s.playing);
  const time = useStudio((s) => (s.playing ? -1 : s.time));
  const near = (t) => Math.abs(t - time) < 0.06;
  const pins = path.length || playing ? [] : comments.filter((c) => !c.parentId && c.x !== null && near(c.time) && (!c.done || c.id === active));
  const pin = !path.length && draft?.x != null && near(draft.time) ? draft : null;
  const read = useMemo(() => () => {
    const here = people.filter((p) => samePath(p.path, path));
    const f = frameRect();
    return {
      frame: f && { left: f.left, top: f.top, width: f.width, height: f.height },
      rings: here.flatMap((p) => p.selection.slice(0, 8).flatMap((id) => [canvasRect(id), timelineRect(id)].filter(Boolean).map((r, i) => ({ ...r, key: `${p.client}${id}${i}`, colour: colourOf(p.by) })))),
    };
  }, [people, path]);
  const seen = useWatched(people.length > 0 || pins.length > 0 || !!pin || !!draft?.placing, read);

  if (role === 'gone') {
    return createPortal(
      <div className="tg-gone" role="alertdialog"><div className="st-panel"><b>You are no longer in this project</b><p>Its owner took you out, or deleted it.</p><a className="st-btn primary" href="/dashboard">Back to home</a></div></div>,
      portalHost(),
    );
  }
  const f = seen?.frame;
  if (!seen) return null;
  const put = (x, y) => ({ left: f.left + x * f.width, top: f.top + y * f.height });
  return createPortal(
    <div className="tg-layer">
      {seen.rings.map((r) => <div key={r.key} className="tg-ring" style={{ left: r.left, top: r.top, width: r.width, height: r.height, '--tg': r.colour }} />)}
      {f && pins.map((c) => <button key={c.id} type="button" className="tg-pin" data-active={c.id === active || undefined} style={{ ...put(c.x, c.y), '--tg': colourOf(c.authorId) }} title={`${c.author}: ${c.text}`} onClick={() => (showComment(c), S().showPanel?.('comments'))}>{initials(c.author)}</button>)}
      {f && pin && <span className="tg-pin tg-new" style={put(pin.x, pin.y)} />}
      {f && draft?.placing && (
        <div className="tg-place" style={f} role="button" aria-label="Click the spot the comment is about" onPointerDown={(e) => {
          e.preventDefault();
          e.stopPropagation();
          useTogether.setState({ draft: { ...draft, placing: false, x: Math.max(0, Math.min(1, (e.clientX - f.left) / f.width)), y: Math.max(0, Math.min(1, (e.clientY - f.top) / f.height)) } });
        }} />
      )}
      {f && people.filter((p) => p.x !== null && samePath(p.path, path)).map((p) => (
        <div key={p.client} className="tg-cursor" style={{ transform: `translate(${put(p.x, p.y).left}px, ${put(p.x, p.y).top}px)`, '--tg': colourOf(p.by) }}>
          <svg width="16" height="18" viewBox="0 0 20 22"><path d="M2 1.5 L17.5 11 L10.2 12.6 L6.6 19.6 Z" fill="var(--tg)" stroke="#fff" strokeWidth="1.6" strokeLinejoin="round" /></svg>
          <span>{p.name}</span>
        </div>
      ))}
    </div>,
    portalHost(),
  );
}
