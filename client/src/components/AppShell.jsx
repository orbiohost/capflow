'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { ArrowRightLeft, Clapperboard, Download, FolderOpen, HardDrive, Home, Menu, Palette, PanelLeft, Plug, Search, Sparkles, WandSparkles, X } from 'lucide-react';
import { cn } from '@/lib/cn';
import { useAuth } from './AuthProvider';
import { Brand } from './Brand';
import { CommandPaletteProvider, useCommandPalette } from './CommandPalette';
import { StudioDialogsProvider, useStudio } from './StudioDialogs';
import { CreditsMeter, CreditsPill, CreditsRing, creditsLabel } from './account/Credits';
import { UserMenu } from './account/UserMenu';
import { Tip, TooltipProvider } from './ui/tooltip';
import { AnnouncementBar } from './AnnouncementBar';

const SECTIONS = [
  {
    title: 'Workspace',
    items: [
      { href: '/dashboard', label: 'Home', icon: Home, exact: true },
      { href: '/ai-editor', label: 'AI Editor', icon: WandSparkles, feature: 'aiEditor' },
      { href: '/projects', label: 'Projects', icon: FolderOpen },
      { href: '/storage', label: 'Storage', icon: HardDrive },
    ],
  },
  {
    title: 'Library',
    items: [
      { href: '/reel-templates', label: 'Reel templates', icon: Clapperboard },
      { href: '/brand', label: 'Brand kit', icon: Palette },
      // Video Studio is reached from "Start new" on the Home page, not the sidebar
      // opens the template picker instead of leaving the app
      { id: 'templates', label: 'Caption templates', icon: Sparkles },
    ],
  },
  {
    // `feature`: only shown when the account has it switched on (user.features from /api/auth/me)
    title: 'Tools',
    items: [
      { href: '/tools/converter', label: 'Media converter', icon: ArrowRightLeft },
      { href: '/tools/downloader', label: 'Video downloader', icon: Download, feature: 'downloader' },
    ],
  },
  {
    title: 'Integrations',
    items: [{ href: '/connectors', label: 'AI connectors', icon: Plug }],
  },
];

const COLLAPSE_KEY = 'capflow:sidebar-collapsed';

