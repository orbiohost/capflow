import { api } from '@/lib/api';

export const billingApi = {
  summary: () => api('/api/billing'),
  plans: () => api('/api/plans'),
  saveDetails: (body) => api('/api/billing/details', { method: 'PUT', body }),
  checkout: (planCode, cycle) => api('/api/billing/checkout', { method: 'POST', body: { planCode, cycle } }),
  // an extra credit pack on top of an active plan
  checkoutCredits: (packCode) => api('/api/billing/checkout-credits', { method: 'POST', body: { packCode } }),
  verify: (body) => api('/api/billing/verify', { method: 'POST', body }),
  invoices: () => api('/api/billing/invoices'),
  invoice: (id) => api(`/api/billing/invoices/${id}`),
};

// Plain link targets: the browser downloads the file with the session cookie
export const invoicePdfUrl = (id) => `/api/billing/invoices/${id}/pdf`;
export const adminInvoicePdfUrl = (id) => `/api/admin/invoices/${id}/pdf`;

// Razorpay's checkout script, loaded once and only on the billing page
let loading = null;
export function loadRazorpay() {
  if (typeof window !== 'undefined' && window.Razorpay) return Promise.resolve(window.Razorpay);
  loading ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.onload = () => resolve(window.Razorpay);
    script.onerror = () => {
      loading = null;
      reject(new Error('Could not load the payment window. Check your connection and try again.'));
    };
    document.body.appendChild(script);
  });
  return loading;
}

// Payment methods offered in our own checkout sheet, mapped to Razorpay instruments
export const PAY_METHODS = {
  upi: { label: 'UPI', hint: 'GPay, PhonePe, Paytm, BHIM', instruments: [{ method: 'upi' }] },
  card: { label: 'Card', hint: 'Visa, Mastercard, RuPay, Amex', instruments: [{ method: 'card' }] },
  netbanking: { label: 'Netbanking', hint: 'All major Indian banks', instruments: [{ method: 'netbanking' }] },
  wallet: { label: 'Wallet', hint: 'Paytm, PhonePe, Amazon Pay', instruments: [{ method: 'wallet' }] },
};

// Razorpay's window opens straight onto the method picked in our sheet; the rest stay
// one tap away under "Other ways to pay".
function displayConfig(method) {
  const chosen = PAY_METHODS[method] ? method : 'upi';
  const others = Object.entries(PAY_METHODS).filter(([k]) => k !== chosen);
  return {
    display: {
      blocks: {
        chosen: { name: `Pay with ${PAY_METHODS[chosen].label}`, instruments: PAY_METHODS[chosen].instruments },
        others: { name: 'Other ways to pay', instruments: others.flatMap(([, m]) => m.instruments) },
      },
      sequence: ['block.chosen', 'block.others'],
      preferences: { show_default_blocks: false },
    },
  };
}

// Opens Razorpay checkout for an order. Resolves with the payment ids on success, resolves
// null if the customer closes the window, rejects if they close it after a failed attempt.
// A failed attempt does not end things: Razorpay lets the customer retry inside the window,
// so we only report the failure if they give up.
export async function payWithRazorpay(checkout, { method = 'upi' } = {}) {
  const Razorpay = await loadRazorpay();
  return new Promise((resolve, reject) => {
    let lastError = null;
    let settled = false;
    const done = (fn, value) => {
      if (settled) return;
      settled = true;
      fn(value);
    };

    const rzp = new Razorpay({
      key: checkout.key,
      order_id: checkout.orderId, // amount and currency are locked to the server-created order
      amount: checkout.amount,
      currency: checkout.currency,
      name: checkout.name,
      description: checkout.description,
      image: `${window.location.origin}/icons/icon-192.png`,
      prefill: { ...checkout.prefill, method },
      readonly: { email: true },
      remember_customer: false,
      theme: { color: '#FF6B35', backdrop_color: 'rgba(10, 7, 6, 0.82)' },
      config: displayConfig(method),
      retry: { enabled: true, max_count: 3 },
      timeout: 900, // seconds; the order stays payable if this window expires
      handler: (r) => done(resolve, { orderId: r.razorpay_order_id, paymentId: r.razorpay_payment_id, signature: r.razorpay_signature }),
      modal: {
        confirm_close: true,
        escape: false,
        backdropclose: false,
        animation: true,
        ondismiss: () => (lastError ? done(reject, lastError) : done(resolve, null)),
      },
    });
    rzp.on('payment.failed', (r) => {
      lastError = new Error(r.error?.description || 'The payment did not go through. No money was taken.');
    });
    rzp.open();
  });
}
