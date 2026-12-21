/*
 * Social media guides: the part of the frame each app leaves free of its own buttons and text.
 * Shared by the editor (the overlay, align, "move inside") and the MCP connector.
 *
 * The project remembers the chosen guide as doc.socialGuide (not in doc.settings: changing those
 * drops the rendered preview, and a guide is never part of the picture or the export).
 *
 * Margins are pixels on a 1080x1920 frame. Apps change their screens and few publish numbers, so
 * each guide says where its numbers come from:
 *   'official'  the platform's own figures
 *   'ads'       the platform's guidance for ads; ordinary posts have no published figures
 *   'approx'    figures design guides agree on
 *   'crop'      the part the app shows when it crops the video
 * Checked December 2026.
 */
import { isCustomCanvas } from './model.js';
const BASE_W = 1080, BASE_H = 1920;

export const SOCIAL_GUIDES = [
  { id: 'all', name: 'All vertical apps', margins: { top: 288, bottom: 672, left: 65, right: 192 }, basis: 'approx', about: 'Clear of the buttons on Reels, Shorts and TikTok: one edit for all three' },
  { id: 'reels', name: 'Instagram Reels & Stories', margins: { top: 269, bottom: 672, left: 65, right: 65 }, basis: 'ads', about: 'Clear of the caption, audio name and buttons' },
  { id: 'shorts', name: 'YouTube Shorts', margins: { top: 288, bottom: 672, left: 48, right: 192 }, basis: 'ads', about: 'Clear of the title, channel name and buttons' },
  { id: 'tiktok', name: 'TikTok', margins: { top: 200, bottom: 370, left: 60, right: 164 }, basis: 'approx', about: 'Clear of the caption, sound name and buttons' },
  { id: 'facebook', name: 'Facebook Reels', margins: { top: 269, bottom: 672, left: 65, right: 65 }, basis: 'ads', about: 'Clear of the caption and buttons' },
  { id: 'snapchat', name: 'Snapchat', margins: { top: 150, bottom: 330, left: 0, right: 0 }, basis: 'approx', about: 'Clear of the name at the top and the bar at the bottom' },
  { id: 'pinterest', name: 'Pinterest', margins: { top: 270, bottom: 790, left: 65, right: 195 }, basis: 'official', about: 'Clear of the title and buttons on full-screen video pins' },
  { id: 'feed45', name: 'Instagram feed crop (4:5)', margins: { top: 285, bottom: 285, left: 0, right: 0 }, basis: 'crop', about: 'What is left when the video is shown 4:5' },
  { id: 'grid34', name: 'Instagram profile grid (3:4)', margins: { top: 240, bottom: 240, left: 0, right: 0 }, basis: 'crop', about: 'What is left of the cover on the profile page' },
];
export const GUIDE_IDS = SOCIAL_GUIDES.map((g) => g.id);
export const GUIDE_BASIS = {
  official: "the platform's own figures",
  ads: "the platform's guidance for ads (none is published for ordinary posts)",
  approx: 'approximate: figures design guides agree on, not published by the platform',
  crop: 'a crop the app makes',
};
export const guideById = (id) => SOCIAL_GUIDES.find((g) => g.id === id) || null;

/** These are all full-screen vertical videos, so the guides only mean something on a 9:16 frame. */
export const guideFits = (settings) => {
  if (settings?.aspect === '9:16') return true;
  // a custom canvas that is 9:16 too (1080 × 1920 typed by hand)
  if (!isCustomCanvas(settings)) return false;
  return Math.abs(settings.width / settings.height - 9 / 16) < 0.01;
};

/** The guide the project uses, or null (none chosen, or the frame isn't 9:16 any more). */
export const activeGuide = (doc) => (doc && guideFits(doc.settings) ? guideById(doc.socialGuide) : null);

/** The free area as fractions of the frame: { l, t, r, b }. */
export function safeRect(guide) {
  const m = guide.margins;
  return { l: m.left / BASE_W, t: m.top / BASE_H, r: 1 - m.right / BASE_W, b: 1 - m.bottom / BASE_H };
}

// about a pixel: rounding is not "outside"
const EPS = 0.0015;

/** The sides of `box` ({ l, t, r, b }, frame fractions) that stick out of `rect`. */
export function outsideSides(box, rect) {
  return [box.l < rect.l - EPS && 'left', box.r > rect.r + EPS && 'right', box.t < rect.t - EPS && 'top', box.b > rect.b + EPS && 'bottom'].filter(Boolean);
}

/** Footage and full-size panels are meant to run under the buttons; only things laid on top count. */
export const isBackdrop = (box) => box.r - box.l >= 0.95 || box.b - box.t >= 0.95;

/** Clips laid over the footage, whose place matters. */
export const OVERLAY_KINDS = ['text', 'sticker', 'shape', 'image', 'gif', 'lottie', 'video'];

