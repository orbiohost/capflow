'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { RotateCcw, Save } from 'lucide-react';
import { CAPTION_CREDITS_PER_MINUTE, DEFAULT_COSTS, breakEven, fixedMonthlyCost, formatMb, minuteCost, planEconomics } from '@framity/shared';
import { adminApi, inr } from '@/features/admin/api';
import { Badge, Button, Card, ErrorNote, Field, NumberInput, PageHeader, Spinner, Table } from '@/features/admin/components/ui';

// Inputs grouped the way the bills arrive
const GROUPS = [
  {
    title: 'Cueito (transcription)',
    fields: [
      ['cueitoPerMinuteUsd', 'Speech to text ($/minute)', 'Their price for one minute of sound'],
      ['cueitoSharePct', 'Minutes done by Cueito (%)', 'The rest runs on Modal'],
    ],
  },
  {
    title: 'Modal GPU (transcription)',
    fields: [
      ['gpuPerHourUsd', 'Studio GPU ($/hour)', 'T4 ≈ 0.59, L4 ≈ 0.80'],
      ['novaGpuPerHourUsd', 'Nova GPU ($/hour)', 'L4 ≈ 0.80, A10G ≈ 1.10'],
      ['novaSharePct', 'Minutes on Nova (%)', 'Blends the two GPU prices'],
      ['gpuSecondsPerMinute', 'GPU seconds per video minute', 'Check a job log: processing time ÷ video minutes'],
      ['overheadSecondsPerJob', 'Overhead seconds per job', 'Cold start + idle tail, averaged'],
      ['avgVideoMinutes', 'Average video length (min)', 'Spreads the per-job overhead'],
      ['modalCpuMarkupPct', 'CPU + RAM on top (%)', 'Modal bills these next to the GPU'],
    ],
  },
  {
    title: 'AWS S3 storage & bandwidth',
    fields: [
      ['mbPerMinute', 'Video size per minute (MB)', '1080p phone video ≈ 60–80 MB'],
      ['egressMultiplier', 'Times each MB is downloaded', 'Preview + worker + final download ≈ 3'],
      ['s3EgressPerGbUsd', 'Data transfer out ($/GB)', 'ap-south-1 ≈ 0.1093'],
      ['s3StoragePerGbMonthUsd', 'Storage ($/GB-month)', 'ap-south-1 ≈ 0.025. Each plan is costed at its full storage quota'],
      ['retentionHours', 'Hours processing copies are kept', 'Extracted audio and other worker files, per minute'],
    ],
  },
  {
    title: 'Fixed monthly bills (₹)',
    fields: [
      ['vpsMonthlyInr', 'VPS (API + worker + renders)', 'FFmpeg rendering runs here'],
      ['databaseMonthlyInr', 'MongoDB Atlas', '0 on the free tier'],
      ['otherMonthlyInr', 'Domain, email, misc', ''],
    ],
  },
  {
    title: 'Payments, tax & assumptions',
    fields: [
      ['usdToInr', 'USD → INR rate', ''],
      ['gatewayFeePct', 'Gateway fee (%)', 'Razorpay standard ≈ 2'],
      ['gatewayFeeGstPct', 'GST on gateway fee (%)', ''],
      ['gstRate', 'GST on your plans (%)', 'SaaS in India: 18'],
      ['expectedUsagePct', 'Typical quota used (%)', 'Most users never use it all'],
      ['targetMarginPct', 'Target margin at full use (%)', 'Used for price suggestions'],
    ],
  },
];

const marginTone = (m) => (m === null ? 'slate' : m >= 35 ? 'emerald' : m >= 15 ? 'amber' : 'rose');

