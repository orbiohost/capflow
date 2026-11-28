import { useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  CaseUpper,
  ChevronDown,
  Italic,
  Layers,
  Move,
  Palette,
  Sparkles,
  Type,
  WholeWord,
} from 'lucide-react';
import { captionFontStack, captionFontWeight, DEFAULT_STYLE, FONT_WEIGHT_LABELS, fontWeightsFor } from '@capflow/shared';
import { cn } from '@/lib/cn';
import { HIGHLIGHT_MODES } from '../../constants';
import { useEditorStore } from '../../store';
import { ColorField, ColorSwatch, RangeField, Segmented, ToggleField } from '../fields';
import { AnimationPicker } from './AnimationPicker';
import { FontPicker } from './FontPicker';

const ALIGNMENTS = [
  { value: 'left', icon: AlignLeft, title: 'Align left' },
  { value: 'center', icon: AlignCenter, title: 'Align center' },
  { value: 'right', icon: AlignRight, title: 'Align right' },
];

/** Quick spots for the caption block (centre of the block, in % of the frame). */
const POSITION_PRESETS = [
  { value: 18, label: 'Top' },
  { value: 50, label: 'Middle' },
  { value: 78, label: 'Bottom' },
];

/** Collapsible group of controls. */
function Section({ id, title, icon: Icon, open, onToggle, children }) {
  return (
    <section className="border-b border-white/[0.06] last:border-b-0">
      <button
        type="button"
        onClick={() => onToggle(id)}
        aria-expanded={open}
        className="w-full flex items-center gap-2 py-3 text-left group"
      >
        <Icon className="w-3.5 h-3.5 text-white/40 group-hover:text-white/70 transition-colors" />
        <span className="flex-1 text-[12px] font-semibold text-white/85">{title}</span>
        <ChevronDown className={cn('w-3.5 h-3.5 text-white/35 transition-transform duration-200', !open && '-rotate-90')} />
      </button>
      {open && <div className="pb-4 space-y-3">{children}</div>}
    </section>
  );
}

/** Small label + optional colour chip heading a group inside a section. */
function SubHeading({ children, color, onColor }) {
  return (
    <div className="flex items-center justify-between pt-1">
      <span className="text-[10.5px] font-semibold uppercase tracking-wider text-white/40">{children}</span>
      {color && <ColorSwatch value={color} onChange={onColor} label={`${children} color`} />}
    </div>
  );
}

function IconToggle({ active, onClick, title, icon: Icon }) {
  return (
    <button
      type="button"
      title={title}
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        'w-8 h-8 shrink-0 rounded-lg flex items-center justify-center border transition-colors',
        active
          ? 'bg-brand/15 border-brand/50 text-white'
          : 'bg-white/[0.05] border-white/[0.06] text-white/50 hover:text-white/85',
      )}
    >
      <Icon className="w-3.5 h-3.5" />
    </button>
  );
}

