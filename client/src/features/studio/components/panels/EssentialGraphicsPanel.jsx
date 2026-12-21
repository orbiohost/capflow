'use client';

/*
 * Essential Graphics (Basic editor's left rail, and a dockable panel): every pre-comp in the
 * timeline that has something to customize, with its replace cards first and its texts and colours
 * below. The selected pre-comp comes first. What shows here is made in Advanced mode with Assign
 * (Effect Controls of a pre-comp layer).
 */
import { Layers } from 'lucide-react';
import { useOpenStudio as useStudio } from '../../store';
import { EssentialControls } from '../../advanced/EssentialControls';

export function EssentialGraphicsPanel() {
  const clips = useStudio((s) => s.doc.clips);
  const selection = useStudio((s) => s.selection);
  const picked = clips.find((c) => c.id === selection[selection.length - 1]) || null;
  const list = clips
    .filter((c) => c.kind === 'compound' && c.nested?.essentials?.length)
    .sort((a, b) => (b.id === picked?.id) - (a.id === picked?.id) || a.start - b.start);

  if (!list.length) {
    return (
      <div className="st-scroll h-full">
        <div className="eg-empty">
          {picked?.kind === 'compound'
            ? 'This pre-comp has nothing to customize yet. In Advanced mode, select it and use Assign in Effect Controls to make its slots, texts and colours editable here.'
            : 'Pre-comps with replaceable slots, texts or colours show here. Build one in Advanced mode: select a pre-comp and use Assign in Effect Controls.'}
        </div>
      </div>
    );
  }
  return (
    <div className="st-scroll h-full">
      <div className="eg-panel">
        {list.map((clip) => (
          <section key={clip.id} className="eg-group">
            <button
              type="button"
              className="eg-group-head"
              title="Select it in the timeline"
              onClick={() => {
                const s = useStudio.getState();
                s.select([clip.id]);
                s.setTime(clip.start);
              }}
            >
              <Layers className="w-3.5 h-3.5 opacity-60" />
              <span className="truncate">{clip.name || 'Pre-comp'}</span>
              <span className="eg-count">{clip.nested.essentials.length}</span>
            </button>
            <EssentialControls clip={clip} />
          </section>
        ))}
      </div>
    </div>
  );
}
