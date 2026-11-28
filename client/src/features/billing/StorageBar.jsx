'use client';

import { formatMb } from '@capflow/shared';
import { useUpgrade } from './UpgradeDialog';

const MB = 1024 * 1024;

/** Storage used vs the plan's quota. storage: { used, limit } in bytes (from /api/billing or /api/account/usage). */
export default function StorageBar({ storage, className = '', showUpgrade = true }) {
  const { openUpgrade } = useUpgrade();
  const used = Math.max(storage.used || 0, 0);
  const limit = Math.max(storage.limit || 0, 0);
  const pct = limit ? Math.min((used / limit) * 100, 100) : 100;
  const full = used >= limit;
  const bar = pct >= 100 ? 'bg-ios-red' : pct >= 80 ? 'bg-ios-orange' : 'bg-brand-gradient';

  return (
    <div className={className}>
      <div className="flex justify-between text-sm">
        <span className="text-white/50">Storage used</span>
        <span className="text-white font-semibold tabular-nums">
          {formatMb(used / MB)} / {formatMb(limit / MB)}
        </span>
      </div>
      <div className="h-2 mt-2 rounded-full bg-white/[0.08] overflow-hidden">
        <div className={`h-full rounded-full ${bar}`} style={{ width: `${Math.max(pct, used > 0 ? 1 : 0)}%` }} />
      </div>
      <p className={`text-xs mt-2 ${full ? 'text-ios-red' : 'text-white/40'}`}>
        {full ? 'Storage is full. Delete old projects to upload new videos' : 'Your uploaded videos and synced Studio media count towards this'}
        {full && showUpgrade ? (
          <>
            , or{' '}
            <button type="button" onClick={openUpgrade} className="underline font-semibold">
              upgrade
            </button>
            .
          </>
        ) : (
          '.'
        )}
      </p>
    </div>
  );
}
