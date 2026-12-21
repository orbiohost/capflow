import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { JsonLd } from '@/components/JsonLd';
import { USE_CASES } from '@/features/seo/useCases';
import { FinalCta, Footer, PageHero } from '@/features/landing/sections';
import { breadcrumbLd, pageMeta, SEO_YEAR } from '@/lib/seo';

export const metadata = pageMeta({
  title: `AI Caption Generator for Reels, Shorts & TikTok (${SEO_YEAR}) | Framity`,
  description:
    'Free AI caption generator for every kind of video: Hindi and Hinglish captions, Instagram Reels, YouTube Shorts, TikTok, podcasts, lyric videos and automatic SRT subtitles.',
  path: '/caption-generator',
});

export default function CaptionGeneratorIndex() {
  return (
    <div className="font-apple">
      <JsonLd data={breadcrumbLd([['Caption generator', '/caption-generator']])} />
      <PageHero
        eyebrow="AI caption generator"
        title="Captions for every video you make"
        text="One tool for Reels, Shorts, TikTok, podcasts and lyric videos, in Hindi, Hinglish, English and more."
      />
      <section className="max-w-5xl mx-auto px-4 sm:px-6 pb-20 grid sm:grid-cols-2 gap-5">
        {USE_CASES.map((u) => (
          <Link key={u.slug} href={`/caption-generator/${u.slug}`} className="group glass-tile rounded-[24px] p-7 hover:bg-white/[0.06] transition-colors">
            <h2 className="text-[19px] font-semibold tracking-[-0.02em] text-white">{u.h1}</h2>
            <p className="mt-2 text-[14.5px] leading-relaxed text-white/55">{u.description}</p>
            <span className="mt-4 inline-flex items-center gap-1.5 text-[13.5px] font-medium text-brand-soft">
              {u.nav}
              <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
            </span>
          </Link>
        ))}
      </section>
      <FinalCta />
      <Footer />
    </div>
  );
}
