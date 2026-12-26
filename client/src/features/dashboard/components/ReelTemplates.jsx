'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight, Clapperboard, Layers, Loader2, Music2, Pencil } from 'lucide-react';
import { useAuth } from '@/components/AuthProvider';
import { toast } from '@/components/ui/dialogs';
import { projectFromTemplate, reelTemplatesApi } from '@/features/reelTemplates/api';
import { cn } from '@/lib/cn';

/** The card picture: the admin's cover, the length and the hashtag. */
function Cover({ tpl, progress }) {
  return (
    <div className="relative aspect-[9/16] rounded-xl overflow-hidden border border-white/[0.08] bg-[#221f1e]">
      {tpl.cover ? (
        <img src={tpl.cover} alt="" loading="lazy" className="absolute inset-0 w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.04]" />
      ) : (
        <div className="absolute inset-0 flex items-center justify-center text-white/25">
          <Clapperboard className="w-8 h-8" />
        </div>
      )}
      <div className="absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-black/60 to-transparent" />
      <span className="absolute right-2 top-2 h-5 px-1.5 rounded-md bg-black/50 backdrop-blur text-[10px] font-medium text-white/90 tabular-nums leading-5">{tpl.seconds}s</span>
      {tpl.tag && <span className="absolute left-2 bottom-2 right-2 truncate text-[10.5px] font-medium text-white/85">{tpl.tag}</span>}
      {progress != null && (
        <div className="absolute inset-0 bg-black/55 flex flex-col items-center justify-center gap-2 px-3">
          <Loader2 className="w-5 h-5 animate-spin text-white" />
          <div className="w-full h-1 rounded-full bg-white/15 overflow-hidden">
            <div className="h-full bg-brand transition-[width]" style={{ width: `${Math.round(progress * 100)}%` }} />
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Reel templates the admin published. `variant`: 'row' for Home (hidden while there are none,
 * with a link to the page), 'page' for Library → Reel templates (descriptions and a note on sounds).
 */
export function ReelTemplates({ variant = 'row' }) {
  const router = useRouter();
  const [templates, setTemplates] = useState(null);
  const [failed, setFailed] = useState(false);
  const isAdmin = useAuth().user?.role === 'admin';
  const [opening, setOpening] = useState(null); // { id, mode, progress }
  const page = variant === 'page';

  const load = useCallback(() => {
    setFailed(false);
    reelTemplatesApi.list().then(setTemplates).catch(() => setFailed(true));
  }, []);
  useEffect(load, [load]);

  const open = async (tpl, mode) => {
    if (opening) return;
    setOpening({ id: tpl.id, mode, progress: 0 });
    try {
      const doc = await projectFromTemplate(tpl.id, {
        name: tpl.name,
        onProgress: (_label, fraction) => setOpening((o) => o && { ...o, progress: fraction ?? o.progress }),
      });
      router.push(`/studio/${doc.id}?mode=${mode}`);
    } catch (e) {
      setOpening(null);
      toast.error(e.message || "Couldn't open this template");
    }
  };

  if (!page && !templates?.length) return null;
  const shown = page ? templates || [] : templates.slice(0, 5);
  const button = 'inline-flex items-center justify-center gap-1.5 h-8 rounded-lg text-[12.5px] font-semibold transition outline-none focus-visible:ring-2 focus-visible:ring-brand/60 disabled:opacity-60';

  return (
    <section aria-labelledby={page ? undefined : 'reel-templates-heading'} className={page ? '' : 'mt-9'}>
      {!page && (
        <div className="mb-3 flex items-end justify-between gap-3">
          <div>
            <h2 id="reel-templates-heading" className="text-[15px] font-semibold text-white">
              Reel templates
            </h2>
            <p className="mt-0.5 text-[12.5px] text-white/45">Start from a trending format. Drop in your clips, everything stays editable.</p>
          </div>
          <Link href="/reel-templates" className="shrink-0 inline-flex items-center gap-1 text-[12.5px] font-medium text-white/60 hover:text-white transition-colors">
            See all <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      )}

      {page && templates === null && !failed && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
          {Array.from({ length: 5 }, (_, i) => (
            <div key={i} className="rounded-2xl p-2 bg-[#171515] border border-white/[0.06]">
              <div className="aspect-[9/16] rounded-xl bg-white/[0.04] animate-pulse" />
              <div className="mt-2.5 h-3 w-3/4 rounded bg-white/[0.06]" />
            </div>
          ))}
        </div>
      )}
      {page && failed && (
        <div role="alert" className="rounded-2xl border border-white/[0.1] py-16 text-center">
          <p className="text-[13.5px] font-medium text-white/80">The templates could not be loaded</p>
          <button type="button" onClick={load} className={cn(button, 'mt-4 px-4 bg-white/[0.08] text-white hover:bg-white/[0.12]')}>Try again</button>
        </div>
      )}
      {page && templates?.length === 0 && (
        <div className="rounded-2xl border border-dashed border-white/[0.1] py-16 text-center">
          <Clapperboard className="w-7 h-7 mx-auto text-white/25" />
          <p className="mt-3 text-[13.5px] font-medium text-white/70">No reel templates yet</p>
          <p className="mt-1 text-[12.5px] text-white/40">New trending templates show up here.</p>
          {isAdmin && <Link href="/admin/reel-templates" className={cn(button, 'mt-4 px-4 bg-white/[0.08] text-white hover:bg-white/[0.12]')}>Publish templates in Admin</Link>}
        </div>
      )}

      <div className={cn('grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5', page ? 'gap-4' : 'gap-3')}>
        {shown.map((tpl) => {
          const busy = opening?.id === tpl.id;
          return (
            <article key={tpl.id} className="group flex flex-col rounded-2xl p-2 bg-[#171515] border border-white/[0.08] hover:border-white/[0.14] transition-colors">
              <button type="button" onClick={() => open(tpl, 'basic')} disabled={!!opening} className="text-left outline-none rounded-xl focus-visible:ring-2 focus-visible:ring-brand/60" aria-label={`Use ${tpl.name}`}>
                <Cover tpl={tpl} progress={busy ? opening.progress : null} />
              </button>
              <div className="px-1 pt-2.5 flex-1 flex flex-col">
                <h3 className="text-[13px] font-semibold text-white leading-snug line-clamp-2">{tpl.name}</h3>
                <p className="mt-0.5 text-[11.5px] text-white/45">
                  {tpl.slots ? `${tpl.slots} clip${tpl.slots === 1 ? '' : 's'} · ` : ''}
                  {tpl.aspect}
                </p>
                {page && tpl.description && <p className="mt-1.5 text-[12px] leading-relaxed text-white/55 line-clamp-3">{tpl.description}</p>}
                <div className="mt-auto pt-2.5 grid grid-cols-2 gap-1.5">
                  <button type="button" disabled={!!opening} onClick={() => open(tpl, 'basic')} className={cn(button, 'bg-brand text-white hover:brightness-110')}>
                    {busy && opening.mode === 'basic' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Pencil className="w-3.5 h-3.5" />}
                    Edit
                  </button>
                  <button
                    type="button"
                    disabled={!!opening}
                    onClick={() => open(tpl, 'advanced')}
                    title="Open in the Advanced editor (layer timeline, keyframes, effects)"
                    className={cn(button, 'bg-white/[0.06] text-white/85 hover:bg-white/[0.1] hover:text-white border border-white/[0.08]')}
                  >
                    {busy && opening.mode === 'advanced' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Layers className="w-3.5 h-3.5" />}
                    Advanced
                  </button>
                </div>
              </div>
            </article>
          );
        })}
      </div>

      {page && templates?.length > 0 && (
        <p className="mt-6 flex items-start gap-2 text-[12.5px] text-white/45 max-w-2xl">
          <Music2 className="w-4 h-4 mt-px shrink-0 text-white/35" />
          Drop your clips onto the striped placeholders. Where a template has a sound slot on the audio track, drop your sound (or a saved reel whose sound you want) onto it.
        </p>
      )}
    </section>
  );
}
