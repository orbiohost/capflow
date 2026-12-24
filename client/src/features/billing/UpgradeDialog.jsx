'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';

// The window itself loads the first time it opens. If it can't be loaded (offline, or a new version went live
// in the meantime), a small one says so: the page behind it keeps its work.
const UpgradeWindow = dynamic(() => import('./UpgradeWindow').then((m) => m.UpgradeWindow).catch(() => NotLoaded), { ssr: false });

const UpgradeContext = createContext(null);

// Only these are reasons; anything else passed to openUpgrade (a click event from onClick) is ignored
const REASONS = new Set(['storage']);
const cleanReason = (opts) =>
  opts && typeof opts === 'object' && REASONS.has(opts.reason)
    ? {
        reason: opts.reason,
        neededBytes: Math.max(Number(opts.neededBytes) || 0, 0),
        usedBytes: Number.isFinite(Number(opts.usedBytes)) ? Number(opts.usedBytes) : null,
        limitBytes: Number.isFinite(Number(opts.limitBytes)) ? Number(opts.limitBytes) : null,
      }
    : null;

// the provider's opener, so code outside React (Studio sync) can open the window too
let opener = null;

/**
 * Open the plan window from outside a component. Resolves true once the user has paid for a
 * plan, false when they close it without paying. Without the provider: goes to /billing.
 */
export function openUpgradeWindow(opts) {
  if (opener) return opener(opts);
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- outside React, so there is no router
  if (typeof window !== 'undefined') window.location.assign('/billing');
  return Promise.resolve(false);
}

/**
 * The storage-full window for an error from the API (err.code STORAGE_FULL, see isStorageFull in
 * lib/api). Resolves true after payment, so the caller can carry on with the same upload.
 */
export const askForStorage = (err) => openUpgradeWindow({ reason: 'storage', ...(err?.details || {}) });

/**
 * openUpgrade() shows the plan picker from anywhere (sidebar, usage page, upload limits...).
 * openUpgrade({ reason: 'storage', neededBytes, usedBytes, limitBytes }) says why and picks the
 * smallest plan that fits. Either way it returns a promise: true once the user has paid.
 */
export function useUpgrade() {
  return useContext(UpgradeContext) || { openUpgrade: openUpgradeWindow };
}

export function UpgradeProvider({ children }) {
  const [open, setOpen] = useState(null); // null = closed, else { reason? }
  // everyone waiting on this window: resolved with true after payment, false on close
  const waiting = useRef([]);
  const settle = useCallback((paid) => {
    const list = waiting.current;
    waiting.current = [];
    for (const resolve of list) resolve(paid);
    // background work (Studio sync) listens for this to carry on with files that waited for room
    if (paid && typeof window !== 'undefined') window.dispatchEvent(new Event('capflow:upgraded'));
  }, []);

  const openUpgrade = useCallback((opts) => {
    const reason = cleanReason(opts);
    setOpen((cur) => (cur && cur.reason && !reason ? cur : { ...(reason || {}) }));
    return new Promise((resolve) => waiting.current.push(resolve));
  }, []);

  useEffect(() => {
    opener = openUpgrade;
    return () => {
      if (opener === openUpgrade) opener = null;
    };
  }, [openUpgrade]);

  const value = useMemo(() => ({ openUpgrade }), [openUpgrade]);
  return (
    <UpgradeContext.Provider value={value}>
      {children}
      {open && (
        <UpgradeWindow
          reason={open.reason ? open : null}
          onPaid={() => settle(true)}
          onClose={() => {
            setOpen(null);
            settle(false);
          }}
        />
      )}
    </UpgradeContext.Provider>
  );
}

function NotLoaded({ onClose }) {
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-6 bg-black/70 backdrop-blur-sm font-apple text-white">
      <div role="alertdialog" aria-modal="true" aria-label="Plans" className="w-full max-w-sm rounded-[20px] bg-[#111012] border border-white/[0.08] p-6 text-center">
        <p className="text-[14px] text-white/75">The plans could not be loaded. Check your internet connection, or open them in a new tab.</p>
        <div className="mt-5 flex justify-center gap-2">
          <a href="/billing" target="_blank" rel="noreferrer" className="h-9 px-4 inline-flex items-center rounded-[10px] text-[13px] font-semibold bg-white text-black hover:bg-white/90">Open plans</a>
          <button type="button" onClick={onClose} className="h-9 px-4 rounded-[10px] text-[13px] font-semibold bg-white/[0.07] border border-white/[0.1] hover:bg-white/[0.12]">Close</button>
        </div>
      </div>
    </div>
  );
}
