'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Download, Eye, FileText, Loader2, Receipt } from 'lucide-react';
import { billingApi, invoicePdfUrl } from '@/features/billing/api';
import { fmtDate, inr } from '@/features/account/api';
import { Card, PageHeader, Stat, StatusBadge } from '@/features/account/ui';

export default function InvoicesPage() {
  const [invoices, setInvoices] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    billingApi
      .invoices()
      .then((r) => setInvoices(r.invoices))
      .catch((e) => setError(e.message));
  }, []);

  if (!invoices) {
    return (
      <div className="flex justify-center py-24">
        {error ? <p className="text-ios-red text-sm">{error}</p> : <Loader2 className="w-7 h-7 text-brand-soft animate-spin" />}
      </div>
    );
  }

  const paid = invoices.filter((i) => i.status === 'paid');
  const totalPaid = paid.reduce((s, i) => s + i.total, 0);
  const totalGst = paid.reduce((s, i) => s + (i.cgst || 0) + (i.sgst || 0) + (i.igst || 0), 0);

  return (
    <div>
      <PageHeader
        title="Invoices"
        description="Download GST tax invoices for every payment. Add your GSTIN on the billing page to claim input tax credit."
        actions={
          <Link href="/billing#billing-details" className="px-4 py-2 rounded-lg text-sm font-semibold bg-white/[0.08] hover:bg-white/[0.13] border border-white/[0.08] text-white">
            Edit billing details
          </Link>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
        <Stat label="Invoices" count={invoices.length} icon={Receipt} />
        <Stat label="Total paid" value={inr(totalPaid)} icon={FileText} accent="green" />
        <Stat label="GST paid" value={inr(totalGst)} hint="CGST + SGST + IGST" icon={FileText} accent="teal" />
      </div>

      {invoices.length === 0 ? (
        <Card>
          <div className="text-center py-10">
            <Receipt className="w-10 h-10 text-white/30 mx-auto" />
            <h3 className="mt-3 font-bold text-white">No invoices yet</h3>
            <p className="text-sm text-white/50 mt-1">You&apos;ll get a GST invoice here as soon as you buy or renew a plan.</p>
            <Link href="/billing" className="mt-5 inline-block px-5 py-2 rounded-lg text-sm font-semibold bg-brand-gradient hover:brightness-110 text-white">
              See plans
            </Link>
          </div>
        </Card>
      ) : (
        <div className="glass-tile rounded-[20px] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-[11px] uppercase tracking-wider text-white/40 border-b border-white/[0.07]">
                  <th className="px-5 py-3 font-semibold">Invoice</th>
                  <th className="px-5 py-3 font-semibold">Date</th>
                  <th className="px-5 py-3 font-semibold">Description</th>
                  <th className="px-5 py-3 font-semibold text-right">Amount</th>
                  <th className="px-5 py-3 font-semibold">Status</th>
                  <th className="px-5 py-3" />
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {invoices.map((inv) => (
                  <tr key={inv.id} className="hover:bg-white/[0.03]">
                    <td className="px-5 py-3.5 font-mono text-xs text-white whitespace-nowrap">{inv.number}</td>
                    <td className="px-5 py-3.5 text-white/50 whitespace-nowrap">{fmtDate(inv.issuedAt)}</td>
                    <td className="px-5 py-3.5 text-white/70">
                      {inv.planName ? `${inv.planName} · ${inv.cycle || ''}` : 'Service'}
                      {inv.periodStart && (
                        <div className="text-[11px] text-white/40">
                          {fmtDate(inv.periodStart)} – {fmtDate(inv.periodEnd)}
                        </div>
                      )}
                    </td>
                    <td className="px-5 py-3.5 text-right tabular-nums text-white font-semibold whitespace-nowrap">{inr(inv.total)}</td>
                    <td className="px-5 py-3.5">
                      <StatusBadge status={inv.status} />
                    </td>
                    <td className="px-5 py-3.5">
                      <div className="flex items-center justify-end gap-1">
                        <Link
                          href={`/billing/invoices/${inv.id}`}
                          title="View"
                          className="p-2 rounded-lg text-white/50 hover:text-white hover:bg-white/[0.07]"
                        >
                          <Eye className="w-4 h-4" />
                        </Link>
                        <a
                          href={invoicePdfUrl(inv.id)}
                          download
                          title="Download PDF"
                          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-brand-soft hover:text-white hover:bg-brand/15"
                        >
                          <Download className="w-4 h-4" /> PDF
                        </a>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
