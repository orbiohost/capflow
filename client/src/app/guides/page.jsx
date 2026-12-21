import { GuideList } from '@/features/guides/GuideViews';
import { Footer, PageHero } from '@/features/landing/sections';
import { pageMeta } from '@/lib/seo';

export const metadata = pageMeta({
  title: 'How to Add Captions to Videos: Framity Guides',
  description: 'Step-by-step guides for Framity: caption your first video, Hindi and Hinglish subtitles, editing, styling, exporting SRT and transparent captions, and billing.',
  path: '/guides',
});

export default function GuidesPage() {
  return (
    <div className="font-apple">
      <PageHero eyebrow="Guides" title="Learn Framity in minutes" text="Short, practical guides from your first upload to exporting for Premiere Pro." />
      <GuideList />
      <Footer />
    </div>
  );
}
