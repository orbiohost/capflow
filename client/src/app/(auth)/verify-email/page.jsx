'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { CircleCheck, MailCheck } from 'lucide-react';
import { useAuth } from '@/components/AuthProvider';
import { AuthError, AuthSubmit } from '@/features/auth/fields';
import { api } from '@/lib/api';

const WAIT = 60; // seconds between two emails, like the server

// Two things in one place: the page the link in the email opens (#token=...), and, without a token,
// the page a new account waits on until the link is opened, here or on another device.
export default function VerifyEmailPage() {
  const router = useRouter();
  const { user, status, refresh, logout } = useAuth();
  const [token, setToken] = useState(null); // null: not looked yet, '': none
  const [state, setState] = useState('idle'); // idle | busy | done
  const [error, setError] = useState('');
  const [left, setLeft] = useState(WAIT);
  const tried = useRef(false);

  useEffect(() => {
    setToken(new URLSearchParams(window.location.hash.slice(1)).get('token') || '');
    window.history.replaceState(null, '', window.location.pathname); // not into the history or a screenshot
  }, []);

  const confirm = useCallback(async () => {
    setError('');
    setState('busy');
    try {
      const { signedIn } = await api('/api/auth/verify', { method: 'POST', body: { token } });
      setState('done');
      if (signedIn) await refresh();
    } catch (err) {
      setError(err.message);
      setState('idle');
      setToken('');
    }
  }, [token, refresh]);

  // Signed in here with the account that waits: no click needed. Anywhere else a person has to press the
  // button, because some mail programs open links by themselves.
  useEffect(() => {
    if (token && user?.needsVerify && !tried.current) {
      tried.current = true;
      confirm();
    }
  }, [token, user, confirm]);

  // confirmed (perhaps on the phone): on to the app
  const waiting = token === '' && status === 'signed-in' && !!user?.needsVerify;
  useEffect(() => {
    if (token !== null && status === 'signed-in' && !user.needsVerify && (state === 'done' || !token)) router.replace(user.role === 'admin' ? '/admin' : '/dashboard');
  }, [token, status, user, state, router]);
  useEffect(() => {
    if (!waiting) return undefined;
    const look = setInterval(() => document.visibilityState === 'visible' && refresh(), 5000);
    return () => clearInterval(look);
  }, [waiting, refresh]);
  useEffect(() => {
    if (!waiting || left <= 0) return undefined;
    const t = setTimeout(() => setLeft(left - 1), 1000);
    return () => clearTimeout(t);
  }, [waiting, left]);

  const again = async () => {
    setError('');
    setState('busy');
    try {
      await api('/api/auth/verify/send', { method: 'POST' });
      setLeft(WAIT);
    } catch (err) {
      setError(err.message);
    } finally {
      setState('idle');
    }
  };

  if (token === null || status === 'loading') return <div className="h-40" aria-busy="true" />;

  if (state === 'done') {
    return (
      <div role="status">
        <CircleCheck className="w-10 h-10 text-ios-green mb-5" />
        <h1 className="text-[32px] leading-tight font-bold tracking-[-0.035em] text-white">Email confirmed</h1>
        <p className="mt-2 mb-8 text-[15px] text-white/55">Your account is ready. If Framity is open in another window, it goes on by itself.</p>
        <Link href="/dashboard" className="w-full h-12 rounded-xl bg-brand-gradient text-white font-semibold text-[15px] flex items-center justify-center hover:brightness-110">Open Framity</Link>
      </div>
    );
  }

  if (token) {
    return (
      <form onSubmit={(e) => { e.preventDefault(); confirm(); }} className="space-y-6">
        <div>
          <h1 className="text-[32px] leading-tight font-bold tracking-[-0.035em] text-white">Confirm your email</h1>
          <p className="mt-2 text-[15px] text-white/55">One click and your Framity account is ready.</p>
        </div>
        <AuthError>{error}</AuthError>
        <AuthSubmit loading={state === 'busy'}>Confirm email</AuthSubmit>
      </form>
    );
  }

  if (!waiting) {
    return (
      <div>
        <h1 className="text-[32px] leading-tight font-bold tracking-[-0.035em] text-white mb-6">Confirm your email</h1>
        <AuthError>{error || 'Log in to get a new link.'}</AuthError>
        <Link href="/login?next=/verify-email" className="mt-6 w-full h-12 rounded-xl bg-white/[0.05] hover:bg-white/[0.09] border border-white/[0.1] text-white font-medium text-[15px] flex items-center justify-center">Log in</Link>
      </div>
    );
  }

  return (
    <div>
      <MailCheck className="w-10 h-10 text-brand-soft mb-5" />
      <h1 className="text-[32px] leading-tight font-bold tracking-[-0.035em] text-white">Check your email</h1>
      <p className="mt-2 text-[15px] leading-relaxed text-white/55">
        We sent a link to <b className="text-white/85 font-semibold break-all">{user.email}</b>. Open it to start, on this device or another. This page goes on by itself.
      </p>
      <div className="mt-7 space-y-4">
        <AuthError>{error}</AuthError>
        <button
          type="button"
          onClick={again}
          disabled={state === 'busy' || left > 0}
          className="w-full h-12 rounded-xl bg-white/[0.05] hover:bg-white/[0.09] border border-white/[0.1] text-white font-medium text-[15px] tabular-nums disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {state === 'busy' ? 'Sending…' : left > 0 ? `Send again in ${left} s` : 'Send again'}
        </button>
      </div>
      <p className="mt-6 text-[13px] leading-relaxed text-white/40">
        Nothing there? Look in the spam folder. Wrong address?{' '}
        <button type="button" onClick={async () => { await logout(); router.replace('/register'); }} className="text-white/70 hover:text-white font-medium underline underline-offset-2">
          Sign up with another one
        </button>
      </p>
    </div>
  );
}
