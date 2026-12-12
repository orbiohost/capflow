'use client';

import { useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { AuthProvider, useAuth } from './AuthProvider';
import { DialogHost } from './ui/dialogs';
import { UpgradeProvider } from '@/features/billing/UpgradeDialog';
import { PwaRuntime } from '@/features/install/PwaRuntime';

// Admin accounts only see the admin console, never the creator app. The one exception is the
// Studio editor (/studio/<id>): reel templates are built and edited there from Admin → Reel templates.
const ADMIN_PATHS = ['/admin', '/studio/'];

function AdminOnly({ children }) {
  const { user } = useAuth();
  const pathname = usePathname() || '';
  const router = useRouter();
  const misplaced = user?.role === 'admin' && !ADMIN_PATHS.some((p) => pathname.startsWith(p));

  useEffect(() => {
    if (misplaced) router.replace('/admin');
  }, [misplaced, router]);

  return misplaced ? null : children;
}

export function Providers({ children }) {
  return (
    <AuthProvider>
      {/* openUpgrade(): the plan picker, opened from any upgrade button */}
      <UpgradeProvider>
        <AdminOnly>{children}</AdminOnly>
      </UpgradeProvider>
      {/* in-app toasts and confirm dialogs (instead of the browser's alert / confirm) */}
      <DialogHost />
      {/* installable app: service worker + install events (features/install) */}
      <PwaRuntime />
    </AuthProvider>
  );
}
