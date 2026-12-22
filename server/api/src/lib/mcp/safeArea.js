// Where a project's titles, stickers, small pictures and captions sit, for the social media guides
// (@framity/shared/studio/guides). The server has no fonts to measure with, so text sizes are
// estimates, a little on the large side; the editor shows the exact boxes.
import { DEFAULT_STYLE, fontLineHeight, regroupSegments, groupingOptions, splitWordsIntoLines } from '@framity/shared';
import { clipEnd, frameSize, valueAt } from '@framity/shared/studio/model';
import { OVERLAY_KINDS, boxesMeet, isBackdrop, nudgeCaptionStyle, nudgeClip, outsideSides, planInside } from '@framity/shared/studio/guides';
import { soloTest } from '@framity/shared/studio/visibility';

export const CAPTIONS = 'captions';

// rough glyph widths in ems, for a bold sans; condensed display fonts are much narrower
const CONDENSED = /anton|bebas|oswald|league gothic|fjalla|teko|pathway|barlow condensed|archivo narrow|antonio|big shoulders/i;
function glyph(ch) {
  if (/\p{M}/u.test(ch)) return 0; // vowel signs and accents sit on the letter before them
  if (/\p{Extended_Pictographic}/u.test(ch)) return 1.25;
  if (ch === ' ') return 0.28;
  if (/[.,:;'!|ijlIftr()[\]]/.test(ch)) return 0.36;
  if (/[mwMW@%]/.test(ch)) return 0.95;
  if (/\p{Lu}/u.test(ch)) return 0.74;
  if (/[぀-鿿가-힯]/u.test(ch)) return 1;
  return 0.62;
}
const textWidth = (text, font) => [...text].reduce((w, ch) => w + glyph(ch), 0) * (CONDENSED.test(font || '') ? 0.7 : 1.07);

function textSize(s, unit) {
  const pad = s.background ? s.bgPadding || 0 : 0;
  const content = s.uppercase ? String(s.content).toUpperCase() : String(s.content ?? '');
  const lines = content.split('\n');
  const line = (l) => textWidth(l, s.font) * s.size + (s.letterSpacing || 0) * [...l].length;
  if (s.box) {
    const w = s.boxW || 800;
    const rows = lines.reduce((n, l) => n + Math.max(1, Math.ceil(line(l) / Math.max(1, w - pad * 2))), 0);
    return { w: w * unit, h: (s.boxFit === 'height' ? rows * s.size * (s.lineHeight || 1.15) + pad * 2 : s.boxH || 300) * unit };
  }
  return { w: (Math.max(...lines.map(line), 1) + pad * 2) * unit, h: (lines.length * s.size * (s.lineHeight || 1.15) + pad * 2) * unit };
}

/** Unscaled size of a clip's picture in frame pixels, or null when it isn't known here. */
export function contentSize(doc, c, W, H, lt) {
  const unit = H / 1080;
  if (c.kind === 'text') return textSize(c.text || {}, unit);
  if (c.kind === 'shape') return { w: valueAt(c, 'shape.w', lt) * unit, h: valueAt(c, 'shape.h', lt) * unit };
  if (c.kind === 'sticker') {
    const size = (c.sticker?.size || 220) * 1.1 * unit;
    return c.sticker?.type === 'social' ? null : { w: size, h: size };
  }
  const m = doc.media.find((x) => x.id === c.mediaId);
  if (!m?.width || !m?.height) return null;
  const bw = (c.box?.w ?? 1) * W, bh = (c.box?.h ?? 1) * H;
  let fx = bw / m.width, fy = bh / m.height;
  if (c.fit === 'cover') fx = fy = Math.max(fx, fy);
  else if (c.fit === 'width') fy = fx;
  else if (c.fit === 'height') fx = fy;
  else if (c.fit !== 'fill') fx = fy = Math.min(fx, fy);
  return { w: m.width * fx, h: m.height * fy };
}

/** A clip's box in frame fractions at one moment. */
export function boxAt(doc, c, lt, W, H) {
  const size = contentSize(doc, c, W, H, lt);
  if (!size) return null;
  const v = (k) => valueAt(c, k, lt);
  const sx = v('scale'), sy = v('scaleY'), rot = (v('rotation') * Math.PI) / 180;
  const cell = c.box || { x: 0, y: 0, w: 1, h: 1 };
  const px = (cell.x + cell.w / 2 + v('x')) * W, py = (cell.y + cell.h / 2 + v('y')) * H;
  const crop = ['image', 'video', 'gif', 'lottie'].includes(c.kind) ? c.crop || {} : {};
  const ax = (v('ax') || 0) * W, ay = (v('ay') || 0) * H;
  const x0 = -size.w / 2 + (crop.l || 0) * size.w - ax, x1 = size.w / 2 - (crop.r || 0) * size.w - ax;
  const y0 = -size.h / 2 + (crop.t || 0) * size.h - ay, y1 = size.h / 2 - (crop.b || 0) * size.h - ay;
  const xs = [], ys = [];
  for (const [x, y] of [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]) {
    xs.push(px + sx * x * Math.cos(rot) - sy * y * Math.sin(rot));
    ys.push(py + sx * x * Math.sin(rot) + sy * y * Math.cos(rot));
  }
  return { box: { l: Math.min(...xs) / W, r: Math.max(...xs) / W, t: Math.min(...ys) / H, b: Math.max(...ys) / H }, pivot: { x: px / W, y: py / H } };
}

const union = (a, b) => ({ l: Math.min(a.l, b.l), t: Math.min(a.t, b.t), r: Math.max(a.r, b.r), b: Math.max(a.b, b.b) });

/** Everywhere a clip goes while it plays: its box at the start and at every movement keyframe. */
function clipBounds(doc, c, W, H) {
  const times = new Set([0]);
  for (const k of ['x', 'y', 'scale', 'scaleY', 'rotation']) for (const f of c.keyframes?.[k] || []) times.add(f.t);
  let out = null, pivot = null;
  for (const t of times) {
    const at = boxAt(doc, c, t, W, H);
    if (!at) return null;
    out = out ? union(out, at.box) : at.box;
    pivot ||= at.pivot;
  }
  return { box: out, pivot: times.size === 1 ? pivot : undefined };
}

/**
 * Where the clips go while they play, together, in canvas pixels { x, y, w, h }: for pre-composing
 * to the layer bounds. null when one of them can't be measured here (a video without its size).
 */
export function layersBounds(doc, clips) {
  const { width: W, height: H } = frameSize(doc.settings);
  let out = null;
  for (const c of clips) {
    if (c.kind === 'audio') continue;
    const b = clipBounds(doc, c, W, H)?.box;
    if (!b) return null;
    out = out ? union(out, b) : b;
  }
  return out && { x: out.l * W, y: out.t * H, w: (out.r - out.l) * W, h: (out.b - out.t) * H };
}

function captionBounds(doc, W, H) {
  const cap = doc.captions;
  const segments = [...(cap?.segments || []), ...(cap?.others || []).flatMap((o) => o.segments || [])];
  if (!segments.length || cap.enabled === false) return null;
  const s = { ...DEFAULT_STYLE, ...(cap.style || {}) };
  let width = 0, rows = 1;
  for (const group of regroupSegments(segments, groupingOptions(s))) {
    const lines = splitWordsIntoLines(group.words, s.maxWordsPerLine, s.maxCharsPerLine);
    rows = Math.max(rows, lines.length);
    for (const line of lines) width = Math.max(width, textWidth(line.map((i) => group.words[i].word).join(' '), s.fontFamily));
  }
  const px = (s.fontSize * H) / 1920;
  const w = (width * px + 16) / W, h = (rows * px * fontLineHeight(s.fontFamily, s.fontWeight)) / H;
  const cx = s.positionX / 100, cy = s.positionY / 100;
  return { box: { l: cx - w / 2, r: cx + w / 2, t: cy - h / 2, b: cy + h / 2 } };
}

/**
 * Everything laid over the footage: [{ id, kind, name, start, end, box, pivot, fixed }] and the
 * clips whose place can't be worked out here. `fixed` says why an item must not be moved.
 */
export function overlays(doc) {
  const { width: W, height: H } = frameSize(doc.settings);
  const items = [], unchecked = [];
  const soloed = soloTest(doc.tracks, doc.clips);
  for (const c of doc.clips) {
    const track = doc.tracks.find((t) => t.id === c.trackId);
    if (!track || c.hidden || track.hidden || (soloed && !soloed(c))) continue;
    const info = { id: c.id, kind: c.kind, name: (c.kind === 'text' ? c.text?.content : c.name || doc.media.find((m) => m.id === c.mediaId)?.name) || c.kind, start: c.start, end: clipEnd(c) };
    if (c.kind === 'motion') unchecked.push(info);
    if (!OVERLAY_KINDS.includes(c.kind)) continue;
    const expr = ['position', 'scale', 'rotation'].some((k) => c.expr?.[k]);
    const at = c.parentId || c.threeD || expr ? null : clipBounds(doc, c, W, H);
    if (!at) {
      unchecked.push(info);
      continue;
    }
    if (c.kind !== 'text' && isBackdrop(at.box)) continue;
    items.push({ ...info, ...at, text: c.kind === 'text', fixed: c.locked || track.locked ? 'locked' : null });
  }
  const cap = captionBounds(doc, W, H);
  if (cap) items.push({ id: CAPTIONS, kind: CAPTIONS, name: 'Captions', start: 0, end: Infinity, ...cap, text: true, captions: true, fixed: null });
  return { items, unchecked };
}

/** Move items inside the rect (only `only`'s ids, if given; those already inside stay). Returns what changed. */
export function moveInside(doc, items, rect, only) {
  const moved = [], skipped = [];
  for (const it of items) if (it.fixed && outsideSides(it.box, rect).length && (!only || only.includes(it.id))) skipped.push({ id: it.id, reason: it.fixed });
  // the others are still there to be kept clear of
  const plan = planInside(items.map((i) => (only && !only.includes(i.id) ? { ...i, fixed: 'not asked' } : i)), rect);
  for (const { item: it, change } of plan) {
    if (it.id === CAPTIONS) doc.captions.style = nudgeCaptionStyle({ ...DEFAULT_STYLE, ...doc.captions.style }, change);
    else nudgeClip(doc.clips.find((c) => c.id === it.id), change);
    moved.push({ id: it.id, kind: it.kind, name: String(it.name).slice(0, 60), resized: change.k < 1 ? Math.round(change.k * 100) / 100 : undefined });
  }
  return { moved, skipped };
}

/** Pairs of text (titles, captions) on screen at the same time and on top of each other. */
export function collisions(items) {
  const text = items.filter((i) => i.text);
  const out = [];
  text.forEach((a, i) => text.slice(i + 1).forEach((b) => {
    const hit = a.start < b.end && b.start < a.end && boxesMeet(a.box, b.box);
    if (hit) out.push([a.id, b.id]);
  }));
  return out;
}
