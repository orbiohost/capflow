'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, ArrowRight, CheckCircle2, Clock, CreditCard, HardDrive, IndianRupee, RefreshCw, TrendingUp, Users, Wallet } from 'lucide-react';
import { adminApi, fmtDate, fmtMonth, inr } from '@/features/admin/api';
import { Badge, Button, Card, ErrorNote, PageHeader, Spinner, Stat, Table } from '@/features/admin/components/ui';

// Six months of revenue as bars. One series, so no legend; hover shows the exact numbers.
function RevenueChart({ months }) {
  const [hover, setHover] = useState(null);
  const max = Math.max(...months.map((m) => m.revenue), 1);
  const H = 160;

  return (
    <div className="px-5 pb-5 pt-4">
      <div className="relative">
        <div className="flex items-end gap-3 border-b border-white/[0.1]" style={{ height: H }}>
          {months.map((m, i) => (
            <div
              key={m.month}
              className="flex-1 h-full flex items-end justify-center relative"
              onMouseEnter={() => setHover(i)}
              onMouseLeave={() => setHover(null)}
            >
              <div
                className={`w-full max-w-[44px] rounded-t transition-colors ${hover === i ? 'bg-brand-soft' : 'bg-brand'}`}
                style={{ height: Math.max((m.revenue / max) * (H - 24), m.revenue ? 4 : 0) }}
              />
              {hover === i && (
                <div className={`absolute bottom-full mb-2 z-10 ${i < months.length / 3 ? 'left-0' : i >= (months.length * 2) / 3 ? 'right-0' : ''} w-max px-3 py-2 rounded-lg bg-[#120f0d] border border-white/[0.12] text-xs shadow-xl`}>
                  <div className="font-bold text-white">{fmtMonth(m.month)}</div>
                  <div className="text-white/75">Revenue {inr(m.revenue)}</div>
                  <div className="text-white/55">GST {inr(m.gst)}</div>
                  <div className="text-white/55">{m.invoices} invoice(s)</div>
                </div>
              )}
            </div>
          ))}
        </div>
        <div className="flex gap-3 mt-2">
          {months.map((m, i) => (
            <div key={m.month} className="flex-1 text-center text-[11px] text-white/40">
              {fmtMonth(m.month)}
              {i === months.length - 1 && <div className="text-white/75 font-semibold">{inr(m.revenue)}</div>}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export default function AdminOverviewPage() {
  const [data, setData] = useState(null);
  const [extra, setExtra] = useState({ stuck: 0, site: null });
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      const [res, stuck, site] = await Promise.all([
        adminApi.overview(),
        adminApi.stuckPayments().catch(() => null),
        adminApi.customization().catch(() => null),
      ]);
      setData(res.overview);
      setExtra({ stuck: stuck?.payments?.length || 0, site });
    } catch (e) {
      setError(e.message);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (!data && !error) return <Spinner />;

  return (
    <div>
      <PageHeader
        title="Overview"
        subtitle="Revenue, subscribers, running costs and system health at a glance."
        actions={
          <Button onClick={load}>
            <RefreshCw className="w-4 h-4" /> Refresh
          </Button>
        }
      />
      <ErrorNote>{error}</ErrorNote>

      {data && (
        <div className="space-y-6">
          <Attention data={data} extra={extra} />
          <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4">
            <Stat icon={TrendingUp} tone="indigo" label="MRR" value={inr(data.mrr)} hint={`ARR ${inr(data.arr)} · excl. GST`} />
            <Stat icon={IndianRupee} tone="emerald" label="Revenue this month" value={inr(data.revenueThisMonth)} hint={`GST collected ${inr(data.gstThisMonth)}`} />
            <Stat
              icon={Wallet}
              tone={data.profitThisMonth >= 0 ? 'emerald' : 'rose'}
              label="Est. profit this month"
              value={inr(data.profitThisMonth)}
              hint={`after ${inr(data.usage.variableCost + data.usage.fixedCost)} running cost`}
            />
            <Stat icon={CreditCard} tone="amber" label="Unpaid invoices" value={inr(data.unpaid.total)} hint={`${data.unpaid.count} pending`} />
            <Stat
              icon={Users}
              tone="cyan"
              label="Users"
              value={data.users.total}
              hint={`${data.users.paying} paying · ${data.users.free} free`}
            />
            <Stat
              icon={Clock}
              tone="indigo"
              label="Credits used"
              value={Math.round(data.usage.credits).toLocaleString('en-IN')}
              hint={`${Math.round(data.usage.freeCredits)} by free users · about ${inr(data.usage.perCredit, 2)} each`}
            />
            <Stat
              icon={AlertTriangle}
              tone={data.jobs.failed ? 'rose' : 'emerald'}
              label="Jobs"
              value={`${data.jobs.failed || 0} failed`}
              hint={`${data.jobs.queued || 0} queued · ${data.jobs.processing || 0} running`}
            />
            <Stat icon={HardDrive} tone="cyan" label="S3 storage" value={`${data.storageMb.toLocaleString('en-IN')} MB`} hint={`${data.users.suspended} suspended accounts`} />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <Card title="Revenue, last 6 months (excl. GST)" className="lg:col-span-2">
              <RevenueChart months={data.months} />
            </Card>

            <Card title="Users by plan" actions={<Link href="/admin/plans" className="text-xs text-brand-soft hover:text-white">Manage</Link>}>
              <div className="p-5 space-y-3">
                {data.planBreakdown.map((p) => {
                  const pct = data.users.total ? (p.users / data.users.total) * 100 : 0;
                  return (
                    <div key={p.code}>
                      <div className="flex justify-between text-sm">
                        <span className="text-white/75">{p.name}</span>
                        <span className="text-white font-semibold tabular-nums">{p.users}</span>
                      </div>
                      <div className="h-1.5 mt-1 rounded-full bg-white/[0.07] overflow-hidden">
                        <div className="h-full rounded-full bg-brand" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </Card>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Card title="This month's running cost">
              <div className="p-5 space-y-2.5 text-sm">
                <Row label="Captions, voices and S3" value={inr(data.usage.variableCost - data.usage.ai.cost)} />
                <Row label={`AI (Lune Lite and High), ${Math.round(data.usage.ai.credits)} credits`} value={inr(data.usage.ai.cost)} />
                <Row label="Fixed (VPS, DB, other)" value={inr(data.usage.fixedCost)} />
                <Row label="Free-user credits cost" value={inr(data.usage.freeCredits * data.usage.perCredit)} muted />
                <div className="pt-2.5 border-t border-white/[0.07]">
                  <Row label="Total" value={inr(data.usage.variableCost + data.usage.fixedCost)} strong />
                </div>
                <p className="text-xs text-white/40 pt-1">
                  Based on the rates in{' '}
                  <Link href="/admin/costs" className="text-brand-soft hover:text-white">
                    Cost calculator
                  </Link>
                  . Check them against your Modal and AWS bills now and then.
                </p>
              </div>
            </Card>

            <Card title="Newest sign-ups" actions={<Link href="/admin/users" className="text-xs text-brand-soft hover:text-white">All users</Link>}>
              <Table
                rows={data.recentUsers}
                columns={[
                  { key: 'email', label: 'User', render: (u) => <div><div className="text-white">{u.name || '—'}</div><div className="text-xs text-white/40">{u.email}</div></div> },
                  { key: 'plan', label: 'Plan', side: true, render: (u) => <Badge tone={u.plan === 'free' ? 'slate' : 'indigo'}>{u.plan}</Badge> },
                  { key: 'createdAt', label: 'Joined', render: (u) => fmtDate(u.createdAt) },
                ]}
              />
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}

function Row({ label, value, strong, muted }) {
  return (
    <div className={`flex justify-between ${muted ? 'text-white/40' : 'text-white/75'}`}>
      <span>{label}</span>
      <span className={`tabular-nums ${strong ? 'text-white font-bold' : ''}`}>{value}</span>
    </div>
  );
}

/** The few things that need a person today, each linking to where it gets fixed. Calm when all is well. */
function Attention({ data, extra }) {
  const items = [];
  if (data.jobs.failed) items.push({ tone: 'rose', text: `${data.jobs.failed} caption job${data.jobs.failed === 1 ? '' : 's'} failed`, href: '/admin/jobs', cta: 'Review & retry' });
  if (extra.stuck) items.push({ tone: 'rose', text: `${extra.stuck} payment${extra.stuck === 1 ? '' : 's'} paid but not activated`, href: '/admin/invoices', cta: 'Fix payments' });
  if (data.unpaid.count) items.push({ tone: 'amber', text: `${data.unpaid.count} unpaid invoice${data.unpaid.count === 1 ? '' : 's'} · ${inr(data.unpaid.total)}`, href: '/admin/invoices', cta: 'Open invoices' });
  const site = extra.site;
  if (site && !site.signups?.open) items.push({ tone: 'amber', text: 'New sign-ups are paused', href: '/admin/customization', cta: 'Change' });
  if (site?.offer?.enabled && new Date(site.offer.endsAt).getTime() < Date.now()) items.push({ tone: 'slate', text: `“${site.offer.label}” has ended`, href: '/admin/customization', cta: 'Set a new offer' });
  if (data.profitThisMonth < 0) items.push({ tone: 'amber', text: `Running costs are above revenue this month (${inr(data.profitThisMonth)})`, href: '/admin/costs', cta: 'Check costs' });

  if (!items.length) {
    return (
      <div className="flex items-center gap-2.5 px-4 py-3 rounded-[14px] bg-emerald-400/[0.07] border border-emerald-400/15 text-[13.5px] text-emerald-200">
        <CheckCircle2 className="w-4 h-4 shrink-0" />
        All clear: no failed jobs, stuck payments or unpaid invoices.
      </div>
    );
  }
  const dot = { rose: 'bg-rose-400', amber: 'bg-amber-400', slate: 'bg-white/40' };
  return (
    <section aria-label="Needs attention" className="rounded-[18px] bg-white/[0.03] border border-white/[0.07] divide-y divide-white/[0.05]">
      {items.map((it) => (
        <Link key={it.text} href={it.href} className="group flex items-center gap-3 px-4 py-3 text-[13.5px] hover:bg-white/[0.03] transition-colors first:rounded-t-[18px] last:rounded-b-[18px]">
          <span className={`w-2 h-2 rounded-full shrink-0 ${dot[it.tone]}`} />
          <span className="flex-1 min-w-0 text-white/85 sm:truncate">{it.text}</span>
          <span className="shrink-0 inline-flex items-center gap-1 text-[12.5px] font-medium text-white/50 group-hover:text-white">
            {it.cta}
            <ArrowRight className="w-3.5 h-3.5" />
          </span>
        </Link>
      ))}
    </section>
  );
}
