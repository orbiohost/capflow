import { useId } from 'react';
import Link from 'next/link';

// The Framity mark, with no tile behind it: an "F" drawn as a camera viewfinder's corner bracket,
// its middle bar the caption-yellow "pop", and the frame's opposite corner in the brand gradient.
// The F is white: the app's surfaces are dark.
export function BrandMark({ className = 'w-8 h-8' }) {
  const id = useId().replace(/:/g, '');
  return (
    <svg viewBox="7.5 7 18 18" className={`${className} shrink-0`} role="img" aria-label="Framity">
      <defs>
        <linearGradient id={`${id}-bg`} x1="8" y1="8" x2="25" y2="25" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#FF8A3D" />
          <stop offset="0.55" stopColor="#FF5A4E" />
          <stop offset="1" stopColor="#FF2F7A" />
        </linearGradient>
      </defs>
      {/* the F: viewfinder corner (stem + top bar) */}
      <path d="M10.5 23.5V9.5H22" fill="none" stroke="#fff" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" />
      {/* its middle bar, the highlighted "pop" */}
      <rect x="13" y="14.6" width="8.2" height="3.8" rx="1.9" fill="#FFD148" transform="rotate(-6 17.1 16.5)" />
      {/* the opposite corner of the frame */}
      <path d="M23.5 19.5V23.5H19.5" fill="none" stroke={`url(#${id}-bg)`} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function Brand({ href = '/', compact = false }) {
  return (
    <Link href={href} className="flex items-center gap-2.5 shrink-0 group">
      <BrandMark className="w-7 h-7 transition-transform duration-300 ease-apple group-hover:-rotate-6 group-hover:scale-105" />
      {!compact && (
        <span className="font-bold text-[18px] tracking-[-0.03em] text-white">
          Fram<span className="text-brand-gradient">ity</span>
        </span>
      )}
    </Link>
  );
}
