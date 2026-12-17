'use client';

import { useParams } from 'next/navigation';
import '@/features/studio/styles';
import { StudioEditor } from '@/features/studio/components/StudioEditor';

/** The Studio editor. Projects live in this browser (IndexedDB), so this page needs no server data. */
export default function StudioEditorPage() {
  const { id } = useParams();
  return <StudioEditor id={id} />;
}
