'use client';

/*
 * The text styles (one list, textStyles.js) as tiles, used by the Text panel and the text inspector.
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
import { Card } from './inspector/controls';
import { CategorySelect } from './panels/LibraryHeader';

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
const TILE_FONT = 17;
const tileU = (size) => (px) => `${((px * TILE_FONT) / Math.max(size || 80, 60)).toFixed(2)}px`;

/** Style tiles. `columns`: a fixed number; without it, as many as fit. */
export function TextStyleGrid({ list = TEXT_STYLES, columns }) {
  const t = useT();
  // Hindi samples when the selected text is Hindi
  const hindi = useStudio((s) => selectedTexts(s).some((c) => hasDevanagari(c.text.content)));
  const hasText = useStudio((s) => selectedTexts(s).length > 0);
  return (
    <div className="st-tpv-grid" style={columns ? { gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` } : undefined}>
      {list.map((st) => {
        const sample = sampleOf(st, hindi);
        return (
          <button key={st.id} type="button" className="st-tpv" title={hasText ? `${st.name}: restyle the selected text` : `Add “${st.name}” text at the playhead`} onClick={() => pickTextStyle(st)}>
            <span className="st-tpv-frame px-1.5">
              {!hasText && <span className="st-tpv-add"><Plus className="w-2.5 h-2.5" />{t('Add')}</span>}
              <TextSample content={sample} text={{ ...st.style, content: sample, box: false }} anim={st.style.anim || {}} u={tileU(st.style.size)} fontSize={TILE_FONT} />
            </span>
            <span className="st-tpv-name">{st.name}</span>
          </button>
        );
      })}
    </div>
  );
}

const FIRST = 6; // tiles shown before "Show all": two rows, so the settings below stay in reach

/** The inspector's Styles card: a category picker in the header, two rows of tiles, then the rest on demand. */
export function TextStyleCard() {
  const t = useT();
  const [cat, setCat] = useState('all');
  const [all, setAll] = useState(false);
  const list = cat === 'all' ? TEXT_STYLES : TEXT_STYLES.filter((s) => s.category === cat);
  const short = cat === 'all' && !all;
  return (
    <Card
      id="text.styles"
      title={t('Styles')}
      defaultOpen
      summary={`${TEXT_STYLES.length}`}
      actions={(open) => open && <CategorySelect label={t('Style categories')} items={[['all', t('All')], ...STYLE_CATEGORIES.map((c) => [c, t(c)])]} value={cat} onPick={setCat} />}
    >
      <TextStyleGrid list={short ? list.slice(0, FIRST) : list} columns={3} />
      {cat === 'all' && (
        <button type="button" className="st-btn sm w-full st-tpv-more" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? t('Show fewer') : `${t('Show all')} (${list.length})`}
        </button>
      )}
    </Card>
  );
}
