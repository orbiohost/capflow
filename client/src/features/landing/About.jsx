'use client';

import Link from 'next/link';
import { ArrowRight, Eye, IndianRupee, Languages, ShieldCheck } from 'lucide-react';
import { TEMPLATES } from '@framity/shared';
import { BrandMark } from '@/components/Brand';
import { GlassSpotlight } from '@/features/account/ui';
import { BRAND } from '@/lib/theme';

const PRINCIPLES = [
  {
    icon: Languages,
    tint: 'bg-brand-gradient',
    title: 'Fluent in how India speaks',
    text: 'Hindi in Devanagari, Hinglish in Roman letters, English, and a dozen more languages. Not an afterthought bolted onto an English tool.',
  },
  {
    icon: IndianRupee,
    tint: 'bg-ios-green',
    title: 'Honest, rupee pricing',
    text: 'Plans in INR, paid by UPI or card, with a proper GST invoice every time. Your Usage page shows exactly where every credit went.',
  },
  {
    icon: Eye,
    tint: 'bg-ios-purple',
    title: 'What you see is what you post',
    text: 'The editor preview is drawn with the same fonts and effects as the final render. No surprises after export.',
  },
  {
    icon: ShieldCheck,
    tint: 'bg-ios-teal',
    title: 'Your videos stay yours',
    text: 'Uploaded source videos are deleted automatically after a short retention window. Your captions and exports stay until you remove them.',
  },
];

const FACTS = [
  [String(TEMPLATES.length), 'caption templates'],
  ['2', 'speech engines'],
  ['12+', 'export formats'],
  ['₹', 'INR pricing with GST invoices'],
];

export function About() {
  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pb-24 space-y-24">
      {/* story */}
      <section className="grid lg:grid-cols-[0.9fr_1.1fr] gap-10 lg:gap-16 items-start">
        <h2 className="text-[32px] sm:text-[42px] leading-[1.05] font-bold tracking-[-0.035em] text-white">
          Short videos are watched on mute. <span className="text-brand-gradient">Captions decide</span> if people stay.
        </h2>
        <div className="space-y-5 text-[16.5px] leading-[1.75] text-white/65">
          <p>
            Most people scroll Reels and Shorts with the sound off, so the words on screen do the work. Good captions, timed to every
            word and styled to match the creator, are often the difference between a skip and a watch.
          </p>
          <p>
            Making them by hand is slow, and most tools are built English-first, priced in dollars and blind to Hindi and Hinglish.
            Framity was built to fix that: upload a video, get word-perfect animated captions in the language your audience reads, and
            post it in minutes.
          </p>
        </div>
      </section>

      {/* facts */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-px rounded-[28px] overflow-hidden bg-white/[0.06] border border-white/[0.06]">
        {FACTS.map(([value, label]) => (
          <div key={label} className="bg-ink/90 px-6 py-8 text-center">
            <div className="text-[40px] leading-none font-bold tracking-[-0.04em] text-white">{value}</div>
            <div className="mt-2 text-[13px] text-white/50">{label}</div>
          </div>
        ))}
      </section>

      {/* principles */}
      <section>
        <div className="text-center max-w-2xl mx-auto mb-12">
          <div className="text-[13px] font-semibold text-brand-soft">What we care about</div>
          <h2 className="mt-2 text-[34px] sm:text-[44px] leading-[1.05] font-bold tracking-[-0.035em] text-white">Built on a few simple ideas</h2>
        </div>
        <div className="grid sm:grid-cols-2 gap-5">
          {PRINCIPLES.map(({ icon: Icon, tint, title, text }) => (
            <GlassSpotlight key={title} intensity={0.08} className="rounded-[24px] p-7">
              <span className={`w-10 h-10 rounded-xl flex items-center justify-center shadow-[inset_0_1px_0_rgba(255,255,255,0.25)] ${tint}`}>
                <Icon className="w-5 h-5 text-white" strokeWidth={2.2} />
              </span>
              <h3 className="mt-6 text-[19px] font-semibold tracking-[-0.02em] text-white">{title}</h3>
              <p className="mt-2 text-[14.5px] leading-relaxed text-white/55">{text}</p>
            </GlassSpotlight>
          ))}
        </div>
      </section>

      {/* Orbio */}
      <section id="orbio" className="scroll-mt-24">
        <div className="rounded-[26px] p-px bg-gradient-to-br from-brand via-brand-pink/50 to-white/10">
          <GlassSpotlight color={BRAND.coral} intensity={0.16} className="rounded-[25px] p-8 sm:p-12 bg-ink/85">
            <div className="grid md:grid-cols-[auto_1fr] gap-8 items-center">
              <BrandMark className="w-28 h-auto" />
              <div>
                <div className="text-[13px] font-semibold text-brand-soft">The company behind Framity</div>
                <h2 className="mt-2 text-[30px] sm:text-[38px] leading-[1.08] font-bold tracking-[-0.035em] text-white">
                  Framity is a product of Orbio.
                </h2>
                <p className="mt-4 text-[16px] leading-relaxed text-white/65 max-w-2xl">
                  Framity is designed, built and run by Orbio, with one goal: great captions, fast, in the languages people
                  actually speak.
                </p>
              </div>
            </div>
          </GlassSpotlight>
        </div>
      </section>

      {/* CTA */}
      <section className="text-center">
        <h2 className="text-[32px] sm:text-[44px] leading-[1.05] font-bold tracking-[-0.035em] text-white">See it on your own video</h2>
        <p className="mt-4 text-[17px] text-white/55">50 free credits, no credit card required.</p>
        <div className="mt-8 flex flex-col sm:flex-row items-center justify-center gap-3">
          <Link
            href="/register"
            className="group h-12 px-7 rounded-full bg-brand-gradient shadow-brand text-white font-semibold text-[15px] inline-flex items-center gap-2 hover:brightness-110 transition-all"
          >
            Start for free <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
          </Link>
          <Link href="/guides" className="h-12 px-6 rounded-full glass text-white font-medium text-[15px] inline-flex items-center hover:bg-white/[0.1] transition-colors">
            Read the guides
          </Link>
        </div>
      </section>
    </div>
  );
}
