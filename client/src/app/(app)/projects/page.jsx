'use client';

import { useMemo, useState } from 'react';
import { Plus, Search } from 'lucide-react';
import { useStudio } from '@/components/StudioDialogs';
import { Button } from '@/components/ui/button';
import { EmptyProjects, ProjectGrid } from '@/features/dashboard/components/ProjectGrid';
import { useProjects } from '@/features/dashboard/useProjects';

// Every caption project. Their files (and each project's folder) live in Storage.
export default function ProjectsPage() {
  const { projects, loading, duplicate, remove } = useProjects();
  const { openUpload } = useStudio();
  const [query, setQuery] = useState('');

  const q = query.trim().toLowerCase();
  const visible = useMemo(() => (q ? projects.filter((p) => (p.title || '').toLowerCase().includes(q)) : projects), [projects, q]);
  const total = projects.length;

  return (
    <div>
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-7">
        <div className="min-w-0">
          <h1 className="text-[30px] sm:text-[34px] leading-tight font-bold tracking-[-0.025em] text-white">Projects</h1>
          <p className="text-white/50 text-[15px] mt-1 min-h-[1.4em]">{loading ? ' ' : `${total} video${total === 1 ? '' : 's'} in your studio`}</p>
        </div>
        <Button variant="primary" size="lg" onClick={openUpload} className="shrink-0">
          <Plus strokeWidth={2.5} />
          New Project
        </Button>
      </div>

      {!loading && total === 0 ? (
        <EmptyProjects onUpload={openUpload} />
      ) : (
        <>
          <label className="relative block max-w-sm mb-7">
            <Search className="w-4 h-4 text-white/40 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search projects"
              className="w-full h-10 pl-9 pr-3 text-[14px] rounded-[12px] bg-white/[0.06] border border-white/[0.07] text-white placeholder-white/35 outline-none focus:border-brand/60 focus:ring-4 focus:ring-brand/15"
            />
          </label>

          {!loading && visible.length === 0 ? (
            <div className="py-16 text-center text-sm text-white/50">
              Nothing matches “{query}”.{' '}
              <button onClick={() => setQuery('')} className="text-brand-soft hover:underline">
                Clear search
              </button>
            </div>
          ) : (
            <ProjectGrid projects={visible} loading={loading} duplicate={duplicate} remove={remove} placeholders={8} />
          )}
        </>
      )}
    </div>
  );
}
