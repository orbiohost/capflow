'use client';

/*
 * Phones: the text toolbar above the keyboard while a text layer is typed into on the canvas
 * (CapCut style). Font · Size · Colour · B · I · Align · Spacing · Bullets · Done; Font and
 * Colour open their sheets, the others a small panel above the bar.
 *
 * The bar keeps the keyboard up (its buttons don't take the focus). The text box stays in edit
 * while the bar or one of its sheets is used (see TextEditBox in Preview.jsx).
 */
import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { portalHost } from './portalHost';
import { AlignCenter, AlignJustify, AlignLeft, AlignRight, Bold, Check, Italic, List, Palette, Space, Type, X } from 'lucide-react';
import { watchViewport } from '@/components/phoneSheet';
import { useBack } from '../mobile/back';
import { FontPicker } from './inspector/FontPicker';
import { ListCard, MoreSpacing } from './inspector/TextList';
import { Row, Swatches } from './inspector/controls';
import { allWords } from '../model';
import { updText } from './inspector/common';
import { hasDevanagari, devanagariMatch } from '../engine/textLayout';
import { useT } from '../i18n';

/** Where a tap leaves the text in edit: the bar, its panels and the sheets they open. */
export const TEXT_TOOLS_KEEP = '.tt-bar, .tt-pop, .ph-sheet';
/** Open panels / sheets of the bar: while one is up, losing the focus doesn't end the edit. */
export const TEXT_TOOLS_OPEN = '.tt-pop, .ph-sheet';

const ALIGN = { left: AlignLeft, center: AlignCenter, right: AlignRight, justify: AlignJustify };
const NEXT_ALIGN = { left: 'center', center: 'right', right: 'justify', justify: 'left' };

export function TextTools({ clip, onDone }) {
  const t = useT();
  const s = clip.text;
  const [pop, setPop] = useState(null); // 'size' | 'colour' | 'spacing' | 'list'
  const closePop = useCallback(() => setPop(null), []);
  useEffect(() => watchViewport(), []);
  useBack(!!pop, closePop);

  const set = (k, v, key) => updText(clip, (c) => (c.text[k] = structuredClone(v)), key ?? `text.${k}`);
  const pickFont = (family, addToDoc) =>
    updText(clip, (c, d) => {
      if (c.id === clip.id) addToDoc?.(d);
      c.text.font = family;
      if (hasDevanagari(allWords(c)) || c.text.hiFont) c.text.hiFont = devanagariMatch(family);
    });
  const toggle = (id) => setPop((p) => (p === id ? null : id));
  const align = s.align || 'center';
  const AlignIcon = ALIGN[align] || (align.startsWith('justify') && AlignJustify) || AlignCenter;
  const host = portalHost();
  if (!host) return null;

  const btn = (id, label, Icon, on, onClick) => (
    <button key={id} type="button" className="tt-btn" aria-label={label} title={label} aria-pressed={!!on} onClick={onClick}>
      <Icon className="w-5 h-5" />
      <span>{label}</span>
    </button>
  );

  return createPortal(
    <>
      {pop && (
        <div className="tt-pop st-scroll" role="dialog" aria-label={t('Text settings')}>
          <div className="tt-pop-head">
            <span>{{ size: t('Size'), colour: t('Colour'), spacing: t('Spacing'), list: t('Bullets & numbers') }[pop]}</span>
            <button type="button" className="tt-x" aria-label={t('Close')} onClick={closePop}><X className="w-4 h-4" /></button>
          </div>
          {pop === 'size' && (
            <Row label={s.box && (s.boxFit || 'shrink') === 'shrink' ? t('Max size') : t('Size')} value={s.size} min={8} max={400} onChange={(v) => set('size', v)} />
          )}
          {pop === 'colour' && <Swatches gradient value={s.color} onChange={(v) => set('color', v)} />}
          {pop === 'spacing' && (
            <div className="flex flex-col gap-2">
              {hasDevanagari(s.content)
                ? <p className="text-[12px]" style={{ color: 'var(--s-faint)' }}>{t('Letter spacing is not used for Hindi: it breaks the top line')}</p>
                : <Row label={t('Letters')} value={s.letterSpacing || 0} min={-10} max={50} step={0.5} onChange={(v) => set('letterSpacing', v)} />}
              <MoreSpacing s={s} set={set} />
              <Row label={t('Lines')} value={s.lineHeight || 1.15} min={0.7} max={2.5} step={0.05} onChange={(v) => set('lineHeight', v)} />
            </div>
          )}
          {pop === 'list' && <ListCard s={s} set={set} />}
        </div>
      )}
      {/* mousedown default would move the focus out of the text and close the keyboard */}
      <div className="tt-bar" role="toolbar" aria-label={t('Text')} onMouseDown={(e) => e.target.closest('input, textarea') || e.preventDefault()}>
        <div className="tt-font"><FontPicker value={s.font} onPick={pickFont} /></div>
        {btn('size', t('Size'), Type, pop === 'size', () => toggle('size'))}
        {btn('colour', t('Colour'), Palette, pop === 'colour', () => toggle('colour'))}
        {btn('bold', t('Bold'), Bold, s.weight >= 700, () => set('weight', s.weight >= 700 ? 400 : 800))}
        {btn('italic', t('Italic'), Italic, s.italic, () => set('italic', !s.italic))}
        {btn('align', t('Align'), AlignIcon, false, () => set('align', NEXT_ALIGN[align] || 'center'))}
        {btn('spacing', t('Spacing'), Space, pop === 'spacing', () => toggle('spacing'))}
        {btn('list', t('Bullets'), List, pop === 'list', () => toggle('list'))}
        <button type="button" className="tt-btn tt-done" aria-label={t('Done')} title={t('Done')} onClick={onDone}>
          <Check className="w-5 h-5" />
          <span>{t('Done')}</span>
        </button>
      </div>
    </>,
    host,
  );
}
