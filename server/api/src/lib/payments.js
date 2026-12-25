import { prisma } from '../db.js';
import { HttpError } from './errors.js';
import { issueInvoice } from './invoices.js';
import { listPlans } from './plans.js';
import { capturePayment, fetchPayment } from './razorpay.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Turns a successful Razorpay payment into a paid invoice and an active plan (or, for a credit
// pack, extra credits on User.topupCredits). Safe to call twice (browser verify + webhook):
// only the caller that flips the status does the work.
export async function fulfillPayment(payment, paymentId) {
  const claimed = await prisma.payment.updateMany({
    where: { id: payment.id, status: { in: ['created', 'failed'] } },
    data: { status: 'fulfilling', paymentId },
  });

  if (!claimed.count) {
    // someone else got here first; give them a moment to finish
    for (let i = 0; i < 10; i++) {
      const current = await prisma.payment.findUnique({ where: { id: payment.id } });
      if (current.status === 'paid') return prisma.invoice.findUnique({ where: { id: current.invoiceId } });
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
    if (rp.status === 'authorized') rp = await capturePayment(paymentId, payment.amountPaise);
    if (rp.status !== 'captured') throw new Error(`payment ${paymentId} is ${rp.status}`);

    const user = await prisma.user.findUnique({ where: { id: payment.userId } });
    if (!user) throw new Error('the account was deleted before the payment was processed');

    const q = JSON.parse(payment.quote);

    // ("minutes": a pack of the time before credits, paid for just now)
    if (payment.kind === 'credits' || payment.kind === 'minutes') {
      // a pack: a plain line-item invoice, then the credits go onto the balance
      const invoice = await issueInvoice({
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
      await prisma.user.update({ where: { id: user.id }, data: { topupCredits: { increment: Number(payment.credits) || 0 } } });
      await prisma.payment.update({ where: { id: payment.id }, data: { status: 'paid', invoiceId: invoice.id, error: null } });
      return invoice;
    }

    const plan = (await listPlans()).find((p) => p.code === payment.planCode) || { code: payment.planCode, name: q.planName };

    const invoice = await issueInvoice({
      user,
      plan,
      cycle: payment.cycle,
      customer: q.customer,
      status: 'paid',
      paymentMethod: 'razorpay',
      paymentRef: paymentId,
      quoted: { ...q, periodStart: new Date(q.periodStart), periodEnd: new Date(q.periodEnd) },
    });

    await prisma.payment.update({ where: { id: payment.id }, data: { status: 'paid', invoiceId: invoice.id, error: null } });
    return invoice;
  } catch (err) {
    console.error('payment fulfilment failed:', err.message);
    await prisma.payment.update({ where: { id: payment.id }, data: { status: 'failed', error: String(err.message).slice(0, 500) } });
    throw err instanceof HttpError ? err : new HttpError(502, 'We could not confirm your payment. If money was deducted, contact support and we will sort it out.');
  }
}
