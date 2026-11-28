import { notFound } from 'next/navigation';
import { GuideArticle } from '@/features/guides/GuideViews';
import { findGuide, GUIDES } from '@/features/guides/guides';
import { Footer } from '@/features/landing/sections';

// every guide is known at build time; anything else is a 404
export const dynamicParams = false;

export function generateStaticParams() {
  return GUIDES.map((g) => ({ slug: g.slug }));
}

export async function generateMetadata({ params }) {
  const guide = findGuide((await params).slug);
  return guide ? { title: `${guide.title} - CapFlow Guides`, description: guide.summary } : {};
}

export default async function GuidePage({ params }) {
  const guide = findGuide((await params).slug);
  if (!guide) notFound();
  return (
    <div className="font-apple">
      <GuideArticle guide={guide} />
      <Footer />
    </div>
  );
}
