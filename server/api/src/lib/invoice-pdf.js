// GST invoice as a real PDF file, same content as the on-screen InvoiceSheet.
// Helvetica has no ₹ glyph, so amounts are labelled INR; only the grand total uses Inter for the ₹ sign.
import path from 'node:path';
import PDFDocument from 'pdfkit';
import { amountInWords, stateName } from '@framity/shared';
import { LOGO } from '@framity/shared/brand';
import { config } from '../config.js';

const A4_WIDTH = 595.28;
const M = 40; // page margin
const W = A4_WIDTH - M * 2;

const INK = '#0f172a';
const MUTED = '#475569';
const FAINT = '#94a3b8';
const LINE = '#cbd5e1';

const money = (n) => (Number(n) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const date = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '-');

export function invoiceFileName(invoice) {
  return `Invoice-${invoice.number.replace(/[^A-Za-z0-9-]+/g, '-')}.pdf`;
}

// Writes the PDF to a stream (usually the HTTP response)
export function writeInvoicePdf(invoice, out) {
  const s = typeof invoice.seller === 'string' ? JSON.parse(invoice.seller) : invoice.seller;
  const registered = s.gstRegistered !== false && invoice.gstRate > 0;
  const interState = invoice.igst > 0;
  const placeOfSupply = invoice.customerState || s.state;

  const doc = new PDFDocument({
    size: 'A4',
    margin: M,
    info: { Title: `Invoice ${invoice.number}`, Author: s.legalName, Subject: invoice.description },
  });
  doc.registerFont('Rupee', path.join(config.fontsDir, 'Inter-Bold.ttf'));
  doc.pipe(out);

  // --- the logo
  const size = 84 / LOGO.width; // points for each unit of its outline
  const flow = doc.linearGradient(0, 5.75, LOGO.markWidth, 5.75).stop(0, LOGO.from).stop(1, LOGO.to);
  doc.save().translate(M, M - 3).scale(size);
  doc.path(LOGO.mark).fill(flow);
  doc.path(LOGO.word).fill('#17120f');
  doc.restore();

  // --- header: seller on the left, invoice meta on the right
  const top = M + 32;
  doc.fillColor(INK).font('Helvetica-Bold').fontSize(17).text(s.legalName || '', M, top, { width: W * 0.58 });
  doc.font('Helvetica').fontSize(9).fillColor(MUTED);
  if (s.tradeName) doc.text(s.tradeName, { width: W * 0.58 });
  if (s.address) doc.text(s.address, { width: W * 0.58 });
  if (s.state) doc.text(`State: ${stateName(s.state)} (${s.state})`);
  if (s.gstin) doc.font('Helvetica-Bold').fillColor(INK).text(`GSTIN: ${s.gstin}`).font('Helvetica').fillColor(MUTED);
  if (s.pan) doc.text(`PAN: ${s.pan}`);
  const contact = [s.email, s.phone].filter(Boolean).join('  ·  ');
  if (contact) doc.text(contact);
  const leftBottom = doc.y;

  const rx = M + W * 0.6;
  const rw = W * 0.4;
  doc.font('Helvetica-Bold').fontSize(15).fillColor(INK).text(registered ? 'TAX INVOICE' : 'INVOICE', rx, top, { width: rw, align: 'right' });
  doc.font('Helvetica').fontSize(8).fillColor(FAINT).text('Original for recipient', rx, doc.y, { width: rw, align: 'right' });
  doc.moveDown(0.6);
  const meta = [
    ['Invoice no.', invoice.number],
    ['Date', date(invoice.issuedAt)],
    ['Place of supply', placeOfSupply ? `${stateName(placeOfSupply)} (${placeOfSupply})` : '-'],
    ['Status', String(invoice.status).toUpperCase()],
  ];
  for (const [label, value] of meta) {
    const y = doc.y;
    doc.font('Helvetica').fontSize(8.5).fillColor(MUTED).text(label, rx, y, { width: rw * 0.42 });
    doc.font('Helvetica-Bold').fontSize(9).fillColor(INK).text(value, rx + rw * 0.42, y, { width: rw * 0.58, align: 'right' });
    doc.moveDown(0.25);
  }

  let y = Math.max(leftBottom, doc.y) + 10;
  doc.moveTo(M, y).lineTo(M + W, y).lineWidth(1.5).strokeColor(INK).stroke();

  // --- bill to
  y += 12;
  doc.font('Helvetica-Bold').fontSize(8).fillColor(FAINT).text('BILL TO', M, y);
  doc.font('Helvetica-Bold').fontSize(11).fillColor(INK).text(invoice.customerName, M, doc.y + 2, { width: W });
  doc.font('Helvetica').fontSize(9).fillColor(MUTED);
  if (invoice.customerAddress) doc.text(invoice.customerAddress, { width: W * 0.6 });
  if (invoice.customerState) doc.text(`State: ${stateName(invoice.customerState)} (${invoice.customerState})`);
  if (invoice.customerGstin) doc.font('Helvetica-Bold').fillColor(INK).text(`GSTIN: ${invoice.customerGstin}`).font('Helvetica').fillColor(MUTED);
  doc.text(invoice.customerEmail);

  y = doc.y + 12;
  doc.moveTo(M, y).lineTo(M + W, y).lineWidth(0.5).strokeColor(LINE).stroke();

  // --- line items
  y += 14;
  const cols = [
    { label: '#', w: 24, align: 'left' },
    { label: 'Description', w: W - 24 - 60 - 36 - 80 - 90, align: 'left' },
    { label: 'SAC', w: 60, align: 'left' },
    { label: 'Qty', w: 36, align: 'right' },
    { label: 'Rate (INR)', w: 80, align: 'right' },
    { label: 'Amount (INR)', w: 90, align: 'right' },
  ];
  const row = (values, rowY, { header = false } = {}) => {
    const pad = 6;
    doc.font(header ? 'Helvetica-Bold' : 'Helvetica').fontSize(header ? 8 : 9);
    const heights = values.map((v, i) => doc.heightOfString(String(v), { width: cols[i].w - pad * 2 }));
    const h = Math.max(...heights) + pad * 2;
    if (header) doc.rect(M, rowY, W, h).fill('#f1f5f9');
    let x = M;
    values.forEach((v, i) => {
      doc.fillColor(header ? MUTED : INK).text(String(v), x + pad, rowY + pad, { width: cols[i].w - pad * 2, align: cols[i].align });
      doc.rect(x, rowY, cols[i].w, h).lineWidth(0.5).strokeColor(LINE).stroke();
      x += cols[i].w;
    });
    return rowY + h;
  };
  y = row(cols.map((c) => c.label.toUpperCase()), y, { header: true });
  y = row(['1', invoice.description, invoice.sac || '', '1', money(invoice.amount), money(invoice.amount)], y);

  // --- totals
  y += 12;
  const tx = M + W - 230;
  const total = (label, value, opts = {}) => {
    doc.font(opts.bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(opts.bold ? 10.5 : 9).fillColor(opts.bold ? INK : MUTED);
    doc.text(label, tx, y, { width: 130 });
    if (opts.rupee) doc.font('Rupee').fontSize(11).fillColor(INK).text(`₹${money(value)}`, tx + 130, y - 1, { width: 100, align: 'right' });
    else doc.fillColor(INK).text(value, tx + 130, y, { width: 100, align: 'right' });
    y += opts.bold ? 18 : 15;
  };
  total('Sub-total', money(invoice.amount));
  if (invoice.discount > 0) total('Discount', `- ${money(invoice.discount)}`);
  total('Taxable value', money(invoice.taxableValue));
  if (registered) {
    if (interState) total(`IGST @ ${invoice.gstRate}%`, money(invoice.igst));
    else {
      total(`CGST @ ${invoice.gstRate / 2}%`, money(invoice.cgst));
      total(`SGST @ ${invoice.gstRate / 2}%`, money(invoice.sgst));
    }
  }
  doc.moveTo(tx, y).lineTo(M + W, y).lineWidth(1.5).strokeColor(INK).stroke();
  y += 7;
  total('Total', invoice.total, { bold: true, rupee: true });

  // --- words, period, footer
  y += 6;
  doc.font('Helvetica-Bold').fontSize(9).fillColor(INK).text('Amount in words: ', M, y, { continued: true });
  doc.font('Helvetica').fillColor(MUTED).text(amountInWords(invoice.total), { width: W });
  if (registered) doc.fontSize(8).fillColor(FAINT).text('Tax payable on reverse charge: No');
  if (invoice.periodStart) {
    doc.moveDown(0.5).fontSize(9).fillColor(MUTED).text(`Service period: ${date(invoice.periodStart)} - ${date(invoice.periodEnd)}`);
  }
  if (invoice.status === 'paid' && invoice.paidAt) {
    const via = invoice.paymentMethod ? ` via ${invoice.paymentMethod.replace('_', ' ')}` : '';
    const ref = invoice.paymentRef ? ` (ref ${invoice.paymentRef})` : '';
    doc.text(`Paid on ${date(invoice.paidAt)}${via}${ref}`);
  }

  y = doc.y + 30;
  const footW = W / 2 - 10;
  doc.font('Helvetica').fontSize(8).fillColor(MUTED);
  if (s.bankDetails) {
    doc.font('Helvetica-Bold').fillColor(INK).text('BANK DETAILS', M, y, { width: footW });
    doc.font('Helvetica').fillColor(MUTED).text(s.bankDetails, { width: footW });
  }
  if (s.terms) doc.moveDown(0.5).text(s.terms, M, s.bankDetails ? doc.y : y, { width: footW });

  const sx = M + W / 2 + 10;
  doc.font('Helvetica-Bold').fontSize(9).fillColor(INK).text(`For ${s.legalName || ''}`, sx, y, { width: footW, align: 'right' });
  const lineY = y + 52;
  doc.moveTo(M + W - 150, lineY).lineTo(M + W, lineY).lineWidth(0.5).strokeColor(FAINT).stroke();
  doc.font('Helvetica').fontSize(8).fillColor(MUTED).text('Authorised signatory', M + W - 150, lineY + 4, { width: 150, align: 'center' });

  // void / refunded invoices get a big diagonal stamp so nobody mistakes them for a live one
  if (invoice.status === 'void' || invoice.status === 'refunded') {
    doc.save().rotate(-25, { origin: [A4_WIDTH / 2, 420] });
    doc.font('Helvetica-Bold').fontSize(90).fillColor('#e11d48').fillOpacity(0.12);
    doc.text(invoice.status.toUpperCase(), 0, 380, { width: A4_WIDTH, align: 'center' });
    doc.restore();
  }

  doc.font('Helvetica').fontSize(7).fillColor(FAINT).fillOpacity(1);
  doc.text('This is a computer-generated invoice.', M, 842 - M - 10, { width: W, align: 'center', lineBreak: false });

  doc.end();
}

export function sendInvoicePdf(res, invoice, { inline = false } = {}) {
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename="${invoiceFileName(invoice)}"`);
  res.setHeader('Cache-Control', 'private, no-store');
  writeInvoicePdf(invoice, res);
}
