'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight, Search, Sparkles, Type } from 'lucide-react';
import { animationLabel, TEMPLATE_CATEGORIES, TEMPLATES } from '@capflow/shared';
import { CaptionFontFaces } from '@/features/captions/CaptionText';
import { TemplatePreview } from '@/features/captions/TemplatePreview';
import { rememberTemplate } from '@/features/captions/pendingTemplate';

const CATEGORIES = [{ id: 'all', name: 'All templates', emoji: '✨' }, ...TEMPLATE_CATEGORIES];
const TAGS = ['All', ...[...new Set(TEMPLATES.flatMap((t) => t.tags))].sort()];

export function TemplatesPageClient({ initialCategory = 'all' }) {
  const router = useRouter();
  const [category, setCategory] = useState(CATEGORIES.some((c) => c.id === initialCategory) ? initialCategory : 'all');
  const [tag, setTag] = useState('All');
  const [search, setSearch] = useState('');
  const [customText, setCustomText] = useState('');

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return TEMPLATES.filter(
      (t) =>
        (category === 'all' || t.category === category) &&
        (tag === 'All' || t.tags.includes(tag)) &&
        (!q ||
          [t.name, t.description, t.style.fontFamily, animationLabel(t.style.animation), ...t.tags]
            .join(' ')
            .toLowerCase()
            .includes(q)),
    );
  }, [category, tag, search]);

  const current = CATEGORIES.find((c) => c.id === category);

  const chooseTemplate = (template) => {
    rememberTemplate(template.id);
    router.push('/dashboard');
  };

  return (
    <div className="min-h-screen bg-ink text-white font-apple">
      <CaptionFontFaces />

      <header className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-10 sm:pt-14 pb-6">
        <span className="text-[13px] font-semibold text-brand-soft">Caption templates</span>
        <h1 className="mt-3 text-[40px] sm:text-[60px] leading-[1.02] font-bold tracking-[-0.045em] text-white">
          {category === 'all' ? 'Captions with personality' : `${current.emoji} ${current.name}`}
        </h1>
        <p className="mt-5 max-w-2xl text-[17px] text-white/55 leading-relaxed">
          {category === 'all'
            ? `${TEMPLATES.length} hand-made looks for song lyrics, creators and Hindi videos. Every preview is drawn by the same engine that burns captions into your export, so what you see is what you get.`
            : current.description}
        </p>
      </header>

      <div className="sticky top-16 z-20 bg-[rgba(11,9,8,0.75)] backdrop-blur-2xl backdrop-saturate-150 border-y border-white/[0.06]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3 space-y-3">
          <div className="flex gap-2 overflow-x-auto scrollbar-none">
            {CATEGORIES.map((c) => {
              const count = c.id === 'all' ? TEMPLATES.length : TEMPLATES.filter((t) => t.category === c.id).length;
              return (
                <button
                  key={c.id}
                  onClick={() => setCategory(c.id)}
                  className={`shrink-0 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold border transition-colors ${
                    category === c.id
                      ? 'bg-white text-black border-white'
                      : 'bg-white/[0.05] text-white/70 border-white/[0.08] hover:border-white/25 hover:text-white'
                  }`}
                >
                  <span>{c.emoji}</span>
                  {c.name}
                  <span className={category === c.id ? 'text-black/45' : 'text-white/35'}>{count}</span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-col md:flex-row gap-2">
            <label className="relative flex-1">
              <Type className="w-3.5 h-3.5 text-white/40 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={customText}
                onChange={(e) => setCustomText(e.target.value.slice(0, 80))}
                placeholder="Type your own lyric or line to try it on every template…"
                className="w-full pl-8 pr-3 py-2 text-sm rounded-xl bg-white/[0.05] border border-white/[0.08] text-white placeholder-white/30 focus:outline-none focus:border-brand/70 focus:ring-4 focus:ring-brand/15"
              />
            </label>
            <label className="relative md:w-72">
              <Search className="w-3.5 h-3.5 text-white/40 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search: neon, script, karaoke…"
                className="w-full pl-8 pr-3 py-2 text-sm rounded-xl bg-white/[0.05] border border-white/[0.08] text-white placeholder-white/30 focus:outline-none focus:border-brand/70 focus:ring-4 focus:ring-brand/15"
              />
            </label>
          </div>

          <div className="flex gap-1.5 overflow-x-auto scrollbar-none">
            {TAGS.map((t) => (
              <button
                key={t}
                onClick={() => setTag(t)}
                className={`shrink-0 px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors ${
                  tag === t ? 'bg-brand-gradient text-white' : 'bg-white/[0.04] text-white/55 border border-white/[0.08] hover:text-white'
                }`}
              >
                {t}
              </button>
            ))}
          </div>
        </div>
      </div>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 pb-24">
        {visible.length === 0 ? (
          <div className="py-24 text-center text-white/55 text-sm">
            No templates match. <button onClick={() => { setSearch(''); setTag('All'); }} className="text-brand-soft underline">Clear filters</button>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-5">
            {visible.map((template) => (
              <article
                key={template.id}
                className="group rounded-2xl overflow-hidden border border-white/[0.07] bg-white/[0.03] hover:border-white/20 hover:-translate-y-0.5 transition-all duration-300 ease-apple flex flex-col"
              >
                <TemplatePreview template={template} sample={customText.trim() || undefined} play="view" className="w-full">
                  <span className="absolute top-2 left-2 z-30 px-2 py-0.5 rounded-full bg-black/55 backdrop-blur text-[10px] font-semibold text-white/90">
                    {CATEGORIES.find((c) => c.id === template.category)?.emoji} {template.style.fontFamily}
                  </span>
                </TemplatePreview>
                <div className="p-3 flex-1 flex flex-col gap-2">
                  <div>
                    <h2 className="text-sm font-bold text-white">{template.name}</h2>
                    <p className="text-[11px] text-white/55 leading-snug mt-0.5 line-clamp-2">{template.description}</p>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {template.tags.map((t) => (
                      <span key={t} className="px-1.5 py-0.5 rounded-md bg-white/[0.05] border border-white/[0.07] text-[10px] text-white/50">
                        {t}
                      </span>
                    ))}
                  </div>
                  <button
                    onClick={() => chooseTemplate(template)}
                    className="mt-auto w-full py-2 rounded-lg text-xs font-semibold bg-brand-gradient hover:brightness-110 text-white flex items-center justify-center gap-1.5 transition-colors"
                  >
                    Use this template <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}

        <div className="mt-16 p-6 sm:p-8 rounded-3xl border border-white/[0.08] bg-gradient-to-br from-brand/15 via-brand-pink/10 to-transparent text-center">
          <Sparkles className="w-6 h-6 text-brand-amber mx-auto" />
          <h2 className="mt-3 text-xl sm:text-2xl font-extrabold text-white">Make any template your own</h2>
          <p className="mt-2 text-sm text-white/55 max-w-xl mx-auto">
            In the editor you can change the font, colours, outline, glow, box, animation and position of any template,
            drag captions anywhere on the video, and save your own presets.
          </p>
          <Link
            href="/dashboard"
            className="mt-5 inline-flex items-center gap-2 px-5 py-2.5 rounded-full text-sm font-semibold bg-white text-black hover:bg-white/90"
          >
            Open the studio <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      </main>
    </div>
  );
}
