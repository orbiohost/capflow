'use client';

/*
 * Text clip inspector, laid out like a mobile-first editor (CapCut style):
 *   Text tab       text box, one-click style presets, font, size + B / I / AA / alignment,
 *                  colour swatches, then Stroke / Shadow / Background / Spacing / Bullets as switchable cards
 *   Animation tab  In / Out / Loop as tiles; picking one previews it on the canvas
 */
import { useRef, useState } from 'react';
import * as ops from '../../ops';
import { TEXT_PATHS, TEXT_PATH_KEYS, valueAt } from '../../model';
import { BLEND_MODES } from '../../engine/catalog';
import {
  Activity, BookmarkPlus, AlignCenter, AlignLeft, AlignRight, AlignVerticalJustifyCenter, AlignVerticalJustifyEnd, AlignVerticalJustifyStart, ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Ban, Bold, CaseUpper, ChevronDown,
  Droplets, Italic, Keyboard, MoveVertical, Rainbow, Repeat, RotateCw, Sparkles, Type, Vibrate, Waves, Wind, Zap, ZoomIn, ZoomOut,
} from 'lucide-react';
import { useOpenStudio as useStudio, useShownTime } from '../../store';
import { Dropdown, InfoTip, KeyframeNav, openMenu } from '../ui';
import { brandTexts, useBrand } from '@/features/brand/store';
import { FontPicker } from './FontPicker';
import { TextAnimators } from './TextAnimators';
import { ListCard, MoreSpacing } from './TextList';
import { Card, IconToggle, KRow, Row, Segmented, Swatches } from './controls';
import { keyframeNav, upd, updText, useSelectedTextCount } from './common';
import { TextSample } from '../TextPreview';
import { TextStyleGrid } from '../TextStyles';
import { bgPads, measureTextClip } from '../../engine/draw';
import { devanagariMatch, hasDevanagari } from '../../engine/textLayout';
import { TEXT_BG_ANIMS, TEXT_BG_MODES, TEXT_UNIT_ANIMS } from '../../engine/catalog';
import { useT } from '../../i18n';
import { localTime } from '../../scope';

const S = () => useStudio.getState();

const WEIGHTS = [[300, 'Light'], [400, 'Regular'], [500, 'Medium'], [600, 'Semibold'], [700, 'Bold'], [800, 'Extra'], [900, 'Black']];

const SIDES = [['top', 'Top'], ['right', 'Right'], ['bottom', 'Bottom'], ['left', 'Left']];

/** Background padding: one slider for all sides, or (Custom sides) one per side. */
function BgPadding({ s, set }) {
  const custom = !!s.bgPad;
  const pads = bgPads(s);
  return (
    <>
      <div className="flex items-center gap-1 p-0.5 rounded-lg" style={{ background: 'var(--s-bg)' }}>
        <IconToggle title="Same padding on every side" on={!custom} onClick={() => custom && set('bgPad', null, 'text.bgPad')}>
          <span className="text-[12px]">All sides</span>
        </IconToggle>
        <IconToggle title="Set the padding of each side" on={custom} onClick={() => !custom && set('bgPad', { ...pads }, 'text.bgPad')}>
          <span className="text-[12px]">Custom sides</span>
        </IconToggle>
      </div>
      {custom ? (
        SIDES.map(([k, label]) => (
          <Row key={k} label={label} value={pads[k]} min={0} max={120} onChange={(v) => set('bgPad', { ...pads, [k]: v }, `text.bgPad.${k}`)} />
        ))
      ) : (
        <Row label="Padding" value={s.bgPadding} min={0} max={80} onChange={(v) => set('bgPadding', v)} />
      )}
    </>
  );
}

const FITS = [
  ['shrink', 'Auto fit', 'Shrink the text so it always fits inside the box'],
  ['height', 'Auto height', 'Keep the width; the box grows or shrinks with the text'],
  ['none', 'Fixed', 'Keep the text size; anything that spills out of the box is cut off'],
];

