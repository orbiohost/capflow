'use client';

/* On a time ruler: comments not done yet, and where the others are. `x`: seconds to px. */
import { useStudio } from '../store';
import { colourOf, useTogether } from './store';
import { showComment } from './CommentsPanel';
import './together.css';

export function RulerMarks({ x, from = 0, to = Infinity }) {
  const comments = useTogether((s) => s.comments);
  const people = useTogether((s) => s.people);
  const open = (c) => {
    showComment(c);
    useStudio.getState().showPanel?.('comments');
  };
  const inside = (t) => t >= from - 1e-6 && t <= to + 1e-6;
  return (
    <>
      {people.filter((p) => inside(p.time)).map((p) => <div key={p.client} className="tg-head" style={{ left: x(p.time), '--tg': colourOf(p.by) }} title={p.name} />)}
      {comments.filter((c) => !c.parentId && !c.done && inside(c.time)).map((c) => (
        <button key={c.id} type="button" data-marker className="tg-mark" style={{ left: x(c.time), '--tg': colourOf(c.authorId) }} title={`${c.author}: ${c.text}`} aria-label={`Comment by ${c.author}`}
          onPointerDown={(e) => (e.stopPropagation(), open(c))} />
      ))}
    </>
  );
}
