'use client';

import { useEffect, useRef } from 'react';
import { designStyle } from '@capflow/shared';
import { drawDesignCaption, loadDesignFonts } from './engine/renderDesign';
import { sampleCaption } from './sample';

/**
 * A caption design playing on a small canvas: gallery cards, the admin list, the user's
 * template picker. Same renderer as the Studio, so the card is what the export draws.
 *
 * play: 'always' | 'hover' | 'never'. Paused cards show the moment every word is visible.
 */
export function DesignPreview({ design, style: styleOverride, sample, play = 'hover', aspect = 4 / 5, zoom = 2.4, mood, className = '', children }) {
  const canvas = useRef(null);
  const wrap = useRef(null);
  const hovering = useRef(false);

  useEffect(() => {
    const cv = canvas.current;
    if (!cv || !design) return undefined;
    const style = { ...designStyle(design), ...(styleOverride || {}), positionX: 50, positionY: 50 };
    const caption = sampleCaption(sample || design.sample, style, 0.35)[0];
    if (!caption) return undefined;
    const ctx = cv.getContext('2d');
    let raf = 0;
    let start = performance.now();
    let alive = true;

    const size = () => {
      const r = wrap.current.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      cv.width = Math.max(1, Math.round(r.width * dpr));
      cv.height = Math.max(1, Math.round(r.height * dpr));
    };
    const still = caption.words[caption.words.length - 1].start + 0.05;
    const span = caption.end - caption.start + 0.6;

    const frame = (now) => {
      if (!alive) return;
      const W = cv.width, H = cv.height;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, W, H);
      // the card is a window onto a 9:16 frame `zoom` times its height, centred on the caption
      const virtualH = H * zoom;
      const virtualW = (virtualH * 9) / 16;
      ctx.setTransform(1, 0, 0, 1, (W - virtualW) / 2, (H - virtualH) / 2);
      const playing = play === 'always' || (play === 'hover' && hovering.current);
      const t = playing ? caption.start + (((now - start) / 1000) % span) : still;
      drawDesignCaption(ctx, design, style, caption, Math.min(t, caption.end - 0.001), virtualW, virtualH);
      if (playing) raf = requestAnimationFrame(frame);
    };

    size();
    loadDesignFonts(design, style).then(() => frame(performance.now()));
    const ro = new ResizeObserver(() => { size(); frame(performance.now()); });
    ro.observe(wrap.current);

    const el = wrap.current;
    const enter = () => { hovering.current = true; start = performance.now(); cancelAnimationFrame(raf); raf = requestAnimationFrame(frame); };
    const leave = () => { hovering.current = false; cancelAnimationFrame(raf); frame(performance.now()); };
    if (play === 'hover') { el.addEventListener('pointerenter', enter); el.addEventListener('pointerleave', leave); }
    if (play === 'always') raf = requestAnimationFrame(frame);

    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      ro.disconnect();
      el.removeEventListener('pointerenter', enter);
      el.removeEventListener('pointerleave', leave);
    };
  }, [design, styleOverride, sample, play, zoom]);

  const [from, to] = mood || ['#111111', '#2a2a2a'];
  return (
    <div
      ref={wrap}
      className={`relative overflow-hidden ${className}`}
      style={{ aspectRatio: aspect, background: `linear-gradient(160deg, ${from}, ${to})` }}
    >
      <canvas ref={canvas} className="absolute inset-0 w-full h-full" />
      {children}
    </div>
  );
}