/** The "Text box" checkbox and, once ticked, the box settings it unlocks. */
function TextBox({ clip, s, set }) {
  const on = !!s.box;
  const fit = s.boxFit || 'shrink';
  const toggle = (checked) => {
    if (!checked) return set('box', false);
    // start each box around its text as it is now, so switching it on doesn't jump
    updText(clip, (c) => {
      const m = measureTextClip(c.text);
      Object.assign(c.text, { box: true, boxW: Math.round(Math.max(200, m.w + 40)), boxH: Math.round(Math.max(100, m.h + 20)) });
    });
  };
  return (
    <div className="rounded-xl p-2.5 flex flex-col gap-2" style={{ background: 'var(--s-raised)', border: '1px solid var(--s-line)' }}>
      <label className="flex items-center gap-2 cursor-pointer select-none" title="Turn the text into a box: the words wrap inside a set width and height">
        <input type="checkbox" className="w-4 h-4 cursor-pointer" style={{ accentColor: 'var(--s-accent)' }} checked={on} onChange={(e) => toggle(e.target.checked)} />
        <span className="flex-1 flex items-center gap-1 text-[12px] font-semibold">
          Text box
          <InfoTip>
            Words wrap inside a set width and height. <b>Auto fit</b> shrinks the text to fit the box (Size becomes the largest it may get), <b>Auto height</b> grows the box with the text, <b>Fixed</b> cuts off what spills out.
            Drag the box&apos;s side handles on the preview to resize it.
          </InfoTip>
        </span>
      </label>
      {on && (
        <>
          <div className="flex gap-1 p-0.5 rounded-lg" style={{ background: 'var(--s-bg)' }}>
            {FITS.map(([id, label, tip]) => (
              <IconToggle key={id} title={tip} on={fit === id} onClick={() => set('boxFit', id)}>
                <span className="text-[12px]">{label}</span>
              </IconToggle>
            ))}
          </div>
          <Row label="Width" value={s.boxW || 800} min={40} max={4000} onChange={(v) => set('boxW', v)} />
          {fit !== 'height' && <Row label="Height" value={s.boxH || 300} min={20} max={4000} onChange={(v) => set('boxH', v)} />}
          {fit !== 'height' && (
            <div className="flex gap-1 p-0.5 rounded-lg" style={{ background: 'var(--s-bg)' }}>
              <IconToggle title="Text at the top of the box" on={s.vAlign === 'top'} onClick={() => set('vAlign', 'top')}><AlignVerticalJustifyStart className="w-4 h-4" /></IconToggle>
              <IconToggle title="Text in the middle of the box" on={!s.vAlign || s.vAlign === 'middle'} onClick={() => set('vAlign', 'middle')}><AlignVerticalJustifyCenter className="w-4 h-4" /></IconToggle>
              <IconToggle title="Text at the bottom of the box" on={s.vAlign === 'bottom'} onClick={() => set('vAlign', 'bottom')}><AlignVerticalJustifyEnd className="w-4 h-4" /></IconToggle>
            </div>
          )}
        </>
      )}
    </div>
  );
}

/**
 * Layer opacity (animatable, same value as Transform > Opacity) and blend mode. Both go to every
 * selected text layer; with keyframes the value is set at the playhead, like any animated slider.
 */
