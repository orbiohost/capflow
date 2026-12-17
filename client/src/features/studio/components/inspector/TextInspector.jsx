'use client';

/*
 * Text clip inspector, laid out like a mobile-first editor (CapCut style):
 *   Text tab       text box, one-click style presets, font, size + B / I / AA / alignment,
 *                  colour swatches, then Stroke / Shadow / Background / Spacing as switchable cards
 *   Animation tab  In / Out / Loop as tiles; picking one previews it on the canvas
 */
import { useRef, useState } from 'react';
import * as ops from '../../ops';
import { valueAt } from '../../model';
import { BLEND_MODES } from '../../engine/catalog';
import {
  Activity, BookmarkPlus, AlignCenter, AlignLeft, AlignRight, AlignVerticalJustifyCenter, AlignVerticalJustifyEnd, AlignVerticalJustifyStart, ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Ban, Bold, CaseUpper, ChevronDown,
  Droplets, Italic, Keyboard, MoveVertical, Rainbow, Repeat, RotateCw, Sparkles, Type, Vibrate, Waves, Wind, Zap, ZoomIn, ZoomOut,
} from 'lucide-react';
import { useStudio } from '../../store';
import { Dropdown, InfoTip, KeyframeNav, openMenu } from '../ui';
import { brandTexts, useBrand } from '@/features/brand/store';
import { FontPicker } from './FontPicker';
import { TextAnimators } from './TextAnimators';
import { Card, IconToggle, Row, Swatches } from './controls';
import { keyframeNav, upd, updText, useSelectedTextCount } from './common';
import { TextSample } from '../TextPreview';
import { bgPads, measureTextClip } from '../../engine/draw';
import { paintColor } from '../../engine/paint';
import { hasDevanagari } from '../../engine/textLayout';
import { useT } from '../../i18n';
import { paintToCss } from '../../ui-kit/swatches';

const S = () => useStudio.getState();

/** One-click looks: everything but the words. */
const PRESETS = [
  { name: 'Plain', s: { color: '#ffffff', strokeWidth: 0, shadow: false, background: false, weight: 700 } },
  { name: 'Shadow', s: { color: '#ffffff', strokeWidth: 0, shadow: true, shadowColor: 'rgba(0,0,0,0.75)', shadowBlur: 14, background: false, weight: 800 } },
  { name: 'Outline', s: { color: '#ffffff', strokeWidth: 5, strokeColor: '#000000', shadow: false, background: false, weight: 900 } },
  { name: 'Hype', s: { color: '#ffd60a', strokeWidth: 6, strokeColor: '#000000', shadow: true, shadowColor: 'rgba(0,0,0,0.8)', shadowBlur: 0, background: false, weight: 900, uppercase: true } },
  { name: 'Label', s: { color: '#111111', strokeWidth: 0, shadow: false, background: true, bgColor: '#ffffff', bgPadding: 16, bgRadius: 10, weight: 700 } },
  { name: 'Dark box', s: { color: '#ffffff', strokeWidth: 0, shadow: false, background: true, bgColor: 'rgba(0,0,0,0.65)', bgPadding: 16, bgRadius: 10, weight: 600 } },
  { name: 'Red tag', s: { color: '#ffffff', strokeWidth: 0, shadow: false, background: true, bgColor: '#ff3b30', bgPadding: 14, bgRadius: 6, weight: 800, uppercase: true } },
  { name: 'Neon', s: { color: '#ffe4f1', strokeWidth: 0, shadow: true, shadowColor: '#ff3377', shadowBlur: 36, background: false, weight: 800 } },
  { name: 'Cyber', s: { color: '#64d2ff', strokeWidth: 3, strokeColor: '#1e1b4b', shadow: true, shadowColor: '#bf5af2', shadowBlur: 20, background: false, weight: 800 } },
  { name: 'Sticker', s: { color: '#ff3b8b', strokeWidth: 8, strokeColor: '#ffffff', shadow: true, shadowColor: 'rgba(0,0,0,0.35)', shadowBlur: 8, background: false, weight: 900 } },
];

