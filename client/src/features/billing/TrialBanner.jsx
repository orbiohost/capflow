'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Clock, Sparkles } from 'lucide-react';
import { billingApi } from './api';

// Shows trial users how much trial is left, and stops them cold once it's over
export function TrialBanner() {
  const [info, setInfo] = useState(null);

  useEffect(() => {
    billingApi
      .summary()
      .then((d) => setInfo(d))
      .catch(() => {});
  }, []);

  if (!info?.trial) return null;
  const { trial, usage } = info;
  const creditsLeft = Math.max(usage.limit - usage.used, 0);
  const over = trial.expired || creditsLeft <= 0;

  if (over) {
    return (
      <div className="mt-6 p-5 rounded-2xl glass-tile border-ios-red/30 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="font-bold text-white">
            {trial.expired ? 'Your free trial has ended' : "You've used all your trial credits"}
          </div>
          <p className="text-sm text-white/70 mt-0.5">
            Your projects are safe. Choose a plan to upload new videos and export again.
          </p>
        </div>
        <Link href="/billing" className="shrink-0 px-5 py-2.5 rounded-xl font-bold text-sm bg-brand-gradient hover:brightness-110 text-white text-center">
          Choose a plan
        </Link>
      </div>
    );
  }

  return (
    <div className="mt-6 p-4 rounded-2xl glass-tile flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div className="flex items-center gap-3 text-sm">
        <Sparkles className="w-5 h-5 text-brand-soft shrink-0" />
        <span className="text-white/85">
          <b className="text-white">Free trial:</b> {trial.daysLeft} day{trial.daysLeft === 1 ? '' : 's'} and{' '}
          {Math.floor(creditsLeft)} of {Math.round(usage.limit)} credits left
        </span>
        <span className="hidden md:flex items-center gap-1 text-xs text-white/40">
          <Clock className="w-3.5 h-3.5" /> ends {new Date(trial.endsAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
        </span>
      </div>
      <Link href="/billing" className="shrink-0 text-sm font-semibold text-brand-soft hover:brightness-125">
        See plans →
      </Link>
    </div>
  );
}
