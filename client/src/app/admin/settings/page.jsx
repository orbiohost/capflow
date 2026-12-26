'use client';

import React, { useEffect, useState } from 'react';
import { Save } from 'lucide-react';
import { GST_STATES, isValidGstin } from '@framity/shared';
import { adminApi } from '@/features/admin/api';
import { Button, Card, ErrorNote, Field, Input, NumberInput, PageHeader, Select, Spinner, Textarea, Toggle } from '@/features/admin/components/ui';

export default function AdminSettingsPage() {
  const [billing, setBilling] = useState(null);
  const [razorpay, setRazorpay] = useState(null);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    adminApi
      .settings()
      .then((r) => {
        setBilling(r.billing);
        setRazorpay(r.razorpay);
      })
      .catch((e) => setError(e.message));
  }, []);

  if (!billing) return error ? <ErrorNote>{error}</ErrorNote> : <Spinner />;

  const set = (key) => (v) => setBilling((b) => ({ ...b, [key]: v?.target ? v.target.value : v }));

  const save = async () => {
    setError('');
    setSaving(true);
    try {
      const res = await adminApi.saveBilling(billing);
      setBilling(res.billing);
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  const gstinState = isValidGstin(billing.gstin) ? billing.gstin.slice(0, 2) : '';

  return (
    <div className="max-w-3xl">
      <PageHeader
        bar
        title="Settings"
        subtitle="Your business details, printed on every invoice. Invoices already issued keep the details they were issued with."
        actions={
          <>
            {saved && <span className="text-xs text-emerald-400">Saved</span>}
            <Button variant="primary" onClick={save} disabled={saving}>
              <Save className="w-4 h-4" /> {saving ? 'Saving…' : 'Save'}
            </Button>
          </>
        }
      />
      <div className="space-y-6">
        <ErrorNote>{error}</ErrorNote>

        <Card title="Business">
          <div className="p-5 grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Legal name">
              <Input value={billing.legalName} onChange={set('legalName')} />
            </Field>
            <Field label="Trade name (optional)">
              <Input value={billing.tradeName} onChange={set('tradeName')} />
            </Field>
            <Field label="Address" className="sm:col-span-2">
              <Textarea value={billing.address} onChange={set('address')} />
            </Field>
            <Field label="State" hint="Decides CGST + SGST (same state) vs IGST (other states)">
              <Select value={billing.state} onChange={set('state')}>
                <option value="">Select state</option>
                {GST_STATES.map((s) => (
                  <option key={s.code} value={s.code}>
                    {s.code} · {s.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="PAN">
              <Input value={billing.pan} onChange={(e) => set('pan')(e.target.value.toUpperCase())} maxLength={10} />
            </Field>
            <Field label="Email">
              <Input type="email" value={billing.email} onChange={set('email')} />
            </Field>
            <Field label="Phone">
              <Input value={billing.phone} onChange={set('phone')} />
            </Field>
          </div>
        </Card>

        <Card title="GST">
          <div className="p-5 space-y-4">
            <Toggle checked={billing.gstRegistered} onChange={set('gstRegistered')} label="Registered under GST (charge GST on invoices)" />
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Field
                label="GSTIN"
                hint={
                  billing.gstin && !isValidGstin(billing.gstin)
                    ? 'Not a valid GSTIN'
                    : gstinState && billing.state && gstinState !== billing.state
                      ? 'GSTIN state code differs from the state above'
                      : undefined
                }
              >
                <Input value={billing.gstin} onChange={(e) => set('gstin')(e.target.value.toUpperCase())} maxLength={15} disabled={!billing.gstRegistered} />
              </Field>
              <Field label="GST rate (%)">
                <NumberInput value={billing.gstRate} onChange={set('gstRate')} min={0} max={28} disabled={!billing.gstRegistered} />
              </Field>
              <Field label="SAC code" hint="Confirm with your CA">
                <Input value={billing.sac} onChange={set('sac')} maxLength={8} />
              </Field>
            </div>
            {!billing.gstRegistered && (
              <p className="text-xs text-amber-400">
                Without GST registration invoices are issued without tax. Registration is generally required once turnover crosses ₹20
                lakh (₹10 lakh in special category states). Check with your CA.
              </p>
            )}
          </div>
        </Card>

        {razorpay && (
          <Card title="Online payments (Razorpay)">
            <div className="p-5 space-y-2 text-sm">
              <Status ok={razorpay.enabled} label={razorpay.enabled ? `API keys set (${razorpay.mode} mode)` : 'RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET missing in server/.env'} />
              <Status ok={razorpay.webhook} label={razorpay.webhook ? 'Webhook secret set' : 'RAZORPAY_WEBHOOK_SECRET missing: payments only confirm while the customer keeps the tab open'} />
              <Status
                ok={!!(billing.legalName && billing.address && billing.state && (!billing.gstRegistered || billing.gstin))}
                label="Business details complete (needed before customers can pay)"
              />
              <div className="pt-2 text-xs text-white/55">
                Webhook URL for the Razorpay dashboard: <code className="text-white/85 select-all break-all">{razorpay.webhookUrl}</code>
                <br />
                Events: payment.captured, order.paid, payment.failed
              </div>
              {razorpay.mode === 'test' && <p className="text-xs text-amber-400">Test mode: no real money moves. Switch to rzp_live_ keys to go live.</p>}
            </div>
          </Card>
        )}

        <Card title="Invoice format">
          <div className="p-5 grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Invoice prefix" hint={`Numbers look like ${billing.invoicePrefix || 'CF'}/26-27/0001 and restart each financial year`}>
              <Input value={billing.invoicePrefix} onChange={set('invoicePrefix')} maxLength={6} />
            </Field>
            <div />
            <Field label="Bank details (printed on unpaid invoices too)" className="sm:col-span-2">
              <Textarea value={billing.bankDetails} onChange={set('bankDetails')} placeholder={'Bank: …\nA/c no: …\nIFSC: …\nUPI: …'} />
            </Field>
            <Field label="Terms / footer" className="sm:col-span-2">
              <Textarea value={billing.terms} onChange={set('terms')} />
            </Field>
          </div>
        </Card>
      </div>
    </div>
  );
}

function Status({ ok, label }) {
  return (
    <div className="flex items-start gap-2">
      <span className={`mt-1.5 w-2 h-2 rounded-full shrink-0 ${ok ? 'bg-emerald-400' : 'bg-amber-400'}`} />
      <span className={ok ? 'text-white/85' : 'text-amber-300'}>
        {ok ? '' : 'Needs attention: '}
        {label}
      </span>
    </div>
  );
}
