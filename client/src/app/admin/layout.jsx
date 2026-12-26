'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Activity,
  AudioLines,
  BookOpenCheck,
  Calculator,
  Clapperboard,
  Download,
  ExternalLink,
  FileText,
  Globe,
  Laptop,
  Layers,
  LayoutDashboard,
  LogOut,
  Menu,
  Palette,
  Receipt,
  Settings,
  Users,
  WandSparkles,
  X,
} from 'lucide-react';
import { useAuth } from '@/components/AuthProvider';
import { Brand } from '@/components/Brand';
import { VideoFonts } from '@/components/VideoFonts';
import { cn } from '@/lib/cn';
import { useStillPage } from '@/features/admin/components/ui';

// Grouped the way an owner thinks about the business, not by database table
const SECTIONS = [
  {
    title: 'Business',
    items: [
      { href: '/admin', label: 'Overview', icon: LayoutDashboard, exact: true },
      { href: '/admin/users', label: 'Users', icon: Users },
      { href: '/admin/plans', label: 'Plans & pricing', icon: Layers },
    ],
  },
  {
    title: 'Money',
    items: [
      { href: '/admin/invoices', label: 'Invoices', icon: Receipt },
      { href: '/admin/gst', label: 'GST reports', icon: FileText },
      { href: '/admin/costs', label: 'Cost calculator', icon: Calculator },
    ],
  },
  {
    title: 'Operations',
    items: [
      { href: '/admin/jobs', label: 'Jobs', icon: Activity },
      { href: '/admin/ai-editor', label: 'AI Editor', icon: WandSparkles },
      { href: '/admin/ai-skills', label: 'AI skills', icon: BookOpenCheck },
      { href: '/admin/transcription', label: 'Transcription', icon: AudioLines },
      { href: '/admin/device', label: 'On-device processing', icon: Laptop },
      { href: '/admin/downloader', label: 'Video downloader', icon: Download },
    ],
  },
  {
    title: 'Design',
    items: [
      { href: '/admin/design-studio', label: 'Design Studio', icon: Palette },
      { href: '/admin/reel-templates', label: 'Reel templates', icon: Clapperboard },
    ],
  },
  {
    title: 'Website',
    items: [
      { href: '/admin/customization', label: 'Website & offers', icon: Globe },
      { href: '/admin/settings', label: 'Business settings', icon: Settings },
    ],
  },
];

