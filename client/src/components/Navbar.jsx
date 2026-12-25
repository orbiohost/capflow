'use client';

import React, { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ArrowRight, LayoutDashboard, Menu, X } from 'lucide-react';
import { useAuth } from './AuthProvider';
import { Brand } from './Brand';
import { isAppRoute } from './appRoutes';
import { OfferBar } from '@/features/landing/offer';
import { AnnouncementBar } from './AnnouncementBar';

// only for people who are signed in, so visitors don't load them
const CreditsPill = dynamic(() => import('./account/Credits').then((m) => m.CreditsPill), { ssr: false });
const UserMenu = dynamic(() => import('./account/UserMenu').then((m) => m.UserMenu), { ssr: false, loading: () => <span className="w-8 h-8 rounded-full bg-white/[0.08]" /> });

const LINKS = [
  { href: '/', label: 'Home' },
  { href: '/features', label: 'Features' },
  { href: '/caption-generator', label: 'Captions' },
  { href: '/templates', label: 'Templates' },
  { href: '/pricing', label: 'Pricing' },
  { href: '/guides', label: 'Guides' },
  { href: '/about', label: 'About' },
];

const isActive = (pathname, href) => (href === '/' ? pathname === '/' : pathname === href || pathname.startsWith(`${href}/`));

// Marketing header for the landing page, templates and auth pages.
// Signed-in pages (dashboard, billing...) use the app shell's own top bar instead.
export function Navbar() {
  const pathname = usePathname() || '';
  const { user, status } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => setMobileOpen(false), [pathname]);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // The editor, admin console, app pages and the split-screen auth pages have their own headers
  const authPage = ['/login', '/register', '/verify-email', '/forgot-password', '/reset-password'].includes(pathname);
  if (pathname.startsWith('/editor') || pathname.startsWith('/studio/') || pathname.startsWith('/admin') || isAppRoute(pathname) || authPage) return null;

  return (
    <nav
      className={`sticky top-0 z-50 w-full border-b font-apple transition-all duration-300 print:hidden ${
        scrolled || mobileOpen ? 'bg-[rgba(20,17,15,0.62)] backdrop-blur-2xl backdrop-saturate-150 border-white/[0.06]' : 'bg-transparent border-transparent'
      }`}
    >
      <AnnouncementBar />
      <OfferBar />
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
        <Brand />

        {!authPage && (
          <div className="hidden lg:flex items-center gap-0.5 p-1 rounded-full bg-white/[0.04] border border-white/[0.07] backdrop-blur-xl text-[13.5px] font-medium">
            {LINKS.map(({ href, label }) => {
              const active = isActive(pathname, href);
              return (
                <Link
                  key={href}
                  href={href}
                  aria-current={active ? 'page' : undefined}
                  className={`h-8 px-3.5 rounded-full flex items-center transition-all duration-200 ${
                    active ? 'bg-white/[0.12] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]' : 'text-white/60 hover:text-white'
                  }`}
                >
                  {label}
                </Link>
              );
            })}
          </div>
        )}

        <div className="flex items-center gap-2">
          {status === 'loading' ? (
            <div className="w-32 h-9 rounded-full bg-white/[0.06] animate-pulse" />
          ) : user ? (
            <>
              <CreditsPill />
              <Link
                href="/dashboard"
                className="hidden sm:flex items-center gap-1.5 h-9 px-4 rounded-full bg-white text-black hover:bg-white/90 font-semibold text-[13px] transition-colors"
              >
                <LayoutDashboard className="w-4 h-4" />
                Dashboard
              </Link>
              <UserMenu />
            </>
          ) : (
            <>
              <Link
                href="/login"
                className="hidden sm:block px-3.5 py-2 rounded-lg text-[14px] font-medium text-white/70 hover:text-white hover:bg-white/[0.06] transition-colors"
              >
                Log in
              </Link>
              <Link
                href="/register"
                className="flex items-center gap-1.5 h-9 px-4 rounded-full text-[13px] font-semibold bg-brand-gradient hover:brightness-110 text-white transition-all"
              >
                Start for free
                <ArrowRight className="w-3.5 h-3.5 hidden sm:block" />
              </Link>
            </>
          )}

          {!authPage && (
            <button
              onClick={() => setMobileOpen((o) => !o)}
              aria-label="Menu"
              className="lg:hidden p-2 rounded-lg text-white/70 hover:bg-white/[0.07]"
            >
              {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          )}
        </div>
      </div>

      {mobileOpen && (
        <div className="lg:hidden border-t border-white/[0.06] px-4 py-3 space-y-1">
          {LINKS.map(({ href, label }) => (
            <Link
              key={href}
              href={href}
              className={`block px-3 py-2.5 rounded-lg hover:bg-white/[0.07] ${isActive(pathname, href) ? 'text-white bg-white/[0.06]' : 'text-white/70'}`}
            >
              {label}
            </Link>
          ))}
          <div className="pt-2 mt-2 border-t border-white/[0.06]">
            {user ? (
              <Link href="/dashboard" className="block px-3 py-2.5 rounded-lg font-semibold text-brand-soft hover:bg-white/[0.07]">
                Go to dashboard →
              </Link>
            ) : (
              <Link href="/login" className="block px-3 py-2.5 rounded-lg text-white/85 hover:bg-white/[0.07]">
                Log in
              </Link>
            )}
          </div>
        </div>
      )}
    </nav>
  );
}
