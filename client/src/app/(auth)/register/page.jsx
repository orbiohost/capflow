'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Gift, Lock, Mail, UserRound } from 'lucide-react';
import { useAuth } from '@/components/AuthProvider';
import { useSite } from '@/lib/site';
import { GoogleSignIn } from '@/features/auth/Google';
import { AuthError, AuthField, AuthSubmit, PASSWORD_RULES, PasswordChecklist, PasswordField } from '@/features/auth/fields';

export default function RegisterPage() {
  const router = useRouter();
  const { register } = useAuth();
  // Admin -> Website can pause sign-ups (the server enforces it; this just says so up front)
  const signups = useSite()?.signups;
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const passwordOk = PASSWORD_RULES.every((r) => r.test(password));

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (!passwordOk) {
      setError('Please choose a password that meets the requirements below.');
      return;
    }
    setLoading(true);

    try {
      // the server signs us in straight away
      const user = await register(name, email, password);
      router.replace(user?.needsVerify ? '/verify-email' : user?.role === 'admin' ? '/admin' : '/dashboard');
    } catch (err) {
      setError(err.message || 'Failed to create account');
      setLoading(false);
    }
  };

  return (
    <>
      <div className="mb-8">
        <div className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full bg-brand/10 border border-brand/25 text-[12px] font-medium text-brand-soft mb-5">
          <Gift className="w-3.5 h-3.5" /> Free · 50 credits · 200 MB storage
        </div>
        <h1 className="text-[32px] leading-tight font-bold tracking-[-0.035em] text-white">Create your account</h1>
        <p className="mt-2 text-[15px] text-white/55">No credit card needed. You&apos;ll be captioning in a minute.</p>
      </div>

      <GoogleSignIn />
      <form onSubmit={handleSubmit} className="space-y-5">
        {signups && !signups.open && (
          <div role="status" className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-400/25 text-amber-100 text-[13.5px] leading-snug">{signups.closedMessage}</div>
        )}
        <AuthError>{error}</AuthError>

        <AuthField
          label="Full name"
          icon={UserRound}
          autoComplete="name"
          autoFocus
          required
          minLength={2}
          maxLength={80}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Your name"
        />

        <AuthField
          label="Email"
          icon={Mail}
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="you@example.com"
        />

        <div>
          <PasswordField
            label="Password"
            icon={Lock}
            autoComplete="new-password"
            required
            maxLength={72}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Create a password"
          />
          <PasswordChecklist password={password} />
        </div>

        <div className="pt-1">
          <AuthSubmit loading={loading}>Create account</AuthSubmit>
        </div>
      </form>

      <p className="mt-6 text-center text-[12.5px] text-white/35 leading-relaxed">
        The Free plan includes every caption template. Free exports are 720p with a small watermark.
      </p>
    </>
  );
}
