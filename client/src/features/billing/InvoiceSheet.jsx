'use client';

import React from 'react';
import { amountInWords, stateName } from '@framity/shared';
import { fmtDate } from '@/features/admin/api';

const money = (n) => (Number(n) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// The printable GST invoice. Plain black on white so it prints and saves as PDF cleanly.
// Shown to admins and to the customer, so nothing internal goes on it.
export function InvoiceSheet({ invoice }) {
  const s = invoice.seller;
  const registered = s.gstRegistered !== false && invoice.gstRate > 0;
  const interState = invoice.igst > 0;
  const placeOfSupply = invoice.customerState || s.state;
  const half = invoice.gstRate / 2;

  return (
    <div className="invoice-sheet relative bg-white text-slate-900 rounded-xl shadow-2xl max-w-[820px] mx-auto p-5 sm:p-10 print:shadow-none print:rounded-none print:p-0 text-[13px] leading-relaxed">
      {(invoice.status === 'void' || invoice.status === 'refunded') && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
          <span className="text-7xl font-black text-rose-500/15 uppercase -rotate-12">{invoice.status}</span>
        </div>
      )}

      <div className="flex flex-col sm:flex-row print:flex-row justify-between items-start gap-5 sm:gap-6 pb-5 border-b-2 border-slate-900">
        <div>
          <img src="/logo/framity-dark.svg" alt="Framity" width={124} height={28} className="h-7 w-auto mb-3" />
          <div className="text-2xl font-extrabold">{s.legalName}</div>
          {s.tradeName && <div className="text-slate-600">{s.tradeName}</div>}
          <div className="whitespace-pre-line text-slate-700 mt-1">{s.address}</div>
          <div className="text-slate-700">State: {stateName(s.state)} ({s.state})</div>
          {s.gstin && <div className="font-semibold mt-1">GSTIN: {s.gstin}</div>}
          {s.pan && <div className="text-slate-700">PAN: {s.pan}</div>}
          <div className="text-slate-700">{[s.email, s.phone].filter(Boolean).join(' · ')}</div>
        </div>
        <div className="sm:text-right print:text-right sm:shrink-0 print:shrink-0">
          <div className="text-xl font-extrabold tracking-wide">{registered ? 'TAX INVOICE' : 'INVOICE'}</div>
          <div className="text-xs text-slate-500">Original for recipient</div>
          <table className="mt-3 sm:ml-auto print:ml-auto text-left">
            <tbody>
              <Meta label="Invoice no." value={invoice.number} />
              <Meta label="Date" value={fmtDate(invoice.issuedAt)} />
              <Meta label="Place of supply" value={`${stateName(placeOfSupply)} (${placeOfSupply})`} />
              <Meta label="Status" value={invoice.status.toUpperCase()} />
            </tbody>
          </table>
        </div>
      </div>

      <div className="py-5 border-b border-slate-300">
        <div className="text-xs font-bold uppercase text-slate-500 mb-1">Bill to</div>
        <div className="font-bold text-base">{invoice.customerName}</div>
        {invoice.customerAddress && <div className="whitespace-pre-line text-slate-700">{invoice.customerAddress}</div>}
        {invoice.customerState && <div className="text-slate-700">State: {stateName(invoice.customerState)} ({invoice.customerState})</div>}
        {invoice.customerGstin && <div className="font-semibold">GSTIN: {invoice.customerGstin}</div>}
        <div className="text-slate-700">{invoice.customerEmail}</div>
      </div>

      <table className="w-full mt-5 border-collapse">
        <thead>
          <tr className="bg-slate-100 text-left text-xs uppercase text-slate-600">
            <th className="hidden sm:table-cell print:table-cell p-2 border border-slate-300 w-8">#</th>
            <th className="p-2 border border-slate-300">Description</th>
            <th className="p-2 border border-slate-300">SAC</th>
            <th className="hidden sm:table-cell print:table-cell p-2 border border-slate-300 text-right">Qty</th>
            <th className="hidden sm:table-cell print:table-cell p-2 border border-slate-300 text-right">Rate (₹)</th>
            <th className="p-2 border border-slate-300 text-right">Amount (₹)</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td className="hidden sm:table-cell print:table-cell p-2 border border-slate-300 align-top">1</td>
            <td className="p-2 border border-slate-300">{invoice.description}</td>
            <td className="p-2 border border-slate-300">{invoice.sac}</td>
            <td className="hidden sm:table-cell print:table-cell p-2 border border-slate-300 text-right">1</td>
            <td className="hidden sm:table-cell print:table-cell p-2 border border-slate-300 text-right">{money(invoice.amount)}</td>
            <td className="p-2 border border-slate-300 text-right">{money(invoice.amount)}</td>
          </tr>
        </tbody>
      </table>

      <div className="flex justify-end mt-4">
        <table className="w-full sm:w-80 print:w-80">
          <tbody>
            <Total label="Sub-total" value={money(invoice.amount)} />
            {invoice.discount > 0 && <Total label="Discount" value={`− ${money(invoice.discount)}`} />}
            <Total label="Taxable value" value={money(invoice.taxableValue)} />
            {registered &&
              (interState ? (
                <Total label={`IGST @ ${invoice.gstRate}%`} value={money(invoice.igst)} />
              ) : (
                <>
                  <Total label={`CGST @ ${half}%`} value={money(invoice.cgst)} />
                  <Total label={`SGST @ ${half}%`} value={money(invoice.sgst)} />
                </>
              ))}
            <tr className="border-t-2 border-slate-900">
              <td className="py-2 font-extrabold">Total (₹)</td>
              <td className="py-2 text-right font-extrabold text-base">{money(invoice.total)}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div className="mt-2 text-slate-700">
        <span className="font-semibold">Amount in words:</span> {amountInWords(invoice.total)}
      </div>
      {registered && <div className="text-slate-500 text-xs mt-1">Tax payable on reverse charge: No</div>}

      {invoice.periodStart && (
        <div className="mt-3 text-slate-700">
          Service period: {fmtDate(invoice.periodStart)} – {fmtDate(invoice.periodEnd)}
        </div>
      )}

      <div className="mt-8 grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 gap-6 sm:gap-8 items-end">
        <div className="text-xs text-slate-600 space-y-2">
          {s.bankDetails && (
            <div>
              <div className="font-bold text-slate-800 uppercase">Bank details</div>
              <div className="whitespace-pre-line">{s.bankDetails}</div>
            </div>
          )}
          {s.terms && <div className="whitespace-pre-line">{s.terms}</div>}
        </div>
        <div className="text-right">
          <div className="font-semibold">For {s.legalName}</div>
          <div className="h-14" />
          <div className="text-xs text-slate-600 border-t border-slate-400 inline-block pt-1 px-6">Authorised signatory</div>
        </div>
      </div>
    </div>
  );
}

function Meta({ label, value }) {
  return (
    <tr>
      <td className="pr-3 text-slate-500 text-xs">{label}</td>
      <td className="font-semibold">{value}</td>
    </tr>
  );
}

function Total({ label, value }) {
  return (
    <tr>
      <td className="py-1 text-slate-600">{label}</td>
      <td className="py-1 text-right tabular-nums">{value}</td>
    </tr>
  );
}
