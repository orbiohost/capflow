'use client';

/*
 * The strip over the timeline while a composition is open: the way back, where you are, and the
 * composition's own actions. Basic mode and phones; the Advanced timeline has the same in its toolbar.
 */
import { ArrowLeft, ChevronRight, Layers2, Pencil } from 'lucide-react';
import { compAt, compUses } from '@framity/shared/studio/comps';
import { useStudio } from '../store';
import { edit } from '../actions';

export function CompBar() {
  const path = useStudio((s) => s.compPath);
  const doc = useStudio((s) => s.doc);
  const comp = doc && path.length ? compAt(doc, path) : null;
  if (!comp || comp.root) return null;
  const { setCompPath } = useStudio.getState();
  const last = comp.chain[comp.chain.length - 1];
  const uses = compUses(doc, last.compId);
  return (
    <div className="st-compbar" role="navigation" aria-label="Open composition">
      <button type="button" className="st-compbar-back" onClick={edit.closeCompound} title={`Back to ${comp.chain[comp.chain.length - 2].name} (Esc or Alt+↑)`}>
        <ArrowLeft className="w-3.5 h-3.5" />Back
      </button>
      <div className="st-compbar-path">
        {comp.chain.map((c, i) => (
          <span key={c.id || 'root'} className="st-compbar-step">
            {i > 0 && <ChevronRight className="w-3 h-3 shrink-0 opacity-50" />}
            <button type="button" aria-current={i === comp.chain.length - 1 || undefined} onClick={() => setCompPath(path.slice(0, i))}>
              {i > 0 && <Layers2 className="w-3 h-3 shrink-0" />}<span className="truncate">{c.name}</span>
            </button>
          </span>
        ))}
      </div>
      {uses > 1 && <span className="st-compbar-note" title="Every clip that plays this composition shows your changes">Updates {uses} clips</span>}
      <button type="button" className="st-compbar-icon" title="Rename composition" aria-label="Rename composition" onClick={() => edit.renameComp(last.compId)}><Pencil className="w-3.5 h-3.5" /></button>
    </div>
  );
}
