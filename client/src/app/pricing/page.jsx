import { FinalCta, Footer, PageHero, Pricing } from '@/features/landing/sections';

export const metadata = {
  title: 'Pricing - CapFlow',
  description: 'Simple CapFlow plans priced in rupees. Start free with 2 minutes of captions, no credit card required. GST invoice with every payment.',
};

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
