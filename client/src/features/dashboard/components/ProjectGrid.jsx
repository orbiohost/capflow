'use client';

import { Plus, Video } from 'lucide-react';
import { ProjectCard } from './ProjectCard';

const GRID = 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 gap-6';

// Project cards with loading placeholders; used by Home (recent few) and Projects (all)
export function ProjectGrid({ projects, loading, duplicate, remove, placeholders = 4 }) {
  if (loading) {
    return (
      <div className={GRID}>
        {Array.from({ length: placeholders }, (_, i) => (
          <div key={i} className="glass-tile rounded-[20px] h-64 animate-pulse" />
        ))}
      </div>
    );
  }

  return (
    <div className={GRID}>
      {projects.map((project) => (
        <ProjectCard
          key={project.id}
          project={project}
          onDuplicate={() => duplicate(project.id)}
          onDelete={() => remove(project.id)}
        />
      ))}
    </div>
  );
}

export function EmptyProjects({ onUpload }) {
  return (
    <div className="text-center max-w-md mx-auto py-14 px-6 glass-tile rounded-[24px]">
      <div className="w-16 h-16 rounded-2xl bg-brand/15 flex items-center justify-center mx-auto mb-4 text-brand-soft">
        <Video className="w-8 h-8" />
      </div>
      <h3 className="text-xl font-semibold tracking-tight text-white">No projects yet</h3>
      <p className="text-white/50 text-sm mt-2">
        Upload your first video to generate animated word-by-word captions automatically.
      </p>
      <button
        onClick={onUpload}
        className="mt-6 inline-flex items-center gap-2 h-10 px-5 rounded-xl font-semibold text-sm bg-brand-gradient hover:brightness-110 text-white transition-all"
      >
        <Plus className="w-4 h-4" />
        <span>Upload Video</span>
      </button>
    </div>
  );
}
