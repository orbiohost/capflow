'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { FolderOpen, HardDrive, Home, Menu, Palette, PanelLeft, Search, Sparkles, X } from 'lucide-react';
import { cn } from '@/lib/cn';
import { useAuth } from './AuthProvider';
import { Brand } from './Brand';
import { CommandPaletteProvider, useCommandPalette } from './CommandPalette';
import { StudioDialogsProvider, useStudio } from './StudioDialogs';
import { CreditsMeter, CreditsPill, CreditsRing, creditsLabel } from './account/Credits';
import { UserMenu } from './account/UserMenu';
import { Tip, TooltipProvider } from './ui/tooltip';
import { AnnouncementBar } from './AnnouncementBar';

// Pages that live inside the signed-in app shell. Keep in sync with app/(app)/.
const APP_PREFIXES = ['/dashboard', '/projects', '/storage', '/brand', '/usage', '/billing', '/account'];
export const isAppRoute = (pathname = '') => APP_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));

const SECTIONS = [
  {
    title: 'Studio',
    items: [
      { href: '/dashboard', label: 'Home', icon: Home, tint: 'bg-brand-gradient', exact: true },
      { href: '/projects', label: 'Projects', icon: FolderOpen, tint: 'bg-brand-gradient' },
      { href: '/storage', label: 'Storage', icon: HardDrive, tint: 'bg-brand-gradient' },
      { href: '/brand', label: 'Brand kit', icon: Palette, tint: 'bg-brand-gradient' },
      // Video Studio is reached from its section on the Home page, not the sidebar
      // opens the template picker instead of leaving the app
      { id: 'templates', label: 'Caption templates', icon: Sparkles, tint: 'bg-brand-gradient' },
    ],
  },
];

const COLLAPSE_KEY = 'capflow:sidebar-collapsed';

function Sidebar({ pathname, collapsed, onToggle, onClose }) {
  const { status, usage } = useAuth();
  const studio = useStudio();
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

      <nav className={cn('flex-1 overflow-y-auto scrollbar-none pb-3 space-y-5', collapsed ? 'px-2' : 'px-3')}>
        {SECTIONS.map((section) => (
          <div key={section.title}>
            {!collapsed && <div className="px-2.5 mb-1 text-[11px] font-semibold text-white/35">{section.title}</div>}
            {collapsed && <div className="mx-auto mb-2 w-5 h-px bg-white/10" />}
            <div className="space-y-0.5">
              {section.items.map((item) => {
                const Icon = item.icon;
                const active = isActive(item);
                const className = cn(
                  'group flex items-center gap-2.5 rounded-[10px] text-[13.5px] transition-colors duration-150',
                  collapsed ? 'justify-center h-10 w-10 mx-auto' : 'w-full px-2 py-1.5',
                  active ? 'bg-white/[0.11] text-white' : 'text-white/65 hover:text-white hover:bg-white/[0.05]',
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
                      {/* iOS-settings style tinted icon tile */}
                      <span
                        className={cn(
                          'w-[26px] h-[26px] rounded-[7px] flex items-center justify-center shrink-0 transition-all',
                          active ? `${item.tint} shadow-[0_2px_8px_-2px_rgba(0,0,0,0.5)]` : 'bg-white/[0.06] group-hover:bg-white/[0.1]',
                        )}
                      >
                        <Icon className={cn('w-[15px] h-[15px]', active ? 'text-white' : 'text-white/70')} strokeWidth={2.2} />
                      </span>
                      {!collapsed && <span className="font-medium">{item.label}</span>}
                    </Tag>
                  </Tip>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* minutes left + the account menu live at the foot of the sidebar */}
      <div className={cn('shrink-0 pt-3 pb-3 space-y-2 border-t border-white/[0.07]', collapsed ? 'px-2' : 'px-3')}>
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
      className="flex items-center gap-2.5 h-9 w-full pl-3 pr-2 rounded-[10px] bg-white/[0.06] hover:bg-white/[0.09] border border-white/[0.07] text-white/40 text-[13px] transition-colors"
    >
      <Search className="w-4 h-4" />
      <span className="flex-1 text-left">Search</span>
      <kbd className="text-[11px] font-medium text-white/40 px-1.5 py-0.5 rounded-md bg-white/[0.06] border border-white/[0.08]">
        {mac ? '⌘' : 'Ctrl'} K
      </kbd>
    </button>
  );
}

export function AppShell({ children }) {
  const pathname = usePathname() || '';
  const { status } = useAuth();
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
        <div className="app-backdrop font-apple flex-1 flex min-h-screen text-white antialiased">
          {/* docked sidebar: flush to the top, left and bottom edges, a hairline on the right */}
          <aside
            className={cn(
              'hidden lg:block shrink-0 sticky top-0 h-screen overflow-hidden print:hidden transition-[width] duration-300 ease-apple',
              'bg-[rgba(18,15,14,0.72)] backdrop-blur-2xl backdrop-saturate-150 border-r border-white/[0.07]',
              collapsed ? 'w-[72px]' : 'w-[256px]',
            )}
          >
            <Sidebar pathname={pathname} collapsed={collapsed} onToggle={toggle} />
          </aside>

          {mobileOpen && (
            <div className="fixed inset-0 z-50 lg:hidden print:hidden">
              <div className="absolute inset-0 bg-black/50 animate-in fade-in-0" onClick={() => setMobileOpen(false)} />
              <aside className="absolute left-0 top-0 bottom-0 w-[280px] max-w-[85vw] bg-[rgba(24,20,19,0.94)] backdrop-blur-2xl border-r border-white/[0.08] shadow-2xl animate-in slide-in-from-left duration-300 ease-apple">
                <Sidebar pathname={pathname} onClose={() => setMobileOpen(false)} />
              </aside>
            </div>
          )}

          <div className="flex-1 min-w-0 flex flex-col">
            {/* the site-wide message from Admin -> Website */}
            <AnnouncementBar />
            {/* desktop has no top bar; small screens keep a slim one to open the sidebar */}
            <header className="lg:hidden sticky top-0 z-40 print:hidden bg-[rgba(18,15,14,0.78)] backdrop-blur-2xl backdrop-saturate-150 border-b border-white/[0.07]">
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
