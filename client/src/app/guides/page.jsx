import { GuideList } from '@/features/guides/GuideViews';
import { Footer, PageHero } from '@/features/landing/sections';

export const metadata = {
  title: 'Guides - CapFlow',
  description: 'Step-by-step guides for CapFlow: caption your first video, Hindi and Hinglish, editing, styling, exporting and billing.',
};

export default function GuidesPage() {
  return (
    <div className="font-apple">
      <PageHero eyebrow="Guides" title="Learn CapFlow in minutes" text="Short, practical guides from your first upload to exporting for Premiere Pro." />
      <GuideList />
      <Footer />
    </div>
  );
}
