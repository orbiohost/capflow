import { Router } from 'express';
import { z } from 'zod';
import { BILLING_CYCLES, GST_STATES, PAYMENT_METHODS, isValidGstin } from '@framity/shared';
import { config } from '../../config.js';
import { prisma } from '../../db.js';
import { badRequest, notFound } from '../../lib/errors.js';
import { sendInvoicePdf } from '../../lib/invoice-pdf.js';
import { applyPlan, issueInvoice } from '../../lib/invoices.js';
import { fulfillPayment, takeBackGoods } from '../../lib/payments.js';
import { listPlans } from '../../lib/plans.js';
import { razorpayEnabled, refundPayment } from '../../lib/razorpay.js';
import { getBilling, getCosts, saveBilling, saveCosts } from '../../lib/settings.js';

const router = Router();

// --- settings ----------------------------------------------------------------

router.get('/settings', async (_req, res) => {
  const [billing, costs] = await Promise.all([getBilling(), getCosts()]);
  const { keyId, webhookSecret } = config.razorpay;
  res.json({
    billing,
    costs,
    razorpay: {
      enabled: razorpayEnabled(),
      mode: keyId.startsWith('rzp_live_') ? 'live' : keyId ? 'test' : null,
      webhook: !!webhookSecret,
      webhookUrl: `${config.appOrigin}/api/webhooks/razorpay`,
    },
  });
});

router.put('/settings/billing', async (req, res) => {
  const body = req.body ?? {};
  if (body.gstin && !isValidGstin(body.gstin)) throw badRequest('That GSTIN does not look valid');
  if (body.state && !GST_STATES.some((s) => s.code === body.state)) throw badRequest('Unknown state');
  res.json({ billing: await saveBilling(body) });
});

router.put('/settings/costs', async (req, res) => {
  res.json({ costs: await saveCosts(req.body ?? {}) });
});

// --- invoices ----------------------------------------------------------------

function dateRange(query) {
  const range = {};
  if (query.from) range.gte = new Date(`${query.from}T00:00:00`);
  if (query.to) range.lte = new Date(`${query.to}T23:59:59.999`);
  for (const d of Object.values(range)) if (Number.isNaN(d.getTime())) throw badRequest('Invalid date');
  return Object.keys(range).length ? range : undefined;
}

// ?status=paid&q=search&from=2026-04-01&to=2027-03-31&page=1
router.get('/invoices', async (req, res) => {
  const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
  const pageSize = 50;
  const where = {};
  if (typeof req.query.status === 'string' && req.query.status) where.status = req.query.status;
  if (typeof req.query.userId === 'string' && req.query.userId) where.userId = req.query.userId;
  const issuedAt = dateRange(req.query);
  if (issuedAt) where.issuedAt = issuedAt;
  if (typeof req.query.q === 'string' && req.query.q.trim()) {
    const term = req.query.q.trim().slice(0, 100);
    where.OR = [
      { number: { contains: term, mode: 'insensitive' } },
      { customerName: { contains: term, mode: 'insensitive' } },
      { customerEmail: { contains: term, mode: 'insensitive' } },
      { customerGstin: { contains: term, mode: 'insensitive' } },
    ];
  }

  const [invoices, total, sums] = await Promise.all([
    prisma.invoice.findMany({ where, orderBy: { issuedAt: 'desc' }, skip: (page - 1) * pageSize, take: pageSize }),
    prisma.invoice.count({ where }),
    prisma.invoice.aggregate({
      where: { ...where, status: where.status || { in: ['paid', 'unpaid'] } },
      _sum: { taxableValue: true, cgst: true, sgst: true, igst: true, total: true },
    }),
  ]);
  res.json({ invoices, total, page, pageSize, sums: sums._sum });
});

router.get('/invoices/:id/pdf', async (req, res) => {
  const invoice = await prisma.invoice.findUnique({ where: { id: req.params.id } });
  if (!invoice) throw notFound('Invoice not found');
  sendInvoicePdf(res, invoice);
});

router.get('/invoices/:id', async (req, res) => {
  const invoice = await prisma.invoice.findUnique({ where: { id: req.params.id } });
  if (!invoice) throw notFound('Invoice not found');
  res.json({ invoice: { ...invoice, seller: JSON.parse(invoice.seller) } });
});

