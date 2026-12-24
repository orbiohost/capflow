'use client';

import { useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/cn';
import SIZES from './screens.json';

// Real screens of the app, made by client/scripts/landing (see its README) into public/landing.
const src = (name, ext) => `/landing/${name}.${ext}`;

/** A picture of the app. `phone`: the name of another picture for small screens, where a whole screen would be too small to read. half: it fills half of a wide page. */
export function Screen({ name, phone, alt, eager = false, half = false, className }) {
  const [w, h] = SIZES[name];
  const small = phone && SIZES[phone];
  return (
    <picture>
      {small && ['avif', 'webp'].map((ext) => (
        <source key={ext} media="(max-width: 639px)" type={`image/${ext}`} srcSet={src(phone, ext)} width={small[0]} height={small[1]} />
      ))}
      <source type="image/avif" srcSet={`${src(`${name}-s`, 'avif')} ${Math.round(w / 2)}w, ${src(name, 'avif')} ${w}w`} sizes={half ? '(max-width: 767px) 94vw, 540px' : '(max-width: 1100px) 94vw, 1040px'} />
      <img
        src={src(name, 'webp')}
        width={w}
        height={h}
        alt={alt}
        loading={eager ? 'eager' : 'lazy'}
        fetchPriority={eager ? 'high' : undefined}
        decoding="async"
        className={cn('block w-full h-auto', className)}
      />
    </picture>
  );
}

/** A short silent video that plays while it is on screen. Its first picture shows until then, and stays for people who ask for less movement. */
export function Loop({ name, alt, className }) {
  const [w, h] = SIZES[name];
  const ref = useRef(null);
  const [near, setNear] = useState(false);

  useEffect(() => {
    const v = ref.current;
    if (!v || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined;
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting) {
        setNear(true);
        v.play().catch(() => {});
      } else v.pause();
    }, { threshold: 0.2 });
    io.observe(v);
    return () => io.disconnect();
  }, []);
  useEffect(() => {
    if (near) ref.current?.play().catch(() => {});
  }, [near]);

  return (
    <video
      ref={ref}
      src={near ? src(name, 'mp4') : undefined}
      poster={src(name, 'webp')}
      width={w}
      height={h}
      muted
      loop
      playsInline
      preload="none"
      role="img"
      aria-label={alt}
      className={cn('block w-full h-auto', className)}
    />
  );
}
