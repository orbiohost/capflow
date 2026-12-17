'use client';

import { useState } from 'react';
import { Download, Loader2 } from 'lucide-react';
import { formatMb } from '@framity/shared';

// Pieces both downloader panels use: on our servers (Downloader.jsx) and on this PC (LocalDownloader.jsx)

export const bytes = (n) => (n ? formatMb(n / 1024 / 1024) : null);
export const length = (s) => {
  if (!s) return null;
  const t = Math.round(s);
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const sec = String(t % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
};

/** Links in pasted text: one per line, or separated by spaces */
export const linksIn = (text) => [
  ...new Set(
    String(text)
      .split(/\s+/)
      .map((s) => s.trim())
      .filter((s) => /\.[a-z]{2,}\//i.test(s) || /^https?:\/\//i.test(s)),
  ),
];

export function Thumb({ job }) {
  const [broken, setBroken] = useState(false);
  return (
    <div className="w-[104px] sm:w-[136px] aspect-video shrink-0 rounded-[10px] overflow-hidden bg-white/[0.05] flex items-center justify-center">
      {job.thumbnail && !broken ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={job.thumbnail} alt="" referrerPolicy="no-referrer" onError={() => setBroken(true)} className="w-full h-full object-cover" />
      ) : job.status === 'checking' ? (
        <Loader2 className="w-4 h-4 text-white/35 animate-spin" />
      ) : (
        <Download className="w-5 h-5 text-white/25" />
      )}
    </div>
  );
}
