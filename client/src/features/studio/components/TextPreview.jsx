'use client';

/*
 * Small CSS previews of text styles and text animations for the sidebar and inspector tiles.
 * They are static until the tile (.st-tpv) is hovered or focused, then the animation loops,
 * so you can see what an animation does before picking it.
 */

import { bgPads } from '../engine/draw';
import { clusters, hasDevanagari } from '../engine/textLayout';
import { isGradient, paintColor } from '../engine/paint';
import { paintToCss } from '../ui-kit/swatches';

// animations that move each letter on its own
const PER_LETTER_IN = ['letters', 'typewriter'];
const PER_LETTER_OUT = ['typewriter'];
const PER_LETTER_LOOP = ['wave', 'rainbow'];

/** CSS for a text model (see DEFAULT_TEXT). `u` turns model pixels into a CSS length. */
export function textCss(t, u) {
  const shadows = [];
  if (t.shadow) shadows.push(`0 ${u(4)} ${u(t.shadowBlur ?? 12)} ${t.shadowColor || 'rgba(0,0,0,.6)'}`);
  return {
    fontFamily: `'${t.font || 'Montserrat'}', sans-serif`,
    fontWeight: t.weight || 800,
    fontStyle: t.italic ? 'italic' : 'normal',
    color: paintColor(t.color, '#fff'),
    // a gradient fill: the gradient painted through the letters (no background box to share it with)
    ...(isGradient(t.color) && !t.background ? { backgroundImage: paintToCss(t.color), WebkitBackgroundClip: 'text', backgroundClip: 'text', WebkitTextFillColor: 'transparent' } : {}),
    // Hindi: letter spacing breaks the top line, so it is not used (same as the renderer)
    letterSpacing: t.letterSpacing && !hasDevanagari(t.content) ? u(t.letterSpacing) : undefined,
    lineHeight: t.lineHeight || 1.15,
    textAlign: t.align || 'center',
    textTransform: t.uppercase ? 'uppercase' : undefined,
    textShadow: shadows.join(', ') || undefined,
    WebkitTextStroke: t.strokeWidth ? `${u(t.strokeWidth)} ${paintColor(t.strokeColor, '#000')}` : undefined,
    paintOrder: 'stroke fill',
    background: t.background ? paintToCss(t.bgColor) : undefined,
    padding: t.background ? (({ top, right, bottom, left }) => `${u(top)} ${u(right)} ${u(bottom)} ${u(left)}`)(bgPads(t)) : undefined,
    borderRadius: t.background ? u(t.bgRadius ?? 12) : undefined,
  };
}

function Letters({ content, splitIn, splitLoop, reverse, byWord }) {
  // words stay unbroken; letters (grapheme clusters: क्ष, कि, an emoji) inside them can move on their own
  let i = 0;
  const parts = content.split(/(\s+)/);
  const total = byWord ? parts.filter((p) => p && !/^\s+$/.test(p)).length : clusters(content.replace(/\s/g, '')).length;
  return parts.map((part, w) => {
    if (!part) return null;
    if (/^\s+$/.test(part)) return part;
    return (
      <span key={w} className="st-tx-word">
        {(byWord ? [part] : clusters(part)).map((ch) => {
          const n = i++;
          const inner = splitLoop ? <span className="st-tx-cl" style={{ '--i': n }}>{ch}</span> : ch;
          return splitIn ? (
            <span key={n} className="st-tx-ch" style={{ '--i': reverse ? total - n : n }}>{inner}</span>
          ) : (
            <span key={n} className="st-tx-ch">{inner}</span>
          );
        })}
      </span>
    );
  });
}

/**
 * One piece of text with an in / out / loop animation that plays while its tile is hovered.
 * `phase` picks which animation the hover shows: 'in' (default), 'out' or 'loop'.
 */
export function TextSample({ content, text = {}, anim = {}, phase, u = (px) => `${px}px`, fontSize, style }) {
  const aIn = phase === 'out' || phase === 'loop' ? 'none' : anim.in || 'none';
  const aOut = phase === 'out' ? anim.out || 'none' : 'none';
  const aLoop = phase === 'in' || phase === 'out' ? 'none' : anim.loop || 'none';
  const splitIn = PER_LETTER_IN.includes(aIn) || PER_LETTER_OUT.includes(aOut);
  const splitLoop = PER_LETTER_LOOP.includes(aLoop);
  const css = textCss({ ...text, content }, u);
  const byWord = (phase === 'out' ? anim.outUnit : anim.inUnit) === 'word';
  return (
    <span className="st-tx" data-in={aIn} data-out={aOut} data-loop={aLoop} style={{ ...css, fontSize: fontSize ?? u(text.size || 80), ...style }}>
      <span className="st-tx-loop">
        {splitIn || splitLoop ? <Letters content={content} splitIn={splitIn} splitLoop={splitLoop} reverse={aOut === 'typewriter'} byWord={byWord && !splitLoop} /> : content}
      </span>
    </span>
  );
}

// title templates are drawn on a 16:9 stage; model pixels are measured against this height
const STAGE_BASE = 800;
const stageU = (px) => `calc(${px} * 100cqh / ${STAGE_BASE})`;

/** A mini 16:9 frame showing what a title template's clips look like (and how they animate). */
export function TemplateStage({ clips }) {
  const first = clips.filter((c) => !c.start);
  return (
    <span className="st-tpv-stage">
      {first.map((c, i) => {
        const tr = c.transform || {};
        const pos = {
          position: 'absolute',
          left: `calc(50% + ${(tr.x || 0) * 100}%)`,
          top: `calc(50% + ${(tr.y || 0) * 100}%)`,
          transform: 'translate(-50%, -50%)',
        };
        if (c.kind === 'shape') {
          const sh = c.shape || {};
          return (
            <span key={i} className="st-tpv-shape" style={{ ...pos, width: stageU(sh.w || 300), height: stageU(sh.h || 300), background: sh.fill, borderRadius: sh.type === 'circle' ? '50%' : sh.type === 'roundRect' ? stageU(24) : 0 }} />
          );
        }
        if (c.kind !== 'text') return null;
        return (
          <span key={i} style={{ ...pos, whiteSpace: 'pre', maxWidth: '100%' }}>
            <TextSample content={c.text.content} text={c.text} anim={c.text.anim} u={stageU} />
          </span>
        );
      })}
    </span>
  );
}
