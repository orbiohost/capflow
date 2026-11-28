'use client';

import { useParams } from 'next/navigation';
import { OpenCapflowProject } from '@/features/studio/components/OpenCapflowProject';

/** Opens an uploaded CapFlow project in the Studio editor. */
export default function OpenInStudioPage() {
  const { id } = useParams();
  return <OpenCapflowProject capflowId={id} />;
}
