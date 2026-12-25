// Razorpay calls this when a payment succeeds or fails, even if the customer closed the tab
// before checkout finished. Set it up in Razorpay Dashboard -> Settings -> Webhooks with the
// events payment.captured, order.paid, payment.failed, refund.processed and payment.dispute.lost.
import { prisma } from '../db.js';
import { fulfillPayment, moneyWentBack } from '../lib/payments.js';
import { validWebhookSignature } from '../lib/razorpay.js';

export async function razorpayWebhook(req, res) {
  // req.body is the raw Buffer here: the signature covers the exact bytes Razorpay sent
  if (!validWebhookSignature(req.body, req.get('x-razorpay-signature'))) {
    return res.status(400).json({ error: 'Invalid signature' });
  }

  let event;
  try {
    event = JSON.parse(req.body.toString('utf8'));
  } catch {
    return res.status(400).json({ error: 'Invalid JSON' });
  }

  const entity = event.payload?.payment?.entity;
  const payment = entity?.order_id ? await prisma.payment.findUnique({ where: { orderId: entity.order_id } }) : null;
  // not one of ours (another app on the same Razorpay account), nothing to do
  if (!payment) return res.json({ ok: true });

  if (event.event === 'payment.captured' || event.event === 'order.paid') {
    try {
      await fulfillPayment(payment, entity.id);
    } catch (err) {
      if (err.code === 'RETURNED') return res.json({ ok: true }); // settled: the money went back
      // a non-2xx makes Razorpay retry later
      console.error('razorpay webhook: fulfilment failed', err.message);
      return res.status(500).json({ error: 'retry' });
    }
  } else if (event.event === 'payment.failed') {
    await prisma.payment.updateMany({
      where: { id: payment.id, status: 'created' },
      data: { paymentId: entity.id, error: String(entity.error_description || 'Payment failed').slice(0, 500) },
    });
  } else if (event.event === 'refund.processed' || event.event === 'payment.dispute.lost') {
    const back = event.event === 'refund.processed' ? entity.amount_refunded : event.payload?.dispute?.entity?.amount;
    // a part of it: a goodwill refund by an admin, who decides about the plan too
    if (!(back >= payment.amountPaise)) return res.json({ ok: true });
    try {
      if (payment.status === 'fulfilling') throw new Error('still being handled');
      await moneyWentBack(payment, event.event === 'refund.processed' ? 'Refunded in Razorpay' : 'Lost a payment dispute');
    } catch (err) {
      console.error('razorpay webhook: refund not handled', err.message);
      return res.status(500).json({ error: 'retry' });
    }
  }
  res.json({ ok: true });
}
