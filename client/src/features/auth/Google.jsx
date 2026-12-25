'use client';

import { useEffect, useState } from 'react';
import { isApp } from '@/features/platform';
import { useSite } from '@/lib/site';

// What the server sends back in ?google= when it did not work (server/api/src/routes/auth.js)
const WHY = {
  cancelled: 'You closed the Google window before it was finished.',
  expired: 'That took a little too long. Please try again.',
  unverified: 'Google has not confirmed the email address of that account yet.',
  password: 'You already have an account with this email. Log in with your password, then connect Google on the Account page.',
  taken: 'That Google account is connected to another Framity account.',
  suspended: 'This account has been suspended. Please contact support.',
  closed: 'New sign-ups are paused right now.',
};
export const googleError = (code) => (code && code !== 'connected' ? WHY[code] || 'Signing in with Google did not work. Please try again.' : '');

/** Is there a Google button here? Not in the Windows and Android apps: Google refuses to open inside them. */
export function useGoogle() {
  const on = !!useSite()?.signIn?.google;
  const [app, setApp] = useState(true); // known after the first render only
  useEffect(() => setApp(isApp()), []);
  return { google: on && !app, inApp: on && app };
}

export function GoogleLogo({ className = 'w-[18px] h-[18px]' }) {
  return (
    <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}

/** "Continue with Google" and the line under it; nothing where it is not offered. */
export function GoogleSignIn({ next }) {
  const { google } = useGoogle();
  if (!google) return null;
  return (
    <>
      <a
        href={`/api/auth/google${next ? `?next=${encodeURIComponent(next)}` : ''}`}
        className="w-full h-12 rounded-xl bg-white hover:bg-white/90 text-[#1f1f1f] font-medium text-[15px] flex items-center justify-center gap-3 transition-colors focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand/40"
      >
        <GoogleLogo /> Continue with Google
      </a>
      <div className="my-6 flex items-center gap-3 text-[12px] text-white/35">
        <span className="h-px flex-1 bg-white/[0.08]" />
        or with your email
        <span className="h-px flex-1 bg-white/[0.08]" />
      </div>
    </>
  );
}
