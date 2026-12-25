'use client';

import Link from 'next/link';
import { ArrowLeft, ArrowRight, AudioLines, Clock, Download, Languages, Lightbulb, Palette, PencilLine, Receipt, Rocket } from 'lucide-react';
import { GlassSpotlight } from '@/features/account/ui';
import { BRAND } from '@/lib/theme';
import { cn } from '@/lib/cn';
import { GUIDE_CATEGORIES, GUIDES } from './guides';

const ICONS = { rocket: Rocket, audio: AudioLines, languages: Languages, edit: PencilLine, palette: Palette, download: Download, receipt: Receipt };
const TINTS = {
  'Getting started': 'bg-brand-gradient',
  Editing: 'bg-ios-purple',
  Exporting: 'bg-ios-green',
  'Account & billing': 'bg-ios-orange',
};

function GuideIcon({ guide, size = 'md' }) {
  const Icon = ICONS[guide.icon] || Rocket;
  return (
    <span
      className={cn(
        'rounded-xl flex items-center justify-center shrink-0 shadow-[inset_0_1px_0_rgba(255,255,255,0.25)]',
        TINTS[guide.category],
        size === 'lg' ? 'w-14 h-14 rounded-2xl' : 'w-10 h-10',
      )}
    >
      <Icon className={size === 'lg' ? 'w-7 h-7 text-white' : 'w-5 h-5 text-white'} strokeWidth={2.2} />
    </span>
  );
}