function OpacityBlend({ clip }) {
  const time = useShownTime();
  const local = localTime(clip, time);
  const opacity = Math.round(valueAt(clip, 'opacity', local) * 100);
  const setOpacity = (v) =>
    updText(clip, (c, d) => ops.setAnimated(d, c.id, 'opacity', Math.max(0, Math.min(100, v)) / 100, localTime(c)), 'opacity');
  const blend = clip.blend || 'normal';
  return (
    <div className="rounded-xl p-2.5 flex flex-col gap-2" style={{ background: 'var(--s-raised)', border: '1px solid var(--s-line)' }}>
      <div className="flex items-center gap-1 text-[11px] font-semibold" style={{ color: 'var(--s-dim)' }}>
        Opacity &amp; blend
        <InfoTip>Opacity fades the whole text layer (stroke, shadow and background too). Blend mode mixes it with the layers below: Screen and Lighten glow on dark video, Multiply darkens, Overlay and Soft light add contrast.</InfoTip>
      </div>
      <div className="flex items-center gap-1">
        <div className="flex-1 min-w-0">
          <Row label="Opacity" value={opacity} min={0} max={100} suffix="%" onChange={setOpacity} />
        </div>
        <KeyframeNav kf={keyframeNav(clip, 'opacity', local)} />
      </div>
      <div className="flex items-center gap-2.5">
        <span className="text-[12px] w-[70px] shrink-0" style={{ color: 'var(--s-dim)' }}>Blend</span>
        <Dropdown className="flex-1" value={blend} onChange={(v) => updText(clip, (c) => (c.blend = v))} options={BLEND_MODES} ariaLabel="Blend mode" searchable={false} />
      </div>
    </div>
  );
}

/** Shown when several text layers are selected: the changes below style all of them. */
function MultiTextNote() {
  const n = useSelectedTextCount();
  if (n < 2) return null;
  return (
    <div className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[12px] font-medium" style={{ background: 'var(--s-accent-soft)', color: 'var(--s-text)' }}>
      <span className="flex-1">Styling {n} text layers</span>
      <InfoTip>Font, size, colour, effects, opacity, blend, text box and animation changes apply to every selected text layer. The words stay separate: the text field edits this layer only.</InfoTip>
    </div>
  );
}

/** A text layer made from captions: one click selects them all, so a change styles every one. */
function CaptionTextNote({ clip }) {
  const count = useStudio((st) => (clip.captionText && clip.groupId ? st.doc.clips.filter((c) => c.groupId === clip.groupId).length : 0));
  const selected = useStudio((st) => st.selection.length);
  if (count < 2 || selected >= count) return null;
  return (
    <button type="button" className="st-btn sm w-full" onClick={() => S().select(ops.groupOf(S().doc, clip.id))} title="Select every text layer made from these captions: font, colour, size and animation changes then apply to all">
      Style all {count} caption layers together
    </button>
  );
}

