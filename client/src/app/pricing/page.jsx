import { FinalCta, Footer, PageHero, Pricing } from '@/features/landing/sections';
import { pageMeta } from '@/lib/seo';

export const metadata = pageMeta({
  title: 'Framity Pricing: Free AI Caption Generator, Plans from ₹99',
  description: 'Simple Framity plans priced in rupees. Start free with 2 minutes of captions, no credit card required. Pay with UPI or cards, GST invoice with every payment.',
  path: '/pricing',
});

export default function PricingPage() {
  return (
    <div className="font-apple">
      <PageHero
        eyebrow="Pricing"
        title="Simple plans, priced in rupees"
        text="Start free with 2 minutes of captions, no credit card required. Prices exclude 18% GST, and every payment comes with a GST invoice."
      />
      <Pricing heading={false} compare />
      <FinalCta />
      <Footer />
    </div>
  );
}
