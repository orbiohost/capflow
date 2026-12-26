'use client';

// Marketing sections shared by the home page and the Pricing, FAQ, Guides and About pages
import React, { useState } from 'react';
import Link from 'next/link';
import { ArrowRight, ChevronDown } from 'lucide-react';
import { Brand } from '@/components/Brand';
import LightRays from '@/components/reactbits/LightRays';
import SoftAurora from '@/components/reactbits/SoftAurora';
import { BRAND } from '@/lib/theme';
import { cn } from '@/lib/cn';
import { useSite } from '@/lib/site';
import { FAQS } from './faqs';

export { Pricing } from './Pricing';

// Header for the inner marketing pages (Pricing, FAQ, Guides, About)
export function PageHero({ eyebrow, title, text, compact = false, children }) {
  return (
    <section className="relative -mt-16 pt-16 overflow-hidden isolate">
      <div className="absolute inset-0 -z-10 opacity-70">
        <LightRays raysOrigin="top-center" raysColor={BRAND.soft} raysSpeed={0.6} lightSpread={0.8} rayLength={1.6} intensity={0.7} followMouse={false} cursorShadow={false} clickPulse={false} />
      </div>
      <div className="absolute inset-0 -z-10 bg-[linear-gradient(rgba(255,255,255,0.035)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.035)_1px,transparent_1px)] bg-[size:56px_56px] [mask-image:radial-gradient(ellipse_60%_70%_at_50%_0%,#000_30%,transparent_75%)]" />
      <div className="absolute inset-x-0 bottom-0 h-32 -z-10 bg-gradient-to-b from-transparent to-ink" />
      <div className={cn('max-w-3xl mx-auto px-4 sm:px-6 text-center', compact ? 'pt-12 sm:pt-16 pb-8' : 'pt-20 sm:pt-28 pb-14')}>
        {eyebrow && <div className="text-[13px] font-semibold text-brand-soft">{eyebrow}</div>}
        <h1 className="mt-3 text-[40px] sm:text-[60px] leading-[1.02] font-bold tracking-[-0.045em] text-white text-balance">{title}</h1>
        {text && <p className="mt-5 text-[17px] sm:text-[19px] leading-relaxed text-white/60">{text}</p>}
        {children}
      </div>
    </section>
  );
}

export function SectionHeading({ eyebrow, title, text }) {
  return (
    <div className="text-center max-w-2xl mx-auto mb-14">
      {eyebrow && <div className="text-[13px] font-semibold text-brand-soft">{eyebrow}</div>}
      <h2 className="mt-2 text-[34px] sm:text-[48px] leading-[1.05] font-bold tracking-[-0.035em] text-white text-balance">{title}</h2>
      {text && <p className="mt-4 text-[17px] text-white/55 leading-relaxed text-balance">{text}</p>}
    </div>
  );
}

