'use client';

// The tiles of the features page you can try: they run the editor's own code, loaded at the first press.
import { useEffect, useRef, useState } from 'react';
import { LoaderCircle, Pause, Play } from 'lucide-react';
import { moveOf, movesAt } from '@framity/shared/studio/moves';
import { cn } from '@/lib/cn';

const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** The bar under the site's menu that jumps to a part and marks the one you are at. parts: [[id, name]] */
export function PartsBar({ parts }) {
  const [at, setAt] = useState(parts[0][0]);
  const list = useRef(null);
  useEffect(() => {
    // the one you are at is the last whose start has passed the upper third
    let frame = 0;
    const look = () => {
      frame = 0;
      const passed = parts.filter(([id]) => document.getElementById(id)?.getBoundingClientRect().top < innerHeight * 0.32);
      setAt((passed.at(-1) || parts[0])[0]);
    };
    const moved = () => { frame ||= requestAnimationFrame(look); };
    moved();
    window.addEventListener('scroll', moved, { passive: true });
    return () => { window.removeEventListener('scroll', moved); cancelAnimationFrame(frame); };
  }, [parts]);
  useEffect(() => {
    const el = list.current?.querySelector('[aria-current]');
    if (el) list.current.scrollTo({ left: el.offsetLeft - (list.current.clientWidth - el.offsetWidth) / 2, behavior: still() ? 'auto' : 'smooth' });
  }, [at]);
  return (
    <nav aria-label="Parts of this page" className="sticky top-[72px] z-30 px-4">
      <div ref={list} className="relative mx-auto flex w-fit max-w-full gap-1 overflow-x-auto rounded-full border border-white/[0.1] bg-[#15120f]/90 p-1.5 backdrop-blur-xl [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {parts.map(([id, name]) => (
          <a key={id} href={`#${id}`} aria-current={at === id ? 'true' : undefined} className={cn('h-10 shrink-0 rounded-full px-4 flex items-center text-[14px] font-medium transition-colors', at === id ? 'bg-white text-black' : 'text-white/70 hover:text-white')}>{name}</a>
        ))}
      </div>
    </nav>
  );
}

/** Buttons that play sounds of the editor, made on the spot. sounds: [[name, how it is made]] (see studio/audio/makeSound.js) */
export function SoundButtons({ sounds, className }) {
  const kit = useRef(null);
  const [busy, setBusy] = useState(null);
  const [playing, setPlaying] = useState(null);
  const last = useRef(0);
  useEffect(() => () => kit.current?.stopPreview(), []);

  const press = async (name, made) => {
    const mine = ++last.current;
    if (playing === name) { kit.current?.stopPreview(); return setPlaying(null); }
    setBusy(name);
    try {
      const [{ makeSound }, preview] = await Promise.all([import('@/features/studio/audio/makeSound'), import('@/features/studio/audio/previewSound')]);
      kit.current = preview;
      const { buffer } = await makeSound(made);
      if (mine !== last.current) return undefined;
      preview.stopPreview();
      await preview.togglePreview(name, buffer);
      setPlaying(name);
      setTimeout(() => setPlaying((p) => (p === name && mine === last.current ? null : p)), buffer.duration * 1000);
    } catch { /* no sound on this device: the button goes back */ } finally {
      if (mine === last.current) setBusy(null);
    }
    return undefined;
  };

  return (
    <div className={cn('flex flex-wrap content-center justify-center gap-2 p-4', className)}>
      {sounds.map(([name, made]) => {
        const Icon = busy === name ? LoaderCircle : playing === name ? Pause : Play;
        return (
          <button key={name} type="button" onClick={() => press(name, made)} aria-label={`${playing === name ? 'Stop' : 'Play'} ${name}`} className={cn('h-11 rounded-full px-4 flex items-center gap-2 text-[14px] font-medium transition-colors', playing === name ? 'bg-brand-gradient text-white' : 'bg-white/[0.08] text-white/85 hover:bg-white/[0.14]')}>
            <Icon className={cn('w-3.5 h-3.5', busy === name ? 'animate-spin' : 'fill-current')} aria-hidden />
            {name}
          </button>
        );
      })}
    </div>
  );
}

