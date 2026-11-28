'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ChevronDown, Clapperboard, Loader2, UploadCloud } from 'lucide-react';
import { formatUploadLimit } from '@capflow/shared';
import { db } from '@/features/studio/db';
import { newProject } from '@/features/studio/model';
import { cn } from '@/lib/cn';
import { dashboardApi } from '../api';

const ACCEPTED_TYPES = 'video/mp4,video/quicktime,video/webm,video/x-matroska,.mov,.mkv,.m4v';

// One click: a blank Studio project in the shape the user posts to
const FORMATS = [
  { aspect: '9:16', label: 'Reel / Short', w: 9, h: 16 },
  { aspect: '16:9', label: 'YouTube', w: 16, h: 9 },
  { aspect: '1:1', label: 'Square post', w: 1, h: 1 },
  { aspect: '4:5', label: 'Portrait post', w: 4, h: 5 },
];

function Shape({ w, h, size = 14 }) {
  const k = size / Math.max(w, h);
  return <span className="block rounded-[2px] border-[1.5px] border-current" style={{ width: Math.round(w * k), height: Math.round(h * k) }} />;
}

/** "Studio" button with a small menu: start a blank edit in a format, or open the Studio. */
function StudioMenu() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [creating, setCreating] = useState(null);
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => !ref.current?.contains(e.target) && setOpen(false);
    const esc = (e) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);

  const start = async (f) => {
    if (creating) return;
    setCreating(f.aspect);
    try {
      const doc = newProject({ name: `${f.label} edit`, aspect: f.aspect, resolution: '1080p', fps: 30 });
      await db.saveProject(doc);
      router.push(`/studio/${doc.id}`);
    } catch {
      setCreating(null); // couldn't save to this browser's storage; stay here so the user can retry
    }
  };

  return (
    <div ref={ref} className="relative min-w-0">
      {/* highlighted: brand gradient border + glow, so the Studio stands out next to the upload bar */}
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="menu"
        className="studio-cta group/st block w-full sm:w-auto h-11 outline-none focus-visible:ring-2 focus-visible:ring-brand/60 focus-visible:ring-offset-2 focus-visible:ring-offset-black"
      >
        {/* look: globals.css .studio-cta (flowing gradient border, hover shine) */}
        <span className="studio-cta__inner flex items-center gap-2.5 pl-[5px] pr-2">
          <span className="w-[30px] h-[30px] rounded-[9px] bg-brand-gradient shadow-brand flex items-center justify-center shrink-0 transition-transform duration-200 group-hover/st:-rotate-6 group-hover/st:scale-105">
            <Clapperboard className="w-[15px] h-[15px] text-white" strokeWidth={2.4} />
          </span>
          <span className="flex-1 sm:flex-none text-left leading-none">
            <span className="block text-[13.5px] font-semibold text-white">Video Studio</span>
            <span className="block mt-[3px] text-[10.5px] font-medium text-brand-soft/90 whitespace-nowrap">
              Edit &amp; export<span className="hidden sm:inline"> · 4 formats</span>
            </span>
          </span>
          <span className="ml-1 w-6 h-6 rounded-full bg-white/[0.08] group-hover/st:bg-white/[0.14] flex items-center justify-center shrink-0 transition-colors">
            <ChevronDown className={cn('w-3.5 h-3.5 text-white/75 transition-transform duration-200', open && 'rotate-180')} />
          </span>
        </span>
      </button>

      {open && (
        <div
          role="menu"
          className="absolute left-0 sm:left-auto sm:right-0 top-[calc(100%+8px)] z-30 w-60 p-1.5 rounded-[16px] bg-[#1a1512]/95 backdrop-blur-2xl border border-white/[0.09] shadow-[0_18px_50px_-12px_rgba(0,0,0,0.8)]"
        >
          <div className="px-2.5 pt-1.5 pb-1 text-[11px] font-semibold uppercase tracking-wider text-white/35">New blank edit</div>
          {FORMATS.map((f) => (
            <button
              key={f.aspect}
              type="button"
              role="menuitem"
              onClick={() => start(f)}
              disabled={!!creating}
              className="w-full flex items-center gap-3 px-2.5 py-2 rounded-[10px] text-left text-white/80 hover:text-white hover:bg-white/[0.07] transition-colors disabled:opacity-60"
            >
              <span className="w-5 h-5 flex items-center justify-center text-white/55">
                {creating === f.aspect ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Shape w={f.w} h={f.h} />}
              </span>
              <span className="flex-1 text-[13.5px]">{f.label}</span>
              <span className="text-[11.5px] text-white/35 tabular-nums">{f.aspect}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * The one place to start on Home: drop or browse a video for auto captions, start a Studio edit,
 * or pick a caption template. A video dragged anywhere onto the page lights the bar up.
 */
export function QuickStart({ onUpload }) {
  const inputRef = useRef(null);
  const [dragging, setDragging] = useState(false);
  const [plan, setPlan] = useState(null);

  useEffect(() => {
    dashboardApi.uploadContext().then(setPlan);
  }, []);

  // a file dragged over the page: catch it wherever it is dropped
  useEffect(() => {
    let depth = 0;
    const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
    const enter = (e) => hasFiles(e) && (depth++, setDragging(true));
    const leave = (e) => hasFiles(e) && --depth <= 0 && ((depth = 0), setDragging(false));
    const over = (e) => hasFiles(e) && e.preventDefault();
    const drop = (e) => {
      depth = 0;
      setDragging(false);
      // something on the page (the open upload dialog) already took this drop
      if (!hasFiles(e) || e.defaultPrevented) return;
      e.preventDefault();
      const file = e.dataTransfer.files?.[0];
      if (file) onUpload(file);
    };
    window.addEventListener('dragenter', enter);
    window.addEventListener('dragleave', leave);
    window.addEventListener('dragover', over);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragenter', enter);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('dragover', over);
      window.removeEventListener('drop', drop);
    };
  }, [onUpload]);

  const browse = () => inputRef.current?.click();
  const limit = !plan ? null : plan.uploadLimitMb === 0 ? null : plan.uploadLimitMb ? `up to ${formatUploadLimit(plan.uploadLimitMb)}` : null;

  return (
    <section aria-label="Start something new" className="flex flex-col sm:flex-row gap-2.5">
      <input
        ref={inputRef}
        type="file"
        accept={ACCEPTED_TYPES}
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onUpload(file);
          e.target.value = '';
        }}
      />

      {/* auto captions: the main action */}
      <div
        role="button"
        tabIndex={0}
        onClick={browse}
        onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), browse())}
        className={cn(
          'group relative flex-1 min-w-0 flex items-center gap-3.5 pl-2 pr-2 py-2 rounded-[17px] cursor-pointer outline-none transition-all duration-200 ease-apple focus-visible:ring-2 focus-visible:ring-brand/60',
          'border border-dashed',
          dragging
            ? 'border-brand/80 bg-brand/[0.1] shadow-[0_0_0_4px_rgb(var(--brand)/0.12)]'
            : 'border-white/[0.14] bg-white/[0.03] hover:bg-white/[0.05] hover:border-white/25',
        )}
      >
        <span className={cn('w-11 h-11 rounded-[13px] flex items-center justify-center shrink-0 bg-brand-gradient', dragging ? 'shadow-brand scale-105' : '', 'transition-transform')}>
          <UploadCloud className="w-5 h-5 text-white" strokeWidth={2.2} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[14.5px] font-semibold text-white truncate">
            {dragging ? 'Drop it — captions start right away' : 'Drop a video to auto-caption it'}
          </span>
          <span className="block text-[12px] text-white/45 truncate">MP4, MOV, WebM, MKV{limit ? ` · ${limit}` : ''} · word-by-word animated captions</span>
        </span>
        <span className="hidden md:inline-flex shrink-0 h-9 px-4 items-center rounded-[11px] bg-white text-black text-[13px] font-semibold group-hover:bg-white/90 transition-colors">
          Browse
        </span>
      </div>

      <div className="sm:self-center">
        <StudioMenu />
      </div>
    </section>
  );
}
