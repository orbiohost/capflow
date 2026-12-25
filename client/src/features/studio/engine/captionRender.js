/*
 * Draws Framity captions on the Studio canvas, for preview and export alike.
 *
 * Layout follows features/captions/CaptionText.jsx rule for rule (fonts, line height, letter
 * spacing, outline, shadow / glow, line boxes, highlight modes, word reveal), so templates look
 * the same here as in the gallery. Word animations are not re-coded: they are the CSS keyframes
 * in features/captions/captions.css, sampled at the exact time with a paused hidden element, so
 * there is one definition of every animation.
 */
import { LOGO } from '@framity/shared/brand';
import { canvasPaint, isGradient } from './paint';
import {
  captionFontStack, captionFontWeight, containsDevanagari, effectiveCaptionFont, fontLineHeight, getActiveWordIndex,
  getContrastTextColor, splitWordsIntoLines,
} from '@framity/shared';
import { captionStyle, findIndexAt, timelineCaptions } from '../captions';
import { designFontSpecs, drawDesignCaption } from '@/features/motion/engine/renderDesign';
import { getDesign } from '@/features/motion/registry';
import '@/features/captions/captions.css';

const hexA = (hex, a) => {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  const n = parseInt(full, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
};

// ---- CSS animation sampling ----------------------------------------------------------------

let host = null;
const samplers = new Map(); // className -> span
const sampleCache = new Map();

function sampler(className) {
  if (typeof document === 'undefined') return null;
  if (!host) {
    host = document.createElement('div');
    host.setAttribute('aria-hidden', 'true');
    host.style.cssText = 'position:fixed;left:-10000px;top:0;visibility:hidden;pointer-events:none;contain:strict;width:400px;height:200px;';
    document.body.appendChild(host);
  }
  let el = samplers.get(className);
  if (!el) {
    el = document.createElement('span');
    el.className = className;
    el.textContent = 'M';
    host.appendChild(el);
    samplers.set(className, el);
  }
  return el;
}

/** CSS box shorthand (1-4 values) -> [top, right, bottom, left] */
const expandBox = (v) => [v[0], v[1] ?? v[0], v[2] ?? v[0], v[3] ?? v[1] ?? v[0]].map((x) => (Number.isFinite(x) ? x : 0));

const IDENTITY = { matrix: null, opacity: 1, filter: 'none', textShadow: 'none', clip: null, origin: null };

/**
 * The animation's computed pose `ms` after the word became active.
 * Returns { matrix: DOMMatrix | null, opacity, filter, textShadow, clip: [t,r,b,l] px | null, origin: [x,y] px }.
 */
export function sampleAnimation(anim, isBox, fontPx, ms) {
  if (!anim || anim === 'none') return IDENTITY;
  const px = Math.max(4, Math.round(fontPx));
  const t = Math.max(0, Math.round(ms));
  const key = `${anim}|${isBox ? 1 : 0}|${px}|${t}`;
  const hit = sampleCache.get(key);
  if (hit) return hit;
  const cls = `caption-word ${isBox ? 'caption-box ' : ''}caption-anim-${anim}`;
  const el = sampler(cls);
  if (!el) return IDENTITY;
  el.style.fontSize = `${px}px`;
  const a = el.getAnimations?.()[0];
  let result = IDENTITY;
  if (a) {
    const total = a.effect?.getComputedTiming?.().endTime || 0;
    a.pause();
    a.currentTime = Math.min(t, total);
    const cs = getComputedStyle(el);
    const clipM = cs.clipPath && cs.clipPath !== 'none' ? cs.clipPath.match(/inset\(([^)]+)\)/) : null;
    const origin = cs.transformOrigin.split(' ').map(parseFloat);
    result = {
      matrix: cs.transform && cs.transform !== 'none' ? new DOMMatrix(cs.transform) : null,
      opacity: parseFloat(cs.opacity),
      filter: cs.filter && cs.filter !== 'none' ? cs.filter : 'none',
      textShadow: cs.textShadow && cs.textShadow !== 'none' ? cs.textShadow : 'none',
      clip: clipM ? expandBox(clipM[1].split(/\s+/).map(parseFloat)) : null,
      // relative to the sampler's box: keep it as a fraction so it scales with the real word
      origin: [origin[0] / (el.offsetWidth || 1), origin[1] / (el.offsetHeight || 1)],
    };
  }
  if (sampleCache.size > 20000) sampleCache.clear();
  sampleCache.set(key, result);
  return result;
}

