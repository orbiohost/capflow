'use client';

/*
 * The Advanced mode timeline, loaded only when it is first shown: it is large, and Basic mode
 * never needs it.
 */
import dynamic from 'next/dynamic';

export const CompTimeline = dynamic(() => import('./CompTimeline').then((m) => m.CompTimeline), {
  ssr: false,
  loading: () => <div className="h-full grid place-items-center text-[12px]" style={{ color: 'var(--s-faint)' }}>Loading timeline…</div>,
});
