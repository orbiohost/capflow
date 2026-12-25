import { prisma } from '../db.js';
import { HttpError } from './errors.js';
import { applyPlan, issueInvoice, periodOf, planLine } from './invoices.js';
import { getPlan, listPlans } from './plans.js';
import { capturePayment, fetchPayment, refundPayment } from './razorpay.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const DAY = 24 * 60 * 60 * 1000;

// Handling one takes seconds. Older than this, the server went down in the middle: the next caller goes on.
const STUCK_MS = 3 * 60 * 1000;
// Razorpay orders never end, prices do
const ORDER_DAYS = 7;

const isPack = (payment) => payment.kind === 'credits' || payment.kind === 'minutes'; // ("minutes": a pack of the time before credits)

// Turns a successful Razorpay payment into a paid invoice and an active plan (or, for a credit
// pack, extra credits on User.topupCredits). Safe to call twice (browser verify + webhook), and again
// after it broke off anywhere: only the caller that flips the status does the work, and every step
// looks whether it was done before.
export async function fulfillPayment(payment, paymentId) {
  const claimed = await prisma.payment.updateMany({
    where: { id: payment.id, OR: [{ status: { in: ['created', 'failed'] } }, { status: 'fulfilling', updatedAt: { lt: new Date(Date.now() - STUCK_MS) } }] },
    data: { status: 'fulfilling', paymentId, updatedAt: new Date() },
  });

  if (!claimed.count) {
    // someone else got here first; give them a moment to finish
    for (let i = 0; i < 10; i++) {
      const current = await prisma.payment.findUnique({ where: { id: payment.id } });
      if (current.status === 'paid') return prisma.invoice.findUnique({ where: { id: current.invoiceId } });
      if (current.status === 'refunded') throw returned(current.error);
      await sleep(500);
    }
    throw new HttpError(409, 'Your payment is still being processed. Refresh in a minute.');
  }

  try {
    // never trust the browser alone: ask Razorpay what really happened
    let rp = await fetchPayment(paymentId);
    if (rp.order_id !== payment.orderId || rp.amount !== payment.amountPaise || rp.currency !== 'INR') {
      throw new Error(`payment ${paymentId} does not match order ${payment.orderId}`);
    }
    if (rp.status === 'refunded' || rp.amount_refunded >= rp.amount) return await close(payment, 'It was refunded.');
    if (rp.status === 'authorized') rp = await capturePayment(paymentId, payment.amountPaise);
    if (rp.status !== 'captured') throw new Error(`payment ${paymentId} is ${rp.status}`);

    const user = await prisma.user.findUnique({ where: { id: payment.userId } });
    // made by an earlier try that broke off afterwards
    let invoice = await prisma.invoice.findFirst({ where: { paymentRef: paymentId, paymentMethod: 'razorpay' } });

    if (!invoice) {
      const why = whyNot(payment, rp, user);
      if (why) {
        await refundPayment(paymentId);
        return await close(payment, why);
      }
    }
    return isPack(payment) ? await givePack(payment, paymentId, user, invoice) : await givePlan(payment, paymentId, user, invoice);
  } catch (err) {
    if (err.code === 'RETURNED') throw err;
    console.error('payment fulfilment failed:', err.message);
    await prisma.payment.updateMany({ where: { id: payment.id, status: 'fulfilling' }, data: { status: 'failed', error: String(err.message).slice(0, 500) } });
    throw err instanceof HttpError ? err : new HttpError(502, 'We could not confirm your payment. If money was deducted, contact support and we will sort it out.');
  }
}

const returned = (why) => new HttpError(409, `This payment was sent back to you: it takes a few days to arrive. ${why || ''}`.trim(), { code: 'RETURNED' });

/** The money went back: the payment is done with. Always throws, with what the customer should read. */
async function close(payment, why) {
  await prisma.payment.update({ where: { id: payment.id }, data: { status: 'refunded', error: why } });
  throw returned(why);
}

/** Money that came for something we can't give any more, or null. Checkout looks at most of this too, but an order can be paid much later. */
function whyNot(payment, rp, user) {
  if (!user) return 'The account was deleted before the payment arrived.';
  if (rp.created_at * 1000 - new Date(payment.createdAt).getTime() > ORDER_DAYS * DAY) return 'The order was more than a week old.';
  if (!isPack(payment) && otherPlanActive(user, payment.planCode)) return 'Another plan is still active on your account.';
  return null;
}

