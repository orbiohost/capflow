'use client';

/* The Assistant panel, loaded the first time it opens. It exists while the AI Editor is switched on. */
import dynamic from 'next/dynamic';
import { useAuth } from '@/components/AuthProvider';
import { useStudio } from '../../store';

const Panel = dynamic(() => import('./Assistant').then((m) => m.Assistant), {
  ssr: false,
  loading: () => <div className="p-4 text-[12px]" style={{ color: 'var(--s-faint)' }}>Loading the Assistant…</div>,
});

export const useAssistantOn = () => !!useAuth().user?.features?.aiEditor;

export function AssistantPanel() {
  const on = useAssistantOn(), id = useStudio((s) => s.doc?.id);
  return on ? <Panel key={id} /> : <div className="p-4 text-[12px]" style={{ color: 'var(--s-faint)' }}>The Assistant is not available yet.</div>;
}