function AdminShell({ children }) {
  const pathname = usePathname() || '';
  const router = useRouter();
  const { user, status, logout } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    // just hides the pages; the server refuses admin calls from non-admins anyway
    if (status === 'signed-out') router.replace('/login?next=/admin');
    else if (status === 'signed-in' && user?.role !== 'admin') router.replace('/dashboard');
  }, [status, user, router]);

  useEffect(() => setMenuOpen(false), [pathname]);
  useStillPage(menuOpen);

  // the designers are full-screen tools: no sidebar, they bring their own top bar
  const fullScreen = /^\/admin\/design-studio\/[^/]+\/[^/]+/.test(pathname);

  if (user?.role !== 'admin') {
    return (
      <div className="flex-1 flex items-center justify-center">
        <div className="w-6 h-6 border-[2.5px] border-white/15 border-t-brand rounded-full animate-spin" />
      </div>
    );
  }

  const handleLogout = async () => {
    await logout();
    router.replace('/login');
  };

  if (fullScreen) return <div className="flex-1 min-h-screen">{children}</div>;

  const isActive = ({ href, exact }) => (exact ? pathname === href : pathname === href || pathname.startsWith(`${href}/`));
  const current = SECTIONS.flatMap((s) => s.items).find(isActive);

  const sidebar = (
    <div className="h-full flex flex-col">
      <div className="h-16 flex items-center justify-between pl-5 pr-3 shrink-0">
        <Brand href="/admin" />
        <span className="h-5 px-2 rounded-full bg-white/[0.07] text-[11px] font-semibold text-white/60 flex items-center">Admin</span>
      </div>

      <nav className="flex-1 overflow-y-auto scrollbar-none px-3 pb-3 space-y-5">
        {SECTIONS.map((section) => (
          <div key={section.title}>
            <div className="px-2.5 mb-1 text-[11px] font-semibold text-white/35">{section.title}</div>
            <div className="space-y-0.5">
              {section.items.map((item) => {
                const Icon = item.icon;
                const active = isActive(item);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={active ? 'page' : undefined}
                    className={cn(
                      'group flex items-center gap-2.5 w-full px-2 py-2 lg:py-1.5 rounded-[10px] text-[13.5px] transition-colors duration-150',
                      active ? 'bg-white/[0.11] text-white' : 'text-white/65 hover:text-white hover:bg-white/[0.05]',
                    )}
                  >
                    <span
                      className={cn(
                        'w-[26px] h-[26px] rounded-[7px] flex items-center justify-center shrink-0 transition-all',
                        active ? 'bg-brand-gradient shadow-[0_2px_8px_-2px_rgba(0,0,0,0.5)]' : 'bg-white/[0.06] group-hover:bg-white/[0.1]',
                      )}
                    >
                      <Icon className={cn('w-[15px] h-[15px]', active ? 'text-white' : 'text-white/70')} strokeWidth={2.2} />
                    </span>
                    <span className="font-medium">{item.label}</span>
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className="shrink-0 p-3 border-t border-white/[0.07] space-y-1">
        <a href="/" target="_blank" rel="noreferrer" className="flex items-center gap-2.5 px-2 py-1.5 rounded-[10px] text-[13px] text-white/60 hover:text-white hover:bg-white/[0.05]">
          <ExternalLink className="w-4 h-4" />
          View site
        </a>
        <div className="flex items-center gap-2.5 px-2 py-2">
          <span className="w-8 h-8 rounded-full bg-brand-gradient flex items-center justify-center text-[13px] font-bold text-white shrink-0">
            {(user.name || user.email || '?').slice(0, 1).toUpperCase()}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[13px] font-medium text-white truncate">{user.name || 'Admin'}</span>
            <span className="block text-[11.5px] text-white/40 truncate">{user.email}</span>
          </span>
          <button onClick={handleLogout} title="Sign out" aria-label="Sign out" className="p-2.5 lg:p-1.5 rounded-lg text-white/45 hover:text-rose-300 hover:bg-white/[0.06]">
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="admin-app app-backdrop font-apple flex-1 flex min-h-screen text-white antialiased">
      <aside className="hidden lg:block w-[256px] shrink-0 sticky top-0 h-screen print:hidden bg-[rgba(18,15,14,0.72)] backdrop-blur-2xl backdrop-saturate-150 border-r border-white/[0.07]">
        {sidebar}
      </aside>

      {menuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden print:hidden">
          <div className="absolute inset-0 bg-black/50 animate-in fade-in-0" onClick={() => setMenuOpen(false)} />
          <aside className="absolute left-0 top-0 bottom-0 w-[280px] max-w-[85vw] bg-[rgba(24,20,19,0.96)] backdrop-blur-2xl border-r border-white/[0.08] shadow-2xl animate-in slide-in-from-left duration-300 ease-apple">
            {sidebar}
          </aside>
        </div>
      )}

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="lg:hidden sticky top-0 z-40 h-14 px-3 flex items-center gap-2 print:hidden bg-[rgba(18,15,14,0.78)] backdrop-blur-2xl border-b border-white/[0.07]">
          <button onClick={() => setMenuOpen((o) => !o)} aria-label="Open menu" aria-expanded={menuOpen} className="p-2.5 -ml-1 rounded-lg text-white/70 hover:text-white hover:bg-white/[0.07]">
            {menuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
          <span className="text-[15px] font-semibold text-white truncate">{current?.label || 'Admin'}</span>
        </header>
        <div className="flex-1 w-full max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 pt-5 sm:pt-8 pb-28 lg:pb-8 print:p-0 print:max-w-none">{children}</div>
      </div>
    </div>
  );
}

export default function AdminLayout({ children }) {
  return (
    <>
      <VideoFonts />
      <AdminShell>{children}</AdminShell>
    </>
  );
}
