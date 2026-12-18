'use client';

import { useMemo, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { ArrowRight, Search, X } from 'lucide-react';
import { animationLabel, TEMPLATE_CATEGORIES, TEMPLATES } from '@framity/shared';
import { cn } from '@/lib/cn';
import { CaptionFontFaces } from '@/features/captions/CaptionText';
import { TemplatePreview } from '@/features/captions/TemplatePreview';

const CATEGORIES = [{ id: 'all', name: 'All', emoji: '✨' }, ...TEMPLATE_CATEGORIES];
const countFor = (id) => (id === 'all' ? TEMPLATES.length : TEMPLATES.filter((t) => t.category === id).length);

// In-app template picker. onChoose gets the template; the caller decides what happens next.
export function TemplatesDialog({ open, onOpenChange, onChoose }) {
  const [category, setCategory] = useState('all');
  const [search, setSearch] = useState('');

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return TEMPLATES.filter(
      (t) =>
        (category === 'all' || t.category === category) &&
        (!q ||
          [t.name, t.description, t.style.fontFamily, animationLabel(t.style.animation), ...t.tags]
            .join(' ')
            .toLowerCase()
            .includes(q)),
    );
  }, [category, search]);

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[80] bg-black/60 backdrop-blur-sm data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed left-1/2 top-1/2 z-[81] -translate-x-1/2 -translate-y-1/2 w-[min(1120px,calc(100vw-1.5rem))] h-[min(780px,calc(100dvh-1.5rem))] flex flex-col glass-menu rounded-[24px] overflow-hidden font-apple text-white outline-none data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-[0.97]"
        >
          {open && <CaptionFontFaces />}

          {/* header: title, search, close */}
          <div className="shrink-0 flex items-center gap-3 px-5 sm:px-6 h-16 border-b border-white/[0.07]">
            <Dialog.Title className="text-[17px] font-semibold tracking-[-0.01em] whitespace-nowrap">Caption templates</Dialog.Title>
            <label className="relative ml-auto w-full max-w-[280px]">
              <Search className="w-4 h-4 text-white/40 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search styles, fonts…"
                className="w-full h-9 pl-9 pr-3 text-[13px] rounded-[10px] bg-white/[0.06] border border-white/[0.07] text-white placeholder-white/35 outline-none focus:border-brand/60 focus:ring-4 focus:ring-brand/15"
              />
            </label>
            <Dialog.Close
              aria-label="Close"
              className="p-2 -mr-2 rounded-lg text-white/50 hover:text-white hover:bg-white/[0.07] transition-colors"
            >
              <X className="w-[18px] h-[18px]" />
            </Dialog.Close>
          </div>

          <div className="flex-1 min-h-0 flex flex-col sm:flex-row">
            {/* categories: a side rail on desktop, chips on phones */}
            <nav className="shrink-0 sm:w-52 flex sm:flex-col gap-1 p-3 overflow-x-auto scrollbar-none border-b sm:border-b-0 sm:border-r border-white/[0.07]">
              {CATEGORIES.map((c) => (
                <button
                  key={c.id}
                  onClick={() => setCategory(c.id)}
                  className={cn(
                    'shrink-0 flex items-center gap-2.5 px-3 py-2 rounded-[10px] text-[13.5px] text-left transition-colors',
                    category === c.id ? 'bg-white/[0.11] text-white font-medium' : 'text-white/60 hover:text-white hover:bg-white/[0.05]',
                  )}
                >
                  <span className="text-[15px] leading-none">{c.emoji}</span>
                  <span className="flex-1 whitespace-nowrap">{c.name}</span>
                  <span className="text-[11.5px] text-white/35 tabular-nums">{countFor(c.id)}</span>
                </button>
              ))}
            </nav>

            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-5">
              {visible.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center text-white/50 text-sm gap-3">
                  No templates match “{search}”.
                  <button onClick={() => setSearch('')} className="text-brand-soft hover:underline">
                    Clear search
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-4">
                  {visible.map((template) => (
                    <button
                      key={template.id}
                      onClick={() => onChoose(template)}
                      className="group text-left rounded-[16px] outline-none focus-visible:ring-2 focus-visible:ring-brand/70"
                    >
                      <div className="relative rounded-[14px] overflow-hidden ring-1 ring-white/[0.07] group-hover:ring-white/25 transition-all duration-300 ease-apple">
                        <TemplatePreview template={template} play="hover" className="w-full" />
                        <div className="absolute inset-x-0 bottom-0 z-30 p-2.5 flex justify-center opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 group-focus-visible:opacity-100 group-focus-visible:translate-y-0 transition-all duration-200">
                          <span className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-full bg-brand-gradient text-[12.5px] font-semibold shadow-lg">
                            Use template <ArrowRight className="w-3.5 h-3.5" />
                          </span>
                        </div>
                      </div>
                      <div className="px-1 pt-2.5">
                        <div className="text-[13.5px] font-semibold text-white truncate">{template.name}</div>
                        <div className="text-[11.5px] text-white/45 truncate">
                          {template.design ? template.tags.slice(0, 2).join(' · ') : `${template.style.fontFamily} · ${animationLabel(template.style.animation)}`}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