/** Apply a (possibly 3D) CSS matrix around (ox, oy) for a box of w x h at (x, y) as a 2D transform. */
function applyMatrix(ctx, m, x, y, w, h, ox, oy) {
  if (!m) return;
  if (m.is2D) {
    ctx.translate(x + ox, y + oy);
    ctx.transform(m.a, m.b, m.c, m.d, m.e, m.f);
    ctx.translate(-(x + ox), -(y + oy));
    return;
  }
  // project three corners with the perspective divide and fit an affine map through them
  const p = (px, py) => {
    const r = m.transformPoint(new DOMPoint(px - ox, py - oy, 0, 1));
    return [r.x / (r.w || 1) + ox, r.y / (r.w || 1) + oy];
  };
  const [p0, p1, p2] = [p(0, 0), p(w, 0), p(0, h)];
  ctx.translate(x, y);
  ctx.transform((p1[0] - p0[0]) / w, (p1[1] - p0[1]) / w, (p2[0] - p0[0]) / h, (p2[1] - p0[1]) / h, p0[0], p0[1]);
  ctx.translate(-x, -y);
}

/** "rgb(…) 0px 0px 12px, …" -> [{ color, x, y, blur }] */
function parseShadows(str) {
  if (!str || str === 'none') return [];
  const parts = str.split(/,(?![^(]*\))/);
  return parts.map((p) => {
    const color = (p.match(/rgba?\([^)]+\)|#[0-9a-f]{3,8}/i) || ['rgba(0,0,0,0.5)'])[0];
    const nums = p.replace(color, '').trim().split(/\s+/).map(parseFloat).filter(Number.isFinite);
    return { color, x: nums[0] || 0, y: nums[1] || 0, blur: nums[2] || 0 };
  });
}

// ---- static effects (same rules as textEffects() in CaptionText.jsx) ------------------------

function staticEffects(style, scale) {
  const fx = { stroke: 0, strokeColor: style.outlineColor, shadows: [] };
  if (style.outlineWidth > 0) fx.stroke = style.outlineWidth * scale * 2;
  const x = Math.round(style.shadowOffsetX * scale);
  const y = Math.round(style.shadowOffsetY * scale);
  if (x === 0 && y === 0 && style.shadowBlur > 0 && style.outlineWidth === 0) {
    const glow = Math.max(1, Math.round((style.shadowBlur / 3) * scale));
    const color = hexA(style.shadowColor, 0.62);
    fx.shadows = [{ color, x: 0, y: 0, blur: glow }, { color, x: 0, y: 0, blur: glow * 2 }];
  } else if (style.shadowBlur > 0 || x !== 0 || y !== 0) {
    fx.shadows = [{ color: hexA(style.shadowColor, 0.8), x, y, blur: 0 }];
  }
  return fx;
}

// canvas shadowBlur is roughly twice CSS blur radius in spread
const paintText = (ctx, text, x, y, color, fx) => {
  for (const s of fx.shadows) {
    ctx.save();
    ctx.shadowColor = s.color;
    ctx.shadowBlur = s.blur;
    ctx.shadowOffsetX = s.x;
    ctx.shadowOffsetY = s.y;
    if (fx.stroke > 0) {
      ctx.strokeStyle = s.color;
      ctx.lineWidth = fx.stroke;
      ctx.strokeText(text, x, y);
    }
    ctx.fillStyle = s.color;
    ctx.fillText(text, x, y);
    ctx.restore();
  }
  if (fx.stroke > 0) {
    ctx.strokeStyle = fx.strokeColor;
    ctx.lineWidth = fx.stroke;
    ctx.lineJoin = 'round';
    ctx.miterLimit = 2;
    ctx.strokeText(text, x, y);
  }
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
};

/** Fonts the current captions need, for document.fonts.load(). */
export function captionFontSpecs(style, sampleText = '') {
  const s = captionStyle(style);
  const design = getDesign(s.designId);
  if (design) return designFontSpecs(design, s);
  const family = effectiveCaptionFont(s.fontFamily, sampleText);
  const weight = captionFontWeight(s.fontFamily, s.fontWeight);
  return [`${s.italic ? 'italic ' : ''}${weight} 40px "Framity ${s.fontFamily}"`, `${weight} 40px "Framity ${family}"`];
}

/**
 * Draw the caption on screen at timeline time t. Returns the caption's box in canvas pixels
 * ({ x0, y0, x1, y1 }) for the preview's drag handle, or null.
 */
export function drawCaptions(ctx, doc, t, W, H) {
  const cap = doc.captions;
  if (!cap || cap.enabled === false) return null;
  const captions = timelineCaptions(doc);
  const index = findIndexAt(captions, t);
  if (index < 0) return null;
  const caption = captions[index];
  // the studio's own gradient fill for the words (the captions app's styles have no gradients)
  const style = isGradient(cap.textGradient) ? { ...captionStyle(cap.style), textGradient: cap.textGradient } : captionStyle(cap.style);
  const activeWordIndex = getActiveWordIndex(caption, t);
  const lines = splitWordsIntoLines(caption.words, style.maxWordsPerLine, style.maxCharsPerLine);
  return drawCaption(ctx, style, caption, activeWordIndex, lines, t, W, H, { captions, index });
}

export function drawCaption(ctx, style, caption, activeWordIndex, lines, t, W, H, around = {}) {
  // a Design Studio caption style: the motion engine draws it (same code as the designer)
  const design = style.designId ? getDesign(style.designId) : null;
  if (design) {
    const box = drawDesignCaption(ctx, design, style, caption, t, W, H, around);
    return box && { x0: box.x0, y0: box.y0, x1: box.x1, y1: box.y1 };
  }
  const scale = H / 1920;
  const family = effectiveCaptionFont(style.fontFamily, caption.text || caption.words.map((w) => w.word).join(' '));
  const weight = captionFontWeight(style.fontFamily, style.fontWeight);
  const isHindi = containsDevanagari(caption.text || '');
  const fontPx = style.fontSize * scale;
  const lineH = fontPx * fontLineHeight(family, weight);
  const hasLineBox = style.boxOpacity > 0.05;
  const usesBox = hasLineBox || style.highlightMode === 'box';
  const boxPadding = Math.max(scale < 0.3 ? 1 : 4, Math.round(style.boxPaddingY * scale));
  const fx = usesBox ? { stroke: 0, shadows: [] } : staticEffects(style, scale);

  ctx.save();
  ctx.font = `${style.italic ? 'italic ' : ''}${weight} ${fontPx}px ${captionFontStack(style.fontFamily)}`;
  if ('letterSpacing' in ctx) ctx.letterSpacing = `${isHindi ? 0 : style.letterSpacing * scale}px`;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  const space = ctx.measureText(' ').width;
  const m = ctx.measureText('Hg');
  const ascent = m.fontBoundingBoxAscent ?? fontPx * 0.8;
  const descent = m.fontBoundingBoxDescent ?? fontPx * 0.2;
  const baselineOffset = (lineH - (ascent + descent)) / 2 + ascent;

  // measure every line
  const measured = lines.map((line) => {
    const widths = line.map((i) => ctx.measureText(caption.words[i].word).width);
    const width = widths.reduce((a, b) => a + b, 0) + space * Math.max(0, line.length - 1);
    return { line, widths, width };
  });
  const blockW = Math.max(1, ...measured.map((l) => l.width));
  const blockH = lineH * lines.length;
  const cx = (style.positionX / 100) * W;
  const cy = (style.positionY / 100) * H;
  const left = cx - blockW / 2;
  const top = cy - blockH / 2;
  // one gradient across the whole block, so it runs through the words instead of restarting in each
  const textPaint = isGradient(style.textGradient) ? canvasPaint(ctx, style.textGradient, left, top, blockW, blockH) : style.textColor;

  measured.forEach(({ line, widths, width }, li) => {
    const lineTop = top + li * lineH;
    let x = style.alignment === 'left' ? left : style.alignment === 'right' ? left + blockW - width : left + (blockW - width) / 2;
    const baseline = lineTop + baselineOffset;
    if (hasLineBox) {
      ctx.fillStyle = hexA(style.boxColor, style.boxOpacity);
      ctx.fillRect(x - boxPadding, lineTop, width + boxPadding * 2, lineH);
    }
    line.forEach((wordIndex, pos) => {
      const word = caption.words[wordIndex];
      const w = widths[pos];
      const isActive = wordIndex === activeWordIndex;
      const isSung = style.highlightMode === 'karaoke' && activeWordIndex >= 0 && wordIndex < activeWordIndex;
      const isHidden = (style.wordReveal || style.animation === 'typewriter') && activeWordIndex >= 0 && wordIndex > activeWordIndex;
      const isBox = isActive && style.highlightMode === 'box';
      if (!isHidden) {
        let color = textPaint;
        if (isBox) color = getContrastTextColor(style.highlightColor);
        else if ((isActive || isSung) && style.highlightMode !== 'none') color = style.highlightColor;

        ctx.save();
        const wordTop = lineTop;
        let wordFx = fx;
        if (isActive && style.highlightMode === 'scale') {
          ctx.translate(x + w / 2, wordTop + lineH / 2);
          ctx.scale(1.15, 1.15);
          ctx.translate(-(x + w / 2), -(wordTop + lineH / 2));
        }
        if (isActive && style.animation !== 'none') {
          const pose = sampleAnimation(style.animation, isBox, fontPx, (t - word.start) * 1000);
          const bw = isBox ? w + boxPadding * 2 : w;
          const bx = isBox ? x - boxPadding : x;
          const ox = (pose.origin?.[0] ?? 0.5) * bw;
          const oy = (pose.origin?.[1] ?? 0.5) * lineH;
          applyMatrix(ctx, pose.matrix, bx, wordTop, bw, lineH, ox, oy);
          ctx.globalAlpha *= Number.isFinite(pose.opacity) ? pose.opacity : 1;
          if (pose.filter !== 'none') ctx.filter = pose.filter;
          if (pose.clip) {
            const [ct, cr, cb, cl] = pose.clip;
            ctx.beginPath();
            ctx.rect(bx + cl, wordTop + ct, bw - cl - cr, lineH - ct - cb);
            ctx.clip();
          }
          // glow-type animations animate text-shadow: they replace the static shadow while they play
          if (pose.textShadow !== 'none' && !usesBox) wordFx = { ...fx, shadows: parseShadows(pose.textShadow) };
        }
        if (isBox) {
          ctx.fillStyle = style.highlightColor;
          ctx.fillRect(x - boxPadding, wordTop, w + boxPadding * 2, lineH);
        }
        paintText(ctx, word.word, x, baseline, color, wordFx);
        ctx.restore();
      }
      x += w + space;
    });
  });
  if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
  ctx.restore();
  return { x0: left - boxPadding, y0: top, x1: left + blockW + boxPadding, y1: top + blockH };
}

let outline = null; // the logo as one shape

/** Free-plan watermark: the logo in see-through white, top right. */
export function drawWatermark(ctx, text, W, H) {
  if (typeof Path2D !== 'undefined') {
    outline ??= new Path2D(`${LOGO.mark}${LOGO.word}`);
    const k = Math.max(0.6, Math.min(W, H) / 1080), size = (170 * k) / LOGO.width;
    ctx.save();
    ctx.translate(W - 40 * k - LOGO.width * size, 40 * k);
    ctx.scale(size, size);
    ctx.lineJoin = 'round';
    ctx.lineWidth = 2.5 * (k / size);
    ctx.strokeStyle = 'rgba(0,0,0,0.3)';
    ctx.fillStyle = 'rgba(255,255,255,0.62)';
    ctx.stroke(outline);
    ctx.fill(outline);
    ctx.restore();
    return;
  }
  const k = H / 1080;
  ctx.save();
  ctx.font = `400 ${Math.round(32 * Math.max(0.6, k))}px Inter, sans-serif`;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'top';
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(0,0,0,0.45)';
  ctx.fillStyle = 'rgba(255,255,255,0.56)';
  const x = W - 40 * Math.max(0.6, k);
  const y = 60 * Math.max(0.6, k) - 20;
  ctx.strokeText(text, x, y);
  ctx.fillText(text, x, y);
  ctx.restore();
}
