// The signed-in user's own billing: current plan, GST details, Razorpay checkout, invoices.
import { Router } from 'express';
import { z } from 'zod';
import { BILLING_CYCLES, findCreditPack, GST_STATES, isValidGstin, CREDIT_PACKS } from '@framity/shared';
import { config } from '../config.js';
import { prisma } from '../db.js';
import { badRequest, HttpError, notFound } from '../lib/errors.js';
import { sendInvoicePdf } from '../lib/invoice-pdf.js';
import { quote, sellerReady } from '../lib/invoices.js';
import { fulfillPayment, otherPlanActive } from '../lib/payments.js';
import { currentUsage, listPlans, storageUsage, uploadLimitMb } from '../lib/plans.js';
import { createOrder, razorpayEnabled, testKeysOnLiveSite, validCheckoutSignature } from '../lib/razorpay.js';
import { rateLimit } from '../lib/rate-limit.js';
import { getBilling } from '../lib/settings.js';

const router = Router();

const detailFields = { billingName: true, billingGstin: true, billingState: true, billingAddress: true, phone: true };

const invoiceListFields = {
  id: true,
  number: true,
  status: true,
  planName: true,
  cycle: true,
  periodStart: true,
  periodEnd: true,
  total: true,
  issuedAt: true,
};

router.get('/', async (req, res) => {
  const [account, usage, invoices, billing] = await Promise.all([
    prisma.user.findUnique({ where: { id: req.user.id }, select: { ...detailFields, planExpiresAt: true, billingCycle: true } }),
    currentUsage(req.user.id),
    prisma.invoice.findMany({
      where: { userId: req.user.id, status: { not: 'void' } },
      orderBy: { issuedAt: 'desc' },
      select: invoiceListFields,
    }),
    getBilling(),
  ]);
  const { planExpiresAt, billingCycle, ...details } = account;
  const storage = await storageUsage(req.user.id, usage.plan);

  res.json({
    plan: { code: usage.plan.code, name: usage.plan.name, onSale: usage.plan.isActive !== false, expiresAt: planExpiresAt, cycle: billingCycle, uploadLimitMb: uploadLimitMb(usage.plan) },
    usage: { used: usage.used, limit: usage.limit, oneTime: usage.oneTime, topup: usage.topup },
    // extra credit packs: on sale only while a paid plan is active
    creditPacks: { packs: CREDIT_PACKS, canBuy: hasActivePaidPlan({ plan: usage.plan.code, planExpiresAt }) },
    storage, // bytes: { used, limit, remaining }
    trial: usage.trial,
    // what the Studio's in-browser export applies (the same rules the server render used)
    exports: {
      maxResolution: usage.plan.maxResolution || '720p',
      watermark: Boolean(usage.plan.watermark),
      transparentExport: Boolean(usage.plan.transparentExport),
      allowed: !usage.trial?.expired,
      reason: usage.trial?.expired ? `Your ${usage.trial.days}-day free trial has ended. Choose a plan to keep exporting.` : null,
    },
    details,
    invoices,
    payments: paymentsStatus(billing, req.user.role === 'admin'),
  });
});

// Why checkout is off. Customers get a generic line; admins also get the exact setup gaps,
// so "payments aren't on" is never a mystery to the person who can fix it.
function paymentsStatus(billing, isAdmin) {
  const missing = [];
  if (razorpayEnabled() && testKeysOnLiveSite() && !isAdmin) return { enabled: false, gstRate: billing.gstRegistered ? billing.gstRate : 0 };
  if (!razorpayEnabled()) missing.push('Razorpay keys (RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET in server/.env)');
  if (!billing.legalName) missing.push('Business legal name');
  if (!billing.address) missing.push('Business address');
  if (!billing.state) missing.push('Business GST state');
  if (billing.gstRegistered && !billing.gstin) missing.push('GSTIN (or turn off "Registered under GST")');

  const enabled = missing.length === 0;
  return {
    enabled,
    gstRate: billing.gstRegistered ? billing.gstRate : 0,
    ...(isAdmin && !enabled ? { missing } : {}),
  };
}

