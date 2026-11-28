'use client';

import Link from 'next/link';
import { CheckCircle, Copy, ExternalLink, FileVideo, RotateCw, Trash2 } from 'lucide-react';
import { getLanguageLabel } from '@/lib/languages';
import { getEngine } from '@capflow/shared';

export function ProjectCard({ project, onDuplicate, onDelete }) {
  const editorUrl = `/studio/open/${project.id}`;

  return (
    <div className="group glass-tile rounded-[20px] hover:bg-white/[0.07] transition-all overflow-hidden flex flex-col justify-between">
      <div>
        <Link href={editorUrl} className="block relative aspect-[9/12] bg-black/40 overflow-hidden cursor-pointer">
          {project.thumbnailPath ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={project.thumbnailPath}
              alt={project.title}
              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
            />
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center text-white/30 gap-2">
              <FileVideo className="w-10 h-10 stroke-1" />
              <span className="text-xs">No Preview</span>
            </div>
          )}

          <div className="absolute top-3 left-3 right-3 flex items-center justify-between pointer-events-none">
            <StatusBadge project={project} />
            {project.duration ? (
              <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-black/70 text-white/85 backdrop-blur-md">
                {Math.round(project.duration)}s
              </span>
            ) : null}
          </div>
        </Link>

        <div className="p-4">
          <Link
            href={editorUrl}
            className="font-semibold text-white text-[15px] tracking-[-0.01em] hover:text-brand-soft transition-colors line-clamp-1"
          >
            {project.title}
          </Link>
          <div className="flex items-center gap-2 text-xs text-white/50 mt-1">
            <span className="font-semibold text-white/70">{getLanguageLabel(project.language)}</span>
            <span>•</span>
            <span className="text-brand-soft font-semibold">{getEngine(project.modelQuality).name}</span>
          </div>
        </div>
      </div>

      <div className="px-4 py-3 bg-white/[0.02] border-t border-white/[0.06] flex items-center justify-between">
        <Link
          href={editorUrl}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-soft hover:brightness-125 transition-colors"
        >
          <span>Open Studio</span>
          <ExternalLink className="w-3.5 h-3.5" />
        </Link>

        <div className="flex items-center gap-1">
          <button
            onClick={onDuplicate}
            title="Duplicate Project"
            className="p-1.5 rounded-lg text-white/50 hover:text-white/85 hover:bg-white/[0.07] transition-colors"
          >
            <Copy className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={onDelete}
            title="Delete Project"
            className="p-1.5 rounded-lg text-white/50 hover:text-ios-red hover:bg-white/[0.07] transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}

const badgeBase =
  'inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold capitalize bg-black/55 backdrop-blur-xl border border-white/10';

export function StatusBadge({ project }) {
  switch (project.status) {
    case 'ready':
    case 'done':
      return (
        <span className={`${badgeBase} text-ios-green`}>
          <CheckCircle className="w-3 h-3" /> Ready
        </span>
      );
    case 'extracting':
    case 'transcribing':
    case 'translating':
    case 'rendering': {
      const progress = project.jobs?.[0]?.progress;
      return (
        <span className={`${badgeBase} gap-1.5 px-2.5 text-brand-amber animate-pulse`}>
          <RotateCw className="w-3 h-3 animate-spin" /> {project.status} {progress ? `${Math.round(progress)}%` : ''}
        </span>
      );
    }
    case 'queued':
      return <span className={`${badgeBase} text-ios-orange`}>Queued</span>;
    case 'error':
      return <span className={`${badgeBase} text-ios-red`}>Error</span>;
    default:
      return null;
  }
}
