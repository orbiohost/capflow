// Issuing GST invoices. Used by the admin panel (manual payments) and by Razorpay checkout,
// so an invoice looks and adds up the same however it was paid.
import { computeGst, financialYear } from '@framity/shared';
import { prisma } from '../db.js';
import { badRequest } from './errors.js';
import { addCycle } from './plans.js';
import { getBilling } from './settings.js';

export function sellerReady(billing) {
  return !!(billing.legalName && billing.address && billing.state && (!billing.gstRegistered || billing.gstin));
}

// Atomic, so two invoices issued at the same moment never share a number
async function nextInvoiceNumber(prefix, date) {
  const fy = financialYear(date);
  const result = await prisma.$runCommandRaw({
    findAndModify: 'Counter',
    query: { _id: `invoice:${fy}` },
    update: { $inc: { seq: 1 } },
    upsert: true,
    new: true,
  });
  const seq = result.value?.seq ?? 1;
  return `${prefix}/${fy}/${String(seq).padStart(4, '0')}`;
}

const fmt = (d) => d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });

/** { periodStart, periodEnd }: a renewal of the same plan starts when the current period ends, not today. */
export function periodOf(user, plan, cycle) {
  const now = new Date(), until = user.plan === plan.code && user.planExpiresAt ? new Date(user.planExpiresAt) : null;
  const periodStart = until && until > now ? until : now;
  return { periodStart, periodEnd: addCycle(periodStart, cycle) };
}

export const planLine = (plan, cycle, { periodStart, periodEnd }) => `Framity ${plan.name} plan (${cycle}) - ${fmt(periodStart)} to ${fmt(periodEnd)}`;

// Price, GST split and service period for a plan purchase. Checkout shows this exact quote,
// and the invoice issued after payment is built from it.
export function quote({ user, plan, cycle, amount, discount = 0, customerState, billing, description }) {
  const base = amount ?? (plan ? (cycle === 'yearly' ? plan.priceYearly : plan.priceMonthly) : 0);
  if (discount > base) throw badRequest('Discount is larger than the amount');

  const period = plan ? periodOf(user, plan, cycle) : { periodStart: null, periodEnd: null };

  const tax = computeGst({
    amount: base,
    discount,
    gstRate: billing.gstRegistered ? billing.gstRate : 0,
    sellerState: billing.state,
    customerState,
  });

  return {
    ...tax,
    ...period,
    description: description || (plan ? planLine(plan, cycle, period) : ''),
  };
}

// Moves the user onto the invoiced plan until the end of the billed period
export async function applyPlan(invoice) {
  if (!invoice.userId || !invoice.planCode || invoice.planApplied) return;
  const user = await prisma.user.findUnique({ where: { id: invoice.userId }, select: { id: true, plan: true } });
  if (user) {
    const data = { plan: invoice.planCode, billingCycle: invoice.cycle, planExpiresAt: invoice.periodEnd };
    // free sign-up credits don't count against the first paid month
    if (user.plan === 'free') Object.assign(data, { creditsUsed: 0, bonusCredits: 0, usageResetAt: new Date() });
    await prisma.user.update({ where: { id: user.id }, data });
  }
  await prisma.invoice.update({ where: { id: invoice.id }, data: { planApplied: true } });
}

// customer: { name, gstin, state, address }
export async function issueInvoice({
  user,
  plan,
  itemName, // what the invoice lists show when there is no plan, e.g. "300 credits"
  cycle,
  amount,
  discount,
  description,
  customer,
  status,
  paymentMethod,
  paymentRef,
  notes,
  applyPlan: shouldApply = true,
  billing: givenBilling,
  quoted,
}) {
  const billing = givenBilling || (await getBilling());
  if (!sellerReady(billing)) throw badRequest('Fill in your business details in Admin -> Settings before issuing invoices.');

  const q = quoted || quote({ user, plan, cycle, amount, discount, customerState: customer.state, billing, description });
  const now = new Date();

  const invoice = await prisma.invoice.create({
    data: {
      number: await nextInvoiceNumber(billing.invoicePrefix, now),
      userId: user.id,
      status,
      customerName: customer.name,
      customerEmail: user.email,
      customerGstin: customer.gstin || null,
      customerState: customer.state || null,
      customerAddress: customer.address || null,
      seller: JSON.stringify(billing),
      planCode: plan?.code || null,
      planName: plan?.name || itemName || null,
      cycle: plan ? cycle : null,
      periodStart: q.periodStart,
      periodEnd: q.periodEnd,
      description: q.description,
      sac: billing.sac,
      amount: q.amount,
      discount: q.discount,
      taxableValue: q.taxableValue,
      gstRate: q.gstRate,
      cgst: q.cgst,
      sgst: q.sgst,
      igst: q.igst,
      total: q.total,
      applyPlan: !!plan && shouldApply,
      paymentMethod: paymentMethod || null,
      paymentRef: paymentRef || null,
      paidAt: status === 'paid' ? now : null,
      notes: notes || null,
      issuedAt: now,
    },
  });

  if (invoice.status === 'paid' && invoice.applyPlan) await applyPlan(invoice);
  return invoice;
}