// Credit packs top up a subscription; the free plan has to choose a plan first.
// A paid plan with no end date (set by an admin) counts as active.
function hasActivePaidPlan(user) {
  return user.plan !== 'free' && (!user.planExpiresAt || new Date(user.planExpiresAt) > new Date());
}

const customerOf = (user) => ({
  name: user.billingName || user.name || user.email,
  gstin: user.billingGstin || null,
  state: user.billingState || null,
  address: user.billingAddress || null,
});

const checkoutLimit = rateLimit({ name: 'checkout', limit: 20, windowMs: 60 * 60 * 1000, keyFn: (req) => req.user.id });

async function assertPaymentsOn(user) {
  const billing = await getBilling();
  // with test keys a test card pays: on the live site only an admin may try that
  const pretend = testKeysOnLiveSite() && user.role !== 'admin';
  if (!razorpayEnabled() || pretend || !sellerReady(billing)) throw new HttpError(503, 'Online payments are not available right now.');
  return billing;
}

const detailsSchema = z.object({
  billingName: z.string().trim().max(120).nullable().optional(),
  billingGstin: z.string().trim().max(15).nullable().optional(),
  billingState: z.string().nullable().optional(),
  billingAddress: z.string().trim().max(400).nullable().optional(),
  phone: z.string().trim().max(20).nullable().optional(),
});

router.put('/details', async (req, res) => {
  const body = detailsSchema.parse(req.body ?? {});
  const gstin = body.billingGstin ? body.billingGstin.toUpperCase() : null;
  if (gstin && !isValidGstin(gstin)) throw badRequest('That GSTIN does not look valid');
  const state = body.billingState || (gstin ? gstin.slice(0, 2) : null);
  if (state && !GST_STATES.some((s) => s.code === state)) throw badRequest('Please pick your state');

  const details = await prisma.user.update({
    where: { id: req.user.id },
    data: {
      billingName: body.billingName || null,
      billingGstin: gstin,
      billingState: state,
      billingAddress: body.billingAddress || null,
      phone: body.phone || null,
    },
    select: detailFields,
  });
  res.json({ details });
});

// Body: { planCode, cycle }. Creates a Razorpay order for the GST-inclusive price.
router.post(
  '/checkout',
  checkoutLimit,
  async (req, res) => {
    const { planCode, cycle } = z
      .object({ planCode: z.string().min(1), cycle: z.enum(BILLING_CYCLES) })
      .parse(req.body ?? {});

    const billing = await assertPaymentsOn(req.user);

    const plan = (await listPlans()).find((p) => p.code === planCode && p.isActive);
    if (!plan || plan.code === 'free') throw badRequest('This plan is not available');
    if (!(cycle === 'yearly' ? plan.priceYearly : plan.priceMonthly)) throw badRequest('This plan has no price for that billing cycle');

    const user = await prisma.user.findUnique({ where: { id: req.user.id } });
    // switching to a different plan before the current one ends would throw away paid days
    if (otherPlanActive(user, plan.code)) {
      throw badRequest('Your current plan is still active. Contact support to switch plans mid-cycle.');
    }

    const customer = customerOf(user);
    const q = quote({ user, plan, cycle, customerState: customer.state, billing });
    const amountPaise = Math.round(q.total * 100);

    const order = await createOrder({
      amount: amountPaise,
      receipt: `cf_${Date.now().toString(36)}_${user.id.slice(0, 8)}`,
      notes: { userId: user.id, email: user.email, plan: plan.code, cycle },
    });

    await prisma.payment.create({
      data: {
        userId: user.id,
        orderId: order.id,
        planCode: plan.code,
        cycle,
        amountPaise,
        quote: JSON.stringify({ ...q, customer, planName: plan.name }),
      },
    });

    res.status(201).json({
      checkout: {
        key: config.razorpay.keyId, // the public key id only; the secret never leaves the server
        orderId: order.id,
        amount: amountPaise,
        currency: 'INR',
        name: billing.tradeName || billing.legalName,
        description: `${plan.name} plan (${cycle})`,
        prefill: { name: customer.name, email: user.email, contact: user.phone || '' },
      },
      quote: { ...q, planName: plan.name, cycle },
    });
  },
);