export function TextStyleTab({ clip }) {
  const s = clip.text;
  const area = useRef(null);
  const kits = useBrand((st) => st.kits);
  // the words belong to this layer; every other change styles all selected text layers
  const set = (k, v, key) => (k === 'content' ? upd : updText)(clip, (c) => {
    c.text[k] = structuredClone(v);
    // Hindi typed into a font without Hindi letters: use a matching Devanagari font for them
    if (k === 'content' && !c.text.hiFont && hasDevanagari(v)) c.text.hiFont = devanagariMatch(c.text.font);
  }, key ?? `text.${k}`);
  const setMany = (obj) => updText(clip, (c) => Object.assign(c.text, structuredClone(obj)));

  const pickFont = (family, addToDoc) =>
    updText(clip, (c, d) => {
      if (c.id === clip.id) addToDoc?.(d);
      c.text.font = family;
      if (hasDevanagari(c.text.content) || c.text.hiFont) c.text.hiFont = devanagariMatch(family);
    });

  // saved brand text (name, website, handle...) goes in where the cursor is
  const insertText = (value) => {
    const el = area.current;
    const at = el ? [el.selectionStart, el.selectionEnd] : [s.content.length, s.content.length];
    const next = s.content.slice(0, at[0]) + value + s.content.slice(at[1]);
    set('content', next, 'content');
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(at[0] + value.length, at[0] + value.length);
    });
  };
  const savedTextMenu = (e) => {
    useBrand.getState().load();
    const texts = brandTexts(kits);
    const content = s.content.trim();
    openMenu(e, [
      ...(texts.length
        ? [{ heading: 'Saved text' }, ...texts.map((t) => ({ label: t.label || 'Text', hint: `${t.value.replace(/\s+/g, ' ').slice(0, 60)}${t.value.length > 60 ? '…' : ''}`, icon: Type, onClick: () => insertText(t.value) }))]
        : [{ label: 'No saved text yet', disabled: true }]),
      '-',
      ...kits.map((k) => ({
        label: `Save this text to ${k.name}`,
        disabled: !content,
        onClick: () => {
          useBrand.getState().updateKit(k.id, (data) => ({ ...data, texts: [...(data.texts || []), { label: content.split('\n')[0].slice(0, 24), value: s.content }] }));
          S().notify(`Saved to ${k.name}`);
        },
      })),
      { label: kits.length ? 'Manage brand kits…' : 'Create a brand kit…', onClick: () => window.open('/brand', '_blank') },
    ]);
  };

  return (
    <div className="p-3 flex flex-col gap-3">
      <MultiTextNote />
      <CaptionTextNote clip={clip} />
      {/* the words */}
      <div className="flex items-center -mb-1.5">
        <span className="flex-1 text-[11px] font-semibold" style={{ color: 'var(--s-dim)' }}>Text</span>
        <button type="button" className="st-linkbtn" onClick={savedTextMenu} title="Insert your saved brand text: name, website, handle…">
          <BookmarkPlus className="w-3 h-3" />Saved text
        </button>
      </div>
      <textarea
        ref={area}
        className="w-full rounded-xl px-3 py-2.5 text-[13px] leading-snug resize-none outline-none transition-colors"
        style={{ background: 'var(--s-raised)', border: '1px solid var(--s-line)', color: 'var(--s-text)', minHeight: 64, fontFamily: s.font }}
        rows={Math.min(6, Math.max(2, s.content.split('\n').length))}
        value={s.content}
        placeholder="Enter text"
        onFocus={(e) => (e.target.style.borderColor = 'var(--s-accent)')}
        onBlur={(e) => (e.target.style.borderColor = 'var(--s-line)')}
        onChange={(e) => set('content', e.target.value, 'content')}
      />

      {/* styles (one list with the Text panel): the words stay */}
      <div>
        <div className="text-[11px] font-semibold mb-1.5" style={{ color: 'var(--s-dim)' }}>Styles</div>
        <TextStyleGrid columns={3} />
      </div>

      {/* font */}
      <div>
        <div className="text-[11px] font-semibold mb-1.5" style={{ color: 'var(--s-dim)' }}>Font</div>
        <div className="flex gap-1.5">
          <div className="flex-1 min-w-0"><FontPicker value={s.font} onPick={pickFont} /></div>
          <Dropdown className="!h-9 !w-[100px]" value={s.weight} onChange={(v) => set('weight', Number(v))} title="Weight" options={WEIGHTS} />
        </div>
        <HindiFontNote s={s} />
      </div>

      {/* size + format */}
      <div className="rounded-xl p-2.5 flex flex-col gap-2" style={{ background: 'var(--s-raised)', border: '1px solid var(--s-line)' }}>
        <Row label={s.box && (s.boxFit || 'shrink') === 'shrink' ? 'Max size' : 'Size'} value={s.size} min={8} max={400} onChange={(v) => set('size', v)} />
        <div className="flex gap-1 p-0.5 rounded-lg" style={{ background: 'var(--s-bg)' }}>
          <IconToggle title="Bold" on={s.weight >= 700} onClick={() => set('weight', s.weight >= 700 ? 400 : 800)}><Bold className="w-4 h-4" /></IconToggle>
          <IconToggle title="Italic" on={s.italic} onClick={() => set('italic', !s.italic)}><Italic className="w-4 h-4" /></IconToggle>
          <IconToggle title="Uppercase" on={s.uppercase} onClick={() => set('uppercase', !s.uppercase)}><CaseUpper className="w-4 h-4" /></IconToggle>
          <span className="w-px my-1.5" style={{ background: 'var(--s-line)' }} />
          <IconToggle title="Align left" on={s.align === 'left'} onClick={() => set('align', 'left')}><AlignLeft className="w-4 h-4" /></IconToggle>
          <IconToggle title="Align centre" on={s.align === 'center'} onClick={() => set('align', 'center')}><AlignCenter className="w-4 h-4" /></IconToggle>
          <IconToggle title="Align right" on={s.align === 'right'} onClick={() => set('align', 'right')}><AlignRight className="w-4 h-4" /></IconToggle>
        </div>
      </div>

      <TextBox clip={clip} s={s} set={set} />

      <OpacityBlend clip={clip} />

      {/* colour */}
      <div>
        <div className="text-[11px] font-semibold mb-1.5" style={{ color: 'var(--s-dim)' }}>Colour</div>
        <Swatches gradient value={s.color} onChange={(v) => set('color', v)} />
      </div>

      {/* effects */}
      <div>
        <Card title="Stroke" enabled={s.strokeWidth > 0} onToggle={(on) => setMany({ strokeWidth: on ? 4 : 0 })}>
          <Swatches compact gradient value={s.strokeColor} onChange={(v) => set('strokeColor', v)} />
          <Row label="Thickness" value={s.strokeWidth} min={0.5} max={20} step={0.5} onChange={(v) => set('strokeWidth', v)} />
        </Card>
        <Card title="Shadow" enabled={s.shadow} onToggle={(on) => set('shadow', on)}>
          <Swatches compact value={s.shadowColor} onChange={(v) => set('shadowColor', v)} />
          <Row label="Blur" value={s.shadowBlur} min={0} max={60} onChange={(v) => set('shadowBlur', v)} />
        </Card>
        <Card title="Background" enabled={s.background} onToggle={(on) => (on ? setMany({ background: true, bgMode: 'fit' }) : set('background', false))}>
          <BgModes s={s} set={set} />
          <Swatches compact gradient value={s.bgColor} onChange={(v) => set('bgColor', v)} />
          <BgPadding s={s} set={set} />
          <Row label="Roundness" value={s.bgRadius} min={0} max={80} onChange={(v) => set('bgRadius', v)} />
          {(s.bgMode === 'bars' || s.bgMode === 'words') && <Row label="Gap" value={s.bgGap ?? 8} min={0} max={60} onChange={(v) => set('bgGap', v)} />}
          <div className="flex items-center gap-2.5">
            <span className="text-[12px] w-[70px] shrink-0" style={{ color: 'var(--s-dim)' }}>Appear</span>
            <Dropdown className="flex-1" value={s.bgAnim || 'none'} onChange={(v) => set('bgAnim', v)} options={TEXT_BG_ANIMS} ariaLabel="How the background appears" searchable={false} />
          </div>
        </Card>
        <Card title="Spacing" defaultOpen={false}>
          <LetterSpacing s={s} set={set} />
          <MoreSpacing s={s} set={set} />
          <Row label="Lines" value={s.lineHeight} min={0.7} max={2.5} step={0.05} onChange={(v) => set('lineHeight', v)} />
        </Card>
        <ListCard s={s} set={set} />
        <PathCard clip={clip} s={s} set={set} />
      </div>
    </div>
  );
}