export function GuideList() {
  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pb-24 space-y-14">
      {GUIDE_CATEGORIES.map((category) => {
        const guides = GUIDES.filter((g) => g.category === category);
        if (!guides.length) return null;
        return (
          <section key={category}>
            <h2 className="text-[13px] font-semibold text-white/45 mb-4">{category}</h2>
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {guides.map((g) => (
                <Link key={g.slug} href={`/guides/${g.slug}`} className="group block rounded-[24px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/60">
                  <GlassSpotlight color={BRAND.coral} intensity={0.12} className="rounded-[24px] p-6 h-full flex flex-col">
                    <GuideIcon guide={g} />
                    <h3 className="mt-5 text-[17px] font-semibold tracking-[-0.015em] text-white">{g.title}</h3>
                    <p className="mt-1.5 text-[14px] leading-relaxed text-white/55 flex-1">{g.summary}</p>
                    <div className="mt-5 flex items-center justify-between text-[12.5px]">
                      <span className="flex items-center gap-1.5 text-white/40">
                        <Clock className="w-3.5 h-3.5" /> {g.minutes} min read
                      </span>
                      <span className="flex items-center gap-1 font-medium text-brand-soft">
                        Read <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
                      </span>
                    </div>
                  </GlassSpotlight>
                </Link>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}

function Block({ block }) {
  if (block.h) return <h2 className="pt-4 text-[22px] font-semibold tracking-[-0.02em] text-white">{block.h}</h2>;
  if (block.p) return <p className="text-[16px] leading-[1.75] text-white/70">{block.p}</p>;
  if (block.list) {
    return (
      <ul className="space-y-2.5">
        {block.list.map((item) => (
          <li key={item} className="flex gap-3 text-[16px] leading-[1.7] text-white/70">
            <span className="mt-[0.7em] w-1.5 h-1.5 rounded-full bg-brand shrink-0" />
            {item}
          </li>
        ))}
      </ul>
    );
  }
  if (block.steps) {
    return (
      <ol className="space-y-3">
        {block.steps.map((step, i) => (
          <li key={step} className="flex gap-4 glass-tile rounded-2xl p-4">
            <span className="w-7 h-7 rounded-full bg-brand-gradient text-white text-[13px] font-bold flex items-center justify-center shrink-0">{i + 1}</span>
            <span className="text-[15.5px] leading-relaxed text-white/80 pt-0.5">{step}</span>
          </li>
        ))}
      </ol>
    );
  }
  if (block.tip) {
    return (
      <div className="flex gap-3 rounded-2xl p-4 bg-brand-amber/[0.08] border border-brand-amber/20">
        <Lightbulb className="w-5 h-5 text-brand-amber shrink-0 mt-0.5" />
        <p className="text-[15px] leading-relaxed text-white/80">{block.tip}</p>
      </div>
    );
  }
  if (block.table) {
    return (
      <div className="glass-tile rounded-2xl overflow-x-auto">
        <table className="w-full text-[14.5px]">
          <thead>
            <tr className="border-b border-white/[0.08]">
              {block.table.head.map((h, i) => (
                <th key={i} className="text-left font-semibold text-white px-4 py-3 whitespace-nowrap">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-white/[0.06]">
            {block.table.rows.map((row) => (
              <tr key={row.join('|')}>
                {row.map((cell, i) => (
                  <td key={i} className={cn('px-4 py-3 align-top', i === 0 ? 'text-white/85 font-medium' : 'text-white/65')}>
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }
  return null;
}

export function GuideArticle({ guide }) {
  const index = GUIDES.findIndex((g) => g.slug === guide.slug);
  const next = GUIDES[index + 1];
  const related = GUIDES.filter((g) => g.category === guide.category && g.slug !== guide.slug);

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-12 pb-24 grid lg:grid-cols-[1fr_280px] gap-14">
      <article className="min-w-0 max-w-[720px]">
        <Link href="/guides" className="inline-flex items-center gap-1.5 text-[13px] font-medium text-white/50 hover:text-white transition-colors">
          <ArrowLeft className="w-4 h-4" /> All guides
        </Link>
        <div className="mt-8 flex items-center gap-4">
          <GuideIcon guide={guide} size="lg" />
          <div>
            <div className="text-[13px] font-semibold text-brand-soft">{guide.category}</div>
            <div className="text-[13px] text-white/40 flex items-center gap-1.5 mt-0.5">
              <Clock className="w-3.5 h-3.5" /> {guide.minutes} min read
            </div>
          </div>
        </div>
        <h1 className="mt-6 text-[36px] sm:text-[48px] leading-[1.05] font-bold tracking-[-0.04em] text-white">{guide.title}</h1>
        <p className="mt-4 text-[18px] leading-relaxed text-white/55">{guide.summary}</p>

        <div className="mt-10 space-y-6">
          {guide.body.map((block, i) => (
            <Block key={i} block={block} />
          ))}
        </div>

        {next && (
          <Link href={`/guides/${next.slug}`} className="group mt-14 flex items-center justify-between gap-4 glass-tile rounded-2xl p-5 hover:bg-white/[0.06] transition-colors">
            <div>
              <div className="text-[12px] text-white/40">Next guide</div>
              <div className="mt-0.5 text-[16px] font-semibold text-white">{next.title}</div>
            </div>
            <ArrowRight className="w-5 h-5 text-brand-soft transition-transform group-hover:translate-x-1" />
          </Link>
        )}
      </article>

      <aside className="hidden lg:block">
        <div className="sticky top-24 space-y-6">
          {related.length > 0 && (
            <div className="glass-tile rounded-2xl p-5">
              <div className="text-[13px] font-semibold text-white">More in {guide.category}</div>
              <ul className="mt-3 space-y-2">
                {related.map((g) => (
                  <li key={g.slug}>
                    <Link href={`/guides/${g.slug}`} className="text-[14px] text-white/55 hover:text-white transition-colors">
                      {g.title}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="rounded-2xl p-5 bg-brand-gradient">
            <div className="text-[16px] font-semibold text-white">Try it on your own video</div>
            <p className="mt-1 text-[13.5px] text-white/85">50 free credits. No credit card required.</p>
            <Link href="/register" className="mt-4 inline-flex h-9 px-4 rounded-full bg-white text-black text-[13px] font-semibold items-center hover:bg-white/90">
              Start for free
            </Link>
          </div>
        </div>
      </aside>
    </div>
  );
}
