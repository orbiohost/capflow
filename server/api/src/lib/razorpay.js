// Thin Razorpay client over their REST API (https://razorpay.com/docs/api/).
// Plain fetch, so there's no SDK to keep updated.
import crypto from 'crypto';
import { config } from '../config.js';
import { HttpError } from './errors.js';

const API = 'https://api.razorpay.com/v1';

export const razorpayEnabled = () => !!(config.razorpay.keyId && config.razorpay.keySecret);

/** Test cards work with test keys, so on the live site they would be free plans for everybody. */
export const testKeysOnLiveSite = () => config.isProd && config.secureCookies && config.razorpay.keyId.startsWith('rzp_test_');

async function call(method, path, body) {
  if (!razorpayEnabled()) throw new HttpError(503, 'Online payments are not set up yet.');

  const auth = Buffer.from(`${config.razorpay.keyId}:${config.razorpay.keySecret}`).toString('base64');
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15_000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    console.error(`razorpay ${method} ${path} failed:`, res.status, data?.error?.description);
    throw new HttpError(502, data?.error?.description || 'The payment gateway did not respond. Please try again.');
  }
  return data;
}

// amount is in paise
export const createOrder = ({ amount, receipt, notes }) => call('POST', '/orders', { amount, currency: 'INR', receipt, notes });

export const fetchPayment = (paymentId) => call('GET', `/payments/${encodeURIComponent(paymentId)}`);

// Only needed when the Razorpay account is set to manual capture
export const capturePayment = (paymentId, amount) =>
  call('POST', `/payments/${encodeURIComponent(paymentId)}/capture`, { amount, currency: 'INR' });

// Full refund when amount is left out
export const refundPayment = (paymentId, amount) =>
  call('POST', `/payments/${encodeURIComponent(paymentId)}/refund`, amount ? { amount } : {});

function safeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

// Checkout hands the browser order id + payment id + signature; the signature proves it came from Razorpay
export function validCheckoutSignature(orderId, paymentId, signature) {
  const expected = crypto.createHmac('sha256', config.razorpay.keySecret).update(`${orderId}|${paymentId}`).digest('hex');
  return safeEqual(expected, signature);
}

// Webhooks are signed over the raw request body with the webhook secret
export function validWebhookSignature(rawBody, signature) {
  if (!config.razorpay.webhookSecret || !signature) return false;
  const expected = crypto.createHmac('sha256', config.razorpay.webhookSecret).update(rawBody).digest('hex');
  return safeEqual(expected, signature);
}
