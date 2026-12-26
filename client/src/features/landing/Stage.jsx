'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { cn } from '@/lib/cn';

/**
 * One place that shows the features one at a time. tabs: [{ id, label, icon, title, text, link: [href, label], media }],
 * drawn on the server: every tab's words are in the page from the start, and its pictures load when it is opened.
 */
export function Stage({ tabs }) {
  const [at, setAt] = useState(0);
  const bar = useRef(null);
  const from = useRef(null);

  const go = (i, focus) => {
    const n = (i + tabs.length) % tabs.length;
    setAt(n);
    const b = bar.current?.children[n];
    if (b) bar.current.scrollTo({ left: b.offsetLeft - (bar.current.clientWidth - b.offsetWidth) / 2, behavior: 'smooth' });
    if (focus) b?.focus({ preventScroll: true });
  };
  const keys = (e) => {
    const to = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: tabs.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    go(to, true);
  };
  const swiped = (e) => {
    const start = from.current, end = e.changedTouches[0];
    from.current = null;
    if (!start) return;
    const x = end.clientX - start[0], y = end.clientY - start[1];
    if (Math.abs(x) > 50 && Math.abs(x) > Math.abs(y) * 1.5) go(at + (x < 0 ? 1 : -1));
  };

  return (
    <div>
      <div ref={bar} role="tablist" aria-label="Features" onKeyDown={keys} className="relative mx-auto flex w-fit max-w-full gap-1 overflow-x-auto rounded-full p-1.5 glass [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {tabs.map((t, i) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            id={`tab-${t.id}`}
            aria-controls={`show-${t.id}`}
            aria-selected={i === at}
            tabIndex={i === at ? 0 : -1}
            onClick={() => go(i)}
            className={cn('h-11 shrink-0 rounded-full px-4 sm:px-5 flex items-center gap-2 text-[14.5px] font-medium transition-colors', i === at ? 'bg-white text-black' : 'text-white/70 hover:text-white')}
          >
            {t.icon}
            {t.label}
          </button>
        ))}
      </div>
      <div className="mt-5 sm:mt-6" onTouchStart={(e) => { from.current = [e.touches[0].clientX, e.touches[0].clientY]; }} onTouchEnd={swiped}>
        {tabs.map((t, i) => (
          <div key={t.id} role="tabpanel" id={`show-${t.id}`} aria-labelledby={`tab-${t.id}`} hidden={i !== at} className="motion-safe:animate-in motion-safe:fade-in motion-safe:duration-300">
            {t.media}
            <div className="mt-5 sm:mt-6 flex flex-col sm:flex-row sm:items-center justify-between gap-x-8 gap-y-3">
              <div>
                <h3 className="text-[19px] sm:text-[22px] font-semibold tracking-[-0.02em] text-white">{t.title}</h3>
                <p className="mt-1 text-[15.5px] text-white/60">{t.text}</p>
              </div>
              <Link href={t.link[0]} className="group shrink-0 min-h-11 inline-flex items-center gap-1.5 text-[15px] font-semibold text-brand-soft hover:text-white transition-colors">
                {t.link[1]}
                <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
              </Link>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