const PATH_ROWS = {
  pathBend: ['Bend', -360, 360, '°'], pathRadius: ['Radius', -800, 800], pathHeight: ['Height', -300, 300], pathLength: ['Length', 80, 3000],
};
/** Text along a curve. Every setting has a keyframe diamond: animate Offset to run words round a circle. */
function PathCard({ clip, s, set }) {
  const on = !!TEXT_PATH_KEYS[s.path];
  return (
    <Card title="Text on a path" enabled={on} onToggle={(v) => set('path', v ? 'arc' : 'none')}
      info="Bends the line of text along an arc, a circle or a wave. Animate Offset to make words run along it. Letter-by-letter animations don’t play on a path; typewriter does.">
      <Segmented value={s.path} onChange={(v) => set('path', v)} options={TEXT_PATHS.filter(([v]) => v !== 'none')} />
      {(TEXT_PATH_KEYS[s.path] || []).map((k) => {
        const [label, min, max, suffix] = PATH_ROWS[k] || (s.path === 'wave' ? ['Offset', -1500, 1500] : ['Offset', -360, 360, '°']);
        return <KRow key={k} clip={clip} k={`text.${k}`} label={label} min={min} max={max} suffix={suffix} local={localTime(clip)} />;
      })}
    </Card>
  );
}

