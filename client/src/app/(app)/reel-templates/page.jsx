import { ReelTemplates } from '@/features/dashboard/components/ReelTemplates';

export const metadata = { title: 'Reel templates' };

export default function Page() {
  return (
    <div className="max-w-[1280px] mx-auto">
      <header className="mb-6">
        <h1 className="text-[24px] sm:text-[26px] leading-tight font-semibold tracking-[-0.02em] text-white">Reel templates</h1>
        <p className="mt-1 text-[13px] text-white/45">
          The formats trending on Reels and TikTok this December. Each opens as a normal project: edit it in the editor, or in Advanced for layers and keyframes.
        </p>
      </header>
      <ReelTemplates variant="page" />
    </div>
  );
}
