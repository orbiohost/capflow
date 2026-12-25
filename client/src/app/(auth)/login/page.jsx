'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Lock, Mail } from 'lucide-react';
import { useAuth } from '@/components/AuthProvider';
import { GoogleSignIn, googleError, useGoogle } from '@/features/auth/Google';
import { useSite } from '@/lib/site';
import { AuthError, AuthField, AuthSubmit, PasswordField } from '@/features/auth/fields';

// Only follow ?next= to our own pages, never to another site
function nextPage() {
  const next = new URLSearchParams(window.location.search).get('next') || '';
  return next.startsWith('/') && !next.startsWith('//') && !next.startsWith('/\\') ? next : '/dashboard';
}

export default function LoginPage() {
  const router = useRouter();
  const { login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [next, setNext] = useState('');
  const mail = useSite()?.signIn?.mail;
  const { inApp } = useGoogle();

  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    if (query.get('next')) setNext(nextPage());
    setError(googleError(query.get('google')));
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      const user = await login(email, password);
      router.replace(user?.needsVerify ? '/verify-email' : user?.role === 'admin' ? '/admin' : nextPage());
    } catch (err) {
      setError(err.message || 'Could not sign in');
      setLoading(false);
    }
  };

  return (
    <>
      <div className="mb-9">
        <h1 className="text-[32px] leading-tight font-bold tracking-[-0.035em] text-white">Welcome back</h1>
        <p className="mt-2 text-[15px] text-white/55">Log in to your Framity studio.</p>
      </div>

      <div className="mb-5 empty:hidden">{error && <AuthError>{error}</AuthError>}</div>
      <GoogleSignIn next={next} />
      <form onSubmit={handleSubmit} className="space-y-5">

        <AuthField
          label="Email"
          icon={Mail}
          type="email"
          autoComplete="email"
          autoFocus
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="you@example.com"
        />

        <PasswordField
          label="Password"
          hint={mail && <Link href="/forgot-password" className="text-[13px] text-white/50 hover:text-white">Forgot password?</Link>}
          icon={Lock}
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Your password"
        />

        <div className="pt-1">
          <AuthSubmit loading={loading}>Log in</AuthSubmit>
        </div>
      </form>

      {inApp && mail && <p className="mt-5 text-[13px] leading-relaxed text-white/45">Signed up with Google? Google can&apos;t open inside this app. Use &quot;Forgot password&quot; to choose a password, then log in with your email.</p>}

      <div className="my-8 flex items-center gap-3 text-[12px] text-white/30">
        <span className="h-px flex-1 bg-white/[0.08]" />
        New to Framity?
        <span className="h-px flex-1 bg-white/[0.08]" />
      </div>

      <Link
        href="/register"
        className="w-full h-12 rounded-xl bg-white/[0.05] hover:bg-white/[0.09] border border-white/[0.1] text-white font-medium text-[15px] flex items-center justify-center transition-colors"
      >
        Create a free account
      </Link>
    </>
  );
}
