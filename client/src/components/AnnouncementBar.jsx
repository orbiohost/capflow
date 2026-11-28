'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Info, Megaphone, TriangleAlert, X } from 'lucide-react';
import { cn } from '@/lib/cn';
import { useSite } from '@/lib/site';
import { useAuth } from './AuthProvider';

const TONES = {
  info: { icon: Megaphone, cls: 'bg-white/[0.06] text-white/85 border-white/[0.08]' },
  success: { icon: Info, cls: 'bg-emerald-500/[0.12] text-emerald-100 border-emerald-400/20' },
  warning: { icon: TriangleAlert, cls: 'bg-amber-500/[0.14] text-amber-100 border-amber-400/25' },
};

/** The one-line site message set in Admin -> Website. `preview` renders it without the site/auth checks. */
export function AnnouncementBar({ preview = null, className }) {
  const site = useSite();
  const { status } = useAuth();
  const a = preview || site?.announcement;
  const key = a ? `announcement-dismissed:${a.message}` : '';
  const [dismissed, setDismissed] = useState(true);
  useEffect(() => setDismissed(!preview && !!key && sessionStorage.getItem(key) === '1'), [key, preview]);

  if (!a?.enabled || !a.message || dismissed) return null;
  if (!preview && a.audience === 'visitors' && status !== 'signed-out') return null;
  if (!preview && a.audience === 'members' && status !== 'signed-in') return null;

  const { icon: Icon, cls } = TONES[a.tone] || TONES.info;
  const internal = a.linkUrl?.startsWith('/');
  const link = a.linkUrl && (
    <span className="inline-flex items-center gap-1 font-semibold underline-offset-2 hover:underline whitespace-nowrap">
      {a.linkLabel || 'Learn more'}
      <ArrowRight className="w-3.5 h-3.5" />
    </span>
  );

  return (
    <div role="status" className={cn('relative border-b text-[13px] print:hidden', cls, className)}>
      <div className="max-w-7xl mx-auto pl-4 pr-10 py-2 flex flex-wrap items-center justify-center gap-x-2.5 gap-y-0.5 text-center">
        <Icon className="w-4 h-4 shrink-0 opacity-80" />
        <span>{a.message}</span>
        {link && (internal ? <Link href={a.linkUrl}>{link}</Link> : <a href={a.linkUrl} target="_blank" rel="noreferrer">{link}</a>)}
      </div>
      {!preview && (
        <button
          type="button"
          aria-label="Hide this message"
          onClick={() => {
            sessionStorage.setItem(key, '1');
            setDismissed(true);
          }}
          className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded-full opacity-70 hover:opacity-100 hover:bg-white/10"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
}
