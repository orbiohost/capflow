'use client';

import { useLayoutEffect, useRef, useState } from 'react';

// Each half of the icon shows how that side of the keyframe moves, as in After Effects / Premiere:
//   pointed = linear (constant speed)   rounded = eased (slows to a stop)   square = hold (jumps)
//   small round = smooth or a custom curve (keeps moving through the keyframe)
const HALF = {
  linear: 'M6 0.5 L0.5 6 L6 11.5 Z',
  ease: 'M6 0.5 A5.5 5.5 0 0 0 6 11.5 Z',
  curve: 'M6 2 A4 4 0 0 0 6 10 Z', // smooth / custom bezier: a round dot, like After Effects' auto-bezier
  hold: 'M6 1 L1 1 L1 11 L6 11 Z',
};

/**
 * `inKind` / `outKind`: 'linear' | 'ease' | 'curve' | 'hold' | null. A side with no segment
 * (the first keyframe's left, the last one's right) mirrors the other side.
 */
export function KeyframeIcon({ inKind, outKind, selected, size = 12, className = '', style }) {
  const left = HALF[inKind || outKind || 'linear'];
  const right = HALF[outKind || inKind || 'linear'];
  const fill = selected ? 'var(--s-accent)' : '#ffd60a';
  return (
    <svg viewBox="0 0 12 12" width={size} height={size} className={className} style={{ overflow: 'visible', ...style }} aria-hidden="true">
      <path d={left} fill={fill} stroke="#000" strokeWidth="0.9" strokeLinejoin="round" />
      <path d={right} transform="matrix(-1 0 0 1 12 0)" fill={fill} stroke="#000" strokeWidth="0.9" strokeLinejoin="round" />
      {selected && <circle cx="6" cy="6" r="1.3" fill="#fff" />}
    </svg>
  );
}

/** Width of an element, kept up to date (the inspector can be resized). */
export function useWidth(fallback = 280) {
  const ref = useRef(null);
  const [w, setW] = useState(fallback);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(([e]) => setW(Math.max(160, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}
