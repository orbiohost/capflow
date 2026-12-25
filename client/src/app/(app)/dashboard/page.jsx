'use client';

import { useEffect, useState } from 'react';
import { Plus, Search, X } from 'lucide-react';
import { formatMb } from '@framity/shared';
import { creditsOf, useAuth } from '@/components/AuthProvider';
import { useStudio } from '@/components/StudioDialogs';
import { AiCard } from '@/features/ai-editor/AiCard';
import { QuickStart } from '@/features/dashboard/components/QuickStart';
import { RecentProjects } from '@/features/dashboard/components/RecentProjects';
import { ReelTemplates } from '@/features/dashboard/components/ReelTemplates';
import { useProjects } from '@/features/dashboard/useProjects';
import { pendingTemplate } from '@/features/captions/pendingTemplate';
import { InstallAppButton } from '@/features/install/InstallAppButton';

const MB = 1024 * 1024;

// Home: a greeting with the project count, one row to start anything, and the latest work.
// The full lists live on /projects (caption projects) and /studio (Studio edits).
export default function HomePage() {
  const { projects, loading, duplicate, remove } = useProjects();
  const { user, usage } = useAuth();
  const firstName = (user?.name || '').split(' ')[0];
  const { openUpload } = useStudio();
  const [query, setQuery] = useState('');
  const [count, setCount] = useState(null);

  // Came from "Use this template" in the gallery, or "New project" in the ⌘K palette:
  // open the upload dialog straight away
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (pendingTemplate() || params.has('new')) openUpload();
    if (params.has('new')) window.history.replaceState(null, '', '/dashboard');
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on arrival
  }, []);

  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const storage = creditsOf(usage)?.storage;
  const facts = [
    count !== null && `${count} project${count === 1 ? '' : 's'}`,
    storage && `${formatMb(storage.used / MB)} used`,
  ].filter(Boolean);

  return (
    <div className="max-w-[1280px] mx-auto">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <div className="min-w-0 mr-auto">
          <h1 className="text-[24px] sm:text-[26px] leading-tight font-semibold tracking-[-0.02em] text-white truncate">
            {greeting}
            {firstName ? `, ${firstName}` : ''}
          </h1>
          <p className="mt-1 h-[18px] text-[13px] text-white/45 tabular-nums">{facts.join(' · ')}</p>
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto">
          <label className="relative flex-1 sm:flex-none">
            <span className="sr-only">Search projects</span>
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-white/35 pointer-events-none" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Escape' && setQuery('')}
              placeholder="Search projects"
              className="w-full sm:w-[220px] lg:w-[260px] h-9 pl-9 pr-8 rounded-lg bg-white/[0.05] border border-white/[0.08] text-[13px] text-white placeholder:text-white/35 outline-none focus:border-white/[0.2] focus:bg-white/[0.07] transition-colors [&::-webkit-search-cancel-button]:hidden"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Clear search"
                className="absolute right-1.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-md flex items-center justify-center text-white/45 hover:text-white hover:bg-white/[0.08]"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </label>
          {/* only until Framity is installed on this device (hidden inside the installed app) */}
          <InstallAppButton className="hidden md:inline-flex" />
          <button
            type="button"
            onClick={() => openUpload()}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-brand text-white text-[13px] font-semibold hover:brightness-110 active:brightness-95 transition shrink-0 outline-none focus-visible:ring-2 focus-visible:ring-brand/60 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0d0c0c]"
          >
            <Plus className="w-4 h-4" strokeWidth={2.4} />
            <span className="hidden min-[400px]:inline">Upload video</span>
          </button>
        </div>
      </header>

      {user?.features?.aiEditor && <AiCard />}

      <QuickStart onUpload={openUpload} />

      <ReelTemplates />

      <RecentProjects
        projects={projects}
        loading={loading}
        duplicate={duplicate}
        remove={remove}
        onUpload={openUpload}
        query={query}
        onCount={setCount}
      />
    </div>
  );
}
