'use client';

import { useParams } from 'next/navigation';
import '@/features/studio/styles';
import { JoinProject } from '@/features/studio/together/JoinProject';

/** An invite link to a shared Studio project. */
export default function JoinProjectPage() {
  const { token } = useParams();
  return <JoinProject token={token} />;
}
