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
 * buyMinutes() is the same flow for an extra AI-minutes pack.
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

  const start = async (item, cycle, createOrder) => {
    if (settle.current) return null; // one checkout at a time
    setSession({ plan: item, cycle, stage: 'creating', method: 'upi', error: '' });
    loadRazorpay().catch(() => {}); // warm the script while the order is created
    let order;
    try {
      order = await createOrder();
    } catch (e) {
      setSession(null);
      throw e;
    }
    setSession((s) => ({ ...s, stage: 'review', checkout: order.checkout, quote: order.quote }));
    return new Promise((resolve) => {
      settle.current = resolve;
    });
  };

  const buy = (plan, cycle) => start({ ...plan, kind: 'plan' }, cycle, () => billingApi.checkout(plan.code, cycle));

  // pack: one of MINUTE_PACKS. Resolves { kind: 'minutes', minutes, plan, invoice } once paid.
  const buyMinutes = (pack) =>
    start({ code: pack.code, name: `${pack.minutes} AI minutes`, kind: 'minutes', minutes: pack.minutes }, 'once', () =>
      billingApi.checkoutMinutes(pack.code),
    );

  const verify = async (result) => {
    setSession((s) => ({ ...s, stage: 'verifying', result, error: '' }));
    try {
      const { invoice } = await billingApi.verify(result);
      await refresh().catch(() => {});
      finish({ kind: session.plan.kind, minutes: session.plan.minutes || 0, plan: session.plan.name, invoice });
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

  return { buy, buyMinutes, busy: session?.plan.code ?? null, sheet };
}
