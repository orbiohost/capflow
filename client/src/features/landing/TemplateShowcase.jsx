'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight, Type } from 'lucide-react';
import { animationLabel, TEMPLATE_CATEGORIES, TEMPLATES } from '@framity/shared';
import { CaptionFontFaces } from '@/features/captions/CaptionText';
import { TemplatePreview } from '@/features/captions/TemplatePreview';
import { rememberTemplate } from '@/features/captions/pendingTemplate';

/**
 * Landing page "try the styles" section: pick a template, watch it play on a phone, type your
 * own line. Drawn by the same caption renderer as the editor, so the fonts and effects are real.
 */
export function TemplateShowcase() {
  const router = useRouter();
  const [category, setCategory] = useState(TEMPLATE_CATEGORIES[0].id);
  const inCategory = TEMPLATES.filter((t) => t.category === category);
  const [selectedId, setSelectedId] = useState(inCategory[0].id);
  const [customText, setCustomText] = useState('');
  const selected = TEMPLATES.find((t) => t.id === selectedId) ?? inCategory[0];

  const pickCategory = (id) => {
    setCategory(id);
    setSelectedId(TEMPLATES.find((t) => t.category === id).id);
  };

  const chooseSelected = () => {
    rememberTemplate(selected.id);
    router.push('/dashboard');
  };

  return (
    <section id="demo" className="py-24 px-4 scroll-mt-20 font-apple">
      <CaptionFontFaces />
      <div className="max-w-6xl mx-auto">
        <div className="text-center mb-8 sm:mb-10">
          <div className="text-[13px] font-semibold text-brand-soft">Live preview</div>
          <h2 className="mt-2 text-[34px] sm:text-[48px] leading-[1.05] font-bold tracking-[-0.035em] text-white">Pick a look. See it move.</h2>
          <p className="mt-4 text-white/55 text-[17px] max-w-2xl mx-auto">
            {TEMPLATES.length} caption templates for lyric videos, creators and Hindi content, drawn with the real fonts
            and effects your export uses.
          </p>

          <div className="mt-8 inline-flex flex-wrap justify-center gap-1 p-1 rounded-full glass text-[13px] font-medium">
            {TEMPLATE_CATEGORIES.map((c) => (
              <button
                key={c.id}
                onClick={() => pickCategory(c.id)}
                className={`h-9 px-4 rounded-full transition-all duration-300 ease-apple ${
                  category === c.id ? 'bg-white text-black' : 'text-white/60 hover:text-white'
                }`}
              >
                {c.emoji} {c.name}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Phone preview first on small screens */}
          <div className="lg:col-span-5 lg:order-2 flex flex-col items-center gap-4">
            <div className="w-[min(78vw,300px)] rounded-[2.4rem] p-[6px] bg-gradient-to-b from-white/25 to-white/5 shadow-[0_40px_80px_-20px_rgba(0,0,0,0.8)] [&>*]:rounded-[2rem] [&>*]:overflow-hidden bg-black">
              <TemplatePreview
                key={`${selected.id}:${customText}`}
                template={selected}
                sample={customText.trim() || undefined}
                play="always"
                className="w-full"
              >
                <div className="absolute top-3 left-3 right-3 z-30 flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <div className="w-6 h-6 rounded-full bg-white/20 backdrop-blur text-[9px] font-bold text-white flex items-center justify-center">
                      CF
                    </div>
                    <span className="text-[11px] font-semibold text-white/90 drop-shadow">@framity</span>
                  </div>
                  <span className="px-1.5 py-0.5 rounded bg-white/15 backdrop-blur text-[9px] font-semibold text-white/90">
                    {selected.style.fontFamily}
                  </span>
                </div>
              </TemplatePreview>
            </div>
            <div className="text-center max-w-[300px]">
              <div className="text-[17px] font-semibold tracking-tight text-white">{selected.name}</div>
              <div className="text-[13px] text-white/50 mt-0.5">{selected.description}</div>
              <div className="text-[11px] text-white/35 mt-1">
                {[...(selected.design ? [] : [animationLabel(selected.style.animation)]), ...selected.tags].join(' · ')}
              </div>
            </div>
            <button
              onClick={chooseSelected}
              className="inline-flex items-center gap-2 h-11 px-6 rounded-full text-[14px] font-semibold bg-brand-gradient shadow-brand text-white hover:brightness-110 active:scale-[0.98] transition-all"
            >
              Use {selected.name} <ArrowRight className="w-4 h-4" />
            </button>
          </div>

          <div className="lg:col-span-7 lg:order-1 space-y-4">
            <label className="relative block">
              <Type className="w-3.5 h-3.5 text-white/40 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={customText}
                onChange={(e) => setCustomText(e.target.value.slice(0, 60))}
                placeholder="Type your own lyric or line…"
                className="w-full h-11 pl-8 pr-3 text-[14px] rounded-xl bg-white/[0.06] border border-white/[0.08] text-white placeholder-white/30 focus:outline-none focus:border-brand/70 focus:ring-4 focus:ring-brand/15"
              />
            </label>

            <div className="grid grid-cols-3 sm:grid-cols-4 gap-2.5">
              {inCategory.map((template) => (
                <button
                  key={template.id}
                  onClick={() => setSelectedId(template.id)}
                  className={`text-left rounded-2xl overflow-hidden border transition-all ${
                    template.id === selected.id
                      ? 'border-brand ring-2 ring-brand/50'
                      : 'border-white/[0.08] hover:border-white/25'
                  }`}
                >
                  <TemplatePreview
                    template={template}
                    sample={template.sample.split(/\s+/).slice(0, 2).join(' ')}
                    play="hover"
                    aspect={1}
                    zoom={3.4}
                    centered
                    fit
                    className="w-full"
                  />
                  <div className="px-2.5 py-2 bg-black/70 text-[11px] sm:text-[12px] font-medium text-white truncate">
                    {template.name}
                  </div>
                </button>
              ))}
            </div>

            <Link href="/templates" className="inline-flex items-center gap-1.5 text-[14px] font-semibold text-brand-soft hover:text-brand-amber">
              Browse all {TEMPLATES.length} templates <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
