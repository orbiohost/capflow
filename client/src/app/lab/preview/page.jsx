import { PreviewLab } from '@/features/lab/PreviewLab';

export const metadata = {
  title: 'Preview speed test - Framity',
  description: 'How smoothly this device plays the editor preview.',
  robots: { index: false },
};

export default function PreviewLabPage() {
  return <PreviewLab />;
}
