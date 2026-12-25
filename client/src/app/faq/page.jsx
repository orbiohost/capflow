import Link from 'next/link';
import { AI_EDITOR_FAQS, FAQS, MORE_FAQS } from '@/features/landing/faqs';
import { Faq, Footer, PageHero } from '@/features/landing/sections';
import { JsonLd } from '@/components/JsonLd';
import { aiEditorOn } from '@/lib/launch';
import { faqLd, pageMeta } from '@/lib/seo';

export const metadata = pageMeta({
  title: 'Framity FAQ: Video Editor, AI Captions, Voices & Pricing',
  description: 'Answers about the Framity editor, the Free plan, Hindi and Hinglish captions, AI voices, AI assistants, export formats, payments and GST invoices.',
  path: '/faq',
});

export default async function FaqPage() {
  const items = [...FAQS, ...((await aiEditorOn()) ? AI_EDITOR_FAQS : []), ...MORE_FAQS];
  return (
    <div className="font-apple">
      <JsonLd data={faqLd(items)} />
      <PageHero eyebrow="FAQ" title="Questions, answered" text="Everything people usually ask before and after their first video.">
        <p className="mt-6 text-[14px] text-white/45">
          Looking for step-by-step help?{' '}
          <Link href="/guides" className="font-medium text-brand-soft hover:text-brand-amber">
            Read the guides
          </Link>
        </p>
      </PageHero>
      <Faq items={items} heading={false} />
      <Footer />
    </div>
  );
}
