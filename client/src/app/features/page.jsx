import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { JsonLd } from '@/components/JsonLd';
import { Frame, MoreTools } from '@/features/landing/FeatureSections';
import { ICONS, StartButton } from '@/features/landing/FeaturePage';
import { AI_EDITOR_PAGE, FEATURE_PAGES } from '@/features/landing/featurePages';
import { NUMBERS as n } from '@/features/landing/numbers';
import { Screen } from '@/features/landing/Screen';
import { FinalCta, Footer, PageHero } from '@/features/landing/sections';
import { aiEditorOn } from '@/lib/launch';
import { breadcrumbLd, pageMeta } from '@/lib/seo';

export const metadata = pageMeta({
  title: 'Features: Video Editor, AI Voice, Captions & More | Framity',
  description: 'Everything in Framity: a video editor, AI captions and voices in Hindi and English, motion graphics, transitions, AI assistants and a media converter.',
  path: '/features',
});

const card = (f) => ({ href: `/features/${f.slug}`, title: f.nav, text: f.about, shot: f.screen });
const CARDS = [
  ...FEATURE_PAGES.map(card),
  {
    href: '/caption-generator',
    title: 'AI captions',
    text: `Every word written down and timed, in ${n.templates} moving styles. Hindi, Hinglish, English and more.`,
    shot: { name: 'captions', phone: 'panel-captions', alt: 'The caption editor in Framity with the spoken words and a vertical video' },
  },
];

export default async function FeaturesPage() {
  const cards = (await aiEditorOn()) ? [card(AI_EDITOR_PAGE), ...CARDS] : CARDS;
  return (
    <div className="font-apple">
      <JsonLd data={breadcrumbLd([['Features', '/features']])} />
      <PageHero eyebrow="Features" title="Everything you can do in Framity" text="From the first cut to the finished post. Choose a feature to see it at work.">
        <StartButton />
      </PageHero>
      <section className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 w-full">
        <ul className="grid md:grid-cols-2 gap-x-8 gap-y-14">
          {cards.map(({ href, title, text, shot }, i) => {
            const Icon = ICONS[href.split('/').pop()];
            const last = i === cards.length - 1 && cards.length % 2 === 1;
            return (
              <li key={href} className={last ? 'md:col-span-2 md:max-w-[calc(50%-1rem)] md:mx-auto w-full' : undefined}>
                <Link href={href} className="group block">
                  <Frame><Screen name={shot.name} alt={shot.alt} eager={i < 2} half /></Frame>
                  <h2 className="mt-5 flex items-center gap-2.5 text-[22px] font-semibold tracking-[-0.025em] text-white">
                    {Icon && <Icon className="w-5 h-5 text-brand-soft" aria-hidden />}
                    {title}
                    <ArrowRight className="w-4 h-4 text-white/45 transition-transform group-hover:translate-x-0.5" aria-hidden />
                  </h2>
                  <p className="mt-1.5 text-[15.5px] leading-relaxed text-white/60">{text}</p>
                </Link>
              </li>
            );
          })}
        </ul>
      </section>
      <MoreTools />
      <FinalCta />
      <Footer />
    </div>
  );
}