const money = z.number().min(0).max(10_000_000);

const createSchema = z.object({
  userId: z.string().min(1),
  planCode: z.string().nullable().optional(), // empty for a custom line item
  cycle: z.enum(BILLING_CYCLES).default('monthly'),
  amount: money.optional(), // overrides the plan price
  discount: money.default(0),
  description: z.string().trim().max(200).optional(),
  customerName: z.string().trim().min(1).max(120),
  customerGstin: z.string().trim().max(15).optional().nullable(),
  customerState: z.string().optional().nullable(),
  customerAddress: z.string().trim().max(400).optional().nullable(),
  status: z.enum(['unpaid', 'paid']).default('paid'),
  paymentMethod: z.enum(PAYMENT_METHODS).optional().nullable(),
  paymentRef: z.string().trim().max(100).optional().nullable(),
  notes: z.string().trim().max(500).optional().nullable(),
  applyPlan: z.boolean().default(true),
  saveCustomer: z.boolean().default(true),
});

router.post('/invoices', async (req, res) => {
  const body = createSchema.parse(req.body ?? {});
  const gstin = body.customerGstin ? body.customerGstin.toUpperCase() : null;
  if (gstin && !isValidGstin(gstin)) throw badRequest('Customer GSTIN does not look valid');
  const customerState = body.customerState || (gstin ? gstin.slice(0, 2) : null);
  if (customerState && !GST_STATES.some((s) => s.code === customerState)) throw badRequest('Unknown customer state');

  const user = await prisma.user.findUnique({ where: { id: body.userId } });
  if (!user) throw notFound('User not found');

  let plan = null;
  if (body.planCode) {
    plan = (await listPlans()).find((p) => p.code === body.planCode);
    if (!plan) throw badRequest('Unknown plan');
    if (plan.code === 'free') throw badRequest("The free plan can't be invoiced");
  }
  if (!plan && (body.amount === undefined || !body.description)) {
    throw badRequest('A custom invoice needs a description and an amount');
  }

  const customer = { name: body.customerName, gstin, state: customerState, address: body.customerAddress || null };
  const invoice = await issueInvoice({
    user,
    plan,
    cycle: body.cycle,
    amount: body.amount,
    discount: body.discount,
    description: body.description,
    customer,
    status: body.status,
    paymentMethod: body.paymentMethod,
    paymentRef: body.paymentRef,
    notes: body.notes,
    applyPlan: body.applyPlan,
  });

  if (body.saveCustomer) {
    await prisma.user.update({
      where: { id: user.id },
      data: { billingName: customer.name, billingGstin: gstin, billingState: customerState, billingAddress: customer.address },
    });
  }
  res.status(201).json({ invoice });
});

const updateSchema = z.object({
  status: z.enum(['paid', 'void', 'refunded']).optional(),
  paymentMethod: z.enum(PAYMENT_METHODS).optional().nullable(),
  paymentRef: z.string().trim().max(100).optional().nullable(),
  notes: z.string().trim().max(500).optional().nullable(),
  revokePlan: z.boolean().optional(), // on refund: take the time on the plan, or the credits, back
  refundGateway: z.boolean().optional(), // on refund of a Razorpay payment: send the money back too
});

