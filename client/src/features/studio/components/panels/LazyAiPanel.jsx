'use client';

/* The AI tools panel, loaded the first time it opens. */
import dynamic from 'next/dynamic';

export const AiPanel = dynamic(() => import('./AiPanel').then((m) => m.AiPanel), {
  ssr: false,
  loading: () => <div className="p-4 text-[12px]" style={{ color: 'var(--s-faint)' }}>Loading AI tools…</div>,
});
