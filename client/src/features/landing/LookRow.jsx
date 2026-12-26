'use client';

import Link from 'next/link';
import { TEMPLATES } from '@framity/shared';
import { CaptionFontFaces } from '@/features/captions/CaptionText';
import { TemplatePreview } from '@/features/captions/TemplatePreview';

// A few of each kind, chosen to look different from each other
const ROW = ['cr-mega-hook', 'design:fx-neon-tubes', 'hi-desi-tadka', 'design:fx-highlighter', 'design:fx-golden-hour', 'cr-comic-burst', 'design:fx-filmi-poster', 'design:fx-tape-bars', 'cr-gold-shimmer', 'design:fx-karaoke-duo'];
export const looks = (ids) => ids.map((id) => TEMPLATES.find((t) => t.id === id)).filter(Boolean);

/** Caption looks that move, drawn by the same code as the editor. Swipe or scroll sideways. */
export function LookRow({ ids = ROW }) {
  return (
    <>
      <CaptionFontFaces />
      <ul className="flex gap-3 sm:gap-4 overflow-x-auto snap-x snap-proximity [--side:1rem] sm:[--side:1.5rem] lg:[--side:max(2rem,calc((100vw-72rem)/2+2rem))] px-[var(--side)] scroll-px-[var(--side)] pb-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {looks(ids).map((t) => (
          <li key={t.id} className="snap-start shrink-0 w-[42vw] max-w-[190px]">
            <Link href="/templates" aria-label={`${t.name}: see all caption looks`} className="block rounded-[20px] overflow-hidden border border-white/[0.08] hover:border-white/30 transition-colors">
              <TemplatePreview template={t} play="view" aspect={3 / 4} zoom={1.7} centered fit className="w-full" />
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
