'use client';
/*
 * The face of the assistant: a glowing, breathing shape in Framity's colours, with threads of light
 * that turn faster while it thinks. One small canvas; it rests when the page is hidden or it is out
 * of view, and holds still for people who ask their device for less motion.
 *
 *   mood: 'idle' | 'drag' (files over the page) | 'listen' (level: how loud) | 'think' | 'done'
 */
import { useEffect, useRef } from 'react';

const MOODS = {
  idle: { speed: 0.35, wobble: 0.05, threads: 0.35, glow: 0.55, size: 1 },
  drag: { speed: 0.8, wobble: 0.1, threads: 0.6, glow: 0.8, size: 1.14 },
  listen: { speed: 0.5, wobble: 0.07, threads: 0.45, glow: 0.7, size: 1 },
  think: { speed: 1.5, wobble: 0.085, threads: 1, glow: 0.75, size: 0.94 },
  done: { speed: 0.5, wobble: 0.03, threads: 0.25, glow: 1, size: 1.06 },
};
const BLOBS = [['255,107,53', 0, 0.62], ['255,51,119', 2.1, 0.6], ['255,209,72', 4.2, 0.46], ['255,140,90', 5.4, 0.4]];

export function Orb({ size = 180, mood = 'idle', level, className = '' }) {
  const ref = useRef(null);
  const want = useRef(mood);
  want.current = mood;

  useEffect(() => {
    const canvas = ref.current, g = canvas.getContext('2d');
    const dpr = Math.min(2, window.devicePixelRatio || 1), px = Math.round(size * 1.5 * dpr);
    canvas.width = canvas.height = px;
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const now = { ...MOODS[want.current] };
    let t = Math.random() * 100, last = 0, raf = 0, loud = 0, seen = true;
    const mid = px / 2, base = (size * dpr) / 2;

    const outline = (r, wobble, phase) => {
      g.beginPath();
      for (let i = 0; i <= 72; i++) {
        const a = (i / 72) * Math.PI * 2;
        const w = 1 + wobble * (Math.sin(a * 3 + t * 1.3 + phase) * 0.5 + Math.sin(a * 2 - t * 0.9 + phase * 2) * 0.35 + Math.sin(a * 5 + t * 1.9) * 0.15);
        const x = mid + Math.cos(a) * r * w, y = mid + Math.sin(a) * r * w;
        if (i) g.lineTo(x, y); else g.moveTo(x, y);
      }
      g.closePath();
    };
    const draw = () => {
      const r = base * 0.78 * now.size * (1 + Math.sin(t * 1.1) * 0.018 + loud * 0.16);
      g.clearRect(0, 0, px, px);
      const halo = g.createRadialGradient(mid, mid, r * 0.5, mid, mid, Math.min(mid, r * 1.75));
      halo.addColorStop(0, `rgba(255,80,80,${0.42 * now.glow + loud * 0.2})`);
      halo.addColorStop(0.5, `rgba(255,70,100,${0.13 * now.glow})`);
      halo.addColorStop(1, 'rgba(255,60,100,0)');
      g.fillStyle = halo;
      g.fillRect(0, 0, px, px);

      g.save();
      outline(r, now.wobble + loud * 0.12, 0);
      g.clip();
      const body = g.createLinearGradient(mid - r, mid - r, mid + r, mid + r);
      body.addColorStop(0, '#ff8a4c');
      body.addColorStop(0.55, '#ff3f66');
      body.addColorStop(1, '#a3123f');
      g.fillStyle = body;
      g.fillRect(0, 0, px, px);
      g.globalCompositeOperation = 'lighter';
      for (const [rgb, phase, part] of BLOBS) {
        const x = mid + Math.cos(t * 0.7 + phase) * r * 0.45, y = mid + Math.sin(t * 0.9 + phase * 1.4) * r * 0.45, br = r * part * 1.35;
        const c = g.createRadialGradient(x, y, 0, x, y, br);
        c.addColorStop(0, `rgba(${rgb},0.62)`);
        c.addColorStop(1, `rgba(${rgb},0)`);
        g.fillStyle = c;
        g.fillRect(0, 0, px, px);
      }
      // threads of light
      g.lineWidth = 1.1 * dpr;
      for (let k = 0; k < 7; k++) {
        const a = t * (0.6 + k * 0.05) + (k * Math.PI) / 3.5;
        g.strokeStyle = `rgba(255,240,220,${now.threads * (0.16 + 0.1 * Math.sin(t * 2 + k))})`;
        g.beginPath();
        g.ellipse(mid, mid, r * (0.94 - k * 0.03), r * Math.abs(Math.sin(a)) * 0.92 + 1, k * 0.9 + t * 0.22, 0, Math.PI * 2);
        g.stroke();
      }
      g.globalCompositeOperation = 'source-over';
      const edge = g.createRadialGradient(mid, mid, r * 0.62, mid, mid, r * 1.05);
      edge.addColorStop(0, 'rgba(60,0,30,0)');
      edge.addColorStop(1, 'rgba(50,0,25,0.55)');
      g.fillStyle = edge;
      g.fillRect(0, 0, px, px);
      const shine = g.createRadialGradient(mid - r * 0.36, mid - r * 0.46, 0, mid - r * 0.36, mid - r * 0.46, r * 0.62);
      shine.addColorStop(0, 'rgba(255,255,255,0.5)');
      shine.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = shine;
      g.fillRect(0, 0, px, px);
      g.restore();
    };
    const frame = (at) => {
      raf = 0;
      const dt = Math.min(0.05, (at - last) / 1000 || 0.016), to = MOODS[want.current] || MOODS.idle;
      last = at;
      for (const k of Object.keys(now)) now[k] += (to[k] - now[k]) * Math.min(1, dt * 4);
      loud += ((level?.current || 0) - loud) * Math.min(1, dt * 14);
      t += dt * now.speed * 2;
      draw();
      next();
    };
    const next = () => { if (!raf && !still && seen && !document.hidden) raf = requestAnimationFrame(frame); };
    const wake = () => { last = performance.now(); next(); };
    const io = new IntersectionObserver(([e]) => { seen = e.isIntersecting; wake(); });
    io.observe(canvas);
    document.addEventListener('visibilitychange', wake);
    draw();
    next();
    return () => { cancelAnimationFrame(raf); raf = -1; io.disconnect(); document.removeEventListener('visibilitychange', wake); };
  }, [size, level]);

  return (
    <span className={`relative inline-block shrink-0 ${className}`} style={{ width: size, height: size }} aria-hidden>
      <canvas ref={ref} className="absolute pointer-events-none" style={{ width: size * 1.5, height: size * 1.5, left: -size * 0.25, top: -size * 0.25 }} />
    </span>
  );
}
