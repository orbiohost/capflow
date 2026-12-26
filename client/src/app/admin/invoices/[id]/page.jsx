'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft, Ban, CheckCircle2, Download, Printer, Undo2 } from 'lucide-react';
import { PAYMENT_METHODS } from '@framity/shared';
import { adminInvoicePdfUrl } from '@/features/billing/api';
import { InvoiceSheet } from '@/features/billing/InvoiceSheet';
import { adminApi, fmtDate, inr } from '@/features/admin/api';
import { Button, Popup, ErrorNote, Field, Input, Select, Spinner, StatusBadge, Toggle } from '@/features/admin/components/ui';
import { confirmDialog, toast } from '@/components/ui/dialogs';

function MarkPaid({ invoice, onClose, onDone }) {
  const [method, setMethod] = useState('upi');
  const [ref, setRef] = useState('');
  const [error, setError] = useState('');

  const submit = async () => {
    try {
      await adminApi.updateInvoice(invoice.id, { status: 'paid', paymentMethod: method, paymentRef: ref || null });
      onDone();
    } catch (e) {
      setError(e.message);
    }
  };

  return (
    <Popup
      title={`Mark ${invoice.number} as paid`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={submit}>
            Confirm payment
          </Button>
        </>
      }
    >
      <ErrorNote>{error}</ErrorNote>
      <Field label="Payment method">
        <Select value={method} onChange={(e) => setMethod(e.target.value)}>
          {PAYMENT_METHODS.map((m) => (
            <option key={m} value={m}>
              {m.replace('_', ' ')}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Transaction / UTR reference">
        <Input value={ref} onChange={(e) => setRef(e.target.value)} />
      </Field>
      {invoice.applyPlan && (
        <p className="text-sm text-white/55">
          The customer moves to <b className="text-white">{invoice.planName}</b> until {fmtDate(invoice.periodEnd)}.
        </p>
      )}
    </Popup>
  );
}

export default function InvoicePage() {
  const { id } = useParams();
  const [invoice, setInvoice] = useState(null);
  const [error, setError] = useState('');
  const [paying, setPaying] = useState(false);
  const [revokePlan, setRevokePlan] = useState(true);
  const [refundGateway, setRefundGateway] = useState(true);

  const load = useCallback(async () => {
    try {
      const res = await adminApi.invoice(id);
      setInvoice(res.invoice);
    } catch (e) {
      setError(e.message);
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  const changeStatus = async (status, question) => {
    if (!(await confirmDialog(question, { danger: status === 'refunded' || status === 'void' }))) return;
    try {
      const refund = status === 'refunded' ? { revokePlan, refundGateway } : {};
      await adminApi.updateInvoice(id, { status, ...refund });
      load();
    } catch (e) {
      toast.error(e.message);
    }
  };

  if (!invoice) return error ? <ErrorNote>{error}</ErrorNote> : <Spinner />;

  const viaRazorpay = invoice.paymentMethod === 'razorpay' && invoice.paymentRef?.startsWith('pay_');

  return (
    <div>
      {/* toolbar, not printed */}
      <div className="print:hidden flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-6">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <Link href="/admin/invoices" aria-label="All invoices" className="p-2.5 -ml-2.5 lg:p-1.5 lg:ml-0 rounded-lg text-white/55 hover:text-white hover:bg-white/[0.07]">
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <h1 className="min-w-0 truncate text-lg sm:text-xl font-extrabold text-white font-mono">{invoice.number}</h1>
          <StatusBadge status={invoice.status} />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {invoice.status === 'unpaid' && (
            <>
              <Button variant="primary" onClick={() => setPaying(true)}>
                <CheckCircle2 className="w-4 h-4" /> Mark paid
              </Button>
              <Button variant="danger" onClick={() => changeStatus('void', 'Void this invoice? The number stays used, as GST rules require.')}>
                <Ban className="w-4 h-4" /> Void
              </Button>
            </>
          )}
          {invoice.status === 'paid' && (
            <>
              {viaRazorpay && <Toggle checked={refundGateway} onChange={setRefundGateway} label="Refund money via Razorpay" />}
              {invoice.planCode && <Toggle checked={revokePlan} onChange={setRevokePlan} label="Also move user to Free" />}
              {!invoice.planCode && viaRazorpay && <Toggle checked={revokePlan} onChange={setRevokePlan} label="Also take the credits back" />}
              <Button
                variant="danger"
                onClick={() =>
                  changeStatus(
                    'refunded',
                    viaRazorpay && refundGateway
                      ? `Refund ${inr(invoice.total, 2)} to the customer through Razorpay? Issue a credit note for your GST return.`
                      : 'Mark this invoice as refunded? Issue a credit note for your GST return.',
                  )
                }
              >
                <Undo2 className="w-4 h-4" /> Refund
              </Button>
            </>
          )}
          <Button onClick={() => window.print()}>
            <Printer className="w-4 h-4" /> Print
          </Button>
          <a
            href={adminInvoicePdfUrl(invoice.id)}
            download
            className="inline-flex items-center gap-1.5 px-3.5 h-10 lg:h-9 rounded-[11px] text-[13px] font-semibold bg-brand hover:bg-brand/90 text-white"
          >
            <Download className="w-4 h-4" /> Download PDF
          </a>
        </div>
      </div>

      {(invoice.paymentRef || invoice.notes) && (
        <div className="print:hidden mb-4 text-xs text-white/55 space-y-0.5">
          {invoice.paymentMethod && <div>Paid via {invoice.paymentMethod.replace('_', ' ')} {invoice.paymentRef && `· ref ${invoice.paymentRef}`} · {fmtDate(invoice.paidAt)}</div>}
          {invoice.notes && <div>Note: {invoice.notes}</div>}
        </div>
      )}

      <InvoiceSheet invoice={invoice} />

      {paying && (
        <MarkPaid
          invoice={invoice}
          onClose={() => setPaying(false)}
          onDone={() => {
            setPaying(false);
            load();
          }}
        />
      )}
    </div>
  );
}