// small pictures of the five background shapes (two lines of text, the second one longer)
const BG_PICS = {
  block: <rect x="3" y="3" width="26" height="16" rx="3" />,
  fit: <path d="M10 3h12a2 2 0 0 1 2 2v6h2a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h2V5a2 2 0 0 1 2-2z" />,
  bars: <><rect x="8" y="3" width="16" height="7" rx="2" /><rect x="4" y="12" width="24" height="7" rx="2" /></>,
  words: <><rect x="7" y="3" width="8" height="7" rx="2" /><rect x="17" y="3" width="8" height="7" rx="2" /><rect x="4" y="12" width="10" height="7" rx="2" /><rect x="16" y="12" width="12" height="7" rx="2" /></>,
  underline: <><rect x="8" y="7" width="16" height="3" rx="1" /><rect x="4" y="16" width="24" height="3" rx="1" /></>,
};

/** The five background shapes as picture buttons. */
function BgModes({ s, set }) {
  const t = useT();
  const mode = s.bgMode || 'block';
  return (
    <div className="st-bgmodes" role="radiogroup" aria-label={t('Background shape')}>
      {TEXT_BG_MODES.map(([id, label]) => (
        <button key={id} type="button" role="radio" aria-checked={mode === id} title={t(label)} onClick={() => set('bgMode', id)}>
          <svg viewBox="0 0 32 22" width="32" height="22" aria-hidden="true">
            <g fill="currentColor" opacity={id === 'underline' ? 1 : 0.85}>{BG_PICS[id]}</g>
            {id === 'underline' && <g fill="var(--s-text)" opacity=".7"><rect x="9" y="5" width="14" height="2" /><rect x="5" y="14" width="22" height="2" /></g>}
          </svg>
          <span>{t(label)}</span>
        </button>
      ))}
    </div>
  );
}

/** Which font draws the Hindi letters, when the chosen font has none. */
function HindiFontNote({ s }) {
  const t = useT();
  if (!hasDevanagari(s.content)) return null;
  const hi = s.hiFont || devanagariMatch(s.font);
  if (!hi || hi === s.font) return null;
  return (
    <div className="text-[11px] mt-1" style={{ color: 'var(--s-faint)' }}>
      {t('Hindi letters use')} <span style={{ fontFamily: `'${hi}', sans-serif`, color: 'var(--s-dim)' }}>{hi}</span>
    </div>
  );
}

/** Letter spacing; off for Hindi, where it would break the top line (the renderer ignores it too). */
function LetterSpacing({ s, set }) {
  const t = useT();
  if (!hasDevanagari(s.content)) return <Row label={t('Letters')} value={s.letterSpacing} min={-10} max={50} step={0.5} onChange={(v) => set('letterSpacing', v)} />;
  return (
    <div aria-disabled="true">
      <div className="opacity-40 pointer-events-none"><Row label={t('Letters')} value={0} min={-10} max={50} step={0.5} onChange={() => {}} /></div>
      <div className="text-[11px] mt-0.5" style={{ color: 'var(--s-faint)' }}>{t('Not used for Hindi: it breaks the top line')}</div>
    </div>
  );
}

