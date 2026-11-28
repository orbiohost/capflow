'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ArrowLeft, Check } from 'lucide-react';
import { TEMPLATES } from '@capflow/shared';
import { Brand } from '@/components/Brand';
import SoftAurora from '@/components/reactbits/SoftAurora';
import { CaptionFontFaces } from '@/features/captions/CaptionText';
import { TemplatePreview } from '@/features/captions/TemplatePreview';
import { BRAND } from '@/lib/theme';

const SHOWCASE = TEMPLATES.find((t) => t.id === 'cr-mega-hook') || TEMPLATES[0];

const COPY = {
  '/login': {
    title: 'Pick up right where you left off.',
    text: 'Your projects, styles and exports are waiting in your studio.',
  },
  '/register': {
    title: 'Captions people actually watch.',
    text: 'Create your account and caption your first video in a couple of minutes.',
  },
};

const PERKS = ['Free plan, no credit card', `${TEMPLATES.length} animated caption templates`, 'Hindi, Hinglish & English', 'GST invoice with every plan'];

// Branded panel on the right: aurora, a live caption on a phone, and what you get
function Showcase({ pathname }) {
  const copy = COPY[pathname] || COPY['/register'];
  return (
    <aside className="hidden lg:flex relative m-3 rounded-[28px] overflow-hidden isolate border border-white/[0.08] flex-col justify-between p-12 xl:p-14">
      <div className="absolute inset-0 -z-10 bg-ink">
        <div className="absolute inset-0">
          <SoftAurora color1={BRAND.amber} color2={BRAND.pink} speed={0.35} brightness={1.15} scale={1.2} bandHeight={0.6} bandSpread={1.4} mouseInfluence={0.12} clickPulse={false} />
        </div>
        <div className="absolute inset-0 bg-gradient-to-t from-ink/90 via-ink/20 to-ink/40" />
      </div>
      <CaptionFontFaces />

      <div className="max-w-md">
        <h2 className="text-[40px] xl:text-[46px] leading-[1.04] font-bold tracking-[-0.04em] text-white">{copy.title}</h2>
        <p className="mt-4 text-[16px] text-white/65 leading-relaxed">{copy.text}</p>
      </div>

      <div className="flex items-end justify-between gap-8">
        <ul className="space-y-3">
          {PERKS.map((p) => (
            <li key={p} className="flex items-center gap-3 text-[14.5px] text-white/85">
              <span className="w-5 h-5 rounded-full bg-white/15 backdrop-blur flex items-center justify-center">
                <Check className="w-3 h-3 text-white" strokeWidth={3} />
              </span>
              {p}
            </li>
          ))}
        </ul>

        <div className="w-[190px] xl:w-[210px] shrink-0 rounded-[2rem] p-[5px] bg-gradient-to-b from-white/30 to-white/5 shadow-[0_30px_60px_-15px_rgba(0,0,0,0.8)] rotate-[4deg]">
          <div className="rounded-[1.7rem] overflow-hidden bg-black">
            <TemplatePreview template={SHOWCASE} play="always" className="w-full" />
          </div>
        </div>
      </div>
    </aside>
  );
}

export default function AuthLayout({ children }) {
  const pathname = usePathname() || '';
  const onLogin = pathname === '/login';

  return (
    <div className="flex-1 min-h-screen grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] font-apple bg-ink">
      <div className="relative flex flex-col min-h-screen isolate">
        {/* a whisper of brand colour behind the form */}
        <div className="absolute -top-40 -left-40 w-[480px] h-[480px] rounded-full bg-brand/10 blur-[120px] -z-10" />

        <header className="h-20 px-6 sm:px-10 flex items-center justify-between">
          <Brand />
          <Link href="/" className="flex items-center gap-1.5 text-[13px] font-medium text-white/50 hover:text-white transition-colors">
            <ArrowLeft className="w-4 h-4" /> Home
          </Link>
        </header>

        <main className="flex-1 flex items-center justify-center px-6 sm:px-10 py-10">
          <div className="w-full max-w-[400px] animate-in fade-in-0 slide-in-from-bottom-2 duration-500">{children}</div>
        </main>

        <footer className="px-6 sm:px-10 py-6 flex items-center justify-between text-[12.5px] text-white/35">
          <span>© {new Date().getFullYear()} CapFlow</span>
          <span>
            {onLogin ? 'New here? ' : 'Have an account? '}
            <Link href={onLogin ? '/register' : '/login'} className="text-white/70 hover:text-white font-medium">
              {onLogin ? 'Create an account' : 'Log in'}
            </Link>
          </span>
        </footer>
      </div>

      <Showcase pathname={pathname} />
    </div>
  );
}
