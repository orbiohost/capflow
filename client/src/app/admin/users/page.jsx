'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Ban, CheckCircle2, ChevronLeft, ChevronRight, Receipt, RotateCcw, Search, Trash2 } from 'lucide-react';
import { formatMb, GST_STATES } from '@framity/shared';
import { adminApi, fmtDate, fmtDateTime, inr } from '@/features/admin/api';
import {
  Badge,
  Button,
  Card,
  Drawer,
  ErrorNote,
  Field,
  Input,
  NumberInput,
  PageHeader,
  Select,
  Spinner,
  StatusBadge,
  Table,
  Textarea,
} from '@/features/admin/components/ui';
import { confirmDialog, toast } from '@/components/ui/dialogs';

// <input type="date"> wants yyyy-mm-dd
const toDateInput = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '');

function UserDrawer({ userId, plans, onClose, onChanged }) {
  const [data, setData] = useState(null);
  const [form, setForm] = useState(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const res = await adminApi.user(userId);
    setData(res);
    const u = res.user;
    setForm({
      name: u.name || '',
      plan: u.plan,
      planExpiresAt: toDateInput(u.planExpiresAt),
      billingCycle: u.billingCycle || 'monthly',
      bonusMinutes: u.bonusMinutes || 0,
      topupMinutes: Math.round((u.topupMinutes || 0) * 10) / 10,
      billingName: u.billingName || '',
      billingGstin: u.billingGstin || '',
      billingState: u.billingState || '',
      billingAddress: u.billingAddress || '',
      phone: u.phone || '',
    });
  }, [userId]);

  useEffect(() => {
    load().catch((e) => setError(e.message));
  }, [load]);

  const set = (key) => (value) => setForm((f) => ({ ...f, [key]: value?.target ? value.target.value : value }));

  const patch = async (body, message) => {
    setError('');
    setSaving(true);
    try {
      await adminApi.updateUser(userId, body);
      await load();
      onChanged();
      if (message) toast.success(message);
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  const save = () =>
    patch({
      ...form,
      planExpiresAt: form.planExpiresAt ? new Date(`${form.planExpiresAt}T23:59:59`).toISOString() : null,
      bonusMinutes: Number(form.bonusMinutes) || 0,
      topupMinutes: Number(form.topupMinutes) || 0,
    });

  const extendTrial = (days) => {
    const from = Math.max(new Date(data.usage.trial.endsAt).getTime(), Date.now());
    patch({ trialEndsAt: new Date(from + days * 86400000).toISOString() }, `Trial extended by ${days} days.`);
  };

  const remove = async () => {
    const sure = await confirmDialog(`Delete ${data.user.email} and all their projects? Invoices are kept. This can't be undone.`, {
      title: 'Delete user',
      confirmLabel: 'Delete',
      danger: true,
    });
    if (!sure) return;
    try {
      await adminApi.deleteUser(userId);
      onChanged();
      onClose();
    } catch (e) {
      setError(e.message);
    }
  };

  if (!data || !form) {
    return (
      <Drawer title="User" onClose={onClose}>
        <ErrorNote>{error}</ErrorNote>
        {!error && <Spinner />}
      </Drawer>
    );
  }

  const u = data.user;
  const pct = data.usage.limit ? Math.min((data.usage.used / data.usage.limit) * 100, 100) : 0;

  return (
    <Drawer
      title={u.email}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Close</Button>
          <Button variant="primary" onClick={save} disabled={saving}>
            {saving ? 'Saving…' : 'Save changes'}
          </Button>
        </>
      }
    >
      <ErrorNote>{error}</ErrorNote>

      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge status={u.status} />
        <Badge tone={u.role === 'admin' ? 'amber' : 'slate'}>{u.role}</Badge>
        <span className="text-xs text-white/40">
          Joined {fmtDate(u.createdAt)} · last login {fmtDateTime(u.lastLoginAt)} · {u._count.projects} projects
        </span>
      </div>

      <div className="p-4 rounded-xl bg-white/[0.03] border border-white/[0.07]">
        <div className="flex justify-between text-sm">
          <span className="text-white/55">Minutes this month</span>
          <span className="text-white font-semibold tabular-nums">
            {data.usage.used.toFixed(1)} / {Math.round(data.usage.limit)}
          </span>
        </div>
        <div className="h-1.5 mt-2 rounded-full bg-white/[0.07] overflow-hidden">
          <div className={`h-full rounded-full ${pct >= 100 ? 'bg-rose-500' : 'bg-brand'}`} style={{ width: `${pct}%` }} />
        </div>
        {data.storage && (
          <div className="flex justify-between text-sm mt-3">
            <span className="text-white/55">Storage</span>
            <span className={`font-semibold tabular-nums ${data.storage.used >= data.storage.limit ? 'text-rose-400' : 'text-white'}`}>
              {formatMb(data.storage.used / 1048576)} / {formatMb(data.storage.limit / 1048576)}
            </span>
          </div>
        )}
        <div className="mt-3 flex flex-wrap gap-2">
          <Button size="sm" onClick={() => patch({ resetUsage: true }, 'Usage reset.')}>
            <RotateCcw className="w-3.5 h-3.5" /> Reset usage
          </Button>
        </div>
      </div>

      {data.usage.trial && (
        <div className={`p-4 rounded-xl border ${data.usage.trial.expired ? 'bg-rose-500/5 border-rose-500/30' : 'bg-white/[0.03] border-white/[0.07]'}`}>
          <div className="flex justify-between text-sm">
            <span className="text-white/55">Free trial</span>
            <span className={data.usage.trial.expired ? 'text-rose-400 font-semibold' : 'text-white font-semibold'}>
              {data.usage.trial.expired ? `Ended ${fmtDate(data.usage.trial.endsAt)}` : `${data.usage.trial.daysLeft} days left · ends ${fmtDate(data.usage.trial.endsAt)}`}
            </span>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {[3, 7, 14].map((days) => (
              <Button key={days} size="sm" onClick={() => extendTrial(days)}>
                +{days} days
              </Button>
            ))}
          </div>
          <p className="text-[11px] text-white/40 mt-2">Extends from today if the trial already ended. Use Bonus minutes below to add trial minutes.</p>
        </div>
      )}

      <div>
        <h3 className="text-xs font-bold uppercase tracking-wider text-white/40 mb-3">Subscription</h3>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Plan">
            <Select value={form.plan} onChange={set('plan')}>
              {plans.map((p) => (
                <option key={p.code} value={p.code}>
                  {p.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Billing cycle">
            <Select value={form.billingCycle} onChange={set('billingCycle')} disabled={form.plan === 'free'}>
              <option value="monthly">Monthly</option>
              <option value="yearly">Yearly</option>
            </Select>
          </Field>
          <Field label="Plan expires" hint="Empty = never. Drops to Free after this date.">
            <Input type="date" value={form.plan === 'free' ? '' : form.planExpiresAt} onChange={set('planExpiresAt')} disabled={form.plan === 'free'} />
          </Field>
          <Field label="Bonus minutes" hint="Extra minutes for this month only">
            <NumberInput value={form.bonusMinutes} onChange={set('bonusMinutes')} min={0} />
          </Field>
          <Field label="Bought minutes left" hint="From minute packs. Never expire">
            <NumberInput value={form.topupMinutes} onChange={set('topupMinutes')} min={0} />
          </Field>
        </div>
        <p className="text-[11px] text-white/40 mt-2">
          Moving someone from Free to a paid plan resets their minutes. Changing the plan here is a manual override. To charge for it, create an invoice instead: it applies the plan when paid.
        </p>
      </div>

      <div>
        <h3 className="text-xs font-bold uppercase tracking-wider text-white/40 mb-3">Profile & billing details</h3>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Name">
            <Input value={form.name} onChange={set('name')} />
          </Field>
          <Field label="Phone">
            <Input value={form.phone} onChange={set('phone')} />
          </Field>
          <Field label="Billing name / company">
            <Input value={form.billingName} onChange={set('billingName')} />
          </Field>
          <Field label="GSTIN" hint="Optional, for B2B invoices">
            <Input value={form.billingGstin} onChange={(e) => set('billingGstin')(e.target.value.toUpperCase())} maxLength={15} />
          </Field>
          <Field label="State (place of supply)" className="col-span-2">
            <Select value={form.billingState} onChange={set('billingState')}>
              <option value="">Not set (treated as your own state)</option>
              {GST_STATES.map((s) => (
                <option key={s.code} value={s.code}>
                  {s.code} · {s.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Billing address" className="col-span-2">
            <Textarea value={form.billingAddress} onChange={set('billingAddress')} />
          </Field>
        </div>
      </div>

      <div>
        <div className="flex items-center justify-between mb-2">
          <h3 className="text-xs font-bold uppercase tracking-wider text-white/40">Invoices</h3>
          <Link href={`/admin/invoices?new=${u.id}`} className="text-xs text-brand-soft hover:text-white flex items-center gap-1">
            <Receipt className="w-3.5 h-3.5" /> New invoice
          </Link>
        </div>
        {data.invoices.length ? (
          <div className="space-y-1.5">
            {data.invoices.map((inv) => (
              <Link
                key={inv.id}
                href={`/admin/invoices/${inv.id}`}
                className="flex items-center justify-between px-3 py-2 rounded-lg bg-white/[0.03] border border-white/[0.07] hover:border-white/[0.14] text-sm"
              >
                <span className="text-white font-mono text-xs">{inv.number}</span>
                <span className="text-white/55 text-xs">{inv.planName || 'Custom'} · {fmtDate(inv.issuedAt)}</span>
                <span className="flex items-center gap-2">
                  <span className="tabular-nums text-white/85">{inr(inv.total, 2)}</span>
                  <StatusBadge status={inv.status} />
                </span>
              </Link>
            ))}
          </div>
        ) : (
          <p className="text-sm text-white/40">No invoices yet.</p>
        )}
      </div>

      <div>
        <h3 className="text-xs font-bold uppercase tracking-wider text-white/40 mb-2">Recent projects</h3>
        {data.projects.length ? (
          <div className="space-y-1.5">
            {data.projects.map((p) => (
              <div key={p.id} className="flex items-center justify-between px-3 py-2 rounded-lg bg-white/[0.03] border border-white/[0.07] text-sm">
                <span className="text-white/85 truncate max-w-[55%]">{p.title}</span>
                <span className="text-xs text-white/40">
                  {p.duration ? `${(p.duration / 60).toFixed(1)} min · ` : ''}
                  {fmtDate(p.createdAt)}
                </span>
                <StatusBadge status={p.status} />
              </div>
            ))}
          </div>
        ) : (
          <p className="text-sm text-white/40">No projects.</p>
        )}
      </div>

      <div className="pt-4 border-t border-white/[0.07]">
        <h3 className="text-xs font-bold uppercase tracking-wider text-white/40 mb-3">Account actions</h3>
        <div className="flex flex-wrap gap-2">
          {u.status === 'active' ? (
            <Button variant="danger" onClick={async () => (await confirmDialog('Suspend this account? They will be signed out.', { title: 'Suspend account', confirmLabel: 'Suspend', danger: true })) && patch({ status: 'suspended' })}>
              <Ban className="w-4 h-4" /> Suspend
            </Button>
          ) : (
            <Button onClick={() => patch({ status: 'active' })}>
              <CheckCircle2 className="w-4 h-4" /> Reactivate
            </Button>
          )}
          {u.role === 'user' ? (
            <Button onClick={async () => (await confirmDialog('Make this user an admin? They will only see the admin console.', { title: 'Make admin', confirmLabel: 'Make admin' })) && patch({ role: 'admin' })}>
              Make admin
            </Button>
          ) : (
            <Button onClick={() => patch({ role: 'user' })}>Remove admin</Button>
          )}
          <Button variant="danger" onClick={remove}>
            <Trash2 className="w-4 h-4" /> Delete account
          </Button>
        </div>
      </div>
    </Drawer>
  );
}

export default function AdminUsersPage() {
  const [filters, setFilters] = useState({ q: '', plan: '', role: '', status: '', page: 1 });
  const [search, setSearch] = useState('');
  const [result, setResult] = useState(null);
  const [plans, setPlans] = useState([]);
  const [error, setError] = useState('');
  const [openId, setOpenId] = useState(null);

  const load = useCallback(async () => {
    try {
      setResult(await adminApi.users(filters));
    } catch (e) {
      setError(e.message);
    }
  }, [filters]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    adminApi.plans().then((r) => setPlans(r.plans)).catch(() => {});
  }, []);

  // search as you type, but not on every keystroke
  useEffect(() => {
    const t = setTimeout(() => setFilters((f) => (f.q === search ? f : { ...f, q: search, page: 1 })), 300);
    return () => clearTimeout(t);
  }, [search]);

  const setFilter = (key) => (e) => setFilters((f) => ({ ...f, [key]: e.target.value, page: 1 }));
  const planName = (code) => plans.find((p) => p.code === code)?.name || code;
  const pages = result ? Math.max(Math.ceil(result.total / result.pageSize), 1) : 1;

  return (
    <div>
      <PageHeader title="Users" subtitle="Search accounts, change plans, grant minutes, suspend or delete." />
      <ErrorNote>{error}</ErrorNote>

      <Card>
        <div className="p-4 flex flex-col md:flex-row gap-3 border-b border-white/[0.07]">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-white/40 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, email or company"
              className="w-full pl-9 pr-3 py-2 rounded-lg bg-white/[0.04] border border-white/[0.07] text-white placeholder-white/30 text-sm focus:outline-none focus:ring-2 focus:ring-brand/50"
            />
          </div>
          <div className="grid grid-cols-3 gap-3 md:w-[420px]">
            <Select value={filters.plan} onChange={setFilter('plan')}>
              <option value="">All plans</option>
              {plans.map((p) => (
                <option key={p.code} value={p.code}>
                  {p.name}
                </option>
              ))}
            </Select>
            <Select value={filters.role} onChange={setFilter('role')}>
              <option value="">All roles</option>
              <option value="user">Users</option>
              <option value="admin">Admins</option>
            </Select>
            <Select value={filters.status} onChange={setFilter('status')}>
              <option value="">Any status</option>
              <option value="active">Active</option>
              <option value="suspended">Suspended</option>
            </Select>
          </div>
        </div>

        {!result ? (
          <Spinner />
        ) : (
          <>
            <Table
              rows={result.users}
              onRowClick={(u) => setOpenId(u.id)}
              empty="No users match these filters."
              columns={[
                {
                  key: 'email',
                  label: 'User',
                  render: (u) => (
                    <div>
                      <div className="text-white font-medium">{u.name || '—'}</div>
                      <div className="text-xs text-white/40">{u.email}</div>
                    </div>
                  ),
                },
                {
                  key: 'plan',
                  label: 'Plan',
                  render: (u) => (
                    <div>
                      <Badge tone={u.plan === 'free' ? 'slate' : 'indigo'}>{planName(u.plan)}</Badge>
                      {u.planExpiresAt && <div className="text-[11px] text-white/40 mt-1">till {fmtDate(u.planExpiresAt)}</div>}
                      {u.plan === 'free' && u.trialEndsAt && (
                        <div className={`text-[11px] mt-1 ${new Date(u.trialEndsAt) < new Date() ? 'text-rose-400' : 'text-white/40'}`}>
                          {new Date(u.trialEndsAt) < new Date() ? 'trial ended' : `trial till ${fmtDate(u.trialEndsAt)}`}
                        </div>
                      )}
                    </div>
                  ),
                },
                {
                  key: 'usage',
                  label: 'Minutes used',
                  align: 'right',
                  render: (u) => {
                    // usage resets lazily, so an old reset date means nothing used this month
                    const reset = u.usageResetAt && new Date(u.usageResetAt);
                    const now = new Date();
                    const thisMonth = reset && reset.getMonth() === now.getMonth() && reset.getFullYear() === now.getFullYear();
                    // trial minutes never reset
                    return thisMonth || u.plan === 'free' ? u.monthlyUsageMinutes.toFixed(1) : '0.0';
                  },
                },
                { key: 'projects', label: 'Projects', align: 'right', render: (u) => u._count.projects },
                {
                  key: 'status',
                  label: 'Status',
                  render: (u) => (
                    <div className="flex gap-1.5">
                      <StatusBadge status={u.status} />
                      {u.role === 'admin' && <Badge tone="amber">admin</Badge>}
                    </div>
                  ),
                },
                { key: 'createdAt', label: 'Joined', render: (u) => fmtDate(u.createdAt) },
              ]}
            />
            <div className="flex items-center justify-between px-4 py-3 border-t border-white/[0.07] text-xs text-white/55">
              <span>{result.total} users</span>
              <div className="flex items-center gap-2">
                <Button size="sm" variant="ghost" disabled={filters.page <= 1} onClick={() => setFilters((f) => ({ ...f, page: f.page - 1 }))}>
                  <ChevronLeft className="w-4 h-4" />
                </Button>
                <span>
                  Page {filters.page} of {pages}
                </span>
                <Button size="sm" variant="ghost" disabled={filters.page >= pages} onClick={() => setFilters((f) => ({ ...f, page: f.page + 1 }))}>
                  <ChevronRight className="w-4 h-4" />
                </Button>
              </div>
            </div>
          </>
        )}
      </Card>

      {openId && <UserDrawer userId={openId} plans={plans} onClose={() => setOpenId(null)} onChanged={load} />}
    </div>
  );
}