// ---- animations --------------------------------------------------------------------------

// animations that go piece by piece: letter, word or line (TEXT_UNIT_ANIMS: the piece each starts with)
const UNIT_ANIMS = Object.keys(TEXT_UNIT_ANIMS);
const SPEEDS = [['slow', 'Slow', 1], ['normal', 'Normal', 0.5], ['fast', 'Fast', 0.3]];

const ANIMS = {
  in: [
    ['none', 'None', Ban], ['fade', 'Fade', Sparkles], ['pop', 'Pop', ZoomIn], ['bounce', 'Bounce', MoveVertical], ['slideUp', 'Rise', ArrowUp],
    ['slideDown', 'Drop', ArrowDown], ['slideLeft', 'From right', ArrowLeft], ['slideRight', 'From left', ArrowRight], ['typewriter', 'Typewriter', Keyboard],
    ['blur', 'Blur in', Droplets], ['rotate', 'Spin in', RotateCw], ['letters', 'Letters', Type],
    ['wordPop', 'Word pop', ZoomIn], ['wordRise', 'Word rise', ArrowUp], ['lineSlide', 'Line slide', ArrowRight], ['boxReveal', 'Box reveal', ArrowRight],
    ['highlight', 'Highlight', Sparkles], ['softBlur', 'Soft blur', Droplets], ['wordBounce', 'Word bounce', MoveVertical], ['splitUpDown', 'Split', MoveVertical],
  ],
  out: [
    ['none', 'None', Ban], ['fade', 'Fade', Sparkles], ['pop', 'Shrink', ZoomOut], ['slideUp', 'Rise', ArrowUp], ['slideDown', 'Sink', ArrowDown],
    ['slideLeft', 'To left', ArrowLeft], ['slideRight', 'To right', ArrowRight], ['typewriter', 'Erase', Keyboard], ['blur', 'Blur out', Droplets],
  ],
  loop: [
    ['none', 'None', Ban], ['pulse', 'Pulse', Activity], ['wave', 'Wave', Waves], ['shake', 'Shake', Vibrate], ['float', 'Float', Wind],
    ['flicker', 'Flicker', Zap], ['swing', 'Swing', Repeat], ['rainbow', 'Rainbow', Rainbow],
  ],
};

let previewTimer = 0;
/** Play the part of the clip where the chosen animation happens, so it can be seen right away. */
function previewAnim(clip, which, anim) {
  const st = S();
  clearTimeout(previewTimer);
  const d = which === 'in' ? anim.inDuration : which === 'out' ? anim.outDuration : Math.min(2, clip.duration);
  const from = which === 'out' ? clip.start + clip.duration - d - 0.05 : clip.start;
  st.setTime(Math.max(clip.start, from));
  st.setPlaying(true);
  previewTimer = setTimeout(() => useStudio.getState().setPlaying(false), (d + 0.3) * 1000);
}

