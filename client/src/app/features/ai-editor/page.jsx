import { notFound } from 'next/navigation';
import { JsonLd } from '@/components/JsonLd';
import { FeaturePage } from '@/features/landing/FeaturePage';
import { AI_EDITOR_PAGE as f } from '@/features/landing/featurePages';
import { aiEditorOn } from '@/lib/launch';
import { breadcrumbLd, faqLd, pageMeta } from '@/lib/seo';

// asked at each visit (the answer is kept five minutes): before the launch there is no such page
export const dynamic = 'force-dynamic';

export const metadata = pageMeta({ title: f.title, description: f.description, keywords: f.keywords, path: `/features/${f.slug}` });

export default async function Page() {
  if (!(await aiEditorOn())) notFound();
  return (
    <>
      <JsonLd data={[faqLd(f.faqs), breadcrumbLd([['Features', '/features'], [f.nav, `/features/${f.slug}`]])]} />
      <FeaturePage f={f} />
    </>
  );
}
