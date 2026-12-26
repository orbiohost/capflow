'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ChevronLeft, Copy, EyeOff, MoreHorizontal, Pencil, Plus, Search, Trash2, UploadCloud } from 'lucide-react';
import { TEMPLATE_CATEGORIES } from '@framity/shared';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { CaptionFontFaces } from '@/features/captions/CaptionText';
import { Badge, Button, ErrorNote, PageHeader, Spinner } from '@/features/admin/components/ui';
import { fmtDateTime } from '@/features/admin/api';
import { designsApi } from '@/features/design-studio/api';
import { DesignPreview } from '@/features/motion/DesignPreview';
import { cn } from '@/lib/cn';

const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'published', label: 'Live' },
  { id: 'draft', label: 'Drafts' },
  { id: 'archived', label: 'Unpublished' },
];

function Status({ d }) {
  if (d.status === 'published') {
    return d.hasUnpublishedChanges ? <Badge tone="amber">Live v{d.version} · edited</Badge> : <Badge tone="emerald">Live v{d.version}</Badge>;
  }
  if (d.status === 'archived') return <Badge>Unpublished</Badge>;
  return <Badge>Draft</Badge>;
}

export default function CaptionDesignsPage() {
  const router = useRouter();
  const [designs, setDesigns] = useState(null);
  const [error, setError] = useState(null);
  const [filter, setFilter] = useState('all');
  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState(false);

  const reload = () => designsApi.list().then(setDesigns).catch((e) => setError(e.message));
  useEffect(() => { reload(); }, []);

  const run = async (fn) => {
    setError(null);
    try {
      await fn();
      await reload();
    } catch (e) {
      setError(e.message);
    }
  };

  const create = async () => {
    setCreating(true);
    try {
      const d = await designsApi.create({ meta: { name: 'Untitled style' } });
      router.push(`/admin/design-studio/captions/${d.id}`);
    } catch (e) {
      setError(e.message);
      setCreating(false);
    }
  };

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (designs || []).filter((d) => (filter === 'all' || d.status === filter) && (!q || [d.name, d.description, ...(d.tags || [])].join(' ').toLowerCase().includes(q)));
  }, [designs, filter, query]);

  const counts = useMemo(() => Object.fromEntries(FILTERS.map((f) => [f.id, (designs || []).filter((d) => f.id === 'all' || d.status === f.id).length])), [designs]);

  return (
    <>
      <CaptionFontFaces />
      <Link href="/admin/design-studio" className="inline-flex items-center gap-1 text-[12.5px] text-white/45 hover:text-white mb-3 max-lg:py-2.5 max-lg:-mt-2.5 max-lg:mb-1">
        <ChevronLeft className="w-3.5 h-3.5" /> Design Studio
      </Link>
      <PageHeader
        title="Caption styles"
        subtitle="Live styles appear in the template picker for every user. Edits are saved as a draft until you publish them again."
        actions={
          <Button variant="brand" onClick={create} disabled={creating}>
            <Plus className="w-4 h-4" /> New caption style
          </Button>
        }
      />

      <div className="flex flex-col sm:flex-row sm:items-center gap-3 mb-5">
        <div className="flex p-0.5 rounded-[10px] bg-white/[0.05] w-fit max-w-full overflow-x-auto scrollbar-none">
          {FILTERS.map((f) => (
            <button key={f.id} onClick={() => setFilter(f.id)} className={cn('h-8 max-lg:h-9 shrink-0 px-3 rounded-[8px] text-[12.5px] font-medium flex items-center gap-1.5', filter === f.id ? 'bg-white/[0.11] text-white' : 'text-white/50 hover:text-white/80')}>
              {f.label}
              <span className="text-[11px] text-white/35 tabular-nums">{counts[f.id] ?? 0}</span>
            </button>
          ))}
        </div>
        <div className="relative sm:ml-auto sm:w-64">
          <Search className="w-3.5 h-3.5 text-white/35 absolute left-3 top-1/2 -translate-y-1/2" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search styles" className="w-full h-9 pl-8 pr-3 rounded-[10px] bg-white/[0.04] border border-white/[0.08] text-[13px] text-white placeholder-white/30 outline-none focus:border-brand/60" />
        </div>
      </div>

      <ErrorNote>{error}</ErrorNote>

      {!designs ? (
        <Spinner />
      ) : !designs.length ? (
        <div className="rounded-[18px] border border-dashed border-white/[0.12] py-16 px-6 text-center">
          <h2 className="text-[15px] font-semibold text-white">No caption styles yet</h2>
          <p className="text-[13px] text-white/45 mt-1.5 max-w-md mx-auto">
            Start from a bold outlined base with a spoken-word highlight, then add word styles, plates and motion.
          </p>
          <Button variant="brand" className="mt-5" onClick={create} disabled={creating}><Plus className="w-4 h-4" /> Create the first style</Button>
        </div>
      ) : (
        <div className="grid gap-3 sm:gap-4 grid-cols-2 md:grid-cols-3 xl:grid-cols-4 mt-1">
          {visible.map((d) => (
            <div key={d.id} className="group rounded-[16px] overflow-hidden bg-white/[0.03] border border-white/[0.07] hover:border-white/[0.14] transition-colors">
              <Link href={`/admin/design-studio/captions/${d.id}`} className="block">
                {d.design ? (
                  <DesignPreview design={d.design} mood={d.mood} aspect={4 / 5} zoom={2.6} play="hover" className="w-full" />
                ) : (
                  <div className="aspect-[4/5] flex items-center justify-center text-[12px] text-rose-300/70">Design can't be read</div>
                )}
              </Link>
              <div className="p-3 flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <div className="text-[13px] font-semibold text-white truncate">{d.name}</div>
                  <div className="text-[11.5px] text-white/40 truncate mt-0.5">
                    {TEMPLATE_CATEGORIES.find((c) => c.id === d.category)?.name || d.category} · {fmtDateTime(d.updatedAt)}
                  </div>
                  <div className="mt-2"><Status d={d} /></div>
                </div>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button className="w-7 h-7 max-lg:w-10 max-lg:h-10 max-lg:-mr-2 max-lg:-mt-2 shrink-0 rounded-[8px] flex items-center justify-center text-white/45 hover:text-white hover:bg-white/[0.07]" aria-label={`Actions for ${d.name}`}>
                      <MoreHorizontal className="w-4 h-4" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-48">
                    <DropdownMenuItem onSelect={() => router.push(`/admin/design-studio/captions/${d.id}`)}><Pencil className="w-4 h-4" /> Edit</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => run(() => designsApi.duplicate(d.id))}><Copy className="w-4 h-4" /> Duplicate</DropdownMenuItem>
                    {(d.status !== 'published' || d.hasUnpublishedChanges) && (
                      <DropdownMenuItem onSelect={() => run(() => designsApi.publish(d.id))}><UploadCloud className="w-4 h-4" /> {d.status === 'published' ? 'Publish changes' : 'Publish'}</DropdownMenuItem>
                    )}
                    {d.status === 'published' && (
                      <DropdownMenuItem onSelect={() => run(() => designsApi.unpublish(d.id))}><EyeOff className="w-4 h-4" /> Unpublish</DropdownMenuItem>
                    )}
                    {d.status !== 'published' && (
                      <>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          destructive
                          onSelect={() => { if (window.confirm(`Delete “${d.name}”? This can't be undone.`)) run(() => designsApi.remove(d.id)); }}
                        >
                          <Trash2 className="w-4 h-4" /> Delete
                        </DropdownMenuItem>
                      </>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </div>
          ))}
          {!visible.length && <p className="col-span-full text-center text-[13px] text-white/40 py-10">No styles match.</p>}
        </div>
      )}
    </>
  );
}
