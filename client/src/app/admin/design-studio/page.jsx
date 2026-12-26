'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { Card, PageHeader } from '@/features/admin/components/ui';
import { designsApi } from '@/features/design-studio/api';
import { DESIGN_TOOLS } from '@/features/design-studio/tools';

export default function DesignStudioPage() {
  const [counts, setCounts] = useState(null);

  useEffect(() => {
    designsApi.list().then((list) => setCounts({
      captions: { total: list.length, live: list.filter((d) => d.status === 'published').length },
    })).catch(() => setCounts({}));
  }, []);

  return (
    <>
      <PageHeader
        title="Design Studio"
        subtitle="Visual editors for the looks your users apply with one click. Everything here is drawn by one motion engine, so the editor preview, the user's preview and the export always match."
      />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {DESIGN_TOOLS.map((tool) => {
          const Icon = tool.icon;
          const c = counts?.[tool.id];
          return (
            <Link key={tool.id} href={tool.href} className="group min-w-0">
              <Card className="h-full p-5 transition-colors group-hover:bg-white/[0.05] group-hover:border-white/[0.12]">
                <div className="flex items-start gap-3">
                  <span className="w-10 h-10 rounded-[11px] bg-white/[0.07] flex items-center justify-center shrink-0">
                    <Icon className="w-5 h-5 text-white/80" strokeWidth={1.9} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <h2 className="text-[15px] font-semibold text-white">{tool.name}</h2>
                      <ArrowRight className="w-4 h-4 text-white/30 group-hover:text-white/70 group-hover:translate-x-0.5 transition-all ml-auto" />
                    </div>
                    <p className="text-[12.5px] text-white/50 mt-1 leading-relaxed">{tool.description}</p>
                  </div>
                </div>
                <div className="mt-4 pt-3.5 border-t border-white/[0.06] flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[12px]">
                  <span className="text-white/45">
                    <span className="text-white font-semibold tabular-nums">{c ? c.total : '–'}</span> designs
                  </span>
                  <span className="text-white/45">
                    <span className="text-emerald-300 font-semibold tabular-nums">{c ? c.live : '–'}</span> live
                  </span>
                  <span className="max-sm:basis-full sm:ml-auto min-w-0 text-white/30 sm:truncate">{tool.usedIn.join(' · ')}</span>
                </div>
              </Card>
            </Link>
          );
        })}
      </div>
    </>
  );
}
