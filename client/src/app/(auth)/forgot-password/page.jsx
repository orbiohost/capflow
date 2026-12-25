'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Mail, MailCheck } from 'lucide-react';
import { AuthError, AuthField, AuthSubmit } from '@/features/auth/fields';
import { api } from '@/lib/api';

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [state, setState] = useState('idle'); // idle | busy | sent

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setState('busy');
    try {
      await api('/api/auth/forgot', { method: 'POST', body: { email } });
      setState('sent');
    } catch (err) {
      setError(err.message);
      setState('idle');
    }
  };

  if (state === 'sent') {
    return (
      <div role="status">
        <MailCheck className="w-10 h-10 text-brand-soft mb-5" />
        <h1 className="text-[32px] leading-tight font-bold tracking-[-0.035em] text-white">Check your email</h1>
        <p className="mt-2 text-[15px] leading-relaxed text-white/55">
          If there is an account for <b className="text-white/85 font-semibold break-all">{email}</b>, a link to choose a new password is on its way. It works for 1 hour. Look in the spam folder too.
        </p>
        <Link href="/login" className="mt-8 w-full h-12 rounded-xl bg-white/[0.05] hover:bg-white/[0.09] border border-white/[0.1] text-white font-medium text-[15px] flex items-center justify-center">Back to log in</Link>
      </div>
    );
  }

  return (
    <>
      <div className="mb-8">
        <h1 className="text-[32px] leading-tight font-bold tracking-[-0.035em] text-white">Forgot your password?</h1>
        <p className="mt-2 text-[15px] text-white/55">We send you a link to choose a new one. It also works if you signed up with Google and have none yet.</p>
      </div>
      <form onSubmit={submit} className="space-y-5">
        <AuthError>{error}</AuthError>
        <AuthField label="Email" icon={Mail} type="email" autoComplete="email" autoFocus required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
        <AuthSubmit loading={state === 'busy'}>Send the link</AuthSubmit>
      </form>
    </>
  );
}
