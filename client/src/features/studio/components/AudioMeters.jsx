'use client';

/*
 * Audio meters beside the timeline, as in Premiere / Resolve: a vertical stereo peak meter in
 * dBFS with a scale, peak hold, the loudest peak as a number, and clip lights that stay lit
 * until clicked.
 */
import { useEffect, useRef, useState } from 'react';
import { useStudio } from '../store';
import { getPlayer } from '../engine/player';
import { perfProfile } from '../engine/perf';

const FLOOR = -60;
const SCALE = [0, -6, -12, -18, -24, -30, -36, -42, -48, -54];
const zone = (db) => (db > -3 ? '#ff453a' : db > -12 ? '#ffd60a' : '#30d158');
const norm = (db) => Math.max(0, Math.min(1, (db - FLOOR) / -FLOOR));

export function AudioMeters() {
  const ref = useRef(null);
  const boxRef = useRef(null);
  const playing = useStudio((s) => s.playing);
  const [peakText, setPeakText] = useState('-∞');
  const clipRef = useRef([false, false]);
  const size = useRef({ w: 0, h: 0 });
  const colors = useRef(null);

  // keep the canvas sharp at its on-screen size
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect();
      size.current = { w: Math.floor(r.width), h: Math.floor(r.height) };
      const c = ref.current;
      if (!c) return;
      const dpr = window.devicePixelRatio || 1;
      c.width = size.current.w * dpr;
      c.height = size.current.h * dpr;
      c.style.width = `${size.current.w}px`;
      c.style.height = `${size.current.h}px`;
      paint([FLOOR, FLOOR], [FLOOR, FLOOR]);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const paint = (held, peak) => {
    const c = ref.current;
    const { w, h } = size.current;
    if (!c || !w || !h) return;
    const dpr = window.devicePixelRatio || 1;
    const ctx = c.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    // (read once per theme: computed styles on every frame cost more than the drawing)
    const theme = useStudio.getState().prefs.theme;
    if (colors.current?.theme !== theme) {
      const css = getComputedStyle(c);
      colors.current = { theme, faint: css.getPropertyValue('--s-faint').trim() || '#6b6b73', line: css.getPropertyValue('--s-line').trim() || '#2a2a2e' };
    }
    const { faint, line } = colors.current;

    // clip lights on top, L / R under the bars
    const top = 14, bottom = h - 14;
    const span = bottom - top;
    const labelW = 22;
    const barW = Math.max(6, Math.min(14, Math.floor((w - labelW - 10) / 2)));
    const x0 = labelW + Math.max(2, Math.floor((w - labelW - barW * 2 - 3) / 2));
    const yOf = (db) => bottom - norm(db) * span;

    // scale: labels and ticks
    ctx.font = '9px Inter, system-ui, sans-serif';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (const db of SCALE) {
      const y = Math.round(yOf(db)) + 0.5;
      ctx.fillStyle = faint;
      ctx.fillText(String(db), labelW - 3, y);
      ctx.fillStyle = line;
      ctx.fillRect(labelW - 1, y, 3, 1);
    }

    // bars: 3px segments with a 1px gap, lit from the bottom
    const SEG = 3, GAP = 1;
    const n = Math.floor(span / (SEG + GAP));
    for (let ch = 0; ch < 2; ch++) {
      const x = x0 + ch * (barW + 3);
      const lit = Math.round(norm(held[ch]) * n);
      const pk = Math.round(norm(peak[ch]) * n) - 1;
      for (let k = 0; k < n; k++) {
        const segDb = FLOOR + ((k + 1) / n) * -FLOOR;
        const y = bottom - (k + 1) * (SEG + GAP) + GAP;
        ctx.fillStyle = k < lit || (k === pk && pk > 0) ? zone(segDb) : 'rgba(128,128,128,0.14)';
        ctx.fillRect(x, y, barW, SEG);
      }
      ctx.fillStyle = clipRef.current[ch] ? '#ff453a' : 'rgba(128,128,128,0.22)';
      ctx.fillRect(x, 3, barW, 6);
      ctx.fillStyle = faint;
      ctx.textAlign = 'center';
      ctx.fillText(ch ? 'R' : 'L', x + barW / 2, h - 6);
      ctx.textAlign = 'right';
    }
  };

  useEffect(() => {
    let raf = 0;
    const held = [FLOOR, FLOOR];
    const peak = [FLOOR, FLOOR];
    const peakAt = [0, 0];
    let shown = '';
    // weak devices: 20 times a second leaves the frame to the video
    const every = perfProfile().tier === 'low' ? 48 : 0;
    let last = 0;
    const tick = (ts) => {
      raf = requestAnimationFrame(tick);
      if (ts - last < every) return;
      const fall = 0.35 * Math.max(1, Math.min(6, (ts - last) / 16.7));
      last = ts;
      const p = getPlayer();
      const lv = playing && p ? p.levels() : [-Infinity, -Infinity];
      const now = performance.now();
      lv.forEach((db, i) => {
        const v = Number.isFinite(db) ? db : FLOOR;
        // fast attack, ~20 dB/s fall
        held[i] = Math.max(v, held[i] - fall);
        if (held[i] >= peak[i] || now - peakAt[i] > 1500) {
          peak[i] = held[i];
          peakAt[i] = now;
        }
        if (v >= -0.1) clipRef.current[i] = true;
      });
      paint(held, peak);
      const loud = Math.max(peak[0], peak[1]);
      const text = loud <= FLOOR + 0.5 ? '-∞' : loud.toFixed(1);
      if (text !== shown) {
        shown = text;
        setPeakText(text);
      }
      if (!playing && held.every((x) => x <= FLOOR)) cancelAnimationFrame(raf);
    };
    tick(performance.now());
    return () => cancelAnimationFrame(raf);
  }, [playing]);

  const resetClip = () => {
    clipRef.current = [false, false];
    paint([FLOOR, FLOOR], [FLOOR, FLOOR]);
  };

  return (
    <div className="st-meters" title="Audio level (dBFS). Green to -12, yellow to -3, red above. The top lights turn red if a channel clips: click the meter to reset them.">
      <div className="st-meters-head">
        <span>Audio</span>
        <span className="st-meters-peak" data-hot={peakText !== '-∞' && Number(peakText) > -3 ? '' : undefined}>{peakText}</span>
      </div>
      <div ref={boxRef} className="st-meters-body" onClick={resetClip}>
        <canvas ref={ref} className="absolute inset-0" />
      </div>
    </div>
  );
}
