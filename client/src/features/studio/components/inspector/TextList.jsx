'use client';

/*
 * Text inspector: the Spacing card's extra rows and the Bullets card (text.list, see
 * engine/textList.js). Every Enter in the text starts a new item.
 */
import { ImagePlus } from 'lucide-react';
import { useOpenStudio as useStudio } from '../../store';
import { importFiles } from '../../actions';
import { pickFiles } from '../ui';
import { useT } from '../../i18n';
import { Card, Row, Swatches } from './controls';
import { clusters } from '../../engine/textLayout';
import { BULLETS, DEFAULT_LIST, LIST_ICONS, NUMBER_FORMATS, listOn, numberLabel } from '../../engine/textList';

/** The list settings a text gets when bullets are switched on (the kind it had before, if any). */
export const startList = (s) => {
  const list = { ...DEFAULT_LIST, ...(s.list || {}) };
  return { ...list, type: list.type !== 'none' ? list.type : list.last || 'bullet' };
};

const TYPES = [['bullet', 'Bullet'], ['number', 'Number'], ['icon', 'Icon'], ['image', 'Image']];

/** Word / paragraph spacing and the first-line indent (the Letters and Lines rows stay in the card). */
export function MoreSpacing({ s, set }) {
  const t = useT();
  return (
    <>
      <Row label={t('Words')} value={s.wordSpacing || 0} min={-20} max={100} step={0.5} onChange={(v) => set('wordSpacing', v)} />
      <Row label={t('Paragraph')} value={s.paraSpacing || 0} min={0} max={200} onChange={(v) => set('paraSpacing', v)} />
      {listOn(s) ? (
        <p className="text-[11px]" style={{ color: 'var(--s-faint)' }}>{t('With bullets on, the indent is set in the Bullets card.')}</p>
      ) : (
        <Row label={t('Indent')} value={s.indent || 0} min={0} max={200} onChange={(v) => set('indent', v)} />
      )}
    </>
  );
}

const Grid = ({ children, label }) => (
  <div className="grid gap-1" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(34px, 1fr))' }} role="radiogroup" aria-label={label}>{children}</div>
);
const Choice = ({ on, onClick, title, children }) => (
  <button type="button" role="radio" aria-checked={on} title={title} onClick={onClick}
    className="h-[34px] rounded-lg flex items-center justify-center text-[16px] leading-none"
    style={{ background: on ? 'var(--s-accent-soft, var(--s-hover))' : 'var(--s-bg)', border: `1px solid ${on ? 'var(--s-accent)' : 'var(--s-line)'}`, color: 'var(--s-text)' }}>
    {children}
  </button>
);