// Body: { packCode }. A one-off order for extra credits (CREDIT_PACKS) on top of an active
// paid plan. Paid through the same verify / webhook path as a plan: fulfillPayment credits
// User.topupCredits instead of switching plans.
router.post('/checkout-credits', checkoutLimit, async (req, res) => {
  const { packCode } = z.object({ packCode: z.string().min(1) }).parse(req.body ?? {});
  const pack = findCreditPack(packCode);
  if (!pack) throw badRequest('This credit pack is not available');

  const billing = await assertPaymentsOn(req.user);
  const user = await prisma.user.findUnique({ where: { id: req.user.id } });
  if (!hasActivePaidPlan(user)) throw badRequest('Extra credits are for subscribers. Choose a plan first.');

  const customer = customerOf(user);
  const name = `${pack.credits} credits`;
  const q = quote({
    user,
    plan: null,
    amount: pack.price,
    customerState: customer.state,
    billing,
    description: `Framity add-on: ${name} (one-time, no expiry)`,
  });
  const amountPaise = Math.round(q.total * 100);

  const order = await createOrder({
    amount: amountPaise,
    receipt: `cfm_${Date.now().toString(36)}_${user.id.slice(0, 8)}`,
    notes: { userId: user.id, email: user.email, pack: pack.code, credits: String(pack.credits) },
  });

  await prisma.payment.create({
    data: {
      userId: user.id,
      orderId: order.id,
      kind: 'credits',
      planCode: pack.code,
      cycle: 'once',
      credits: pack.credits,
      amountPaise,
      quote: JSON.stringify({ ...q, customer, planName: name }),
    },
  });

  res.status(201).json({
    checkout: {
      key: config.razorpay.keyId,
      orderId: order.id,
      amount: amountPaise,
      currency: 'INR',
      name: billing.tradeName || billing.legalName,
      description: name,
      prefill: { name: customer.name, email: user.email, contact: user.phone || '' },
    },
    quote: { ...q, planName: name, cycle: 'once' },
  });
});

// Body: { orderId, paymentId, signature } from Razorpay checkout's success handler
router.post(
  '/verify',
  rateLimit({ name: 'verify', limit: 30, windowMs: 15 * 60 * 1000, keyFn: (req) => req.user.id }),
  async (req, res) => {
    const { orderId, paymentId, signature } = z
      .object({
        orderId: z.string().regex(/^order_[A-Za-z0-9]{1,40}$/, 'Invalid order'),
        paymentId: z.string().regex(/^pay_[A-Za-z0-9]{1,40}$/, 'Invalid payment'),
        signature: z.string().regex(/^[a-f0-9]{64}$/, 'Invalid signature'),
      })
      .parse(req.body ?? {});

    const payment = await prisma.payment.findUnique({ where: { orderId } });
    if (!payment || payment.userId !== req.user.id) throw notFound('Payment not found');
    if (!validCheckoutSignature(orderId, paymentId, signature)) throw badRequest('Payment could not be verified');

    const invoice = await fulfillPayment(payment, paymentId);
    res.json({ invoice: { id: invoice.id, number: invoice.number }, kind: payment.kind === 'minutes' ? 'credits' : payment.kind || 'plan', credits: payment.credits || 0 });
  },
);

async function findOwnInvoice(req) {
  const invoice = await prisma.invoice.findUnique({ where: { id: req.params.id } });
  if (!invoice || invoice.userId !== req.user.id || invoice.status === 'void') throw notFound('Invoice not found');
  return invoice;
}

router.get('/invoices', async (req, res) => {
  const invoices = await prisma.invoice.findMany({
    where: { userId: req.user.id, status: { not: 'void' } },
    orderBy: { issuedAt: 'desc' },
    select: { ...invoiceListFields, taxableValue: true, cgst: true, sgst: true, igst: true, paidAt: true, paymentMethod: true },
  });
  res.json({ invoices });
});

router.get('/invoices/:id/pdf', async (req, res) => {
  sendInvoicePdf(res, await findOwnInvoice(req));
});

router.get('/invoices/:id', async (req, res) => {
  const invoice = await findOwnInvoice(req);
  // internal notes stay internal
  const { notes, applyPlan, planApplied, ...rest } = invoice;
  res.json({ invoice: { ...rest, seller: JSON.parse(invoice.seller) } });
});

export default router;
