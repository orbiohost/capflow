import { TEMPLATE_CATEGORIES } from '@framity/shared';
import { Footer } from '@/features/landing/sections';
import { pageMeta } from '@/lib/seo';
import { TemplatesPageClient } from '@/features/templates/components/TemplatesPageClient';

export async function generateMetadata({ params }) {
  const { category } = await params;
  const known = TEMPLATE_CATEGORIES.find((c) => c.id === category);
  // an unknown category still renders (all templates) but must not be indexed as its own page
  if (!known) return { title: 'Caption Templates | Framity', robots: { index: false, follow: true } };
  return pageMeta({ title: `${known.name} Caption Templates for Reels & Shorts | Framity`, description: known.description, path: `/templates/${known.id}` });
}

export default async function CategoryTemplatesPage({ params }) {
  const { category } = await params;
  return (
    <>
      <TemplatesPageClient initialCategory={category || 'all'} />
      <Footer />
    </>
  );
}
