import { About } from '@/features/landing/About';
import { Footer, PageHero } from '@/features/landing/sections';
import { pageMeta } from '@/lib/seo';

export const metadata = pageMeta({
  title: 'About Framity, the AI video editor made in India | Orbio',
  description: 'Framity is a product of Orbio: an AI video editor with captions in Hindi, Hinglish and English, voices and motion graphics, built in India for creators everywhere.',
  path: '/about',
});

export default function AboutPage() {
  return (
    <div className="font-apple">
      <PageHero
        eyebrow="About"
        title="Video editing, made for how India creates"
        text="Framity is a product of Orbio. We build the caption tool creators here deserve: fast, beautiful, and fluent in Hindi, Hinglish and English."
      />
      <About />
      <Footer />
    </div>
  );
}