function Sidebar({ pathname, collapsed, onToggle, onClose }) {
  const { status, usage, user } = useAuth();
  const studio = useStudio();
  const sections = SECTIONS.map((s) => ({ ...s, items: s.items.filter((i) => !i.feature || user?.features?.[i.feature]) })).filter((s) => s.items.length);
  const isActive = ({ href, exact }) =>
    !!href && (exact ? pathname === href : pathname === href || pathname.startsWith(`${href}/`));

  return (
    <div className="h-full flex flex-col">
      <div className={cn('h-16 flex items-center shrink-0', collapsed ? 'justify-center' : 'justify-between pl-5 pr-3')}>
        {!collapsed && <Brand href="/dashboard" />}
        {onClose ? (
          <button onClick={onClose} aria-label="Close menu" className="p-1.5 rounded-lg text-white/50 hover:text-white hover:bg-white/[0.07]">
            <X className="w-4 h-4" />
          </button>
        ) : (
          <Tip label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} side="right">
            <button
              onClick={onToggle}
              aria-label="Toggle sidebar"
              className="p-1.5 rounded-lg text-white/45 hover:text-white hover:bg-white/[0.07] transition-colors"
            >
              <PanelLeft className="w-4 h-4" />
            </button>
          </Tip>
        )}
      </div>

      <div className={cn('shrink-0 pb-4', collapsed ? 'px-2' : 'px-3')}>
        <SearchButton collapsed={collapsed} />
      </div>

      <nav className={cn('flex-1 overflow-y-auto scrollbar-none pb-3 space-y-6', collapsed ? 'px-2' : 'px-3')}>
        {sections.map((section) => (
          <div key={section.title}>
            {!collapsed && <div className="px-2.5 mb-1.5 text-[11.5px] font-medium text-white/35">{section.title}</div>}
            {collapsed && <div className="mx-auto mb-2 w-5 h-px bg-white/10" />}
            <div className="space-y-0.5">
              {section.items.map((item) => {
                const Icon = item.icon;
                const active = isActive(item);
                const className = cn(
                  'group flex items-center gap-3 rounded-lg text-[13.5px] transition-colors duration-150 outline-none focus-visible:ring-2 focus-visible:ring-brand/60',
                  collapsed ? 'justify-center h-10 w-10 mx-auto' : 'w-full h-9 px-2.5',
                  active ? 'bg-brand/[0.13] text-white' : 'text-white/60 hover:text-white hover:bg-white/[0.05]',
                );
                const Tag = item.href ? Link : 'button';
                const props = item.href
                  ? { href: item.href, 'aria-current': active ? 'page' : undefined }
                  : {
                      type: 'button',
                      onClick: () => {
                        onClose?.();
                        studio?.openTemplates();
                      },
                    };
                return (
                  <Tip key={item.href || item.id} label={item.label} side="right" disabled={!collapsed}>
                    <Tag {...props} className={className}>
                      <Icon
                        className={cn('w-[17px] h-[17px] shrink-0 transition-colors', active ? 'text-brand' : 'text-white/50 group-hover:text-white/80')}
                        strokeWidth={2}
                      />
                      {!collapsed && <span className="font-medium">{item.label}</span>}
                    </Tag>
                  </Tip>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* credits left + the account menu live at the foot of the sidebar */}
      <div className={cn('shrink-0 pt-3 pb-3 space-y-2', collapsed ? 'px-2' : 'px-3')}>
        {collapsed ? (
          <Tip label={creditsLabel(usage)} side="right">
            <div>
              <CreditsRing />
            </div>
          </Tip>
        ) : (
          <CreditsMeter />
        )}
        {status === 'signed-in' ? (
          <UserMenu variant="row" collapsed={collapsed} />
        ) : (
          <div className={cn('h-11 rounded-[12px] bg-white/[0.04] animate-pulse', collapsed && 'w-10 mx-auto')} />
        )}
      </div>
    </div>
  );
}

function SearchButton({ collapsed }) {
  const { open } = useCommandPalette();
  const [mac, setMac] = useState(true);
  useEffect(() => setMac(/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)), []);

  if (collapsed) {
    return (
      <Tip label={`Search (${mac ? '⌘' : 'Ctrl'} K)`} side="right">
        <button
          onClick={open}
          aria-label="Search"
          className="w-10 h-10 mx-auto flex items-center justify-center rounded-[10px] text-white/60 hover:text-white hover:bg-white/[0.07] transition-colors"
        >
          <Search className="w-[17px] h-[17px]" />
        </button>
      </Tip>
    );
  }

  return (
    <button
      onClick={open}
      className="flex items-center gap-2.5 h-9 w-full pl-2.5 pr-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.07] border border-white/[0.07] text-white/40 hover:text-white/60 text-[13px] transition-colors"
    >
      <Search className="w-4 h-4" />
      <span className="flex-1 text-left">Search</span>
      <kbd className="text-[10.5px] font-medium text-white/40 px-1.5 py-0.5 rounded-[5px] bg-white/[0.06]">
        {mac ? '⌘' : 'Ctrl'} K
      </kbd>
    </button>
  );
}

export function AppShell({ children }) {
  const pathname = usePathname() || '';
  const { status, user } = useAuth();
  const router = useRouter();
  // nothing works before the address is confirmed: that page says so and can send the link again
  useEffect(() => {
    if (user?.needsVerify) router.replace('/verify-email');
  }, [user?.needsVerify, router]);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => setMobileOpen(false), [pathname]);
  useEffect(() => setCollapsed(localStorage.getItem(COLLAPSE_KEY) === '1'), []);

  const toggle = () =>
    setCollapsed((c) => {
      localStorage.setItem(COLLAPSE_KEY, c ? '0' : '1');
      return !c;
    });

  return (
    <TooltipProvider>
      <StudioDialogsProvider>
        <CommandPaletteProvider>
        <div className="bg-[#0d0c0c] font-apple flex-1 flex min-h-screen text-white antialiased">
          {/* docked sidebar: flush to the top, left and bottom edges, a hairline on the right */}
          <aside
            className={cn(
              'hidden lg:block shrink-0 sticky top-0 h-screen overflow-hidden print:hidden transition-[width] duration-300 ease-apple',
              'bg-[#111010] border-r border-white/[0.06]',
              collapsed ? 'w-[72px]' : 'w-[256px]',
            )}
          >
            <Sidebar pathname={pathname} collapsed={collapsed} onToggle={toggle} />
          </aside>

          {mobileOpen && (
            <div className="fixed inset-0 z-50 lg:hidden print:hidden">
              <div className="absolute inset-0 bg-black/50 animate-in fade-in-0" onClick={() => setMobileOpen(false)} />
              <aside className="absolute left-0 top-0 bottom-0 w-[280px] max-w-[85vw] bg-[#131111] border-r border-white/[0.07] shadow-2xl animate-in slide-in-from-left duration-300 ease-apple">
                <Sidebar pathname={pathname} onClose={() => setMobileOpen(false)} />
              </aside>
            </div>
          )}

          <div className="flex-1 min-w-0 flex flex-col">
            {/* the site-wide message from Admin -> Website */}
            <AnnouncementBar />
            {/* desktop has no top bar; small screens keep a slim one to open the sidebar */}
            <header className="lg:hidden sticky top-0 z-40 print:hidden bg-[#111010]/95 backdrop-blur-xl border-b border-white/[0.06]">
              <div className="h-14 px-3 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 min-w-0">
                  <button
                    onClick={() => setMobileOpen(true)}
                    aria-label="Open menu"
                    className="p-2 -ml-1 rounded-lg text-white/70 hover:text-white hover:bg-white/[0.07]"
                  >
                    <Menu className="w-5 h-5" />
                  </button>
                  <Brand href="/dashboard" />
                </div>
                <div className="flex items-center gap-1.5">
                  <CreditsPill />
                  {status === 'signed-in' && <UserMenu />}
                </div>
              </div>
            </header>

            <div className="flex-1 w-full max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8 py-8 print:p-0 print:max-w-none">{children}</div>
          </div>
        </div>
        </CommandPaletteProvider>
      </StudioDialogsProvider>
    </TooltipProvider>
  );
}
