'use client';

/** Opens an invite link: joins the project, then goes to it. */
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import { useStudio } from '../store';
import { StudioLoading } from '../components/StudioLoading';
import '../studio.css';
import '../ui-kit/tokens.css';
import '../ui-kit/ui-kit.css';

export function JoinProject({ token }) {
  const router = useRouter();
  const theme = useStudio((s) => s.prefs.theme);
  const [error, setError] = useState(null);
  useEffect(() => {
    let alive = true;
    api('/api/studio/join', { method: 'POST', body: { token } })
      .then((r) => alive && router.replace(`/studio/${encodeURIComponent(r.projectId)}`))
      .catch((e) => {
        if (!alive) return;
        // a session that ran out: sign in, then come back here
        if (e.status === 401) router.replace(`/login?next=${encodeURIComponent(`/studio/join/${token}`)}`);
        else setError(e.message);
      });
    return () => (alive = false);
  }, [token, router]);
  if (!error) return <StudioLoading theme={theme} label="Joining the project" progress={null} />;
  return (
    <div className="studio fixed inset-0 z-30 flex items-center justify-center" data-theme={theme}>
      <div className="st-panel p-6 w-[360px] text-center">
        <p className="mb-4">{error}</p>
        <Link href="/dashboard" className="st-btn primary">Go to your projects</Link>
      </div>
    </div>
  );
}
