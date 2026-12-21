import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowRight, Check } from 'lucide-react';
import { JsonLd } from '@/components/JsonLd';
import { findUseCase, USE_CASES } from '@/features/seo/useCases';
import { Faq, FinalCta, Footer, PageHero } from '@/features/landing/sections';
import { breadcrumbLd, faqLd, pageMeta } from '@/lib/seo';

export const dynamicParams = false;

export function generateStaticParams() {
  return USE_CASES.map((u) => ({ slug: u.slug }));
}

export async function generateMetadata({ params }) {
  const uc = findUseCase((await params).slug);
  if (!uc) return {};
  return pageMeta({ title: `${uc.title} | Framity`, description: uc.description, keywords: uc.keywords, path: `/caption-generator/${uc.slug}` });
}

export default async function UseCasePage({ params }) {
  const uc = findUseCase((await params).slug);
  if (!uc) notFound();
  const path = `/caption-generator/${uc.slug}`;
  const others = USE_CASES.filter((u) => u.slug !== uc.slug);

  return (
    <div className="font-apple">
      <JsonLd data={[faqLd(uc.faqs), breadcrumbLd([['Caption generator', '/caption-generator'], [uc.nav, path]])]} />
      <PageHero eyebrow="AI caption generator" title={uc.h1} text={uc.intro}>
        <Link
          href="/register"
          className="group mt-9 inline-flex h-12 px-7 rounded-full bg-brand-gradient shadow-brand text-white font-semibold text-[15px] items-center gap-2 hover:brightness-110 transition-all"
        >
          Start for free
          <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
        </Link>
        <p className="mt-4 text-[13px] text-white/45">No credit card required</p>
      </PageHero>

      <section className="max-w-5xl mx-auto px-4 sm:px-6 pb-20">
        <div className="grid sm:grid-cols-2 gap-5">
          {uc.points.map(([title, text]) => (
            <div key={title} className="glass-tile rounded-[24px] p-7">
              <span className="w-9 h-9 rounded-xl bg-brand-gradient flex items-center justify-center">
                <Check className="w-4 h-4 text-white" strokeWidth={2.6} />
              </span>
              <h2 className="mt-5 text-[19px] font-semibold tracking-[-0.02em] text-white">{title}</h2>
              <p className="mt-2 text-[14.5px] leading-relaxed text-white/55">{text}</p>
            </div>
          ))}
        </div>

        <h2 className="mt-20 text-center text-[28px] sm:text-[36px] font-bold tracking-[-0.03em] text-white">How it works</h2>
        <ol className="mt-8 grid md:grid-cols-3 gap-5">
          {['Upload your video (9:16, 1:1 or 16:9).', 'AI transcribes and times every word.', 'Pick a template, fix any word and export.'].map((step, i) => (
            <li key={step} className="glass-tile rounded-[24px] p-7">
              <div className="text-[40px] leading-none font-bold tracking-[-0.05em] text-white/[0.12]">0{i + 1}</div>
              <p className="mt-4 text-[15px] text-white/70">{step}</p>
            </li>
          ))}
        </ol>
      </section>

      <Faq items={uc.faqs} />

      <section className="max-w-5xl mx-auto px-4 sm:px-6 pb-20">
        <h2 className="text-[20px] font-semibold text-white">More ways to use Framity</h2>
        <div className="mt-5 flex flex-wrap gap-2.5">
          {others.map((u) => (
            <Link
              key={u.slug}
              href={`/caption-generator/${u.slug}`}
              className="h-9 px-4 rounded-full bg-white/[0.05] border border-white/[0.08] text-[13.5px] text-white/65 hover:text-white flex items-center transition-colors"
            >
              {u.nav}
            </Link>
          ))}
          <Link href="/templates" className="h-9 px-4 rounded-full bg-white/[0.05] border border-white/[0.08] text-[13.5px] text-white/65 hover:text-white flex items-center transition-colors">
            Caption templates
          </Link>
        </div>
      </section>

      <FinalCta />
      <Footer />
    </div>
  );
}
