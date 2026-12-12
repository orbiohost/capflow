'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Captions, Instagram, Loader2, RectangleVertical, Smartphone, Youtube } from 'lucide-react';
import { formatUploadLimit } from '@framity/shared';
import { toast } from '@/components/ui/dialogs';
import { db } from '@/features/studio/db';
import { newProject } from '@/features/studio/model';
import { cn } from '@/lib/cn';
import { TRANSCRIBE_ACCEPT } from '@/features/studio/formats';
import { dashboardApi } from '../api';

// One click: a blank Studio project in the shape the user posts to
const FORMATS = [
  { aspect: '9:16', label: 'Reel / Short', hint: 'Vertical', icon: Smartphone, w: 9, h: 16 },
  { aspect: '16:9', label: 'YouTube', hint: 'Landscape', icon: Youtube, w: 16, h: 9 },
  { aspect: '1:1', label: 'Square post', hint: 'Square', icon: Instagram, w: 1, h: 1 },
  { aspect: '4:5', label: 'Portrait post', hint: 'Portrait', icon: RectangleVertical, w: 4, h: 5 },
];

const CARD =
  'group relative flex flex-col justify-between h-[104px] sm:h-[112px] p-3.5 rounded-xl text-left outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-brand/60';
const ICON = 'w-8 h-8 rounded-lg flex items-center justify-center shrink-0';

/** The outline of a frame shape, top-right of each card. */
function Shape({ w, h, size = 16, dashed }) {
  const k = size / Math.max(w, h);
  return (
    <span
      aria-hidden
      className={cn('block rounded-[3px] border-[1.5px] border-current', dashed && 'border-dashed')}
      style={{ width: Math.round(w * k), height: Math.round(h * k) }}
    />
  );
}

function CardText({ title, hint }) {
  return (
    <span className="block min-w-0">
      <span className="block text-[13.5px] font-medium text-white truncate">{title}</span>
      <span className="block mt-0.5 text-[11.5px] text-white/45 truncate">{hint}</span>
    </span>
  );
}

/**
 * "Start new" on Home: auto-caption a video (click to browse, or drop a file anywhere on the
 * page), or start a blank Studio edit in one of the four post shapes.
 */
export function QuickStart({ onUpload }) {
  const router = useRouter();
  const inputRef = useRef(null);
  const [dragging, setDragging] = useState(false);
  const [plan, setPlan] = useState(null);
  const [creating, setCreating] = useState(null);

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

  const start = async (f) => {
    if (creating) return;
    setCreating(f.aspect);
    try {
      const doc = newProject({ name: `${f.label} edit`, aspect: f.aspect, resolution: '1080p', fps: 30 });
      await db.saveProject(doc);
      router.push(`/studio/${doc.id}`);
    } catch {
      setCreating(null); // couldn't save to this browser's storage; stay here so the user can retry
      toast.error("Couldn't create the project in this browser's storage");
    }
  };

  const browse = () => inputRef.current?.click();
  const limit = plan?.uploadLimitMb ? `Up to ${formatUploadLimit(plan.uploadLimitMb)}` : 'Video or audio';

  return (
    <section aria-labelledby="start-heading" className="mt-8">
      <h2 id="start-heading" className="mb-3 text-[15px] font-semibold text-white">
        Start new
      </h2>
      <input
        ref={inputRef}
        type="file"
        accept={TRANSCRIBE_ACCEPT}
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onUpload(file);
          e.target.value = '';
        }}
      />

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        {/* auto captions: the main action, so it carries the accent */}
        <button
          type="button"
          onClick={browse}
          className={cn(
            CARD,
            'col-span-2 sm:col-span-1 border',
            dragging
              ? 'border-dashed border-brand bg-brand/[0.08]'
              : 'border-white/[0.08] bg-[#171515] hover:bg-[#1d1b1a] hover:border-white/[0.14]',
          )}
        >
          <span className="flex items-start justify-between">
            <span className={cn(ICON, 'bg-brand text-white')}>
              <Captions className="w-[17px] h-[17px]" strokeWidth={2.2} />
            </span>
            <span className="text-white/25 group-hover:text-white/45 transition-colors">
              <Shape w={1} h={1} dashed />
            </span>
          </span>
          <CardText title={dragging ? 'Drop to start captions' : 'Auto-caption a video'} hint={`Drop or browse · ${limit}`} />
        </button>

        {FORMATS.map((f) => {
          const Icon = f.icon;
          return (
            <button
              key={f.aspect}
              type="button"
              onClick={() => start(f)}
              disabled={!!creating}
              className={cn(CARD, 'border border-white/[0.08] bg-[#171515] hover:bg-[#1d1b1a] hover:border-white/[0.14] disabled:opacity-60')}
            >
              <span className="flex items-start justify-between">
                <span className={cn(ICON, 'bg-white/[0.07] text-white/80 group-hover:text-white transition-colors')}>
                  {creating === f.aspect ? <Loader2 className="w-4 h-4 animate-spin" /> : <Icon className="w-[17px] h-[17px]" strokeWidth={2} />}
                </span>
                <span className="text-white/25 group-hover:text-white/45 transition-colors">
                  <Shape w={f.w} h={f.h} />
                </span>
              </span>
              <CardText title={f.label} hint={`${f.aspect} · ${f.hint}`} />
            </button>
          );
        })}
      </div>
    </section>
  );
}