/** CSS that approximates how a preset looks, for its tile. */
function previewCss(p, font) {
  const css = { fontFamily: font, fontWeight: p.weight || 700, color: paintColor(p.color), textTransform: p.uppercase ? 'uppercase' : 'none' };
  if (p.strokeWidth) css.WebkitTextStroke = `${Math.min(2.5, p.strokeWidth / 3)}px ${paintColor(p.strokeColor, '#000')}`;
  if (p.strokeWidth) css.paintOrder = 'stroke fill';
  if (p.shadow) css.textShadow = p.shadowBlur ? `0 0 ${Math.min(10, p.shadowBlur / 3)}px ${p.shadowColor}` : `2px 2px 0 ${p.shadowColor}`;
  if (p.background) Object.assign(css, { background: paintToCss(p.bgColor), padding: '1px 6px', borderRadius: 4 });
  return css;
}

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
          <span className="text-[11.5px]">All sides</span>
        </IconToggle>
        <IconToggle title="Set the padding of each side" on={custom} onClick={() => !custom && set('bgPad', { ...pads }, 'text.bgPad')}>
          <span className="text-[11.5px]">Custom sides</span>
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
                <span className="text-[11.5px]">{label}</span>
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
  const time = useStudio((st) => st.time);
  const local = time - clip.start;
  const opacity = Math.round(valueAt(clip, 'opacity', local) * 100);
  const setOpacity = (v) =>
    updText(clip, (c, d) => ops.setAnimated(d, c.id, 'opacity', Math.max(0, Math.min(100, v)) / 100, S().time - c.start), 'opacity');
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
        <span className="text-[11.5px] w-[70px] shrink-0" style={{ color: 'var(--s-dim)' }}>Blend</span>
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
    <div className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11.5px] font-medium" style={{ background: 'var(--s-accent-soft)', color: 'var(--s-text)' }}>
      <span className="flex-1">Styling {n} text layers</span>
      <InfoTip>Font, size, colour, effects, opacity, blend, text box and animation changes apply to every selected text layer. The words stay separate: the text field edits this layer only.</InfoTip>
    </div>
  );
}

