'use client';

import { useEffect } from 'react';
import { useAuth } from '@/components/AuthProvider';
import { useStudio } from '@/components/StudioDialogs';
import { QuickStart } from '@/features/dashboard/components/QuickStart';
import { RecentProjects } from '@/features/dashboard/components/RecentProjects';
import { useProjects } from '@/features/dashboard/useProjects';
import { pendingTemplate } from '@/features/captions/pendingTemplate';
import { InstallAppButton } from '@/features/install/InstallAppButton';

// Home: a greeting, one bar to start anything, and the latest work. The full lists live on
// /projects (caption projects) and /studio (Studio edits).
export default function HomePage() {
  const { projects, loading, duplicate, remove } = useProjects();
  const { user } = useAuth();
  const firstName = (user?.name || '').split(' ')[0];
  const { openUpload } = useStudio();

  // Came from "Use this template" in the gallery, or "New project" in the ⌘K palette:
  // open the upload dialog straight away
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (pendingTemplate() || params.has('new')) openUpload();
    if (params.has('new')) window.history.replaceState(null, '', '/dashboard');
  }, []);

  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

  return (
    <div className="max-w-[1280px]">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <h1 className="text-[24px] sm:text-[26px] leading-tight font-bold tracking-[-0.025em] text-white">
          {greeting}
          {firstName ? <span className="text-white/45">, {firstName}</span> : null}
        </h1>
        {/* only until CapFlow is installed on this device (hidden inside the installed app) */}
        <InstallAppButton />
      </div>

      <QuickStart onUpload={openUpload} />

      <RecentProjects projects={projects} loading={loading} duplicate={duplicate} remove={remove} onUpload={openUpload} />
    </div>
  );
}
