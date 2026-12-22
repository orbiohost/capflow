'use client';

/*
 * Style only some of a text layer's words: colour, font, weight, italic, size. The words come from
 * what is selected in the text field, or from the word buttons (no keyboard selection on phones).
 */
import { useState } from 'react';
import { Italic, RotateCcw } from 'lucide-react';
import { runsFor, styleOf, styleRange } from '@framity/shared/studio/textRuns';
import { paintToCss } from '../../ui-kit/swatches';
import { Dropdown } from '../ui';
import { FontPicker } from './FontPicker';
import { Card, IconToggle, Row, Swatches } from './controls';
import { upd } from './common';

const MAX_WORDS = 60;

export function WordsCard({ clip, sel, weights }) {
  const s = clip.text;
  const [picked, setPicked] = useState(null); // { of, from, to } from the word buttons
  const words = [...s.content.matchAll(/\S+/g)].map((m) => ({ text: m[0], from: m.index, to: m.index + m[0].length }));
  const runs = runsFor(s.runs, s.content);
  // the text field's selection wins while there is one
  const range = sel && sel.to > sel.from ? { from: Math.min(sel.from, s.content.length), to: Math.min(sel.to, s.content.length) }
    : picked && picked.of === s.content ? picked : null;
  const on = range && range.to > range.from ? range : null;
  const now = on ? styleOf(s, on.from, on.to) : {};
  const set = (patch, key) => on && upd(clip, (c) => styleRange(c.text, on.from, on.to, patch), `text.runs.${key}`);
  const pick = (w, extend) => setPicked(extend && picked?.of === s.content
    ? { of: s.content, from: Math.min(picked.from, w.from), to: Math.max(picked.to, w.to) }
    : picked?.of === s.content && picked.from === w.from && picked.to === w.to ? null : { of: s.content, from: w.from, to: w.to });

  return (
    <Card id="text.words" title="Style single words" summary={runs.length ? `${runs.length} styled` : null}
      info="Give some words a colour, font, weight or size of their own. Select them in the text field above, or click them here (Shift+click for several). The styles stay on their words when you edit the text.">
      <div className="flex flex-wrap gap-1">
        {words.slice(0, MAX_WORDS).map((w) => {
          const r = runs.find((x) => x.from < w.to && x.to > w.from);
          return (
            <button key={w.from} type="button" className="st-word" aria-pressed={!!on && on.from < w.to && on.to > w.from}
              style={r?.color !== undefined ? { boxShadow: `inset 0 -3px 0 ${paintToCss(r.color)}` } : r ? { boxShadow: 'inset 0 -3px 0 var(--s-faint)' } : undefined}
              onMouseDown={(e) => e.preventDefault()} onClick={(e) => pick(w, e.shiftKey)}>
              {w.text}
            </button>
          );
        })}
      </div>
      {!on ? <p className="st-label">Pick the words to style.</p> : (
        <>
          <Swatches compact gradient value={now.color ?? s.color} onChange={(v) => set({ color: v }, 'color')} />
          <div className="flex gap-1.5">
            <div className="flex-1 min-w-0">
              <FontPicker value={now.font || s.font} onPick={(family, addToDoc) => upd(clip, (c, d) => {
                addToDoc?.(d);
                styleRange(c.text, on.from, on.to, { font: family === c.text.font ? null : family });
              }, 'text.runs.font')} />
            </div>
            <Dropdown className="!h-9 !w-[100px]" value={now.weight ?? s.weight} onChange={(v) => set({ weight: Number(v) }, 'weight')} title="Weight of these words" options={weights} />
          </div>
          <Row label="Size" value={Math.round((now.size ?? 1) * 100)} min={30} max={300} suffix="%" onChange={(v) => set({ size: v === 100 ? null : v / 100 }, 'size')} />
          <div className="flex gap-1 p-0.5 rounded-lg" style={{ background: 'var(--s-bg)' }}>
            <IconToggle title="Italic" on={now.italic ?? s.italic} onClick={() => set({ italic: !(now.italic ?? s.italic) }, 'italic')}><Italic className="w-4 h-4" /></IconToggle>
            <IconToggle title="Take these words back to the text's own style" onClick={() => set(null, 'clear')}><RotateCcw className="w-4 h-4" /></IconToggle>
          </div>
        </>
      )}
      {runs.length > 0 && <button type="button" className="st-linkbtn" onClick={() => upd(clip, (c) => (c.text.runs = null))}>Clear all word styles</button>}
    </Card>
  );
}
