import Link from 'next/link';
import { FAQS, MORE_FAQS } from '@/features/landing/faqs';
import { Faq, Footer, PageHero } from '@/features/landing/sections';
import { JsonLd } from '@/components/JsonLd';
import { faqLd, pageMeta } from '@/lib/seo';

export const metadata = pageMeta({
  title: 'Framity FAQ: AI Captions, Hindi Subtitles, Pricing & Exports',
  description: 'Answers about the Framity Free plan, Hindi and Hinglish captions, speech engines, export formats, minutes, payments and GST invoices.',
  path: '/faq',
});

export default function FaqPage() {
  return (
    <div className="font-apple">
      <JsonLd data={faqLd([...FAQS, ...MORE_FAQS])} />
      <PageHero eyebrow="FAQ" title="Questions, answered" text="Everything people usually ask before and after their first captioned video.">
        <p className="mt-6 text-[14px] text-white/45">
          Looking for step-by-step help?{' '}
          <Link href="/guides" className="font-medium text-brand-soft hover:text-brand-amber">
            Read the guides
          </Link>
        </p>
      </PageHero>
      <Faq items={[...FAQS, ...MORE_FAQS]} heading={false} />
      <Footer />
    </div>
  );
}
