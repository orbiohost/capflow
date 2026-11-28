import { useId } from 'react';
import Link from 'next/link';

// The CapFlow mark: two caption lines on an ember tile, with one word "popped" in
// caption-yellow, the word-by-word highlight the product is about.
export function BrandMark({ className = 'w-8 h-8' }) {
  const id = useId().replace(/:/g, '');
  return (
    <svg viewBox="0 0 32 32" className={`${className} shrink-0`} role="img" aria-label="CapFlow">
      <defs>
        <linearGradient id={`${id}-bg`} x1="0" y1="0" x2="32" y2="32" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#FF8A3D" />
          <stop offset="0.55" stopColor="#FF5A4E" />
          <stop offset="1" stopColor="#FF2F7A" />
        </linearGradient>
        <linearGradient id={`${id}-shine`} x1="16" y1="0" x2="16" y2="16" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#fff" stopOpacity="0.35" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="9" fill={`url(#${id}-bg)`} />
      <rect x="0.5" y="0.5" width="31" height="31" rx="8.5" fill="none" stroke={`url(#${id}-shine)`} />
      {/* line 1: a word, then the highlighted word (slightly larger, tilted: it "pops") */}
      <rect x="6.5" y="11" width="6.5" height="4" rx="2" fill="#fff" fillOpacity="0.92" />
      <rect x="14.6" y="9.6" width="11" height="6.8" rx="2.4" fill="#FFD148" transform="rotate(-4 20.1 13)" />
      {/* line 2 */}
      <rect x="6.5" y="19" width="19" height="4" rx="2" fill="#fff" fillOpacity="0.7" />
    </svg>
  );
}

export function Brand({ href = '/', compact = false }) {
  return (
    <Link href={href} className="flex items-center gap-2.5 shrink-0 group">
      <BrandMark className="w-8 h-8 drop-shadow-[0_4px_12px_rgba(255,51,119,0.45)] transition-transform duration-300 ease-apple group-hover:-rotate-6 group-hover:scale-105" />
      {!compact && (
        <span className="font-bold text-[18px] tracking-[-0.03em] text-white">
          Cap<span className="text-brand-gradient">Flow</span>
        </span>
      )}
    </Link>
  );
}