/** first: the question that is open at the start, null for none */
export function Faq({ items = FAQS, heading = true, first = 0, className }) {
  const [open, setOpen] = useState(first);
  return (
    <section id="faq" className={cn('max-w-3xl mx-auto px-4 sm:px-6 scroll-mt-20', heading ? 'py-24' : 'pb-16', className)}>
      {heading && <SectionHeading eyebrow="FAQ" title="Questions, answered" />}
      <div className="glass-tile rounded-[24px] divide-y divide-white/[0.06] overflow-hidden">
        {items.map((faq, idx) => {
          const isOpen = open === idx;
          return (
            <div key={faq.q}>
              <button
                onClick={() => setOpen(isOpen ? null : idx)}
                aria-expanded={isOpen}
                className="w-full px-6 py-5 text-left flex items-center justify-between gap-4 text-[16px] font-medium text-white hover:bg-white/[0.03] transition-colors"
              >
                {faq.q}
                <ChevronDown className={cn('w-4 h-4 shrink-0 text-white/40 transition-transform duration-300 ease-apple', isOpen && 'rotate-180 text-brand-soft')} />
              </button>
              {/* grid-rows trick: animates to the content's natural height */}
              <div className={cn('grid transition-all duration-300 ease-apple', isOpen ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0')}>
                <div className="overflow-hidden">
                  <p className="px-6 pb-5 text-[14.5px] leading-relaxed text-white/60">{faq.a}</p>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

/** short: on the home page, which has said the rest already */
export function FinalCta({ short = false }) {
  return (
    <section className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pb-24 w-full">
      <div className={cn('relative overflow-hidden isolate rounded-[32px] border border-white/[0.08] px-6 text-center', short ? 'py-12 sm:py-16' : 'py-20 sm:py-24')}>
        <div className="absolute inset-0 -z-10 opacity-80">
          <SoftAurora color1={BRAND.coral} color2={BRAND.pink} speed={0.4} brightness={0.85} scale={1.3} mouseInfluence={0.15} clickPulse={false} />
        </div>
        <div className="absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_center,rgba(11,9,8,0.35),rgba(11,9,8,0.85)_75%)]" />
        <h2 className="text-[36px] sm:text-[56px] leading-[1.02] font-bold tracking-[-0.04em] text-white max-w-3xl mx-auto">
          Make your next <span className="text-brand-gradient">video here.</span>
        </h2>
        {!short && (
          <p className="mt-5 text-[17px] text-white/65 max-w-xl mx-auto">
            Start free with 50 credits for captions, voices and AI editing. No credit card required.
          </p>
        )}
        <Link
          href="/register"
          className="group mt-8 inline-flex h-12 px-8 rounded-full bg-white text-black font-semibold text-[15px] items-center gap-2 hover:bg-white/90 active:scale-[0.98] transition-all"
        >
          Start for free
          <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
        </Link>
      </div>
    </section>
  );
}

export function Footer() {
  const site = useSite();
  const cols = [
    {
      title: 'Product',
      links: [
        ...(site?.aiEditor ? [['AI Editor', '/features/ai-editor']] : []),
        ['Video editor', '/features/video-editor'],
        ['AI voice and sound', '/features/ai-voice'],
        ['Motion graphics', '/features/motion-graphics'],
        ['Transitions and effects', '/features/transitions-effects'],
        ['AI assistants', '/features/ai-assistants'],
        ['Media converter', '/features/media-converter'],
        ['All features', '/features'],
        ['Caption templates', '/templates'],
        ['Pricing', '/pricing'],
      ],
    },
    {
      title: 'Caption generator',
      links: [
        ['AI caption generator', '/caption-generator'],
        ['Hindi captions', '/caption-generator/hindi'],
        ['Hinglish captions', '/caption-generator/hinglish'],
        ['Instagram Reels', '/caption-generator/instagram-reels'],
        ['YouTube Shorts', '/caption-generator/youtube-shorts'],
        ['TikTok', '/caption-generator/tiktok'],
        ['Auto subtitles (SRT)', '/caption-generator/auto-subtitles'],
      ],
    },
    { title: 'Company', links: [['About Framity', '/about'], ['Guides', '/guides'], ['FAQ', '/faq'], ['Orbio', '/about#orbio']] },
    { title: 'Account', links: [['Log in', '/login'], ['Start for free', '/register'], ['Dashboard', '/dashboard'], ['Billing', '/billing']] },
  ];
  return (
    <footer className="border-t border-white/[0.06] font-apple">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 grid gap-x-6 gap-y-10 grid-cols-2 md:grid-cols-3 lg:grid-cols-[1.6fr_1fr_1fr_1fr_1fr]">
        <div className="col-span-2 md:col-span-1">
          <Brand />
          <p className="mt-4 text-[14px] text-white/45 max-w-xs leading-relaxed">
            The AI video editor for Reels, Shorts and more, with captions in Hindi, Hinglish and English.
          </p>
          <Link
            href="/about#orbio"
            className="mt-5 inline-flex items-center gap-2 h-8 px-3 rounded-full bg-white/[0.05] border border-white/[0.08] text-[12.5px] text-white/60 hover:text-white transition-colors"
          >
            A product of <span className="font-semibold text-white">Orbio</span>
          </Link>
        </div>
        {cols.map((col) => (
          <div key={col.title}>
            <div className="text-[13px] font-semibold text-white">{col.title}</div>
            <ul className="mt-4 space-y-2.5">
              {col.links.map(([label, href]) => (
                <li key={label}>
                  <Link href={href} className="text-[14px] text-white/50 hover:text-white transition-colors">
                    {label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 border-t border-white/[0.06] flex flex-col sm:flex-row gap-2 justify-between text-[12.5px] text-white/35">
        <span>© {new Date().getFullYear()} Orbio. Framity is a product of Orbio.</span>
        <span>Prices in INR, exclusive of GST.</span>
      </div>
    </footer>
  );
}
