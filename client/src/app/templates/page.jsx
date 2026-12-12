import { Footer } from '@/features/landing/sections';
import { TemplatesPageClient } from '@/features/templates/components/TemplatesPageClient';

export const metadata = {
  title: 'Caption Templates for Song Lyrics, Creators & Hindi Videos | Framity',
  description:
    'Animated caption templates for Reels, Shorts and lyric videos: karaoke fills, script love songs, neon hooks, outlined creator styles and Devanagari-ready Hindi looks.',
};

export default function TemplatesPage() {
  return (
    <>
      <TemplatesPageClient initialCategory="all" />
      <Footer />
    </>
  );
}
