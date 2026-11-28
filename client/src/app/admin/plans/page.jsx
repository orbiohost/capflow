'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Pencil, Plus, Star, Trash2 } from 'lucide-react';
import { formatMb, formatUploadLimit, RESOLUTIONS, planEconomics } from '@capflow/shared';
import { adminApi, inr } from '@/features/admin/api';
import {
  Badge,
  Button,
  Drawer,
  ErrorNote,
  Field,
  Input,
  NumberInput,
  PageHeader,
  Select,
  Spinner,
  Textarea,
  Toggle,
} from '@/features/admin/components/ui';
import { confirmDialog, toast } from '@/components/ui/dialogs';

const BLANK = {
  code: '',
  name: '',
  category: '',
  tagline: '',
  priceMonthly: 0,
  priceYearly: 0,
  minutesPerMonth: 60,
  maxUploadMb: 1024,
  storageMb: 5120,
  retentionDays: 0,
  maxResolution: '1080p',
  watermark: false,
  transparentExport: false,
  features: [],
  isActive: true,
  isFeatured: false,
  sortOrder: 5,
};

const RES_LABEL = { '720p': '720p HD', '1080p': '1080p Full HD', original: 'Original (up to 4K)' };

const marginTone = (m) => (m === null ? 'slate' : m >= 35 ? 'emerald' : m >= 15 ? 'amber' : 'rose');
const pct = (m) => (m === null ? '—' : `${m.toFixed(0)}%`);

// The money side of one plan, used on the cards and live in the editor
function Economics({ plan, costs }) {
  if (!costs) return null;
  const m = planEconomics(plan, costs);
  const y = planEconomics(plan, costs, 'yearly');
  const free = !plan.priceMonthly;

  return (
    <div className="rounded-xl bg-black/30 border border-white/[0.07] p-3.5 text-xs space-y-1.5">
      <Line label={`AI + bandwidth (${plan.minutesPerMonth} min)`} value={inr(m.minutesCost)} />
      <Line label={`Storage (${formatMb(plan.storageMb)}${plan.trialDays ? `, ${plan.trialDays} days` : ''})`} value={inr(m.storageCost)} />
      <Line label="Cost if quota fully used" value={inr(m.maxCost)} />
      <Line label={`Expected cost (${costs.expectedUsagePct}% use)`} value={inr(m.expectedCost)} />
      {!free && (
        <>
          <Line label="Customer pays (incl. GST)" value={inr(m.customerPays)} />
          <Line label="Gateway fee" value={inr(m.gatewayFee)} />
          <div className="pt-1.5 border-t border-white/[0.07] space-y-1.5">
            <Line label="Profit · expected / worst" value={`${inr(m.profitExpected)} / ${inr(m.profitMax)}`} strong />
            <div className="flex justify-between items-center">
              <span className="text-white/55">Margin monthly</span>
              <span className="flex gap-1">
                <Badge tone={marginTone(m.marginExpected)}>{pct(m.marginExpected)}</Badge>
                <Badge tone={marginTone(m.marginMax)}>{pct(m.marginMax)} worst</Badge>
              </span>
            </div>
            {plan.priceYearly > 0 && (
              <div className="flex justify-between items-center">
                <span className="text-white/55">Margin yearly</span>
                <span className="flex gap-1">
                  <Badge tone={marginTone(y.marginExpected)}>{pct(y.marginExpected)}</Badge>
                  <Badge tone={marginTone(y.marginMax)}>{pct(y.marginMax)} worst</Badge>
                </span>
              </div>
            )}
          </div>
          {m.marginMax !== null && m.marginMax < costs.targetMarginPct && (
            <p className="text-amber-400 pt-1">
              Below your {costs.targetMarginPct}% target at full use. Try {inr(m.suggestedMonthly)}/mo or fewer minutes.
            </p>
          )}
        </>
      )}
      {free && (
        <p className="text-white/40 pt-1">
          {plan.trialDays
            ? `Each trial sign-up costs you up to ${inr(m.maxCost)}, once.`
            : `Each free sign-up costs you up to ${inr(m.minutesCost)} once for its minutes, plus ${inr(m.storageCost)} a month if it fills its storage.`}
        </p>
      )}
    </div>
  );
}

function Line({ label, value, strong }) {
  return (
    <div className="flex justify-between gap-3">
      <span className="text-white/55">{label}</span>
      <span className={`tabular-nums ${strong ? 'text-white font-bold' : 'text-white/85'}`}>{value}</span>
    </div>
  );
}