export function StyleTab() {
  const style = useEditorStore((s) => s.style);
  const setStyle = useEditorStore((s) => s.setStyle);
  const [open, setOpen] = useState(() => new Set(['text', 'color']));
  const toggle = (id) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const section = (id) => ({ id, open: open.has(id), onToggle: toggle });

  const weights = fontWeightsFor(style.fontFamily);
  const weight = captionFontWeight(style.fontFamily, style.fontWeight);
  const positionX = style.positionX ?? DEFAULT_STYLE.positionX;

  return (
    <div className="-mt-1">
      <Section title="Text" icon={Type} {...section('text')}>
        <FontPicker value={style.fontFamily} onChange={(fontFamily) => setStyle({ fontFamily })} />

        {weights.length > 1 ? (
          <Segmented
            columns={3}
            value={weight}
            onChange={(fontWeight) => setStyle({ fontWeight })}
            options={weights.map((w) => ({
              value: w,
              label: FONT_WEIGHT_LABELS[w],
              style: { fontFamily: captionFontStack(style.fontFamily), fontWeight: w },
            }))}
          />
        ) : (
          <p className="text-[11px] text-white/35">
            This font comes in one weight ({FONT_WEIGHT_LABELS[weight] ?? weight}).
          </p>
        )}

        <div className="space-y-1">
          <RangeField
            label="Size"
            value={style.fontSize}
            min={12}
            // slider covers everyday sizes; type in the box for anything up to 2000px
            max={200}
            inputMax={2000}
            unit="px"
            onChange={(fontSize) => setStyle({ fontSize })}
          />
          <RangeField
            label="Spacing"
            value={style.letterSpacing}
            min={-4}
            max={12}
            step={0.5}
            unit="px"
            onChange={(letterSpacing) => setStyle({ letterSpacing })}
          />
        </div>

        <div className="flex items-center gap-1.5">
          <Segmented
            className="flex-1"
            value={style.alignment}
            onChange={(alignment) => setStyle({ alignment })}
            options={ALIGNMENTS}
          />
          <IconToggle title="Italic" icon={Italic} active={style.italic} onClick={() => setStyle({ italic: !style.italic })} />
          <IconToggle
            title="UPPERCASE"
            icon={CaseUpper}
            active={style.uppercase}
            onClick={() => setStyle({ uppercase: !style.uppercase })}
          />
        </div>
      </Section>

      <Section title="Colors" icon={Palette} {...section('color')}>
        <div className="grid grid-cols-2 gap-2">
          <ColorField label="Text" value={style.textColor} onChange={(textColor) => setStyle({ textColor })} />
          <ColorField
            label="Spoken word"
            value={style.highlightColor}
            onChange={(highlightColor) => setStyle({ highlightColor })}
          />
        </div>
      </Section>

      <Section title="Highlight & Animation" icon={Sparkles} {...section('animation')}>
        <SubHeading>Highlight</SubHeading>
        <Segmented
          columns={2}
          value={style.highlightMode}
          onChange={(highlightMode) => setStyle({ highlightMode })}
          options={HIGHLIGHT_MODES}
        />
        <SubHeading>Word animation</SubHeading>
        <AnimationPicker value={style.animation} style={style} onChange={(animation) => setStyle({ animation })} />
      </Section>

      <Section title="Position" icon={Move} {...section('position')}>
        <Segmented
          value={positionX === 50 ? style.positionY : null}
          onChange={(positionY) => setStyle({ positionY, positionX: 50 })}
          options={POSITION_PRESETS}
        />
        <div className="space-y-1">
          <RangeField
            label="Vertical"
            value={style.positionY}
            min={5}
            max={95}
            unit="%"
            onChange={(positionY) => setStyle({ positionY })}
          />
          <RangeField
            label="Horizontal"
            value={positionX}
            min={5}
            max={95}
            unit="%"
            onChange={(positionX) => setStyle({ positionX })}
          />
        </div>
        <p className="text-[10.5px] text-white/35">Or pause the video and drag the caption.</p>
      </Section>

      <Section title="Effects" icon={Layers} {...section('effects')}>
        <SubHeading color={style.outlineColor} onColor={(outlineColor) => setStyle({ outlineColor })}>
          Outline
        </SubHeading>
        <RangeField
          label="Width"
          value={style.outlineWidth}
          min={0}
          max={10}
          unit="px"
          onChange={(outlineWidth) => setStyle({ outlineWidth })}
        />

        <SubHeading color={style.shadowColor} onColor={(shadowColor) => setStyle({ shadowColor })}>
          Shadow
        </SubHeading>
        <div className="space-y-1">
          <RangeField
            label="Blur"
            value={style.shadowBlur}
            min={0}
            max={20}
            unit="px"
            onChange={(shadowBlur) => setStyle({ shadowBlur })}
          />
          <RangeField
            label="Offset X"
            value={style.shadowOffsetX}
            min={-12}
            max={12}
            unit="px"
            onChange={(shadowOffsetX) => setStyle({ shadowOffsetX })}
          />
          <RangeField
            label="Offset Y"
            value={style.shadowOffsetY}
            min={-12}
            max={12}
            unit="px"
            onChange={(shadowOffsetY) => setStyle({ shadowOffsetY })}
          />
        </div>

        <SubHeading color={style.boxColor} onColor={(boxColor) => setStyle({ boxColor })}>
          Background
        </SubHeading>
        <RangeField
          label="Opacity"
          value={Math.round(style.boxOpacity * 100)}
          min={0}
          max={100}
          step={5}
          unit="%"
          onChange={(percent) => setStyle({ boxOpacity: percent / 100 })}
        />
      </Section>

      <Section title="Words" icon={WholeWord} {...section('words')}>
        <div className="space-y-1">
          <ToggleField
            label="Build line word by word"
            checked={style.wordReveal}
            onChange={(wordReveal) => setStyle({ wordReveal })}
          />
          <ToggleField label="Auto emoji" checked={style.autoEmoji} onChange={(autoEmoji) => setStyle({ autoEmoji })} />
          <ToggleField
            label="Mask profanity (*)"
            checked={style.profanityFilter}
            onChange={(profanityFilter) => setStyle({ profanityFilter })}
          />
          <ToggleField
            label="Hide punctuation"
            checked={style.hidePunctuation}
            onChange={(hidePunctuation) => setStyle({ hidePunctuation })}
          />
        </div>
      </Section>
    </div>
  );
}
