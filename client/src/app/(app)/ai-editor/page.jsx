import { Suspense } from 'react';
import { AiEditor } from '@/features/ai-editor/AiEditor';

export const metadata = { title: 'AI Editor', robots: { index: false } };

export default function Page() {
  return <Suspense><AiEditor /></Suspense>;
}