const MOVES = [['in', 'bounce', 'Bounce'], ['in', 'flipAcross', 'Flip'], ['in', 'elastic', 'Elastic'], ['hit', 'tada', 'Tada'], ['loop', 'swing', 'Swing'], ['in', 'roll', 'Roll'], ['hit', 'rubberBand', 'Rubber'], ['loop', 'heartbeat', 'Heartbeat']];
const LENGTH = 2.2;

/** One word that plays the editor's own animations (shared/studio/moves.js) one after the other, or the one you press. */
export function MovesTile() {
  const box = useRef(null);
  const word = useRef(null);
  const [at, setAt] = useState(0);
  const [round, setRound] = useState(0);
  const picked = useRef(false);

  useEffect(() => {
    const el = word.current;
    if (!el || (still() && !picked.current)) return undefined;
    let frame = 0, seen = false, t = 0, before = 0;
    const [slot, id] = MOVES[at];
    const clip = { duration: LENGTH, moves: { [slot]: { id, ...(slot === 'hit' ? { delay: 0.2 } : {}), ...(slot === 'loop' ? { dur: Math.min(1.4, moveOf(slot, id).dur) } : {}) } } };
    const draw = (now) => {
      t += Math.min(0.05, (now - (before || now)) / 1000);
      before = now;
      const W = box.current.clientWidth, H = box.current.clientHeight;
      const v = movesAt(clip, t, { W, H });
      el.style.transform = `perspective(700px) translate(${v.x * W}px, ${v.y * H}px) rotate(${v.r}deg) rotateX(${v.rx || 0}deg) rotateY(${v.ry || 0}deg) scale(${v.sx}, ${v.sy})`;
      el.style.opacity = v.o;
      if (t >= LENGTH) {
        el.style.transform = '';
        el.style.opacity = 1;
        if (!still()) setAt((i) => (i + 1) % MOVES.length);
        return;
      }
      frame = requestAnimationFrame(draw);
    };
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting === seen) return;
      seen = e.isIntersecting;
      cancelAnimationFrame(frame);
      before = 0;
      if (seen) frame = requestAnimationFrame(draw);
    });
    io.observe(box.current);
    return () => { io.disconnect(); cancelAnimationFrame(frame); };
  }, [at, round]);

  return (
    <div className="h-full flex flex-col">
      <div ref={box} className="flex-1 min-h-[110px] flex items-center justify-center overflow-hidden">
        <span ref={word} className="rounded-2xl bg-brand-gradient px-5 py-2.5 text-[24px] sm:text-[30px] font-bold tracking-[-0.03em] text-white shadow-brand">{MOVES[at][2]}</span>
      </div>
      <div className="flex gap-1.5 overflow-x-auto p-3 pt-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {MOVES.map(([, id, name], i) => (
          <button key={id} type="button" aria-pressed={i === at} onClick={() => { picked.current = true; setAt(i); setRound((r) => r + 1); }} className={cn('h-10 shrink-0 rounded-full px-3.5 text-[13.5px] font-medium transition-colors', i === at ? 'bg-white text-black' : 'bg-white/[0.08] text-white/75 hover:text-white')}>{name}</button>
        ))}
      </div>
    </div>
  );
}

/** Two pictures of the same moment with a line you can drag. before, after: names in public/landing */
export function Compare({ before, after, label }) {
  const [x, setX] = useState(50);
  return (
    <div className="absolute inset-0">
      <img src={`/landing/${before}.webp`} alt="" width="960" height="540" loading="lazy" decoding="async" className="absolute inset-0 h-full w-full object-cover" />
      <img src={`/landing/${after}.webp`} alt="" width="960" height="540" loading="lazy" decoding="async" className="absolute inset-0 h-full w-full object-cover" style={{ clipPath: `inset(0 0 0 ${x}%)` }} />
      <div className="pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 bg-white" style={{ left: `${x}%` }}>
        <span className="absolute left-1/2 top-1/2 flex h-9 w-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-white text-[13px] font-bold text-black shadow-lg" aria-hidden>‹ ›</span>
      </div>
      <input type="range" min="0" max="100" value={x} onChange={(e) => setX(+e.target.value)} aria-label={label} className="absolute inset-0 h-full w-full cursor-ew-resize opacity-0 [touch-action:pan-y] peer" />
      <span className="pointer-events-none absolute inset-0 rounded-[inherit] peer-focus-visible:ring-2 peer-focus-visible:ring-inset peer-focus-visible:ring-white" />
    </div>
  );
}
