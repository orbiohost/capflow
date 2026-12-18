'use client';

/*
 * The text style grid (one list, textStyles.js), used by the Text panel and the text inspector.
 * Click: restyle the selected text (its words stay), or add new text when none is selected.
 */
import { useState } from 'react';
import { Plus } from 'lucide-react';
import { useOpenStudio as useStudio } from '../store';
import { addClip } from '../actions';
import { useT } from '../i18n';
import { hasDevanagari } from '../engine/textLayout';
import { STYLE_CATEGORIES, TEXT_STYLES, applyTextStyle, sampleOf, styleTextFields } from '../textStyles';
import { TextSample } from './TextPreview';

const S = useStudio.getState;

const selectedTexts = (st) => st.selection.map((id) => st.doc?.clips.find((c) => c.id === id)).filter((c) => c?.kind === 'text' && c.text);

/** Apply a style to the selected text clips (one undo step), or add new text in that style. */
export function pickTextStyle(style) {
  const st = S();
  const texts = selectedTexts(st);
  if (!texts.length) {
    addClip('text', { text: styleTextFields(style) });
    return;
  }
  const ids = texts.map((c) => c.id);
  st.commit((d) => {
    for (const id of ids) {
      const c = d.clips.find((x) => x.id === id);
      if (c) applyTextStyle(c.text, style);
    }
  }, undefined, { clips: ids });
  st.notify(`${style.name} on ${ids.length > 1 ? `${ids.length} texts` : 'the text'}`);
}

// tiles show each style at a readable size, strokes and shadows scaled to match
const tileU = (size) => (px) => `${((px * 20) / Math.max(size || 80, 60)).toFixed(2)}px`;

export function TextStyleGrid({ columns = 2 }) {
  const t = useT();
  const [cat, setCat] = useState('Basic');
  // Hindi samples when the selected text is Hindi
  const hindi = useStudio((s) => selectedTexts(s).some((c) => hasDevanagari(c.text.content)));
  const hasText = useStudio((s) => selectedTexts(s).length > 0);
  const list = TEXT_STYLES.filter((s) => s.category === cat);
  return (
    <div className="flex flex-col gap-2">
      <div className="st-chips" role="tablist" aria-label={t('Style categories')}>
        {STYLE_CATEGORIES.map((c) => (
          <button key={c} type="button" role="tab" className="st-chip" aria-pressed={cat === c} onClick={() => setCat(c)}>{t(c)}</button>
        ))}
      </div>
      <div className="grid gap-x-2 gap-y-2.5" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
        {list.map((st) => {
          const sample = sampleOf(st, hindi);
          return (
            <button key={st.id} type="button" className="st-tpv" title={hasText ? `${st.name}: restyle the selected text` : `Add “${st.name}” text at the playhead`} onClick={() => pickTextStyle(st)}>
              <span className="st-tpv-frame px-2">
                {!hasText && <span className="st-tpv-add"><Plus className="w-2.5 h-2.5" />{t('Add')}</span>}
                <TextSample content={sample} text={{ ...st.style, content: sample, box: false }} anim={st.style.anim || {}} u={tileU(st.style.size)} fontSize={20} />
              </span>
              <span className="st-tpv-name">{st.name}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
