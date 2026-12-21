import { JsonLd } from '@/components/JsonLd';
import { FAQS } from '@/features/landing/faqs';
import LandingPage from '@/features/landing/LandingPage';
import { faqLd, pageMeta, SEO_YEAR, SITE_DESCRIPTION, softwareLd } from '@/lib/seo';

export const metadata = pageMeta({
  title: `Framity: Best AI Caption Generator App ${SEO_YEAR} for Reels, Shorts & TikTok`,
  description: SITE_DESCRIPTION,
  path: '/',
});

export default function Home() {
  return (
    <>
      <JsonLd data={[softwareLd(), faqLd(FAQS)]} />
      <LandingPage />
    </>
  );
}
