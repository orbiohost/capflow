'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { Cloud, Cpu, Download, ExternalLink, HardDrive, Laptop, MemoryStick, Search, Server, Zap } from 'lucide-react';
import { DEVICE_WORK, RESOURCES, SERVER_WORK } from '@/features/admin/deviceWork';
import { Card, PageHeader, Segmented, Stat } from '@/features/admin/components/ui';
import { cn } from '@/lib/cn';

const RES_STYLE = {
  gpu: { icon: Zap, cls: 'bg-brand/[0.14] text-brand-soft' },
  cpu: { icon: Cpu, cls: 'bg-[rgba(90,180,255,0.13)] text-[#8cc8ff]' }, // literal blue: the theme maps sky/cyan to brand colours
  memory: { icon: MemoryStick, cls: 'bg-white/[0.07] text-white/70' },
  storage: { icon: HardDrive, cls: 'bg-emerald-400/[0.12] text-emerald-300' },
  download: { icon: Download, cls: 'bg-amber-400/[0.13] text-amber-300' },
};

function ResourceChip({ id }) {
  const { icon: Icon, cls } = RES_STYLE[id];
  return (
    <span title={RESOURCES[id].hint} className={cn('inline-flex items-center gap-1 h-6 px-2 rounded-full text-[11.5px] font-medium whitespace-nowrap', cls)}>
      <Icon className="w-3 h-3" strokeWidth={2.4} />
      {RESOURCES[id].label}
    </span>
  );
}

/**
 * Admin -> On-device processing: everything CapFlow runs on users' own computers and phones
 * (GPU, CPU, memory, storage), next to what still runs on the servers. Read-only, from
 * features/admin/deviceWork.js.
 */
export default function AdminDevicePage() {
  const [filter, setFilter] = useState('all');
  const [query, setQuery] = useState('');

  const all = DEVICE_WORK.flatMap((g) => g.items);
  const count = (r) => all.filter((i) => i.uses.includes(r)).length;
  const models = all.filter((i) => i.uses.includes('download') && !i.uses.includes('storage'));

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    return DEVICE_WORK.map((g) => ({
      ...g,
      items: g.items.filter(
        (i) => (filter === 'all' || i.uses.includes(filter)) && (!q || `${i.name} ${i.what} ${i.tech}`.toLowerCase().includes(q)),
      ),
    })).filter((g) => g.items.length);
  }, [filter, query]);

  return (
    <div className="max-w-5xl">
      <PageHeader
        title="On-device processing"
        subtitle="What CapFlow runs on your users' own computers and phones. This work costs you nothing per use: it never reaches your servers or your GPU bill."
        actions={
          <Link href="/lab/device" target="_blank" className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-[11px] text-[13px] font-semibold text-white/80 hover:text-white bg-white/[0.06] border border-white/[0.08]">
            <Laptop className="w-4 h-4" /> Test a device <ExternalLink className="w-3.5 h-3.5 opacity-60" />
          </Link>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
        <Stat icon={Laptop} tone="brand" label="Runs on the device" value={all.length} hint={`features, vs ${SERVER_WORK.length} on servers`} />
        <Stat icon={Zap} tone="brand" label="Use the GPU" value={count('gpu')} hint="WebGL2, WebCodecs, on-device AI" />
        <Stat icon={Cpu} tone="cyan" label="Use the CPU" value={count('cpu')} hint="JavaScript, WebAssembly, Web Audio" />
        <Stat icon={HardDrive} tone="emerald" label="Store on the device" value={count('storage')} hint={`${models.length} AI models cached after first use`} />
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center gap-3 mb-5">
        <Segmented
          value={filter}
          onChange={setFilter}
          options={[['all', 'Everything'], ['gpu', 'GPU'], ['cpu', 'CPU'], ['storage', 'Storage'], ['download', 'AI models']]}
        />
        <label className="relative flex-1 sm:max-w-xs sm:ml-auto">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-white/35" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search features"
            aria-label="Search features"
            className="w-full h-9 pl-9 pr-3 rounded-[10px] bg-white/[0.04] border border-white/[0.08] text-[13.5px] text-white placeholder-white/30 focus:outline-none focus:border-brand/60 focus:ring-2 focus:ring-brand/20"
          />
        </label>
      </div>

      <div className="space-y-5">
        {groups.map((g) => (
          <Card key={g.area} title={g.area} actions={<span className="text-[12px] text-white/40 tabular-nums">{g.items.length}</span>}>
            <ul className="divide-y divide-white/[0.05]">
              {g.items.map((i) => (
                <li key={i.name} className="px-5 py-4 grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_minmax(0,0.85fr)] gap-x-6 gap-y-2.5">
                  <div className="min-w-0">
                    <div className="text-[14px] font-semibold text-white">{i.name}</div>
                    <p className="text-[13px] text-white/55 mt-0.5 leading-snug">{i.what}</p>
                    <div className="flex flex-wrap gap-1.5 mt-2.5">
                      {i.uses.map((r) => <ResourceChip key={r} id={r} />)}
                    </div>
                  </div>
                  <dl className="text-[12.5px] space-y-1.5 min-w-0">
                    <Row label="Built on">{i.tech}</Row>
                    {i.size && <Row label="Download">{i.size}</Row>}
                    {i.fallback && i.fallback !== '—' && <Row label="Weaker devices">{i.fallback}</Row>}
                    <Row label="Code"><code className="text-[11.5px] text-white/45 break-all">{i.code}</code></Row>
                  </dl>
                </li>
              ))}
            </ul>
          </Card>
        ))}
        {!groups.length && <p className="py-12 text-center text-[13px] text-white/40">Nothing matches “{query.trim()}”.</p>}

        <Card
          title="Runs on your servers"
          description="For comparison: the work that still uses your servers and cloud GPUs, and shows up in the cost calculator."
          actions={<Server className="w-4 h-4 text-white/40" />}
        >
          <ul className="divide-y divide-white/[0.05]">
            {SERVER_WORK.map((s) => (
              <li key={s.name} className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-6">
                <div className="flex-1 min-w-0">
                  <div className="text-[14px] font-medium text-white">{s.name}</div>
                  <div className="text-[12.5px] text-white/50">{s.what}</div>
                </div>
                <span className="inline-flex items-center gap-1.5 h-6 px-2.5 rounded-full bg-white/[0.06] text-[12px] text-white/70 w-fit shrink-0">
                  <Cloud className="w-3.5 h-3.5" /> {s.where}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}

function Row({ label, children }) {
  return (
    <div className="grid grid-cols-[96px_minmax(0,1fr)] gap-2">
      <dt className="text-white/35">{label}</dt>
      <dd className="text-white/75 min-w-0">{children}</dd>
    </div>
  );
}