export default function AdminCostsPage() {
  const [costs, setCosts] = useState(null);
  const [plans, setPlans] = useState([]);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');
  const [saving, setSaving] = useState(false);
  const [simUsers, setSimUsers] = useState({});
  const [ai, setAi] = useState(null);

  useEffect(() => {
    Promise.all([adminApi.settings(), adminApi.plans()])
      .then(([s, p]) => {
        setCosts(s.costs);
        setPlans(p.plans);
        // start the simulator from today's real subscriber counts
        setSimUsers(Object.fromEntries(p.plans.map((pl) => [pl.code, pl.users])));
      })
      .catch((e) => setError(e.message));
    adminApi.aiEditor().then(setAi).catch(() => {});
  }, []);

  const perMinute = useMemo(() => (costs ? minuteCost(costs) : null), [costs]);

  if (!costs) return error ? <ErrorNote>{error}</ErrorNote> : <Spinner />;

  const set = (key) => (v) => setCosts((c) => ({ ...c, [key]: v }));

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      const res = await adminApi.saveCosts(costs);
      setCosts(res.costs);
      setSaved('Saved');
      setTimeout(() => setSaved(''), 2000);
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  const fixed = fixedMonthlyCost(costs);
  const be = breakEven(plans, costs);

  // monthly P&L for the subscriber mix typed into the simulator
  const sim = plans.reduce(
    (acc, p) => {
      const n = Number(simUsers[p.code]) || 0;
      const e = planEconomics(p, costs);
      acc.revenue += e.price * n;
      acc.cost += (e.expectedCost + e.gatewayFee) * n;
      return acc;
    },
    { revenue: 0, cost: 0 },
  );
  const simProfit = sim.revenue - sim.cost - fixed;

  return (
    <div>
      <PageHeader
        bar
        title="Cost calculator"
        subtitle="What one minute of captions costs you, and what each plan earns. Changes preview live; save to use them everywhere."
        actions={
          <>
            {saved && <span className="text-xs text-emerald-400">{saved}</span>}
            <Button onClick={() => setCosts({ ...DEFAULT_COSTS })}>
              <RotateCcw className="w-4 h-4" /> Defaults
            </Button>
            <Button variant="primary" onClick={save} disabled={saving}>
              <Save className="w-4 h-4" /> {saving ? 'Saving…' : 'Save rates'}
            </Button>
          </>
        }
      />
      <ErrorNote>{error}</ErrorNote>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 mb-6">
        <Tile label="Cost per video minute" value={inr(perMinute.total, 2)} hint={`${perMinute.gpuSeconds.toFixed(1)} GPU-seconds`} />
        <Tile
          label="Modal AI per minute"
          value={inr(perMinute.gpu, 2)}
          hint={`${perMinute.gpuHourUsd.toFixed(3)} USD/GPU-hour blended · ${((perMinute.gpu / perMinute.total) * 100).toFixed(0)}% of the minute`}
        />
        <Tile
          label="S3 bandwidth per minute"
          value={inr(perMinute.egress + perMinute.storage, 2)}
          hint={`Storage costs ${inr(costs.s3StoragePerGbMonthUsd * costs.usdToInr, 2)} per GB-month`}
        />
        <Tile label="Fixed bills / month" value={inr(fixed)} hint={be === null ? 'No paid plans' : be === Infinity ? 'Plans lose money' : `Break even at ${be} paying users`} />
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-5 gap-6">
        <div className="xl:col-span-2 space-y-6">
          {GROUPS.map((g) => (
            <Card key={g.title} title={g.title}>
              <div className="p-5 grid grid-cols-1 sm:grid-cols-2 gap-3">
                {g.fields.map(([key, label, hint]) => (
                  <Field key={key} label={label} hint={hint || undefined}>
                    <NumberInput value={costs[key]} onChange={set(key)} step="any" min={0} />
                  </Field>
                ))}
              </div>
            </Card>
          ))}
        </div>

        <div className="xl:col-span-3 space-y-6">
          <Card title="Per subscriber, per month">
            <Table
              rowKey="code"
              rows={plans}
              columns={[
                { key: 'name', label: 'Plan', render: (p) => <span className="text-white font-medium">{p.name}</span> },
                { key: 'price', label: 'Price', align: 'right', render: (p) => inr(p.priceMonthly) },
                { key: 'min', label: 'Credits', align: 'right', render: (p) => (p.trialDays ? `${p.creditsPerMonth} / trial` : p.creditsPerMonth) },
                {
                  key: 'store',
                  label: 'Storage',
                  align: 'right',
                  render: (p) => <span title={`${inr(planEconomics(p, costs).storageCost)} when full`}>{formatMb(p.storageMb)}</span>,
                },
                { key: 'max', label: 'Cost (full)', align: 'right', render: (p) => inr(planEconomics(p, costs).maxCost) },
                { key: 'exp', label: 'Profit (typical)', align: 'right', render: (p) => (p.priceMonthly ? inr(planEconomics(p, costs).profitExpected) : '—') },
                {
                  key: 'margin',
                  label: 'Margin typical / worst',
                  wide: true,
                  align: 'right',
                  render: (p) => {
                    const e = planEconomics(p, costs);
                    if (e.marginMax === null) return <span className="text-white/40">free plan (cost per user)</span>;
                    return (
                      <span className="inline-flex gap-1">
                        <Badge tone={marginTone(e.marginExpected)}>{e.marginExpected.toFixed(0)}%</Badge>
                        <Badge tone={marginTone(e.marginMax)}>{e.marginMax.toFixed(0)}%</Badge>
                      </span>
                    );
                  },
                },
                {
                  key: 'sugg',
                  label: `Price for ${costs.targetMarginPct}%`,
                  align: 'right',
                  render: (p) => (p.priceMonthly ? inr(planEconomics(p, costs).suggestedMonthly) : '—'),
                },
              ]}
            />
            <p className="px-5 py-3 text-xs text-white/40 border-t border-white/[0.07]">
              “Worst” assumes every subscriber uses their whole quota. “Typical” uses {costs.expectedUsagePct}% of it. Gateway fees are
              already taken out; GST is passed on to the government, so it is not revenue.
            </p>
          </Card>

          {ai && <AiCosts ai={ai} costs={costs} perMinute={perMinute.total} />}

          <Card title="What-if: monthly profit for a subscriber mix">
            <div className="p-5">
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                {plans.map((p) => (
                  <Field key={p.code} label={`${p.name} users`}>
                    <NumberInput value={simUsers[p.code] ?? 0} onChange={(v) => setSimUsers((s) => ({ ...s, [p.code]: v }))} min={0} />
                  </Field>
                ))}
              </div>
              <div className="mt-5 grid grid-cols-1 sm:grid-cols-3 gap-3 text-center">
                <Mini label="Revenue (excl. GST)" value={inr(sim.revenue)} />
                <Mini label="Usage + gateway + fixed" value={inr(sim.cost + fixed)} />
                <Mini label="Profit" value={inr(simProfit)} tone={simProfit >= 0 ? 'text-emerald-400' : 'text-rose-400'} />
              </div>
            </div>
          </Card>

          <Card title="Where the money per minute goes">
            <div className="p-5 space-y-3">
              {[
                ['Modal GPU transcription', perMinute.gpu],
                ['S3 data transfer', perMinute.egress],
                ['S3 processing copies', perMinute.storage],
              ].map(([label, value]) => (
                <div key={label}>
                  <div className="flex justify-between text-sm">
                    <span className="text-white/75">{label}</span>
                    <span className="text-white tabular-nums">{inr(value, 3)}</span>
                  </div>
                  <div className="h-1.5 mt-1 rounded-full bg-white/[0.07] overflow-hidden">
                    <div className="h-full rounded-full bg-brand" style={{ width: `${(value / perMinute.total) * 100}%` }} />
                  </div>
                </div>
              ))}
              <p className="text-xs text-white/40 pt-1">
                Data transfer is usually the biggest line. Serving videos through CloudFront or moving to Cloudflare R2 (no egress
                fees) cuts it the most.
              </p>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}

/** What Google asked in the last 30 days, and what a credit spent on AI costs next to one of captions. */
function AiCosts({ ai, costs, perMinute }) {
  const spent = ai.days.reduce((n, d) => n + d.dollars, 0) * costs.usdToInr;
  const paid = ai.assistant.reduce((n, a) => n + a.paidDollars, 0) * costs.usdToInr, credits = ai.assistant.reduce((n, a) => n + a.credits, 0);
  const videos = ai.recent.filter((r) => r.status === 'ready' && r.charged && r.credits > 0), of = (k) => videos.reduce((n, r) => n + (r[k] || 0), 0);
  return (
    <Card title="AI Editor and Assistant" actions={<Link href="/admin/ai-editor" className="text-xs text-brand">Prices and limits</Link>}>
      <div className="p-5 grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
        <Mini label="All AI, 30 days" value={inr(spent)} />
        <Mini label="Assistant, a credit" value={credits ? inr(paid / credits, 2) : '—'} />
        <Mini label="AI videos, a credit" value={videos.length ? inr((of('cost') * costs.usdToInr) / of('credits'), 2) : '—'} />
        <Mini label="Captions, a credit" value={inr(perMinute / CAPTION_CREDITS_PER_MINUTE, 2)} />
      </div>
      <p className="px-5 pb-4 text-xs text-white/40">
        The Assistant takes one credit for every {inr(ai.settings.rupeesPerCredit, 2)} it costs. AI videos: the latest {videos.length} that were paid for.
        The plan table above counts every credit as a caption credit.
      </p>
    </Card>
  );
}

function Tile({ label, value, hint }) {
  return (
    <div className="glass-card p-3.5 sm:p-4 rounded-2xl border border-white/[0.07]">
      <div className="text-[11px] font-semibold text-white/55 uppercase tracking-wider">{label}</div>
      <div className="text-xl sm:text-2xl font-extrabold text-white mt-1">{value}</div>
      {hint && <div className="text-xs text-white/40 mt-0.5">{hint}</div>}
    </div>
  );
}

function Mini({ label, value, tone = 'text-white' }) {
  return (
    <div className="p-3 rounded-xl bg-white/[0.03] border border-white/[0.07]">
      <div className="text-[11px] text-white/40">{label}</div>
      <div className={`text-lg font-bold tabular-nums ${tone}`}>{value}</div>
    </div>
  );
}
