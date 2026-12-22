'use client';

/*
 * Small CSS previews of text styles and text animations for the sidebar and inspector tiles.
 * They are static until the tile (.st-tpv) is hovered or focused, then the animation loops,
 * so you can see what an animation does before picking it.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { bgPads, drawText } from '../engine/draw';
import { clusters, fontEpoch, hasDevanagari } from '../engine/textLayout';
import { DEFAULT_TEXT } from '../model';
import { perfProfile } from '../engine/perf';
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
    wordSpacing: t.wordSpacing ? u(t.wordSpacing) : undefined,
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
  if (needsEngine(text, anim, phase)) return <EngineSample content={content} text={text} anim={anim} phase={phase} u={u} fontSize={fontSize} style={style} />;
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

// ---- tiles drawn by the real text engine ------------------------------------------------------

// piece-by-piece animations CSS can't show the way the engine draws them
const ENGINE_ANIMS = ['wordPop', 'wordRise', 'lineSlide', 'boxReveal', 'highlight', 'softBlur', 'wordBounce', 'splitUpDown'];

/** Backgrounds other than a plain block, text boxes and the new animations: CSS would not match. */
export const needsEngine = (text, anim = {}, phase) =>
  (text.background && text.bgMode && text.bgMode !== 'block') || (text.background && text.bgAnim && text.bgAnim !== 'none') || !!text.box || (phase !== 'out' && phase !== 'loop' && ENGINE_ANIMS.includes(anim.in));

const HOLD = 0.8; // seconds the finished look stays before the hover loop starts again

/**
 * A text tile drawn by drawText, so it matches the video exactly. Drawn once; while its tile
 * (.st-tpv) is hovered or focused it plays the in animation in a loop (not on the low tier).
 */
function EngineSample({ content, text, anim, phase, u, fontSize, style }) {
  const ref = useRef(null);
  const [epoch, setEpoch] = useState(fontEpoch());
  const model = useMemo(() => ({ ...DEFAULT_TEXT, shadow: false, ...text, content, anim: { ...DEFAULT_TEXT.anim, ...(text.anim || {}), ...anim, ...(phase === 'loop' ? {} : { loop: 'none' }), out: 'none' } }), [text, anim, content, phase]);
  const inD = Math.max(0.05, model.anim.inDuration ?? 0.5) + (model.bgAnim && model.bgAnim !== 'none' ? 0.4 : 0);
  // the size it is drawn at, in model pixels (px = 1): measured by drawing once off screen
  const box = useMemo(() => {
    if (typeof document === 'undefined') return { w: 300, h: 100 };
    const ctx = document.createElement('canvas').getContext('2d');
    return drawText(ctx, model, inD + 1, inD + 10, 1);
  }, [model, inD, epoch]); // eslint-disable-line react-hooks/exhaustive-deps

  // room around the text box: Hindi marks above the line, strokes and glows reach outside it
  const bleed = Math.round((model.size || 80) * 0.4);
  const full = { w: box.w + bleed * 2, h: box.h + bleed * 2 };

  useEffect(() => {
    if (typeof document === 'undefined' || !document.fonts) return undefined;
    const bump = () => setEpoch(fontEpoch());
    document.fonts.addEventListener('loadingdone', bump);
    return () => document.fonts.removeEventListener('loadingdone', bump);
  }, []);

  useEffect(() => {
    const c = ref.current;
    if (!c) return undefined;
    const paint = (t) => {
      const r = c.getBoundingClientRect();
      if (!r.width || !r.height) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      c.width = Math.round(r.width * dpr);
      c.height = Math.round(r.height * dpr);
      const ctx = c.getContext('2d');
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, c.width, c.height);
      ctx.translate(c.width / 2, c.height / 2);
      drawText(ctx, model, t, inD + 10, c.width / full.w);
    };
    paint(inD + 1);
    const tile = c.closest('.st-tpv');
    if (!tile || perfProfile().tier === 'low') return undefined;
    let raf = 0, t0 = 0;
    const loop = (now) => {
      t0 ||= now;
      paint(((now - t0) / 1000) % (inD + HOLD));
      raf = requestAnimationFrame(loop);
    };
    const start = () => { if (!raf) { t0 = 0; raf = requestAnimationFrame(loop); } };
    const stop = () => { cancelAnimationFrame(raf); raf = 0; paint(inD + 1); };
    tile.addEventListener('mouseenter', start);
    tile.addEventListener('focus', start);
    tile.addEventListener('mouseleave', stop);
    tile.addEventListener('blur', stop);
    return () => {
      cancelAnimationFrame(raf);
      tile.removeEventListener('mouseenter', start);
      tile.removeEventListener('focus', start);
      tile.removeEventListener('mouseleave', stop);
      tile.removeEventListener('blur', stop);
    };
  }, [model, box, inD, full.w]);

  // fontSize: CSS pixels for the text's own size; else u() turns model pixels into a CSS length
  const k = fontSize ? fontSize / Math.max(1, model.size || 80) : null;
  const size = k ? { width: `${full.w * k}px` } : { width: u(full.w) };
  return <canvas ref={ref} className="st-tx-engine" style={{ ...size, flexShrink: 0, maxWidth: `${((full.w / box.w) * 100).toFixed(1)}%`, aspectRatio: `${full.w} / ${full.h}`, height: 'auto', ...style }} aria-label={content} />;
}
