import { UiLab } from '@/features/lab/UiLab';
import '@/features/lab/ui-lab.css';

export const metadata = {
  title: 'UI kit - Framity Studio',
  description: 'Design tokens and building blocks of the Studio editor.',
  robots: { index: false },
};

export default function UiLabPage() {
  return <UiLab />;
}
