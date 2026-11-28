import { About } from '@/features/landing/About';
import { Footer, PageHero } from '@/features/landing/sections';

export const metadata = {
  title: 'About - CapFlow, a product of Orbio',
  description: 'CapFlow is a product of Orbio: animated, word-by-word captions for Reels and Shorts in Hindi, Hinglish and English.',
};

export default function AboutPage() {
  return (
    <div className="font-apple">
      <PageHero
        eyebrow="About"
        title="Captions, made for how India creates"
        text="CapFlow is a product of Orbio. We build the caption tool creators here deserve: fast, beautiful, and fluent in Hindi, Hinglish and English."
      />
      <About />
      <Footer />
    </div>
  );
}