/** Switching to a different plan before the current one ends would throw away paid days. */
export const otherPlanActive = (user, planCode) => user.plan !== 'free' && user.plan !== planCode && !!user.planExpiresAt && new Date(user.planExpiresAt) > new Date();

async function givePack(payment, paymentId, user, invoice) {
  const q = JSON.parse(payment.quote);
  // a plain line-item invoice, then the credits go onto the balance
  invoice ||= await issueInvoice({
    user,
    plan: null,
    itemName: q.planName,
    customer: q.customer,
    status: 'paid',
    paymentMethod: 'razorpay',
    paymentRef: paymentId,
    applyPlan: false,
    quoted: { ...q, periodStart: null, periodEnd: null },
  });
  // both or neither: credits must not be added again by a second try
  await prisma.$transaction(async (tx) => {
    const { count } = await tx.payment.updateMany({ where: { id: payment.id, status: 'fulfilling' }, data: { status: 'paid', invoiceId: invoice.id, error: null } });
    if (count && user) await tx.user.update({ where: { id: user.id }, data: { topupCredits: { increment: Number(payment.credits) || 0 } } });
  });
  return invoice;
}

async function givePlan(payment, paymentId, user, invoice) {
  const q = JSON.parse(payment.quote);
  if (invoice) await applyPlan(invoice); // does nothing when it was applied
  else {
    const plan = (await listPlans()).find((p) => p.code === payment.planCode) || { code: payment.planCode, name: q.planName };
    // The price is the one they saw. The dates are today's: after another renewal of the same plan this
    // one starts where that one ends.
    const period = periodOf(user, plan, payment.cycle);
    invoice = await issueInvoice({
      user,
      plan,
      cycle: payment.cycle,
      customer: q.customer,
      status: 'paid',
      paymentMethod: 'razorpay',
      paymentRef: paymentId,
      quoted: { ...q, ...period, description: planLine(plan, payment.cycle, period) },
    });
  }
  await prisma.payment.update({ where: { id: payment.id }, data: { status: 'paid', invoiceId: invoice.id, error: null } });
  return invoice;
}

/** What an invoice gave, taken off the account again: its time on the plan, or its credits. */
export async function takeBackGoods(db, invoice, payment) {
  if (!invoice?.userId) return;
  const user = await db.user.findUnique({ where: { id: invoice.userId } });
  if (!user) return;
  if (payment && isPack(payment)) {
    // what was spent already is gone; the balance never goes below nothing
    await db.user.update({ where: { id: user.id }, data: { topupCredits: Math.max(0, (user.topupCredits || 0) - (Number(payment.credits) || 0)) } });
    return;
  }
  // only while they're still on the plan this invoice paid for
  if (!invoice.planCode || !invoice.planApplied || user.plan !== invoice.planCode) return;
  // other months of the same plan that were paid for stay
  const length = new Date(invoice.periodEnd).getTime() - new Date(invoice.periodStart).getTime();
  const until = user.planExpiresAt ? new Date(new Date(user.planExpiresAt).getTime() - length) : null;
  if (until && until > new Date()) {
    await db.user.update({ where: { id: user.id }, data: { planExpiresAt: until } });
    return;
  }
  const free = await getPlan('free');
  // the free credits were given at sign-up, not again now
  await db.user.update({ where: { id: user.id }, data: { plan: 'free', planExpiresAt: null, billingCycle: null, creditsUsed: free.creditsPerMonth || 0, bonusCredits: 0 } });
}

/** All the money of a payment left us again (a refund in Razorpay's dashboard, a dispute the bank decided). */
export async function moneyWentBack(payment, why) {
  await prisma.$transaction(async (tx) => {
    // once, and not when the refund came from our own Admin page, which did this itself
    const { count } = await tx.payment.updateMany({ where: { id: payment.id, status: 'paid' }, data: { status: 'refunded', error: why } });
    if (!count) {
      await tx.payment.updateMany({ where: { id: payment.id, status: { in: ['created', 'failed'] } }, data: { status: 'refunded', error: why } });
      return;
    }
    const invoice = await tx.invoice.findUnique({ where: { id: payment.invoiceId } });
    if (!invoice) return;
    await takeBackGoods(tx, invoice, payment);
    await tx.invoice.update({ where: { id: invoice.id }, data: { status: 'refunded', notes: [invoice.notes, why].filter(Boolean).join(' · ').slice(0, 500) } });
  });
}
