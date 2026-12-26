'use client';

import React, { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { financialYear, stateName } from '@framity/shared';
import { adminApi, downloadCsv, fmtDate, fmtMonth, inr } from '@/features/admin/api';
import { Button, Card, ErrorNote, Field, Input, PageHeader, Select, Spinner, StatusBadge, Table } from '@/features/admin/components/ui';

// "26-27" -> { from: '2026-04-01', to: '2027-03-31' }
function fyRange(fy) {
  const start = 2000 + Number(fy.slice(0, 2));
  return { from: `${start}-04-01`, to: `${start + 1}-03-31` };
}

function fyOptions() {
  const now = new Date();
  const list = [];
  for (let i = 0; i < 4; i++) list.push(financialYear(new Date(now.getFullYear() - i, now.getMonth(), 1)));
  return list;
}

export default function AdminGstPage() {
  const [fy, setFy] = useState(financialYear());
  const [range, setRange] = useState(fyRange(financialYear()));
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    setData(null);
    adminApi
      .gst(range)
      .then(setData)
      .catch((e) => setError(e.message));
  }, [range]);

  const pickFy = (value) => {
    setFy(value);
    setRange(fyRange(value));
  };

  const totals = (data?.months || []).reduce(
    (t, m) => {
      for (const k of ['taxableValue', 'cgst', 'sgst', 'igst', 'total']) t[k] += m.total[k];
      t.count += m.total.count;
      return t;
    },
    { count: 0, taxableValue: 0, cgst: 0, sgst: 0, igst: 0, total: 0 },
  );

  // invoice-wise register, the format accountants paste into GSTR-1
  const exportRegister = () => {
    downloadCsv(`gst-register-${range.from}-to-${range.to}.csv`, [
      ['Invoice no', 'Invoice date', 'Status', 'Type', 'Customer', 'Customer GSTIN', 'Place of supply', 'Rate %', 'Taxable value', 'CGST', 'SGST', 'IGST', 'Invoice value'],
      ...data.invoices.map((i) => {
        const pos = i.customerState || data.billing.state;
        return [
          i.number,
          new Date(i.issuedAt).toLocaleDateString('en-IN'),
          i.status,
          i.customerGstin ? 'B2B' : 'B2C',
          i.customerName,
          i.customerGstin || '',
          `${pos}-${stateName(pos)}`,
          i.gstRate,
          i.taxableValue,
          i.cgst,
          i.sgst,
          i.igst,
          i.total,
        ];
      }),
    ]);
  };

  const exportSummary = () => {
    downloadCsv(`gst-summary-${range.from}-to-${range.to}.csv`, [
      ['Month', 'Invoices', 'B2B taxable', 'B2C taxable', 'Taxable value', 'CGST', 'SGST', 'IGST', 'Total tax', 'Invoice value'],
      ...data.months.map((m) => [
        m.month,
        m.total.count,
        m.b2b.taxableValue.toFixed(2),
        m.b2c.taxableValue.toFixed(2),
        m.total.taxableValue.toFixed(2),
        m.total.cgst.toFixed(2),
        m.total.sgst.toFixed(2),
        m.total.igst.toFixed(2),
        (m.total.cgst + m.total.sgst + m.total.igst).toFixed(2),
        m.total.total.toFixed(2),
      ]),
    ]);
  };

  return (
    <div>
      <PageHeader
        title="GST reports"
        subtitle="Output tax from paid invoices, month by month, for GSTR-1 and GSTR-3B. Refunded invoices are listed so you can raise credit notes."
        actions={
          <>
            <Button onClick={exportSummary} disabled={!data?.months.length}>
              <Download className="w-4 h-4" /> Monthly summary
            </Button>
            <Button onClick={exportRegister} disabled={!data?.invoices.length}>
              <Download className="w-4 h-4" /> Invoice register
            </Button>
          </>
        }
      />
      <ErrorNote>{error}</ErrorNote>

      <Card className="mb-6">
        <div className="p-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Field label="Financial year">
            <Select value={fy} onChange={(e) => pickFy(e.target.value)}>
              {fyOptions().map((f) => (
                <option key={f} value={f}>
                  FY 20{f.replace('-', '–')}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="From">
            <Input type="date" value={range.from} onChange={(e) => setRange((r) => ({ ...r, from: e.target.value }))} />
          </Field>
          <Field label="To">
            <Input type="date" value={range.to} onChange={(e) => setRange((r) => ({ ...r, to: e.target.value }))} />
          </Field>
        </div>
      </Card>

      {!data ? (
        <Spinner />
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-4">
            <Tile label="Invoices" value={totals.count} />
            <Tile label="Taxable value" value={inr(totals.taxableValue, 2)} />
            <Tile label="CGST" value={inr(totals.cgst, 2)} />
            <Tile label="SGST" value={inr(totals.sgst, 2)} />
            <Tile label="IGST" value={inr(totals.igst, 2)} />
          </div>

          <Card title="Month-wise">
            <Table
              rowKey="month"
              rows={data.months}
              empty="No paid invoices in this period."
              columns={[
                { key: 'month', label: 'Month', render: (m) => <span className="text-white">{fmtMonth(m.month)}</span> },
                { key: 'count', label: 'Invoices', align: 'right', render: (m) => m.total.count },
                { key: 'b2b', label: 'B2B taxable', align: 'right', render: (m) => inr(m.b2b.taxableValue, 2) },
                { key: 'b2c', label: 'B2C taxable', align: 'right', render: (m) => inr(m.b2c.taxableValue, 2) },
                { key: 'cgst', label: 'CGST', align: 'right', render: (m) => inr(m.total.cgst, 2) },
                { key: 'sgst', label: 'SGST', align: 'right', render: (m) => inr(m.total.sgst, 2) },
                { key: 'igst', label: 'IGST', align: 'right', render: (m) => inr(m.total.igst, 2) },
                { key: 'tax', label: 'Total tax', align: 'right', render: (m) => <span className="text-white font-semibold">{inr(m.total.cgst + m.total.sgst + m.total.igst, 2)}</span> },
              ]}
            />
          </Card>

          <Card title="B2B invoices (customers with GSTIN)">
            <Table
              rows={data.invoices.filter((i) => i.customerGstin)}
              empty="No B2B invoices in this period."
              columns={[
                { key: 'number', label: 'Invoice', render: (i) => <span className="font-mono text-xs text-white">{i.number}</span> },
                { key: 'date', label: 'Date', render: (i) => fmtDate(i.issuedAt) },
                { key: 'customer', label: 'Customer', render: (i) => i.customerName },
                { key: 'gstin', label: 'GSTIN', wide: true, render: (i) => <span className="font-mono text-xs">{i.customerGstin}</span> },
                { key: 'taxable', label: 'Taxable', align: 'right', render: (i) => inr(i.taxableValue, 2) },
                { key: 'tax', label: 'Tax', align: 'right', render: (i) => inr(i.cgst + i.sgst + i.igst, 2) },
                { key: 'status', label: 'Status', render: (i) => <StatusBadge status={i.status} /> },
              ]}
            />
          </Card>
        </div>
      )}
    </div>
  );
}

function Tile({ label, value }) {
  return (
    <div className="glass-card p-3.5 sm:p-4 rounded-2xl border border-white/[0.07]">
      <div className="text-[11px] font-semibold text-white/55 uppercase tracking-wider">{label}</div>
      <div className="text-[15px] sm:text-lg font-extrabold text-white mt-1 tabular-nums break-words">{value}</div>
    </div>
  );
}