// Amounts on an issued invoice never change. To fix one, void it and issue a new one.
router.patch('/invoices/:id', async (req, res) => {
  const body = updateSchema.parse(req.body ?? {});
  const invoice = await prisma.invoice.findUnique({ where: { id: req.params.id } });
  if (!invoice) throw notFound('Invoice not found');

  const allowed = { unpaid: ['paid', 'void'], paid: ['refunded'], void: [], refunded: [] };
  if (body.status && body.status !== invoice.status && !allowed[invoice.status].includes(body.status)) {
    throw badRequest(`A ${invoice.status} invoice can't be marked ${body.status}`);
  }

  const payment = body.status === 'refunded' ? await prisma.payment.findFirst({ where: { invoiceId: invoice.id } }) : null;
  // Razorpay payments are refunded through Razorpay first; only then is the invoice marked
  if (body.status === 'refunded' && body.refundGateway !== false && invoice.paymentMethod === 'razorpay' && invoice.paymentRef?.startsWith('pay_')) {
    // first, so that Razorpay's own message about this refund finds it done (routes/webhooks.js)
    if (payment) await prisma.payment.update({ where: { id: payment.id }, data: { status: 'refunded', error: 'Refunded in Admin' } });
    let refund;
    try {
      refund = await refundPayment(invoice.paymentRef);
    } catch (err) {
      if (payment) await prisma.payment.update({ where: { id: payment.id }, data: { status: payment.status, error: payment.error } });
      throw err;
    }
    body.notes = [invoice.notes, `Razorpay refund ${refund.id}`].filter(Boolean).join(' · ');
  }

  const data = {};
  for (const key of ['paymentMethod', 'paymentRef', 'notes']) if (body[key] !== undefined) data[key] = body[key] || null;
  if (body.status && body.status !== invoice.status) {
    data.status = body.status;
    if (body.status === 'paid') data.paidAt = new Date();
  }

  const updated = await prisma.invoice.update({ where: { id: invoice.id }, data });

  if (data.status === 'paid' && updated.applyPlan) await applyPlan(updated);
  if (data.status === 'refunded' && body.revokePlan) await takeBackGoods(prisma, invoice, payment);
  res.json({ invoice: updated });
});

// --- Razorpay payments ----------------------------------------------------------

// Checkouts that didn't end in an invoice. A "failed" one with a payment id may mean money
// was taken but we couldn't issue the invoice: retry it from here.
router.get('/payments', async (req, res) => {
  const where = req.query.all ? {} : { status: { in: ['failed', 'fulfilling'] }, paymentId: { not: null } };
  const payments = await prisma.payment.findMany({ where, orderBy: { createdAt: 'desc' }, take: 50 });
  const users = await prisma.user.findMany({
    where: { id: { in: [...new Set(payments.map((p) => p.userId))] } },
    select: { id: true, email: true },
  });
  const email = Object.fromEntries(users.map((u) => [u.id, u.email]));
  res.json({
    payments: payments.map(({ quote, ...p }) => ({ ...p, email: email[p.userId] || '(deleted user)' })),
  });
});

router.post('/payments/:id/retry', async (req, res) => {
  const payment = await prisma.payment.findUnique({ where: { id: req.params.id } });
  if (!payment) throw notFound('Payment not found');
  if (!payment.paymentId) throw badRequest('The customer never completed this payment');
  // a fulfilment that crashed half way stays "fulfilling"; let the retry take it over
  if (payment.status === 'paid' || payment.status === 'refunded') throw badRequest(`This payment is ${payment.status} already`);
  if (payment.status === 'fulfilling') await prisma.payment.update({ where: { id: payment.id }, data: { status: 'failed' } });
  const invoice = await fulfillPayment(payment, payment.paymentId);
  res.json({ invoice });
});

// --- GST report ----------------------------------------------------------------

// Month-wise totals for filing (GSTR-1 / GSTR-3B), split B2B / B2C. Refunds still appear on
// the invoice list; record the matching credit note with your CA.
router.get('/gst', async (req, res) => {
  const issuedAt = dateRange(req.query);
  const invoices = await prisma.invoice.findMany({
    where: { status: { in: ['paid', 'refunded'] }, ...(issuedAt && { issuedAt }) },
    orderBy: { issuedAt: 'asc' },
    select: {
      id: true,
      number: true,
      status: true,
      issuedAt: true,
      customerName: true,
      customerGstin: true,
      customerState: true,
      taxableValue: true,
      gstRate: true,
      cgst: true,
      sgst: true,
      igst: true,
      total: true,
    },
  });

  const months = {};
  for (const inv of invoices) {
    const d = new Date(inv.issuedAt);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const kind = inv.customerGstin ? 'b2b' : 'b2c';
    months[key] ??= { month: key, b2b: blank(), b2c: blank(), total: blank() };
    for (const bucket of [months[key][kind], months[key].total]) {
      bucket.count += 1;
      bucket.taxableValue += inv.taxableValue;
      bucket.cgst += inv.cgst;
      bucket.sgst += inv.sgst;
      bucket.igst += inv.igst;
      bucket.total += inv.total;
    }
  }
  res.json({ months: Object.values(months), invoices, billing: await getBilling() });
});

function blank() {
  return { count: 0, taxableValue: 0, cgst: 0, sgst: 0, igst: 0, total: 0 };
}

export default router;
