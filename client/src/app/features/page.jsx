import { JsonLd } from '@/components/JsonLd';
import { StartButton } from '@/features/landing/FeaturePage';
import { FeatureTiles } from '@/features/landing/FeatureTiles';
import { NUMBERS, VOICE_SAMPLES } from '@/features/landing/numbers';
import { FinalCta, Footer, PageHero } from '@/features/landing/sections';
import { aiEditorOn } from '@/lib/launch';
import { breadcrumbLd, pageMeta } from '@/lib/seo';

export const metadata = pageMeta({
  title: 'Features: Video Editor, AI Voice, Captions & More | Framity',
  description: 'Everything in Framity: a video editor, AI captions and voices in Hindi and English, motion graphics, transitions, AI assistants and a media converter.',
  path: '/features',
});

export default async function FeaturesPage() {
  const aiEditor = await aiEditorOn();
  return (
    <div className="font-apple">
      <JsonLd data={breadcrumbLd([['Features', '/features']])} />
      <PageHero compact title="Everything you can do in Framity" text="Press, drag and listen. This is the real thing.">
        <StartButton />
      </PageHero>
      <FeatureTiles n={NUMBERS} voices={VOICE_SAMPLES} aiEditor={aiEditor} />
      <div className="pt-16 sm:pt-20"><FinalCta short /></div>
      <Footer />
    </div>
  );
}
