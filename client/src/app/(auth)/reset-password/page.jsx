'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Lock } from 'lucide-react';
import { useAuth } from '@/components/AuthProvider';
import { AuthError, AuthSubmit, PASSWORD_RULES, PasswordChecklist, PasswordField } from '@/features/auth/fields';
import { api } from '@/lib/api';

// The page the "Set a new password" email opens (#token=...)
export default function ResetPasswordPage() {
  const router = useRouter();
  const { refresh } = useAuth();
  const [token, setToken] = useState(null);
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    setToken(new URLSearchParams(window.location.hash.slice(1)).get('token') || '');
    window.history.replaceState(null, '', window.location.pathname);
  }, []);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (!PASSWORD_RULES.every((r) => r.test(password))) return setError('Please choose a password that meets the requirements below.');
    setLoading(true);
    try {
      const { user } = await api('/api/auth/reset', { method: 'POST', body: { token, password } });
      await refresh();
      router.replace(user.role === 'admin' ? '/admin' : '/dashboard');
    } catch (err) {
      if (err.code === 'LINK_EXPIRED') setToken('');
      else setError(err.message);
      setLoading(false);
    }
  };

  if (token === null) return <div className="h-40" aria-busy="true" />;

  return (
    <>
      <div className="mb-8">
        <h1 className="text-[32px] leading-tight font-bold tracking-[-0.035em] text-white">Choose a new password</h1>
        <p className="mt-2 text-[15px] text-white/55">Your other devices and connected AI assistants are signed out.</p>
      </div>
      {!token ? (
        <div className="space-y-5">
          <AuthError>This link has expired or was already used.</AuthError>
          <Link href="/forgot-password" className="w-full h-12 rounded-xl bg-white/[0.05] hover:bg-white/[0.09] border border-white/[0.1] text-white font-medium text-[15px] flex items-center justify-center">Send a new link</Link>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-5">
          <AuthError>{error}</AuthError>
          <div>
            <PasswordField label="New password" icon={Lock} autoComplete="new-password" autoFocus required maxLength={72} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="New password" />
            <PasswordChecklist password={password} />
          </div>
          <AuthSubmit loading={loading}>Save and log in</AuthSubmit>
        </form>
      )}
    </>
  );
}