export function TextStyleTab({ clip }) {
  const s = clip.text;
  const area = useRef(null);
  const kits = useBrand((st) => st.kits);
  // the words belong to this layer; every other change styles all selected text layers
  const set = (k, v, key) => (k === 'content' ? upd : updText)(clip, (c) => (c.text[k] = structuredClone(v)), key ?? `text.${k}`);
  const setMany = (obj) => updText(clip, (c) => Object.assign(c.text, structuredClone(obj)));
  const activePreset = PRESETS.find((p) => Object.entries(p.s).every(([k, v]) => s[k] === v || (k === 'uppercase' && !v && !s[k])))?.name;

  const pickFont = (family, addToDoc) =>
    updText(clip, (c, d) => {
      if (c.id === clip.id) addToDoc?.(d);
      c.text.font = family;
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
        ? texts.map((t) => ({ label: `${t.label || 'Text'}  ·  ${t.value.replace(/\s+/g, ' ').slice(0, 36)}${t.value.length > 36 ? '…' : ''}`, onClick: () => insertText(t.value) }))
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
      {/* the words */}
      <div className="flex items-center -mb-1.5">
        <span className="flex-1 text-[11px] font-semibold" style={{ color: 'var(--s-dim)' }}>Text</span>
        <button type="button" className="st-linkbtn" onClick={savedTextMenu} title="Insert your saved brand text: name, website, handle…">
          <BookmarkPlus className="w-3 h-3" />Saved text
        </button>
      </div>
      <textarea
        ref={area}
        className="w-full rounded-xl px-3 py-2.5 text-[14px] leading-snug resize-none outline-none transition-colors"
        style={{ background: 'var(--s-raised)', border: '1px solid var(--s-line)', color: 'var(--s-text)', minHeight: 64, fontFamily: s.font }}
        rows={Math.min(6, Math.max(2, s.content.split('\n').length))}
        value={s.content}
        placeholder="Enter text"
        onFocus={(e) => (e.target.style.borderColor = 'var(--s-accent)')}
        onBlur={(e) => (e.target.style.borderColor = 'var(--s-line)')}
        onChange={(e) => set('content', e.target.value, 'content')}
      />

      {/* presets */}
      <div>
        <div className="text-[11px] font-semibold mb-1.5" style={{ color: 'var(--s-dim)' }}>Styles</div>
        <div className="grid grid-cols-5 gap-1.5">
          {PRESETS.map((p) => (
            <button
              key={p.name}
              type="button"
              title={p.name}
              onClick={() => setMany(p.s.background ? { ...p.s, bgPad: null } : p.s)}
              className="aspect-square rounded-lg flex items-center justify-center text-[17px] transition-all hover:scale-[1.04]"
              style={{
                background: p.s.color === '#111111' || p.s.background ? '#2b2b31' : '#3a3a42',
                boxShadow: activePreset === p.name ? '0 0 0 2px var(--s-accent)' : 'inset 0 0 0 1px var(--s-line)',
              }}
            >
              <span style={previewCss(p.s, s.font)}>Aa</span>
            </button>
          ))}
        </div>
      </div>

      {/* font */}
      <div>
        <div className="text-[11px] font-semibold mb-1.5" style={{ color: 'var(--s-dim)' }}>Font</div>
        <div className="flex gap-1.5">
          <div className="flex-1 min-w-0"><FontPicker value={s.font} onPick={pickFont} /></div>
          <Dropdown className="!h-9 !w-[100px]" value={s.weight} onChange={(v) => set('weight', Number(v))} title="Weight" options={WEIGHTS} />
        </div>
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
        <Card title="Background" enabled={s.background} onToggle={(on) => set('background', on)}>
          <Swatches compact gradient value={s.bgColor} onChange={(v) => set('bgColor', v)} />
          <BgPadding s={s} set={set} />
          <Row label="Roundness" value={s.bgRadius} min={0} max={80} onChange={(v) => set('bgRadius', v)} />
        </Card>
        <Card title="Spacing" defaultOpen={false}>
          <LetterSpacing s={s} set={set} />
          <Row label="Lines" value={s.lineHeight} min={0.7} max={2.5} step={0.05} onChange={(v) => set('lineHeight', v)} />
        </Card>
      </div>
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

// animations that can go letter by letter or word by word
const UNIT_ANIMS = ['letters', 'typewriter'];

const ANIMS = {
  in: [
    ['none', 'None', Ban], ['fade', 'Fade', Sparkles], ['pop', 'Pop', ZoomIn], ['bounce', 'Bounce', MoveVertical], ['slideUp', 'Rise', ArrowUp],
    ['slideDown', 'Drop', ArrowDown], ['slideLeft', 'From right', ArrowLeft], ['slideRight', 'From left', ArrowRight], ['typewriter', 'Typewriter', Keyboard],
    ['blur', 'Blur in', Droplets], ['rotate', 'Spin in', RotateCw], ['letters', 'Letters', Type],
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
    if (UNIT_ANIMS.includes(id) && !anim[unitKey] && hasDevanagari(clip.text.content)) patch[unitKey] = 'word';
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
                  <TextSample content="Aa" text={{ ...clip.text, background: false, size: 18 }} anim={{ [which]: id }} phase={which} fontSize={18} u={(px) => `${((px * 18) / Math.max(clip.text.size || 80, 40)).toFixed(2)}px`} />
                )}
              </span>
              <span className="st-tpv-name text-center !text-[10.5px]">{label}</span>
            </button>
          );
        })}
      </div>
      {which !== 'loop' && anim[which] !== 'none' && (
        <div className="rounded-xl p-2.5 flex flex-col gap-2" style={{ background: 'var(--s-raised)', border: '1px solid var(--s-line)' }}>
          {UNIT_ANIMS.includes(anim[which]) && (
            <div className="flex items-center gap-2.5">
              <span className="text-[11.5px] w-[70px] shrink-0" style={{ color: 'var(--s-dim)' }}>{t('By')}</span>
              <div className="st-seg flex-1 !flex" role="group" aria-label={t('Animate by')}>
                {[['letter', 'Letter'], ['word', 'Word']].map(([id, label]) => (
                  <button key={id} type="button" aria-pressed={(anim[unitKey] || 'letter') === id} className="flex-1 !h-7 !text-[12px]" onClick={() => setUnit(id)}>{t(label)}</button>
                ))}
              </div>
            </div>
          )}
          <Row label="Duration" value={anim[durKey]} min={0.1} max={Math.min(3, clip.duration)} step={0.05} suffix="s" onChange={(v) => updText(clip, (c) => (c.text.anim = { ...c.text.anim, [durKey]: v }), `anim.${durKey}`)} />
        </div>
      )}
      <TextAnimators clip={clip} />
    </div>
  );
}
