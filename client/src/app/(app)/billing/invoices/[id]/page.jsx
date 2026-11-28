'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft, Download, Loader2, Printer } from 'lucide-react';
import { billingApi, invoicePdfUrl } from '@/features/billing/api';
import { InvoiceSheet } from '@/features/billing/InvoiceSheet';

export default function CustomerInvoicePage() {
  const { id } = useParams();
  const [invoice, setInvoice] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    billingApi
      .invoice(id)
      .then((r) => setInvoice(r.invoice))
      .catch((e) => setError(e.message));
  }, [id]);

  return (
    <div className="max-w-4xl mx-auto">
      <div className="print:hidden flex flex-wrap items-center justify-between gap-3 mb-6">
        <Link href="/billing/invoices" className="flex items-center gap-1.5 text-sm text-white/50 hover:text-white">
          <ArrowLeft className="w-4 h-4" /> All invoices
        </Link>
        {invoice && (
          <div className="flex items-center gap-2">
            <button
              onClick={() => window.print()}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-semibold text-white/70 hover:bg-white/[0.07]"
            >
              <Printer className="w-4 h-4" /> Print
            </button>
            <a
              href={invoicePdfUrl(invoice.id)}
              download
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-semibold bg-brand-gradient hover:brightness-110 text-white"
            >
              <Download className="w-4 h-4" /> Download PDF
            </a>
          </div>
        )}
      </div>
      {error && <p className="text-ios-red text-sm">{error}</p>}
      {!invoice && !error && (
        <div className="flex justify-center py-24">
          <Loader2 className="w-7 h-7 text-brand-soft animate-spin" />
        </div>
      )}
      {invoice && <InvoiceSheet invoice={invoice} />}
    </div>
  );
}
