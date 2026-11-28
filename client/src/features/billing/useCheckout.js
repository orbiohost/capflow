'use client';

import { createElement, useCallback, useRef, useState } from 'react';
import { useAuth } from '@/components/AuthProvider';
import { billingApi, loadRazorpay, payWithRazorpay } from './api';
import { CheckoutSheet } from './CheckoutSheet';

/**
 * Buying a plan, shared by the Billing page and the upgrade dialog:
 * server order -> our own review sheet (GST breakdown, method) -> Razorpay window ->
 * server verify (signature + Razorpay lookup, invoice, plan switch) -> refresh.
 *
 * buy() resolves { plan, invoice } on success, null when the customer backs out, and throws
 * only if the order could not be created. Callers must render `sheet`.
 */
export function useCheckout() {
  const { refresh } = useAuth();
  const [session, setSession] = useState(null);
  const settle = useRef(null);

  const finish = useCallback((value) => {
    settle.current?.(value);
    settle.current = null;
    setSession(null);
  }, []);

  const buy = async (plan, cycle) => {
    if (settle.current) return null; // one checkout at a time
    setSession({ plan, cycle, stage: 'creating', method: 'upi', error: '' });
    loadRazorpay().catch(() => {}); // warm the script while the order is created
    let order;
    try {
      order = await billingApi.checkout(plan.code, cycle);
    } catch (e) {
      setSession(null);
      throw e;
    }
    setSession((s) => ({ ...s, stage: 'review', checkout: order.checkout, quote: order.quote }));
    return new Promise((resolve) => {
      settle.current = resolve;
    });
  };

  const verify = async (result) => {
    setSession((s) => ({ ...s, stage: 'verifying', result, error: '' }));
    try {
      const { invoice } = await billingApi.verify(result);
      await refresh().catch(() => {});
      finish({ plan: session.plan.name, invoice });
    } catch (e) {
      // money may have moved: never offer to pay again here, only to re-check
      setSession((s) => ({ ...s, stage: 'unconfirmed', error: e.message }));
    }
  };

  const pay = async () => {
    setSession((s) => ({ ...s, stage: 'paying', error: '' }));
    let result;
    try {
      result = await payWithRazorpay(session.checkout, { method: session.method });
    } catch (e) {
      setSession((s) => ({ ...s, stage: 'review', error: e.message }));
      return;
    }
    if (!result) return setSession((s) => ({ ...s, stage: 'review' }));
    await verify(result);
  };

  const sheet = session
    ? createElement(CheckoutSheet, {
        session,
        onMethod: (method) => setSession((s) => ({ ...s, method })),
        onPay: pay,
        onRecheck: () => verify(session.result),
        onClose: () => finish(null),
      })
    : null;

  return { buy, busy: session?.plan.code ?? null, sheet };
}
