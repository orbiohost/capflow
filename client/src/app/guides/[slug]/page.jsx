import { notFound } from 'next/navigation';
import { GuideArticle } from '@/features/guides/GuideViews';
import { findGuide, GUIDES } from '@/features/guides/guides';
import { Footer } from '@/features/landing/sections';
import { JsonLd } from '@/components/JsonLd';
import { articleLd, breadcrumbLd, pageMeta } from '@/lib/seo';

// every guide is known at build time; anything else is a 404
export const dynamicParams = false;

export function generateStaticParams() {
  return GUIDES.map((g) => ({ slug: g.slug }));
}

export async function generateMetadata({ params }) {
  const guide = findGuide((await params).slug);
  if (!guide) return {};
  return pageMeta({ title: `${guide.title} | Framity Guides`, description: guide.summary, path: `/guides/${guide.slug}`, type: 'article' });
}

export default async function GuidePage({ params }) {
  const guide = findGuide((await params).slug);
  if (!guide) notFound();
  return (
    <div className="font-apple">
      <JsonLd
        data={[
          articleLd({ title: guide.title, description: guide.summary, path: `/guides/${guide.slug}` }),
          breadcrumbLd([['Guides', '/guides'], [guide.title, `/guides/${guide.slug}`]]),
        ]}
      />
      <GuideArticle guide={guide} />
      <Footer />
    </div>
  );
}