export function ListCard({ s, set }) {
  const t = useT();
  const on = listOn(s);
  const list = { ...DEFAULT_LIST, ...(s.list || {}) };
  const media = useStudio((st) => st.doc?.media);
  const images = (media || []).filter((m) => m.type === 'image');
  const patch = (p, key) => set('list', { ...list, ...p }, key ? `text.list.${key}` : 'text.list');
  const toggle = (v) => set('list', v ? startList(s) : { ...list, type: 'none', last: list.type });

  const upload = async () => {
    const files = await pickFiles({ accept: 'image/png,image/svg+xml,image/webp,image/jpeg', multiple: false });
    if (!files?.length) return;
    const [m] = await importFiles(files);
    if (m) patch({ type: 'image', mediaId: m.id });
  };

  return (
    <Card id="text.list" title={t('Bullets & numbers')} enabled={on} onToggle={toggle}
      info={t('A marker before every line: each Enter starts a new item. Empty lines get none.')}>
      <div className="flex flex-col gap-2.5">
        <div className="st-seg !flex" role="group" aria-label={t('Marker type')}>
          {TYPES.map(([id, label]) => (
            <button key={id} type="button" aria-pressed={list.type === id} className="flex-1 !h-7 !text-[12px]" onClick={() => patch({ type: id })}>{t(label)}</button>
          ))}
        </div>

        {list.type === 'bullet' && (
          <>
            <Grid label={t('Bullet')}>
              {BULLETS.map((b) => <Choice key={b} on={list.marker === b} title={b} onClick={() => patch({ marker: b })}>{b}</Choice>)}
            </Grid>
            <label className="st-row">
              <span className="st-name">{t('Your own')}</span>
              <input className="st-input flex-1 !h-8 text-[15px]" value={list.marker} placeholder="• ✓ 🔥 👉"
                aria-label={t('Any character or emoji as the bullet')}
                onChange={(e) => patch({ marker: clusters(e.target.value.trim()).slice(-2).join('') || '•' }, 'marker')} />
            </label>
          </>
        )}

        {list.type === 'number' && (
          <>
            <Grid label={t('Number style')}>
              {NUMBER_FORMATS.map(([id]) => (
                <Choice key={id} on={list.format === id} title={`${numberLabel(id, 1)} ${numberLabel(id, 2)} ${numberLabel(id, 3)}`} onClick={() => patch({ format: id })}>
                  <span className="text-[12px] font-semibold">{numberLabel(id, 1)}</span>
                </Choice>
              ))}
            </Grid>
            <Row label={t('Start at')} value={list.start ?? 1} min={1} max={99} onChange={(v) => patch({ start: Math.max(1, Math.round(v)) }, 'start')} />
          </>
        )}

        {list.type === 'icon' && (
          <Grid label={t('Icon')}>
            {Object.entries(LIST_ICONS).map(([id, ic]) => (
              <Choice key={id} on={list.icon === id} title={t(ic.label)} onClick={() => patch({ icon: id })}>
                <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
                  <path d={ic.d} fill={ic.fill ? 'currentColor' : 'none'} fillRule="evenodd" stroke={ic.fill ? 'none' : 'currentColor'} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </Choice>
            ))}
          </Grid>
        )}

        {list.type === 'image' && (
          <Grid label={t('Picture')}>
            {images.map((m) => (
              <Choice key={m.id} on={list.mediaId === m.id} title={m.name} onClick={() => patch({ mediaId: m.id })}>
                {m.thumb ? <img src={m.thumb} alt="" className="w-6 h-6 object-contain" draggable={false} /> : <span className="text-[10px]">{(m.name || '?').slice(0, 3)}</span>}
              </Choice>
            ))}
            <Choice on={false} title={t('Upload a PNG or SVG')} onClick={upload}><ImagePlus className="w-4 h-4" /></Choice>
          </Grid>
        )}

        {list.type !== 'image' && (
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-2">
              <span className="text-[12px] flex-1" style={{ color: 'var(--s-dim)' }}>{t('Marker colour')}</span>
              <button type="button" className="text-[11px] px-2 h-6 rounded-md" aria-pressed={!list.color}
                style={{ background: !list.color ? 'var(--s-hover)' : 'transparent', color: 'var(--s-dim)', border: '1px solid var(--s-line)' }}
                onClick={() => patch({ color: null })}>{t('Same as text')}</button>
            </div>
            <Swatches compact gradient value={list.color || s.color} onChange={(v) => patch({ color: v }, 'color')} />
          </div>
        )}
        <Row label={t('Size')} value={Math.round((list.size ?? 1) * 100)} min={40} max={250} suffix="%" onChange={(v) => patch({ size: v / 100 }, 'size')} />
        <Row label={t('Gap')} value={list.gap ?? 16} min={0} max={120} onChange={(v) => patch({ gap: v }, 'gap')} />
        <Row label={t('Indent')} value={list.indent ?? 0} min={0} max={200} onChange={(v) => patch({ indent: v }, 'indent')} />
        <label className="flex items-center gap-2 text-[12px] min-h-[28px]" style={{ color: 'var(--s-dim)' }}>
          <input type="checkbox" checked={list.hanging !== false} onChange={(e) => patch({ hanging: e.target.checked })} />
          {t('Wrapped lines line up with the text')}
        </label>
      </div>
    </Card>
  );
}
