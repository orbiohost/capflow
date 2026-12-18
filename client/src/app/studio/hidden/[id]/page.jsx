'use client';

import { useParams } from 'next/navigation';
import { HiddenEditor } from '@/features/studio/agent/HiddenEditor';

/** A project without the editor around it: only the server's own browser opens this (server/renderer). */
export default function HiddenEditorPage() {
  const { id } = useParams();
  return <HiddenEditor id={id} />;
}
