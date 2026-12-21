import { Footer } from '@/features/landing/sections';
import { pageMeta } from '@/lib/seo';
import { TemplatesPageClient } from '@/features/templates/components/TemplatesPageClient';

export const metadata = pageMeta({
  title: 'Animated Caption Templates for Reels, Shorts & Lyric Videos | Framity',
  description:
    'Animated caption templates for Reels, Shorts and lyric videos: karaoke fills, script love songs, neon hooks, outlined creator styles and Devanagari-ready Hindi looks.',
  path: '/templates',
});

export default function TemplatesPage() {
  return (
    <>
      <TemplatesPageClient initialCategory="all" />
      <Footer />
    </>
  );
}