/**
 * The smallest change that brings a box inside the rect: shrink it if it is too big (k <= 1), then
 * move it by dx, dy. `pivot` is the point it shrinks around (a clip's position; default its centre).
 */
export function fitInside(box, rect, pivot) {
  const w = box.r - box.l, h = box.b - box.t;
  const k = Math.min(1, (rect.r - rect.l) / w, (rect.b - rect.t) / h);
  let cx = (box.l + box.r) / 2, cy = (box.t + box.b) / 2;
  if (pivot) [cx, cy] = [pivot.x + (cx - pivot.x) * k, pivot.y + (cy - pivot.y) * k];
  const hw = (w * k) / 2, hh = (h * k) / 2;
  const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), Math.max(lo, hi));
  return { k, dx: clamp(cx, rect.l + hw, rect.r - hw) - cx, dy: clamp(cy, rect.t + hh, rect.b - hh) - cy };
}

const shifted = (b, dx, dy) => ({ l: b.l + dx, r: b.r + dx, t: b.t + dy, b: b.b + dy });
/** Do two boxes cover each other (more than a sliver)? */
export const boxesMeet = (a, b) => a.l < b.r && b.l < a.r && a.t < b.b - 0.005 && b.t < a.b - 0.005;
const sameTime = (a, b) => (a.start ?? 0) < (b.end ?? Infinity) && (b.start ?? 0) < (a.end ?? Infinity);

/**
 * How to bring everything outside the rect inside: [{ item, change }]. Items are
 * { id, box, pivot, text, start, end }; what is inside already stays. A text that would land on
 * another one goes to the nearest free row above or below it, when the area has room for that
 * (titles that overlapped before, on purpose, may still do so; captions are always kept clear).
 */
export function planInside(items, rect) {
  const out = [];
  const placed = new Map(items.filter((i) => !outsideSides(i.box, rect).length || i.fixed).map((i) => [i, i.box]));
  // captions keep their natural place; then from the bottom up
  const todo = items.filter((i) => !placed.has(i)).sort((a, b) => (b.captions ? 1 : 0) - (a.captions ? 1 : 0) || b.box.b - a.box.b);
  for (const item of todo) {
    const change = fitInside(item.box, rect, item.pivot);
    const { k } = change;
    const cx = (item.box.l + item.box.r) / 2, cy = (item.box.t + item.box.b) / 2;
    const px = item.pivot?.x ?? cx, py = item.pivot?.y ?? cy;
    const w = (item.box.r - item.box.l) * k, h = (item.box.b - item.box.t) * k;
    const mx = px + (cx - px) * k + change.dx, my = py + (cy - py) * k + change.dy;
    let box = { l: mx - w / 2, r: mx + w / 2, t: my - h / 2, b: my + h / 2 };
    if (item.text) {
      const others = [...placed].filter(([o]) => o.text && sameTime(o, item) && (o.captions || item.captions || !boxesMeet(o.box, item.box))).map(([, b]) => b);
      if (others.some((o) => boxesMeet(o, box))) {
        const gap = 0.008;
        const rows = others.flatMap((o) => [o.t - gap - h, o.b + gap])
          .filter((t) => t >= rect.t - EPS && t + h <= rect.b + EPS)
          .map((t) => t - box.t)
          .filter((dy) => !others.some((o) => boxesMeet(o, shifted(box, 0, dy))))
          .sort((a, b) => Math.abs(a) - Math.abs(b));
        if (rows.length) {
          change.dy += rows[0];
          box = shifted(box, 0, rows[0]);
        }
      }
    }
    placed.set(item, box);
    out.push({ item, change });
  }
  return out;
}

const round = (v) => Math.round(v * 1e5) / 1e5;

/** Apply fitInside's change to a clip. An animated clip moves as a whole, not only at one keyframe. */
export function nudgeClip(clip, { k = 1, dx = 0, dy = 0 }) {
  const change = (key, fn) => {
    if (clip.keyframes?.[key]?.length) clip.keyframes[key] = clip.keyframes[key].map((f) => ({ ...f, v: round(fn(f.v)) }));
    clip.transform[key] = round(fn(clip.transform[key] ?? (key === 'scale' ? 1 : 0)));
  };
  if (dx) change('x', (v) => v + dx);
  if (dy) change('y', (v) => v + dy);
  if (k !== 1) {
    if (clip.transform.scaleY != null || clip.keyframes?.scaleY?.length) change('scaleY', (v) => v * k);
    change('scale', (v) => v * k);
  }
}

/** The same for captions: one place and size for all of them (percent of the frame, px). */
export function nudgeCaptionStyle(style, { k = 1, dx = 0, dy = 0 }) {
  const pct = (v, d) => Math.min(100, Math.max(0, Math.round((v + d * 100) * 100) / 100));
  return { ...style, positionX: pct(style.positionX ?? 50, dx), positionY: pct(style.positionY ?? 78, dy), fontSize: k === 1 ? style.fontSize : Math.max(12, Math.floor((style.fontSize ?? 48) * k)) };
}
