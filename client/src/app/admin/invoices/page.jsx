'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Download, Plus, Search } from 'lucide-react';
import { GST_STATES, PAYMENT_METHODS, computeGst, isValidGstin, stateName } from '@framity/shared';
import { adminApi, downloadCsv, fmtDate, inr } from '@/features/admin/api';
import {
  Button,
  Card,
  Popup,
  ErrorNote,
  Field,
  Input,
  NumberInput,
  PageHeader,
  Pager,
  Select,
  Spinner,
  StatusBadge,
  Table,
  Textarea,
  Toggle,
} from '@/features/admin/components/ui';
import { toast } from '@/components/ui/dialogs';

const METHOD_LABEL = { upi: 'UPI', bank_transfer: 'Bank transfer', card: 'Card', razorpay: 'Razorpay', cash: 'Cash', other: 'Other' };

function UserPicker({ value, onPick }) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState([]);

  useEffect(() => {
    if (value || q.trim().length < 2) return setResults([]);
    const t = setTimeout(() => adminApi.users({ q }).then((r) => setResults(r.users)).catch(() => {}), 250);
    return () => clearTimeout(t);
  }, [q, value]);

  if (value) {
    return (
      <div className="flex items-center justify-between px-3 py-2 rounded-lg bg-white/[0.04] border border-white/[0.07]">
        <div>
          <div className="text-sm text-white">{value.name || value.email}</div>
          <div className="text-xs text-white/40">{value.email} · on {value.plan}</div>
        </div>
        <Button size="sm" variant="ghost" onClick={() => onPick(null)}>
          Change
        </Button>
      </div>
    );
  }
  return (
    <div className="relative">
      <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by email or name" autoFocus />
      {results.length > 0 && (
        <div className="absolute z-10 mt-1 w-full rounded-lg bg-[#231d1a] border border-white/[0.12] shadow-xl max-h-60 overflow-y-auto">
          {results.map((u) => (
            <button key={u.id} onClick={() => onPick(u)} className="w-full text-left px-3 py-2.5 hover:bg-white/[0.07] text-sm break-words">
              <div className="text-white">{u.name || '—'}</div>
              <div className="text-xs text-white/40">{u.email}</div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function NewInvoice({ initialUserId, onClose, onCreated }) {
  const [plans, setPlans] = useState([]);
  const [billing, setBilling] = useState(null);
  const [user, setUser] = useState(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    planCode: '',
    cycle: 'monthly',
    customAmount: false,
    amount: 0,
    description: '',
    discount: 0,
    customerName: '',
    customerGstin: '',
    customerState: '',
    customerAddress: '',
    status: 'paid',
    paymentMethod: 'upi',
    paymentRef: '',
    notes: '',
    applyPlan: true,
  });
  const set = (key) => (v) => setForm((f) => ({ ...f, [key]: v?.target ? v.target.value : v }));

  useEffect(() => {
    Promise.all([adminApi.plans(), adminApi.settings()])
      .then(([p, s]) => {
        const paid = p.plans.filter((pl) => pl.code !== 'free' && pl.isActive);
        setPlans(paid);
        setBilling(s.billing);
        setForm((f) => ({ ...f, planCode: paid[0]?.code || '' }));
      })
      .catch((e) => setError(e.message));
    if (initialUserId) adminApi.user(initialUserId).then((r) => pickUser(r.user)).catch(() => {});
  }, [initialUserId]);

  const pickUser = (u) => {
    setUser(u);
    if (!u) return;
    setForm((f) => ({
      ...f,
      customerName: u.billingName || u.name || u.email,
      customerGstin: u.billingGstin || '',
      customerState: u.billingState || '',
      customerAddress: u.billingAddress || '',
    }));
  };

  const plan = plans.find((p) => p.code === form.planCode);
  const custom = !form.planCode;
  const amount = custom || form.customAmount ? Number(form.amount) || 0 : plan ? (form.cycle === 'yearly' ? plan.priceYearly : plan.priceMonthly) : 0;
  const customerState = form.customerState || (isValidGstin(form.customerGstin) ? form.customerGstin.slice(0, 2) : '');
  const tax = billing
    ? computeGst({
        amount,
        discount: Number(form.discount) || 0,
        gstRate: billing.gstRegistered ? billing.gstRate : 0,
        sellerState: billing.state,
        customerState,
      })
    : null;
  const sellerReady = billing && billing.legalName && billing.address && billing.state && (!billing.gstRegistered || billing.gstin);

  const submit = async () => {
    setError('');
    setSaving(true);
    try {
      const res = await adminApi.createInvoice({
        userId: user?.id,
        planCode: form.planCode || null,
        cycle: form.cycle,
        amount: custom || form.customAmount ? Number(form.amount) || 0 : undefined,
        description: form.description || undefined,
        discount: Number(form.discount) || 0,
        customerName: form.customerName,
        customerGstin: form.customerGstin || null,
        customerState: form.customerState || null,
        customerAddress: form.customerAddress || null,
        status: form.status,
        paymentMethod: form.status === 'paid' ? form.paymentMethod : null,
        paymentRef: form.paymentRef || null,
        notes: form.notes || null,
        applyPlan: form.applyPlan,
      });
      onCreated(res.invoice);
    } catch (e) {
      setError(e.message);
      setSaving(false);
    }
  };

  return (
    <Popup
      wide
      title="New GST invoice"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={submit} disabled={saving || !user || !sellerReady}>
            {saving ? 'Issuing…' : `Issue invoice${tax ? ` · ${inr(tax.total, 2)}` : ''}`}
          </Button>
        </>
      }
    >
      <ErrorNote>{error}</ErrorNote>
      {billing && !sellerReady && (
        <ErrorNote>
          Your business details are incomplete.{' '}
          <Link href="/admin/settings" className="underline">
            Fill them in under Settings
          </Link>{' '}
          before issuing invoices.
        </ErrorNote>
      )}

      <Field label="Customer account">
        <UserPicker value={user} onPick={pickUser} />
      </Field>

      <div className="grid grid-cols-1 min-[400px]:grid-cols-2 gap-3">
        <Field label="Plan">
          <Select value={form.planCode} onChange={set('planCode')}>
            {plans.map((p) => (
              <option key={p.code} value={p.code}>
                {p.name}
              </option>
            ))}
            <option value="">Custom line item (no plan)</option>
          </Select>
        </Field>
        {!custom && (
          <Field label="Billing cycle">
            <Select value={form.cycle} onChange={set('cycle')}>
              <option value="monthly">Monthly · {plan && inr(plan.priceMonthly)}</option>
              <option value="yearly">Yearly · {plan && inr(plan.priceYearly)}</option>
            </Select>
          </Field>
        )}
        {(custom || form.customAmount) && (
          <Field label="Amount (₹, excl. GST)">
            <NumberInput value={form.amount} onChange={set('amount')} min={0} />
          </Field>
        )}
        <Field label="Discount (₹)">
          <NumberInput value={form.discount} onChange={set('discount')} min={0} />
        </Field>
        <Field label="Description" className="col-span-full" hint={custom ? 'Required for a custom item' : 'Leave empty to use the plan name and period'}>
          <Input value={form.description} onChange={set('description')} />
        </Field>
      </div>
      {!custom && <Toggle checked={form.customAmount} onChange={set('customAmount')} label="Override the plan price" />}

      <div>
        <h3 className="text-xs font-bold uppercase tracking-wider text-white/40 mb-3">Bill to</h3>
        <div className="grid grid-cols-1 min-[400px]:grid-cols-2 gap-3">
          <Field label="Name / company">
            <Input value={form.customerName} onChange={set('customerName')} />
          </Field>
          <Field label="GSTIN (B2B)" hint={form.customerGstin && !isValidGstin(form.customerGstin) ? 'Not a valid GSTIN' : 'Optional'}>
            <Input value={form.customerGstin} onChange={(e) => set('customerGstin')(e.target.value.toUpperCase())} maxLength={15} />
          </Field>
          <Field label="State (place of supply)" className="col-span-full">
            <Select value={form.customerState} onChange={set('customerState')}>
              <option value="">{customerState ? `From GSTIN: ${stateName(customerState)}` : 'Not known (same as your state)'}</option>
              {GST_STATES.map((s) => (
                <option key={s.code} value={s.code}>
                  {s.code} · {s.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Address" className="col-span-full">
            <Textarea value={form.customerAddress} onChange={set('customerAddress')} />
          </Field>
        </div>
      </div>

      <div>
        <h3 className="text-xs font-bold uppercase tracking-wider text-white/40 mb-3">Payment</h3>
        <div className="grid grid-cols-1 min-[400px]:grid-cols-2 gap-3">
          <Field label="Status">
            <Select value={form.status} onChange={set('status')}>
              <option value="paid">Paid</option>
              <option value="unpaid">Unpaid (send for payment)</option>
            </Select>
          </Field>
          {form.status === 'paid' && (
            <Field label="Method">
              <Select value={form.paymentMethod} onChange={set('paymentMethod')}>
                {PAYMENT_METHODS.map((m) => (
                  <option key={m} value={m}>
                    {METHOD_LABEL[m]}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          <Field label="Transaction / UTR reference">
            <Input value={form.paymentRef} onChange={set('paymentRef')} />
          </Field>
          <Field label="Internal notes">
            <Input value={form.notes} onChange={set('notes')} />
          </Field>
        </div>
        {!custom && (
          <div className="mt-3">
            <Toggle
              checked={form.applyPlan}
              onChange={set('applyPlan')}
              label={form.status === 'paid' ? 'Activate the plan now' : 'Activate the plan once marked paid'}
            />
          </div>
        )}
      </div>

      {tax && (
        <div className="rounded-xl bg-black/30 border border-white/[0.07] p-4 text-sm space-y-1.5">
          <Row label="Amount" value={inr(tax.amount, 2)} />
          {tax.discount > 0 && <Row label="Discount" value={`− ${inr(tax.discount, 2)}`} />}
          <Row label="Taxable value" value={inr(tax.taxableValue, 2)} />
          {tax.interState ? (
            <Row label={`IGST @ ${tax.gstRate}%`} value={inr(tax.igst, 2)} />
          ) : (
            <>
              <Row label={`CGST @ ${tax.gstRate / 2}%`} value={inr(tax.cgst, 2)} />
              <Row label={`SGST @ ${tax.gstRate / 2}%`} value={inr(tax.sgst, 2)} />
            </>
          )}
          <div className="pt-1.5 border-t border-white/[0.07]">
            <Row label="Total" value={inr(tax.total, 2)} strong />
          </div>
          <p className="text-[11px] text-white/40 pt-1">
            {tax.interState
              ? `Inter-state supply (${stateName(billing.state)} → ${stateName(customerState)}): IGST applies.`
              : 'Intra-state supply: CGST + SGST apply.'}
          </p>
        </div>
      )}
    </Popup>
  );
}

function Row({ label, value, strong }) {
  return (
    <div className="flex justify-between">
      <span className="text-white/55">{label}</span>
      <span className={`tabular-nums ${strong ? 'text-white font-bold' : 'text-white/85'}`}>{value}</span>
    </div>
  );
}

// Razorpay payments where money may have been taken but no invoice was issued
function StuckPayments({ onFixed }) {
  const [payments, setPayments] = useState([]);
  const load = useCallback(() => adminApi.stuckPayments().then((r) => setPayments(r.payments)).catch(() => {}), []);
  useEffect(() => {
    load();
  }, [load]);

  const retry = async (p) => {
    try {
      await adminApi.retryPayment(p.id);
      load();
      onFixed();
    } catch (e) {
      toast.error(e.message);
    }
  };

  if (!payments.length) return null;
  return (
    <Card title="Razorpay payments needing attention" className="mb-6 border-amber-500/40">
      <Table
        rows={payments}
        columns={[
          { key: 'email', label: 'Customer' },
          { key: 'plan', label: 'Plan', render: (p) => `${p.planCode} · ${p.cycle}` },
          { key: 'amount', label: 'Amount', align: 'right', render: (p) => inr(p.amountPaise / 100, 2) },
          { key: 'paymentId', label: 'Payment', wide: true, render: (p) => <span className="font-mono text-xs">{p.paymentId}</span> },
          { key: 'error', label: 'Problem', wide: true, render: (p) => <span className="text-xs text-amber-300">{p.error || p.status}</span> },
          { key: 'when', label: 'When', render: (p) => fmtDate(p.createdAt) },
          { key: 'retry', label: '', render: (p) => <Button size="sm" onClick={() => retry(p)}>Retry</Button> },
        ]}
      />
    </Card>
  );
}

export default function AdminInvoicesPage() {
  const router = useRouter();
  const [filters, setFilters] = useState({ status: '', q: '', from: '', to: '', page: 1 });
  const [search, setSearch] = useState('');
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [creating, setCreating] = useState(null); // null | { userId }

  // /admin/invoices?new=<userId> opens the form for that user (link from the Users page)
  useEffect(() => {
    const userId = new URLSearchParams(window.location.search).get('new');
    if (userId) setCreating({ userId });
  }, []);

  const load = useCallback(async () => {
    try {
      setResult(await adminApi.invoices(filters));
    } catch (e) {
      setError(e.message);
    }
  }, [filters]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    const t = setTimeout(() => setFilters((f) => (f.q === search ? f : { ...f, q: search, page: 1 })), 300);
    return () => clearTimeout(t);
  }, [search]);

  const setFilter = (key) => (e) => setFilters((f) => ({ ...f, [key]: e.target.value, page: 1 }));

  const exportCsv = () => {
    const rows = [
      ['Invoice no', 'Date', 'Status', 'Customer', 'Email', 'GSTIN', 'State', 'Plan', 'Taxable value', 'CGST', 'SGST', 'IGST', 'Total', 'Payment method', 'Reference'],
      ...result.invoices.map((i) => [
        i.number,
        new Date(i.issuedAt).toLocaleDateString('en-IN'),
        i.status,
        i.customerName,
        i.customerEmail,
        i.customerGstin || '',
        i.customerState ? `${i.customerState} ${stateName(i.customerState)}` : '',
        i.planName || i.description,
        i.taxableValue,
        i.cgst,
        i.sgst,
        i.igst,
        i.total,
        i.paymentMethod || '',
        i.paymentRef || '',
      ]),
    ];
    downloadCsv(`invoices-${new Date().toISOString().slice(0, 10)}.csv`, rows);
  };

  const sums = result?.sums || {};

  return (
    <div>
      <PageHeader
        title="Invoices"
        subtitle="GST invoices for plan purchases. Issued invoices can't be edited: void and reissue instead."
        actions={
          <>
            <Button onClick={exportCsv} disabled={!result?.invoices.length}>
              <Download className="w-4 h-4" /> CSV
            </Button>
            <Button variant="primary" onClick={() => setCreating({})}>
              <Plus className="w-4 h-4" /> New invoice
            </Button>
          </>
        }
      />
      <ErrorNote>{error}</ErrorNote>

      <StuckPayments onFixed={load} />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 mb-6">
        <SumTile label="Taxable value" value={inr(sums.taxableValue, 2)} />
        <SumTile label="CGST + SGST" value={inr((sums.cgst || 0) + (sums.sgst || 0), 2)} />
        <SumTile label="IGST" value={inr(sums.igst, 2)} />
        <SumTile label="Invoice total" value={inr(sums.total, 2)} />
      </div>

      <Card>
        <div className="p-4 flex flex-col lg:flex-row gap-3 border-b border-white/[0.07]">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-white/40 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Invoice no, customer, email or GSTIN"
              className="w-full pl-9 pr-3 py-2 rounded-lg bg-white/[0.04] border border-white/[0.07] text-white placeholder-white/30 text-sm focus:outline-none focus:ring-2 focus:ring-brand/50"
            />
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-3 gap-3 lg:w-[480px]">
            <Select value={filters.status} onChange={setFilter('status')} className="col-span-2 lg:col-span-1">
              <option value="">Paid + unpaid</option>
              <option value="paid">Paid</option>
              <option value="unpaid">Unpaid</option>
              <option value="void">Void</option>
              <option value="refunded">Refunded</option>
            </Select>
            {[['from', 'From'], ['to', 'To']].map(([k, label]) => (
              <label key={k} className="min-w-0">
                <span className="lg:sr-only block mb-1 text-[12px] text-white/50">{label}</span>
                <Input type="date" value={filters[k]} onChange={setFilter(k)} title={label} />
              </label>
            ))}
          </div>
        </div>

        {!result ? (
          <Spinner />
        ) : (
          <>
          <Table
            rows={result.invoices}
            empty="No invoices yet. Issue one when a customer pays for a plan."
            onRowClick={(i) => router.push(`/admin/invoices/${i.id}`)}
            columns={[
              { key: 'number', label: 'Invoice', render: (i) => <span className="font-mono text-xs text-white">{i.number}</span> },
              { key: 'issuedAt', label: 'Date', render: (i) => fmtDate(i.issuedAt) },
              {
                key: 'customer',
                label: 'Customer',
                render: (i) => (
                  <div>
                    <div className="text-white">{i.customerName}</div>
                    <div className="text-xs text-white/40">{i.customerGstin || i.customerEmail}</div>
                  </div>
                ),
              },
              { key: 'plan', label: 'Item', render: (i) => (i.planName ? `${i.planName} · ${i.cycle}` : i.description) },
              { key: 'taxableValue', label: 'Taxable', align: 'right', render: (i) => inr(i.taxableValue, 2) },
              { key: 'gst', label: 'GST', align: 'right', render: (i) => inr(i.cgst + i.sgst + i.igst, 2) },
              { key: 'total', label: 'Total', align: 'right', render: (i) => <span className="text-white font-semibold">{inr(i.total, 2)}</span> },
              { key: 'status', label: 'Status', render: (i) => <StatusBadge status={i.status} /> },
            ]}
          />
          {result.total > 0 && <Pager page={filters.page} pages={Math.max(1, Math.ceil(result.total / result.pageSize))} onPage={(page) => setFilters((f) => ({ ...f, page }))}>{result.total} invoice{result.total === 1 ? '' : 's'}</Pager>}
          </>
        )}
      </Card>

      {creating && (
        <NewInvoice
          initialUserId={creating.userId}
          onClose={() => setCreating(null)}
          onCreated={(invoice) => {
            setCreating(null);
            router.push(`/admin/invoices/${invoice.id}`);
          }}
        />
      )}
    </div>
  );
}

function SumTile({ label, value }) {
  return (
    <div className="glass-card p-3.5 sm:p-4 rounded-2xl border border-white/[0.07]">
      <div className="text-[11px] font-semibold text-white/55 uppercase tracking-wider">{label}</div>
      <div className="text-[15px] sm:text-lg font-extrabold text-white mt-1 tabular-nums break-words">{value}</div>
    </div>
  );
}