function PlanEditor({ plan, costs, onClose, onSaved }) {
  const isNew = !plan.id;
  const [form, setForm] = useState({ ...plan, featuresText: (plan.features || []).join('\n') });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const set = (key) => (v) => setForm((f) => ({ ...f, [key]: v?.target ? v.target.value : v }));
  const isFree = plan.code === 'free';

  const payload = () => {
    const { featuresText, id, users, createdAt, updatedAt, ...rest } = form;
    return {
      ...rest,
      priceMonthly: Number(rest.priceMonthly) || 0,
      priceYearly: Number(rest.priceYearly) || 0,
      minutesPerMonth: Math.round(Number(rest.minutesPerMonth) || 0),
      // free plan only: a number of days makes it a time-limited trial, empty or 0 = free forever
      trialDays: isFree && Number(rest.trialDays) > 0 ? Math.round(Number(rest.trialDays)) : null,
      // 0 = unlimited; anything else is at least 10 MB
      maxUploadMb: Number(rest.maxUploadMb) === 0 && rest.maxUploadMb !== '' ? 0 : Math.max(10, Math.round(Number(rest.maxUploadMb) || 10)),
      storageMb: Math.max(50, Math.round(Number(rest.storageMb) || 0)),
      retentionDays: Math.max(0, Math.round(Number(rest.retentionDays) || 0)),
      sortOrder: Math.round(Number(rest.sortOrder) || 0),
      features: featuresText.split('\n').map((s) => s.trim()).filter(Boolean),
    };
  };

  const save = async () => {
    setError('');
    setSaving(true);
    try {
      if (isNew) await adminApi.createPlan(payload());
      else {
        const { code, ...rest } = payload();
        await adminApi.updatePlan(plan.id, rest);
      }
      onSaved();
      onClose();
    } catch (e) {
      setError(e.message);
      setSaving(false);
    }
  };

  return (
    <Drawer
      wide
      title={isNew ? 'New plan' : `Edit ${plan.name}`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={save} disabled={saving}>
            {saving ? 'Saving…' : 'Save plan'}
          </Button>
        </>
      }
    >
      <ErrorNote>{error}</ErrorNote>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Code" hint={isNew ? 'Lowercase id, e.g. "creator". Cannot change later.' : 'Fixed: users and invoices point at it'}>
          <Input value={form.code} onChange={set('code')} disabled={!isNew} />
        </Field>
        <Field label="Display name">
          <Input value={form.name} onChange={set('name')} />
        </Field>
        <Field label="Category" hint="Who it's for, e.g. Agencies & teams">
          <Input value={form.category || ''} onChange={set('category')} />
        </Field>
        <Field label="Tagline">
          <Input value={form.tagline || ''} onChange={set('tagline')} />
        </Field>
        <Field label="Monthly price (₹, excl. GST)">
          <NumberInput value={form.priceMonthly} onChange={set('priceMonthly')} min={0} disabled={isFree} />
        </Field>
        <Field label="Yearly price (₹, excl. GST)" hint={form.priceMonthly ? `10× monthly = ${inr(form.priceMonthly * 10)}` : undefined}>
          <NumberInput value={form.priceYearly} onChange={set('priceYearly')} min={0} disabled={isFree} />
        </Field>
        <Field label={isFree ? (Number(form.trialDays) > 0 ? 'Minutes for the whole trial' : 'Free minutes (once, at sign-up)') : 'Minutes per month'}>
          <NumberInput value={form.minutesPerMonth} onChange={set('minutesPerMonth')} min={0} />
        </Field>
        {isFree && (
          <Field label="Trial length (days)" hint="0 = free forever. A number makes Free a trial that ends that many days after sign-up.">
            <NumberInput value={form.trialDays ?? 0} onChange={set('trialDays')} min={0} />
          </Field>
        )}
        <Field
          label="Max upload"
          hint={
            form.maxUploadMb === 0
              ? 'No size limit (files over 4.5 GB need PUT in the bucket CORS rule)'
              : `${form.maxUploadMb ? formatUploadLimit(form.maxUploadMb) : 'Enter a size'} · in MB, e.g. 1024 = 1 GB, 10240 = 10 GB`
          }
        >
          <div className="flex items-center gap-2">
            {form.maxUploadMb !== 0 && (
              <NumberInput value={form.maxUploadMb} onChange={set('maxUploadMb')} min={10} />
            )}
            <label className="flex items-center gap-1.5 text-xs text-white/75 whitespace-nowrap cursor-pointer">
              <input
                type="checkbox"
                checked={form.maxUploadMb === 0}
                onChange={(e) => set('maxUploadMb')(e.target.checked ? 0 : 1024)}
                className="accent-[#ff6b35]"
              />
              Unlimited
            </label>
          </div>
        </Field>
        <Field label="Storage (MB)" hint={`${formatMb(form.storageMb)} · video kept at once: uploads, previews, Studio media`}>
          <NumberInput value={form.storageMb} onChange={set('storageMb')} min={50} />
        </Field>
        <Field label="Keep videos for (days)" hint={Number(form.retentionDays) ? `Source videos deleted ${form.retentionDays} days after upload` : '0 = until the user deletes them'}>
          <NumberInput value={form.retentionDays} onChange={set('retentionDays')} min={0} />
        </Field>
        <Field label="Max export resolution">
          <Select value={form.maxResolution} onChange={set('maxResolution')}>
            {RESOLUTIONS.map((r) => (
              <option key={r} value={r}>
                {RES_LABEL[r]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Sort order" hint="Lower shows first on the pricing page">
          <NumberInput value={form.sortOrder} onChange={set('sortOrder')} min={0} />
        </Field>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Toggle checked={form.watermark} onChange={set('watermark')} label="Force watermark" />
        <Toggle checked={form.transparentExport} onChange={set('transparentExport')} label="Transparent / green screen" />
        <Toggle checked={form.isActive} onChange={isFree ? () => {} : set('isActive')} label="Active (on sale)" />
        <Toggle checked={form.isFeatured} onChange={set('isFeatured')} label="Highlight on pricing" />
      </div>

      <Field label="Feature list" hint="One per line, shown on the pricing page">
        <Textarea value={form.featuresText} onChange={set('featuresText')} rows={6} />
      </Field>

      <div>
        <h3 className="text-xs font-bold uppercase tracking-wider text-white/40 mb-2">Live economics (per subscriber / month)</h3>
        <Economics plan={payload()} costs={costs} />
      </div>
    </Drawer>
  );
}

export default function AdminPlansPage() {
  const [plans, setPlans] = useState(null);
  const [costs, setCosts] = useState(null);
  const [editing, setEditing] = useState(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const [p, s] = await Promise.all([adminApi.plans(), adminApi.settings()]);
      setPlans(p.plans);
      setCosts(s.costs);
    } catch (e) {
      setError(e.message);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const remove = async (plan) => {
    if (!(await confirmDialog(`Delete the ${plan.name} plan?`, { title: 'Delete plan', confirmLabel: 'Delete', danger: true }))) return;
    try {
      await adminApi.deletePlan(plan.id);
      load();
    } catch (e) {
      toast.error(e.message);
    }
  };

  if (!plans) return error ? <ErrorNote>{error}</ErrorNote> : <Spinner />;

  return (
    <div>
      <PageHeader
        title="Plans"
        subtitle="Prices exclude GST. Limits apply instantly to everyone on the plan."
        actions={
          <Button variant="primary" onClick={() => setEditing(BLANK)}>
            <Plus className="w-4 h-4" /> New plan
          </Button>
        }
      />
      <ErrorNote>{error}</ErrorNote>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-5 gap-4">
        {plans.map((plan) => (
          <div
            key={plan.id}
            className={`glass-card rounded-2xl p-5 flex flex-col gap-4 border ${plan.isFeatured ? 'border-brand/60' : 'border-white/[0.07]'} ${plan.isActive ? '' : 'opacity-60'}`}
          >
            <div>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-cyan-400">{plan.category || plan.code}</div>
                  <h3 className="text-lg font-bold text-white flex items-center gap-1.5">
                    {plan.name}
                    {plan.isFeatured && <Star className="w-4 h-4 text-amber-400 fill-amber-400" />}
                  </h3>
                </div>
                {!plan.isActive && <Badge>inactive</Badge>}
              </div>
              <div className="mt-2 flex items-baseline gap-1">
                <span className="text-2xl font-extrabold text-white">{inr(plan.priceMonthly)}</span>
                <span className="text-xs text-white/55">/mo</span>
                {plan.priceYearly > 0 && <span className="text-xs text-white/40 ml-2">{inr(plan.priceYearly)}/yr</span>}
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                <Spec label="Minutes" value={plan.code === 'free' ? `${plan.minutesPerMonth} once` : `${plan.minutesPerMonth}/mo`} />
                <Spec label="Storage" value={formatMb(plan.storageMb)} />
                <Spec label="Upload" value={formatUploadLimit(plan.maxUploadMb)} />
                <Spec label="Export" value={plan.maxResolution} />
                <Spec label="Keeps videos" value={plan.retentionDays ? `${plan.retentionDays} days` : 'until deleted'} />
                <Spec label="Subscribers" value={plan.users} />
              </div>
              <div className="mt-2 flex flex-wrap gap-1">
                {plan.trialDays && <Badge tone="cyan">{plan.trialDays}-day trial</Badge>}
                {plan.watermark && <Badge tone="amber">watermark</Badge>}
                {plan.transparentExport && <Badge tone="cyan">transparent</Badge>}
              </div>
            </div>

            <Economics plan={plan} costs={costs} />

            <div className="flex gap-2 mt-auto">
              <Button className="flex-1" onClick={() => setEditing(plan)}>
                <Pencil className="w-3.5 h-3.5" /> Edit
              </Button>
              {plan.code !== 'free' && (
                <Button variant="danger" onClick={() => remove(plan)} title="Delete plan">
                  <Trash2 className="w-3.5 h-3.5" />
                </Button>
              )}
            </div>
          </div>
        ))}
      </div>

      {editing && <PlanEditor plan={editing} costs={costs} onClose={() => setEditing(null)} onSaved={load} />}
    </div>
  );
}

function Spec({ label, value }) {
  return (
    <div className="px-2.5 py-1.5 rounded-lg bg-white/[0.03] border border-white/[0.07]">
      <div className="text-white/40">{label}</div>
      <div className="text-white font-semibold">{value}</div>
    </div>
  );
}
