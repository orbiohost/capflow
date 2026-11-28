import Link from 'next/link';
import { Info, Settings } from 'lucide-react';
import { cn } from '@/lib/cn';

/** Why checkout is off. Admins get the exact setup gaps (from the API) and a link to fix them. */
export function PaymentsOffNote({ payments, className }) {
  if (payments?.enabled) return null;
  if (payments?.missing?.length) {
    return (
      <div className={cn('px-3.5 py-3 rounded-[12px] bg-ios-orange/[0.08] border border-ios-orange/25 text-[12.5px] text-white/75', className)}>
        <div className="flex items-center gap-1.5 font-semibold text-ios-orange">
          <Settings className="w-3.5 h-3.5" /> Admin: checkout is off until these are filled in
        </div>
        <ul className="mt-1.5 ml-5 list-disc space-y-0.5 text-white/60">
          {payments.missing.map((m) => (
            <li key={m}>{m}</li>
          ))}
        </ul>
        <Link href="/admin/settings" className="mt-2 inline-block font-semibold text-white underline underline-offset-2">
          Open Admin → Settings
        </Link>
      </div>
    );
  }
  return (
    <p className={cn('flex items-center gap-1.5 text-[12px] text-white/45', className)}>
      <Info className="w-3.5 h-3.5 shrink-0" /> Online payments are temporarily unavailable. Contact support to upgrade.
    </p>
  );
}
