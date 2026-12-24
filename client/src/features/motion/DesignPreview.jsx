'use client';

import { useEffect, useRef } from 'react';
import { designStyle } from '@framity/shared';
import { drawDesignCaption, loadDesignFonts } from './engine/renderDesign';
import { sampleCaption } from './sample';
import { useNear } from './useNear';

/** The moment a paused card shows: the last one before the caption starts to leave. */
const stillTime = (design, c) => {
  const last = c.words[c.words.length - 1].start;
  const exits = (design.motion || []).filter((m) => m.enabled !== false && m.trigger === 'captionOut');
  const out = Math.max(0, ...exits.map((m) => m.duration + m.stagger * (c.words.length - 1))) / 1000;
  return Math.max(last + 0.05, c.end - out - 0.03);
};

/**
 * A caption design playing on a small canvas: gallery cards, the admin list, the user's
 * template picker. Same renderer as the Studio, so the card is what the export draws.
 *
 * play:     'always' | 'view' (while on screen) | 'hover' | 'never'
 * centered: the caption sits in the middle of the card instead of at its own position
 * fit:      shrink captions wider than the card (cards are zoomed in on the caption)
 */
export function DesignPreview({
  design, style: styleOverride, sample, play = 'hover', aspect = 4 / 5, zoom = 2.4, mood, centered = true, fit = false,
  transparent = false, className = '', children,
}) {
  const canvas = useRef(null);
  const wrap = useRef(null);
  const near = useNear(wrap);

  useEffect(() => {
    const cv = canvas.current;
    const el = wrap.current;
    if (!cv || !design || !near) return undefined;
    const style = { ...designStyle(design), ...(styleOverride || {}), ...(centered ? { positionX: 50, positionY: 50 } : {}) };
    const captions = sampleCaption(sample || design.sample, style, 0.35);
    if (!captions.length) return undefined;
    const ctx = cv.getContext('2d');
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    // a design that shows its neighbours looks best with a line on both sides
    const resting = design.context ? Math.min(1, captions.length - 1) : 0;
    const from = captions[0].start;
    const total = captions[captions.length - 1].end - from + 0.6;
    let raf = 0;
    let start = performance.now();
    let alive = true;
    let playing = !reduced && play === 'always';
    let view = null; // { k, dx }: how the card is zoomed, measured once per size

    const size = () => {
      const r = el.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      cv.width = Math.max(1, Math.round(r.width * dpr));
      cv.height = Math.max(1, Math.round(r.height * dpr));
      view = null;
    };

    const measure = (W, H, vW, vH) => {
      if (!fit) return { k: 1, dx: 0 };
      const boxes = captions.map((c) => drawDesignCaption(ctx, design, style, c, c.start, vW, vH, { ghost: { measure: true, state: 'upcoming' } })).filter(Boolean);
      const x0 = Math.min(...boxes.map((b) => b.x0)), x1 = Math.max(...boxes.map((b) => b.x1));
      const h = Math.max(...boxes.map((b) => b.y1 - b.y0));
      return { k: Math.min(1, (W * 0.84) / (x1 - x0), (H * 0.8) / h), dx: vW / 2 - (x0 + x1) / 2 };
    };

    const draw = (now) => {
      const W = cv.width, H = cv.height;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, W, H);
      // the card is a window onto a 9:16 frame `zoom` times its height, centred on the caption
      const vH = H * zoom;
      const vW = (vH * 9) / 16;
      if (!view) view = measure(W, H, vW, vH);
      const { k, dx } = view;
      ctx.setTransform(k, 0, 0, k, W / 2 - (vW / 2 - dx) * k, H / 2 - (vH / 2) * k);
      const t = playing ? from + (((now - start) / 1000) % total) : stillTime(design, captions[resting]);
      // in the pause before it starts again the last caption is already gone
      const index = captions.findIndex((c) => t >= c.start && t < c.end);
      if (index >= 0) drawDesignCaption(ctx, design, style, captions[index], t, vW, vH, { captions, index });
    };
    const frame = (now) => {
      if (!alive) return;
      draw(now);
      if (playing) raf = requestAnimationFrame(frame);
    };
    const setPlaying = (on) => {
      const next = on && !reduced;
      if (next === playing) return;
      playing = next;
      start = performance.now();
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(frame);
    };

    size();
    draw(performance.now());
    loadDesignFonts(design, style).then(() => {
      view = null;
      if (alive && !playing) draw(performance.now());
    });
    const ro = new ResizeObserver(() => { size(); if (!playing) draw(performance.now()); });
    ro.observe(el);

    const enter = () => setPlaying(true);
    const leave = () => setPlaying(false);
    let io = null;
    if (play === 'hover') { el.addEventListener('pointerenter', enter); el.addEventListener('pointerleave', leave); }
    if (play === 'view') {
      io = new IntersectionObserver(([e]) => setPlaying(e.isIntersecting), { rootMargin: '40px' });
      io.observe(el);
    }
    if (playing) raf = requestAnimationFrame(frame);

    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      ro.disconnect();
      io?.disconnect();
      el.removeEventListener('pointerenter', enter);
      el.removeEventListener('pointerleave', leave);
    };
  }, [near, design, styleOverride, sample, play, zoom, centered, fit]);

  const [from, to] = mood || ['#111111', '#2a2a2a'];
  return (
    <div
      ref={wrap}
      className={`relative overflow-hidden ${className}`}
      style={{ aspectRatio: aspect, background: transparent ? 'transparent' : `linear-gradient(160deg, ${from}, ${to})` }}
    >
      <canvas ref={canvas} className="absolute inset-0 w-full h-full" />
      {children}
    </div>
  );
}
