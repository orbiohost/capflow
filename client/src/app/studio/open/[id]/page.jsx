'use client';

import { useParams } from 'next/navigation';
import '@/features/studio/styles';
import { OpenFramityProject } from '@/features/studio/components/OpenFramityProject';

/** Opens an uploaded Framity project in the Studio editor. */
export default function OpenInStudioPage() {
  const { id } = useParams();
  return <OpenFramityProject capflowId={id} />;
}
