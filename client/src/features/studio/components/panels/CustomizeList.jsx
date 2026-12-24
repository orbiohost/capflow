'use client';

/*
 * Top of Templates: every pre-comp in the timeline that has something to customize, with its replace
 * cards first and its texts and colours below. The selected pre-comp comes first. The same controls
 * as the Customize tab in Properties, for the whole project at once; nothing shows without any.
 */
import { Layers } from 'lucide-react';
import { useOpenStudio as useStudio } from '../../store';
import { EssentialControls } from '../../advanced/EssentialControls';
import { Section } from '../ui';

export function CustomizeList() {
  const clips = useStudio((s) => s.doc.clips);
  const selection = useStudio((s) => s.selection);
  const picked = clips.find((c) => c.id === selection[selection.length - 1]) || null;
  const list = clips
    .filter((c) => c.kind === 'compound' && c.nested?.essentials?.length)
    .sort((a, b) => (b.id === picked?.id) - (a.id === picked?.id) || a.start - b.start);

  if (!list.length) return null;
  return (
    <Section title={`Customize in this project (${list.length})`} info="Pre-comps with slots, texts or colours made to be changed. Set here, or in Properties > Customize with the pre-comp selected.">
      <div className="eg-panel !p-0">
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
    </Section>
  );
}
