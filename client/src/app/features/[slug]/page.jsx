import { notFound } from 'next/navigation';
import { JsonLd } from '@/components/JsonLd';
import { FeaturePage } from '@/features/landing/FeaturePage';
import { FEATURE_PAGES, findFeature } from '@/features/landing/featurePages';
import { breadcrumbLd, faqLd, pageMeta } from '@/lib/seo';

export const dynamicParams = false;

export const generateStaticParams = () => FEATURE_PAGES.map((f) => ({ slug: f.slug }));

export async function generateMetadata({ params }) {
  const f = findFeature((await params).slug);
  return f ? pageMeta({ title: f.title, description: f.description, keywords: f.keywords, path: `/features/${f.slug}` }) : {};
}

export default async function Page({ params }) {
  const f = findFeature((await params).slug);
  if (!f) notFound();
  return (
    <>
      <JsonLd data={[faqLd(f.faqs), breadcrumbLd([['Features', '/features'], [f.nav, `/features/${f.slug}`]])]} />
      <FeaturePage f={f} />
    </>
  );
}
