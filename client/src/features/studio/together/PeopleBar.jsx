'use client';

/* Who else is in the project (click a face to go where they are), and the Share button. */
import { useState } from 'react';
import { Eye, UserPlus } from 'lucide-react';
import { useStudio } from '../store';
import { formatTime } from '../model';
import { colourOf, initials, useTogether } from './store';
import { ShareDialog } from './ShareDialog';
import './together.css';

const S = useStudio.getState;
const SHOWN = 4;

function goTo(p) {
  if (JSON.stringify(p.path || []) !== JSON.stringify(S().compPath)) S().setCompPath(p.path || []);
  S().setPlaying(false);
  S().setTime(p.time);
}

export function PeopleBar() {
  const people = useTogether((s) => s.people);
  const role = useTogether((s) => s.role);
  const fps = useStudio((s) => s.doc?.settings.fps || 30);
  const [open, setOpen] = useState(false);
  return (
    <div className="tg-bar">
      {people.slice(0, SHOWN).map((p) => (
        <button key={p.client} type="button" className="tg-face" style={{ '--tg': colourOf(p.by) }} onClick={() => goTo(p)}
          title={`${p.name} is at ${formatTime(p.time, fps)}${p.role === 'comment' ? ' (comments only)' : ''}. Click to go there.`} aria-label={`Go to where ${p.name} is`}>{initials(p.name)}</button>
      ))}
      {people.length > SHOWN && <span className="tg-face tg-more" title={people.slice(SHOWN).map((p) => p.name).join(', ')}>+{people.length - SHOWN}</span>}
      {role === 'comment' && <span className="tg-role" title="You can comment on this project, but not change it"><Eye className="w-3 h-3" />Comments only</span>}
      {(role === 'owner' || role === null) && (
        <button type="button" className="st-hbtn" title="Share: work on this together, or get comments" aria-label="Share" onClick={() => setOpen(true)}><UserPlus className="w-4 h-4" /></button>
      )}
      {open && <ShareDialog onClose={() => setOpen(false)} />}
    </div>
  );
}
