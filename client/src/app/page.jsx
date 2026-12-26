import { JsonLd } from '@/components/JsonLd';
import { HOME_FAQS } from '@/features/landing/faqs';
import LandingPage from '@/features/landing/LandingPage';
import { NUMBERS, VOICE_SAMPLES } from '@/features/landing/numbers';
import { aiEditorOn } from '@/lib/launch';
import { faqLd, pageMeta, SITE_DESCRIPTION, SITE_TITLE, softwareLd } from '@/lib/seo';

export const metadata = pageMeta({ title: SITE_TITLE, description: SITE_DESCRIPTION, path: '/' });

export default async function Home() {
  const aiEditor = await aiEditorOn();
  return (
    <>
      <JsonLd data={[softwareLd(NUMBERS), faqLd(HOME_FAQS)]} />
      <LandingPage numbers={NUMBERS} voices={VOICE_SAMPLES} aiEditor={aiEditor} />
    </>
  );
}
