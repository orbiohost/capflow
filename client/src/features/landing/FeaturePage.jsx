// The parts of the pages at /features. Drawn on the server, from featurePages.js.
import Link from 'next/link';
import { ArrowRight, ChevronRight, FileVideo, MessageSquare, Mic, BarChart3, Scissors, Sparkles, Wand2 } from 'lucide-react';
import { VOICES } from '@framity/shared/studio/voices';
import { findUseCase } from '@/features/seo/useCases';
import { cn } from '@/lib/cn';
import { Facts, Frame, ExampleChat } from './FeatureSections';
import { FEATURE_PAGES } from './featurePages';
import { Loop, Screen } from './Screen';
import { VoiceSamples } from './VoiceSamples';
import { Faq, FinalCta, Footer, PageHero } from './sections';

const WRAP = 'max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 w-full';
const H2 = 'text-[28px] sm:text-[40px] leading-[1.08] font-bold tracking-[-0.035em] text-white text-balance';
export const ICONS = {
  'ai-editor': Wand2,
  'video-editor': Scissors, 'ai-voice': Mic, 'motion-graphics': BarChart3, 'transitions-effects': Sparkles, 'ai-assistants': MessageSquare, 'media-converter': FileVideo,
};
const VOICE_LIST = VOICES.map((v) => v.slice(0, 3));

export function StartButton({ children = 'Start for free' }) {
  return (
    <>
      <Link href="/register" className="group mt-9 inline-flex h-12 px-7 rounded-full bg-brand-gradient shadow-brand text-white font-semibold text-[15px] items-center gap-2 hover:brightness-110 transition-all">
        {children}
        <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
      </Link>
      <p className="mt-4 text-[13px] text-white/55">No credit card required</p>
    </>
  );
}

/** One picture of a feature page: a screen, a narrow panel or a short loop. shown: the picture phones already have at the top, not repeated there. */
function Picture({ screen, loop, shown }) {
  if (loop) return <Frame><Loop {...loop} /></Frame>;
  const { narrow, ...rest } = screen;
  return <Frame className={cn(narrow && 'w-full max-w-[380px] mx-auto', (screen.phone || screen.name) === shown && 'max-sm:hidden')}><Screen {...rest} /></Frame>;
}

export function FeaturePage({ f }) {
  const others = FEATURE_PAGES.filter((x) => x.slug !== f.slug);
  return (
    <div className="font-apple">
      <PageHero
        eyebrow={(
          <nav aria-label="Breadcrumb" className="inline-flex items-center gap-1">
            <Link href="/features" className="hover:text-white transition-colors">Features</Link>
            <ChevronRight className="w-3.5 h-3.5 text-white/40" aria-hidden />
            <span aria-current="page">{f.nav}</span>
          </nav>
        )}
        title={f.h1}
        text={f.intro}
      >
        <StartButton>{f.cta}</StartButton>
      </PageHero>

      <section className={WRAP}>
        <Frame><Screen {...f.screen} eager /></Frame>
      </section>

      {f.voices && (
        <section className={cn(WRAP, 'pt-20 sm:pt-28')}>
          <h2 className={H2}>Listen to all {VOICE_LIST.length} voices</h2>
          <p className="mt-3 mb-8 text-[17px] text-white/60">Press play. Nothing to sign up for.</p>
          <VoiceSamples voices={VOICE_LIST} />
        </section>
      )}
      {f.chat && (
        <section className={cn(WRAP, 'pt-20 sm:pt-28 grid lg:grid-cols-2 gap-8 lg:gap-14 items-center')}>
          <div>
            <h2 className={H2}>Say it like you would to an editor</h2>
            <p className="mt-4 text-[17px] leading-relaxed text-white/60">You don&apos;t need the names of tools. The assistant finds the right one, does the work in your timeline and tells you what it changed. Not happy? Say so, or change it yourself.</p>
          </div>
          <ExampleChat />
        </section>
      )}

      {f.parts.map((part, i) => (
        <section key={part.title} className={cn(WRAP, 'pt-20 sm:pt-28 grid gap-8 lg:gap-14 items-center', part.screen?.narrow ? 'lg:grid-cols-2' : i % 2 ? 'lg:grid-cols-[1.4fr_1fr]' : 'lg:grid-cols-[1fr_1.4fr]')}>
          <div className={cn(i % 2 === 1 && 'lg:order-2')}>
            <h2 className={H2}>{part.title}</h2>
            <p className="mt-4 text-[17px] leading-relaxed text-white/60">{part.text}</p>
          </div>
          <Picture {...part} shown={f.screen.phone} />
        </section>
      ))}

      {f.lists && (
        <section className={cn(WRAP, 'pt-20 sm:pt-28 grid gap-10', f.lists.length === 3 ? 'md:grid-cols-3' : 'md:grid-cols-2')}>
          {f.lists.map(([title, names]) => (
            <div key={title}>
              <h2 className="text-[20px] font-semibold tracking-[-0.02em] text-white">{title}</h2>
              <ul className="mt-4 flex flex-wrap gap-2">
                {names.map((name) => <li key={name} className="px-3.5 py-2 rounded-2xl bg-white/[0.06] border border-white/[0.08] text-[14px] text-white/75">{name}</li>)}
              </ul>
            </div>
          ))}
        </section>
      )}

      <section className={cn(WRAP, 'pt-20 sm:pt-28')}>
        <h2 className={H2}>What you can do</h2>
        <Facts items={f.points} />
      </section>

      <section className={cn(WRAP, 'pt-20 sm:pt-28')}>
        <h2 className={H2}>How it works</h2>
        <ol className="mt-8 grid md:grid-cols-3 gap-4 sm:gap-5">
          {f.steps.map(([title, text], i) => (
            <li key={title} className="glass-tile rounded-[24px] p-7">
              <div className="text-[40px] leading-none font-bold tracking-[-0.05em] text-white/[0.14]" aria-hidden>{i + 1}</div>
              <h3 className="mt-4 text-[18px] font-semibold tracking-[-0.02em] text-white">{title}</h3>
              <p className="mt-1.5 text-[15px] leading-relaxed text-white/60">{text}</p>
            </li>
          ))}
        </ol>
      </section>

      <Faq items={f.faqs} />

      <section className={cn(WRAP, 'pb-24')}>
        <h2 className="text-[20px] font-semibold text-white">More of Framity</h2>
        <div className="mt-5 flex flex-wrap gap-2.5">
          {[...others.map((x) => [`/features/${x.slug}`, x.nav]), ...f.captions.map((slug) => [`/caption-generator/${slug}`, findUseCase(slug).nav]), ['/pricing', 'Pricing']].map(([href, label]) => (
            <Link key={href} href={href} className="h-10 px-4 rounded-full bg-white/[0.05] border border-white/[0.08] text-[14px] text-white/70 hover:text-white flex items-center transition-colors">{label}</Link>
          ))}
        </div>
      </section>
      <FinalCta />
      <Footer />
    </div>
  );
}