export function TextAnimTab({ clip }) {
  const t = useT();
  const [which, setWhich] = useState(clip.text.anim.in !== 'none' || clip.text.anim.out === 'none' ? 'in' : 'out');
  const anim = clip.text.anim;
  const unitKey = which === 'in' ? 'inUnit' : 'outUnit';
  const choose = (id) => {
    const patch = { [which]: id };
    // Hindi reads better (and draws faster) word by word
    if (UNIT_ANIMS.includes(id) && !anim[unitKey] && hasDevanagari(clip.text.content) && TEXT_UNIT_ANIMS[id] === 'letter') patch[unitKey] = 'word';
    const next = { ...anim, ...patch };
    updText(clip, (c) => (c.text.anim = { ...c.text.anim, ...patch }));
    if (id !== 'none') previewAnim(clip, which, next);
  };
  const setUnit = (u) => updText(clip, (c) => (c.text.anim = { ...c.text.anim, [unitKey]: u }));
  const durKey = which === 'in' ? 'inDuration' : 'outDuration';
  return (
    <div className="p-3 flex flex-col gap-3">
      <MultiTextNote />
      <div className="flex items-center gap-1.5">
      <div className="st-seg flex-1 !flex" role="tablist">
        {[['in', 'In'], ['out', 'Out'], ['loop', 'Loop']].map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-pressed={which === id} className="flex-1 !h-7 !text-[12px]" onClick={() => setWhich(id)}>
            {label}
            {anim[id] !== 'none' && <span className="ml-1 inline-block w-1.5 h-1.5 rounded-full align-middle" style={{ background: 'var(--s-accent)' }} />}
          </button>
        ))}
      </div>
        <InfoTip>Hover a tile to see the animation; picking one plays it on the preview. For a custom motion path, use Keyframes.</InfoTip>
      </div>
      <div className="grid grid-cols-3 gap-x-1.5 gap-y-2">
        {ANIMS[which].map(([id, label, Icon]) => {
          const on = anim[which] === id;
          return (
            <button key={id} type="button" className="st-tpv" aria-pressed={on} onClick={() => choose(id)} title={label}>
              <span className="st-tpv-frame">
                {id === 'none' ? (
                  <Icon className="w-4 h-4" style={{ color: 'var(--s-faint)' }} />
                ) : (
                  // the clip's own text style, so the preview looks like what you'll get
                  <TextSample content="Aa" text={{ ...clip.text, background: false, size: 18 }} anim={{ [which]: id, [unitKey]: anim[unitKey], inDuration: anim.inDuration }} phase={which} fontSize={18} u={(px) => `${((px * 18) / Math.max(clip.text.size || 80, 40)).toFixed(2)}px`} />
                )}
              </span>
              <span className="st-tpv-name text-center !text-[11px]">{label}</span>
            </button>
          );
        })}
      </div>
      {which !== 'loop' && anim[which] !== 'none' && (
        <div className="rounded-xl p-2.5 flex flex-col gap-2" style={{ background: 'var(--s-raised)', border: '1px solid var(--s-line)' }}>
          {UNIT_ANIMS.includes(anim[which]) && (
            <div className="flex items-center gap-2.5">
              <span className="text-[12px] w-[70px] shrink-0" style={{ color: 'var(--s-dim)' }}>{t('By')}</span>
              <div className="st-seg flex-1 !flex" role="group" aria-label={t('Animate by')}>
                {[['letter', 'Letter'], ['word', 'Word'], ['line', 'Line']].map(([id, label]) => (
                  <button key={id} type="button" aria-pressed={(anim[unitKey] || TEXT_UNIT_ANIMS[anim[which]] || 'letter') === id} className="flex-1 !h-7 !text-[12px]" onClick={() => setUnit(id)}>{t(label)}</button>
                ))}
              </div>
            </div>
          )}
          <div className="flex items-center gap-2.5">
            <span className="text-[12px] w-[70px] shrink-0" style={{ color: 'var(--s-dim)' }}>{t('Speed')}</span>
            <div className="st-seg flex-1 !flex" role="group" aria-label={t('Speed')}>
              {SPEEDS.map(([id, label, d]) => (
                <button key={id} type="button" aria-pressed={Math.abs((anim[durKey] ?? 0.5) - Math.min(d, clip.duration)) < 0.01} className="flex-1 !h-7 !text-[12px]"
                  onClick={() => updText(clip, (c) => (c.text.anim = { ...c.text.anim, [durKey]: Math.min(d, c.duration) }))}>{t(label)}</button>
              ))}
            </div>
          </div>
          <Row label="Duration" value={anim[durKey]} min={0.1} max={Math.min(3, clip.duration)} step={0.05} suffix="s" onChange={(v) => updText(clip, (c) => (c.text.anim = { ...c.text.anim, [durKey]: v }), `anim.${durKey}`)} />
        </div>
      )}
      <TextAnimators clip={clip} />
    </div>
  );
}
