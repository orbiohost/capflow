'use client';

import { useParams } from 'next/navigation';
import { CaptionDesigner } from '@/features/design-studio/caption/CaptionDesigner';

export default function CaptionDesignerPage() {
  const { id } = useParams();
  return <CaptionDesigner id={id} />;
}
