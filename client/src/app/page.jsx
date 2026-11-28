'use client';

import React from 'react';
import {
  AudioLines,
  Download,
  Languages,
  Layers,
  MousePointerClick,
  Palette,
  Type,
  Upload,
  Wand2,
} from 'lucide-react';
import { TEMPLATES } from '@capflow/shared';
import Counter from '@/components/reactbits/Counter';
import { GlassSpotlight } from '@/features/account/ui';
import { Hero } from '@/features/landing/Hero';
import { Faq, FinalCta, Footer, Pricing, SectionHeading } from '@/features/landing/sections';
import { TemplateShowcase } from '@/features/landing/TemplateShowcase';
import { BRAND } from '@/lib/theme';
import { cn } from '@/lib/cn';

const MADE_FOR = ['Instagram Reels', 'YouTube Shorts', 'Podcasts', 'Lyric videos', 'Hindi creators', 'Agencies', 'Talking heads', 'Course clips'];

const STATS = [
  { value: TEMPLATES.length, label: 'caption templates' },
  { value: 2, label: 'speech engines' },
  { value: 3, label: 'languages: Hindi, Hinglish, English' },
  { value: 12, suffix: '+', label: 'export formats' },
];

const STEPS = [
  { icon: Upload, title: 'Upload your video', text: 'Drop in a Reel, Short or long clip. 9:16, 1:1 and 16:9 all work.' },
  { icon: AudioLines, title: 'AI writes the captions', text: 'Every word is transcribed and timed, in Hindi, Hinglish or English.' },
  { icon: Wand2, title: 'Style it and export', text: 'Pick a template, tweak fonts and animation, then export in one click.' },
];

const FEATURES = [
  {
    icon: Palette,
    tint: 'bg-brand-gradient',
    title: 'Templates that actually move',
    text: `${TEMPLATES.length} animated looks for creators, lyric videos and Hindi content: pops, sweeps, bounces and highlights, word by word.`,
    span: 'lg:col-span-2',
  },
  {
    icon: Languages,
    tint: 'bg-ios-purple',
    title: 'Hindi & Hinglish, natively',
    text: 'Devanagari script or Roman Hinglish, and one-click translation between Hindi, English and Hinglish with the timing kept.',
  },
  {
    icon: MousePointerClick,
    tint: 'bg-ios-teal',
    title: 'Edit word by word',
    text: 'Click a word to jump the video there. Fix spelling, split, merge or delete words, with undo and keyboard shortcuts.',
  },
  {
    icon: Layers,
    tint: 'bg-ios-green',
    title: 'Transparent & green-screen export',
    text: 'Get captions as a transparent WebM or a green-screen MP4 to drop into Premiere Pro, Final Cut, DaVinci Resolve or CapCut.',
    span: 'lg:col-span-2',
  },
  {
    icon: Download,
    tint: 'bg-ios-orange',
    title: 'Every format you need',
    text: 'Burned-in MP4, transparent WebM, green screen, SRT, WebVTT, styled ASS, LRC for lyrics, YouTube SBV, TTML, TXT, CSV and word-timed JSON.',
  },
  {
    icon: Type,
    tint: 'bg-[#8E8E93]',
    title: 'Real fonts, real render',
    text: 'The preview is drawn with the same fonts and effects as your final export, so what you see is what you post.',
  },
];

function MadeFor() {
  const row = [...MADE_FOR, ...MADE_FOR];
  return (
    <section className="py-10 border-y border-white/[0.06]">
      <div className="text-center text-[12px] font-medium text-white/40 mb-5">Made for</div>
      <div className="relative overflow-hidden [mask-image:linear-gradient(90deg,transparent,#000_12%,#000_88%,transparent)]">
        <div className="flex w-max animate-marquee gap-12 pr-12 motion-reduce:animate-none">
          {row.map((item, i) => (
            <span key={i} className="text-[22px] font-semibold tracking-[-0.02em] text-white/35 whitespace-nowrap">
              {item}
            </span>
          ))}
        </div>
      </div>
    </section>
  );
}

function Stats() {
  return (
    <section className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-20">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-px rounded-[28px] overflow-hidden bg-white/[0.06] border border-white/[0.06]">
        {STATS.map((s) => (
          <div key={s.label} className="bg-ink/90 px-6 py-8 text-center">
            <div className="text-[44px] leading-none font-bold tracking-[-0.04em] text-white">
              <Counter value={s.value} suffix={s.suffix} fontSize="inherit" fontWeight="inherit" />
            </div>
            <div className="mt-2 text-[13px] text-white/50">{s.label}</div>
          </div>
        ))}
      </div>
    </section>
  );
}

function HowItWorks() {
  return (
    <section className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pb-24">
      <SectionHeading eyebrow="How it works" title="From raw clip to captioned in three steps" />
      <div className="grid md:grid-cols-3 gap-5 relative">
        {STEPS.map(({ icon: Icon, title, text }, i) => (
          <GlassSpotlight key={title} color={BRAND.coral} intensity={0.14} className="rounded-[24px] p-7">
            <div className="flex items-center justify-between">
              <span className="w-11 h-11 rounded-2xl bg-white/[0.07] border border-white/[0.08] flex items-center justify-center">
                <Icon className="w-5 h-5 text-brand-soft" />
              </span>
              <span className="text-[48px] leading-none font-bold tracking-[-0.05em] text-white/[0.07]">0{i + 1}</span>
            </div>
            <h3 className="mt-6 text-[19px] font-semibold tracking-[-0.02em] text-white">{title}</h3>
            <p className="mt-2 text-[14.5px] leading-relaxed text-white/55">{text}</p>
          </GlassSpotlight>
        ))}
      </div>
    </section>
  );
}

function Features() {
  return (
    <section id="features" className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-24 scroll-mt-20">
      <SectionHeading
        eyebrow="Features"
        title="Everything a caption should do"
        text="Built for creators and editors who post every day and need captions that look good without the busywork."
      />
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
        {FEATURES.map(({ icon: Icon, tint, title, text, span }) => (
          <GlassSpotlight key={title} intensity={0.08} className={cn('rounded-[24px] p-7 min-h-[220px] flex flex-col', span)}>
            <span className={cn('w-10 h-10 rounded-xl flex items-center justify-center shadow-[inset_0_1px_0_rgba(255,255,255,0.25)]', tint)}>
              <Icon className="w-5 h-5 text-white" strokeWidth={2.2} />
            </span>
            <h3 className="mt-auto pt-8 text-[19px] font-semibold tracking-[-0.02em] text-white">{title}</h3>
            <p className="mt-2 text-[14.5px] leading-relaxed text-white/55 max-w-md">{text}</p>
          </GlassSpotlight>
        ))}
      </div>
    </section>
  );
}

export default function LandingPage() {
  return (
    <div className="flex flex-col w-full overflow-x-clip font-apple">
      <Hero />
      <MadeFor />
      <Stats />
      <HowItWorks />
      <TemplateShowcase />
      <Features />
      <Pricing />
      <Faq />
      <FinalCta />
      <Footer />
    </div>
  );
}
