// Built-in vector avatars. Stored on the user as "shape:<id>"; drawn here, so they stay sharp at any size.
import { useId } from 'react';

// each one: two background colours (top-left -> bottom-right) and a motif drawn on a 64x64 grid
export const AVATAR_SHAPES = [
  {
    id: 'orbit',
    from: '#ff7a45',
    to: '#d9365e',
    draw: () => (
      <>
        <circle cx="32" cy="32" r="13" fill="#fff" fillOpacity="0.92" />
        <ellipse cx="32" cy="32" rx="25" ry="9" fill="none" stroke="#fff" strokeOpacity="0.55" strokeWidth="2.5" transform="rotate(-24 32 32)" />
      </>
    ),
  },
  {
    id: 'dune',
    from: '#f6c35b',
    to: '#e0702c',
    draw: () => (
      <>
        <circle cx="40" cy="22" r="8" fill="#fff" fillOpacity="0.85" />
        <path d="M0 44 C14 34 26 34 40 42 S58 48 64 44 V64 H0Z" fill="#7a2a12" fillOpacity="0.45" />
        <path d="M0 52 C16 44 30 46 44 52 S60 56 64 54 V64 H0Z" fill="#7a2a12" fillOpacity="0.55" />
      </>
    ),
  },
  {
    id: 'bloom',
    from: '#f472b6',
    to: '#8b5cf6',
    draw: () => (
      <g fill="#fff" fillOpacity="0.8">
        {[0, 60, 120].map((a) => (
          <ellipse key={a} cx="32" cy="32" rx="7" ry="19" transform={`rotate(${a} 32 32)`} />
        ))}
        <circle cx="32" cy="32" r="5" fill="#8b5cf6" fillOpacity="1" />
      </g>
    ),
  },
  {
    id: 'stack',
    from: '#38bdf8',
    to: '#2563eb',
    draw: () => (
      <g fill="#fff">
        <rect x="16" y="14" width="32" height="10" rx="5" fillOpacity="0.45" />
        <rect x="16" y="27" width="32" height="10" rx="5" fillOpacity="0.7" />
        <rect x="16" y="40" width="32" height="10" rx="5" fillOpacity="0.95" />
      </g>
    ),
  },
  {
    id: 'prism',
    from: '#34d399',
    to: '#0f766e',
    draw: () => (
      <>
        <path d="M32 12 L52 48 H12Z" fill="#fff" fillOpacity="0.9" />
        <path d="M32 12 L52 48 H32Z" fill="#0f766e" fillOpacity="0.35" />
      </>
    ),
  },
  {
    id: 'ripple',
    from: '#22d3ee',
    to: '#6366f1',
    draw: () => (
      <g fill="none" stroke="#fff" strokeWidth="3">
        <circle cx="32" cy="32" r="6" strokeOpacity="1" fill="#fff" />
        <circle cx="32" cy="32" r="14" strokeOpacity="0.7" />
        <circle cx="32" cy="32" r="22" strokeOpacity="0.4" />
      </g>
    ),
  },
  {
    id: 'eclipse',
    from: '#1e1b4b',
    to: '#7c3aed',
    draw: () => (
      <>
        <circle cx="32" cy="32" r="16" fill="#fde68a" />
        <circle cx="39" cy="27" r="14" fill="#3b2a8a" />
        <circle cx="16" cy="16" r="1.5" fill="#fff" />
        <circle cx="50" cy="48" r="1.2" fill="#fff" fillOpacity="0.7" />
        <circle cx="48" cy="14" r="1" fill="#fff" fillOpacity="0.8" />
      </>
    ),
  },
  {
    id: 'grid',
    from: '#fb7185',
    to: '#f97316',
    draw: () => (
      <g fill="#fff">
        {[18, 32, 46].flatMap((y, r) =>
          [18, 32, 46].map((x, c) => <circle key={`${x}-${y}`} cx={x} cy={y} r={(r + c) % 2 ? 3.5 : 5.5} fillOpacity={(r + c) % 2 ? 0.55 : 0.95} />),
        )}
      </g>
    ),
  },
  {
    id: 'wave',
    from: '#a3e635',
    to: '#16a34a',
    draw: () => (
      <g fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round">
        <path d="M10 24 q5.5 -7 11 0 t11 0 t11 0 t11 0" strokeOpacity="0.95" />
        <path d="M10 34 q5.5 -7 11 0 t11 0 t11 0 t11 0" strokeOpacity="0.7" />
        <path d="M10 44 q5.5 -7 11 0 t11 0 t11 0 t11 0" strokeOpacity="0.45" />
      </g>
    ),
  },
  {
    id: 'spark',
    from: '#fbbf24',
    to: '#ec4899',
    draw: () => (
      <>
        <path d="M32 10 C34 26 38 30 54 32 C38 34 34 38 32 54 C30 38 26 34 10 32 C26 30 30 26 32 10Z" fill="#fff" fillOpacity="0.95" />
        <path d="M48 12 C48.6 16 50 17.4 54 18 C50 18.6 48.6 20 48 24 C47.4 20 46 18.6 42 18 C46 17.4 47.4 16 48 12Z" fill="#fff" fillOpacity="0.6" />
      </>
    ),
  },
  {
    id: 'blob',
    from: '#c084fc',
    to: '#db2777',
    draw: () => (
      <path
        d="M40.5 14.5c6.6 3.6 10.9 11.4 10.4 18.8-.5 7.5-5.8 14.6-13 17.3-7.2 2.8-16.3 1.2-21.4-4.3-5.1-5.4-6.2-14.7-3-21.7 3.2-7 10.6-11.7 17.5-12.3 3.3-.3 6.5.5 9.5 2.2z"
        fill="#fff"
        fillOpacity="0.88"
      />
    ),
  },
  {
    id: 'split',
    from: '#94a3b8',
    to: '#334155',
    draw: () => (
      <>
        <circle cx="32" cy="32" r="18" fill="#fff" fillOpacity="0.9" />
        <path d="M32 14 A18 18 0 0 1 32 50Z" fill="#ff7a45" />
      </>
    ),
  },
];

const BY_ID = Object.fromEntries(AVATAR_SHAPES.map((s) => [s.id, s]));

export const shapeOf = (avatar) => (avatar?.startsWith('shape:') ? BY_ID[avatar.slice(6)] || null : null);

// the uploaded photo, versioned by its upload time so a new one is never served from cache
export const photoUrl = (avatar) => (avatar?.startsWith('photo:') ? `/api/account/avatar?v=${avatar.slice(6)}` : null);

export function ShapeAvatar({ shape, className }) {
  const gid = useId();
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={gid} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={shape.from} />
          <stop offset="1" stopColor={shape.to} />
        </linearGradient>
      </defs>
      <rect width="64" height="64" fill={`url(#${gid})`} />
      {shape.draw()}
    </svg>
  );
}
