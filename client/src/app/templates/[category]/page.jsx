import { TEMPLATE_CATEGORIES } from '@framity/shared';
import { Footer } from '@/features/landing/sections';
import { TemplatesPageClient } from '@/features/templates/components/TemplatesPageClient';

export async function generateMetadata({ params }) {
  const { category } = await params;
  const known = TEMPLATE_CATEGORIES.find((c) => c.id === category);
  const name = known?.name ?? 'Caption';
  return {
    title: `${name} Caption Templates | Framity`,
    description: known?.description ?? 'Animated caption templates for Reels, Shorts and lyric videos.',
  };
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
