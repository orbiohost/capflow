'use client';

import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Command } from 'cmdk';
import {
  ArrowRightLeft,
  BarChart3,
  CornerDownLeft,
  CreditCard,
  Download,
  FileVideo,
  FolderOpen,
  Palette,
  Plug,
  Home,
  LogOut,
  Plus,
  Receipt,
  Search,
  Settings,
  Sparkles,
  Zap,
} from 'lucide-react';
import { useAuth } from './AuthProvider';
import { useStudio } from './StudioDialogs';
import { dashboardApi } from '@/features/dashboard/api';

const PaletteContext = createContext({ open: () => {}, available: false });
export const useCommandPalette = () => useContext(PaletteContext);

const PAGES = [
  { href: '/dashboard', label: 'Home', icon: Home, keywords: 'dashboard start studio' },
  { href: '/projects', label: 'Projects', icon: FolderOpen, keywords: 'videos all list' },
  { href: '/brand', label: 'Brand kit', icon: Palette, keywords: 'logo colours colors fonts brand assets saved text' },
  { href: '/templates/dynamic', label: 'Caption templates', icon: Sparkles, templates: true, keywords: 'styles presets gallery' },
  { href: '/tools/converter', label: 'Media converter', icon: ArrowRightLeft, keywords: 'tools convert mov mp4 webm mkv gif mp3 wav heic jpg png compress smaller resize trim whatsapp format' },
  { href: '/tools/downloader', label: 'Video downloader', icon: Download, feature: 'downloader', keywords: 'tools download link instagram reel save import' },
  { href: '/connectors', label: 'AI connectors', icon: Plug, keywords: 'mcp claude chatgpt antigravity cursor ai assistant token integration' },
  { href: '/usage', label: 'Usage', icon: BarChart3, keywords: 'minutes credits quota' },
  { href: '/billing', label: 'Plan & billing', icon: CreditCard, keywords: 'subscription upgrade renew gst' },
  { href: '/billing/invoices', label: 'Invoices', icon: Receipt, keywords: 'pdf download receipt tax' },
  { href: '/account', label: 'Account settings', icon: Settings, keywords: 'profile password name delete' },
];

function Item({ icon: Icon, children, hint, onSelect, value, keywords }) {
  return (
    <Command.Item
      value={value}
      keywords={keywords ? keywords.split(' ') : undefined}
      onSelect={onSelect}
      className="group flex items-center gap-3 px-3 py-2 rounded-lg text-[14px] text-white/85 cursor-default select-none data-[selected=true]:bg-brand-gradient data-[selected=true]:text-white"
    >
      <span className="w-7 h-7 rounded-md bg-white/[0.07] group-data-[selected=true]:bg-white/20 flex items-center justify-center shrink-0">
        <Icon className="w-4 h-4 text-white/70 group-data-[selected=true]:text-white" />
      </span>
      <span className="flex-1 truncate">{children}</span>
      {hint && <span className="text-xs text-white/40 group-data-[selected=true]:text-white/80">{hint}</span>}
      <CornerDownLeft className="w-3.5 h-3.5 opacity-0 group-data-[selected=true]:opacity-70" />
    </Command.Item>
  );
}

const groupClass =
  'px-1.5 pb-1 [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:pt-2.5 [&_[cmdk-group-heading]]:pb-1.5 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-white/40';

export function CommandPaletteProvider({ children }) {
  const router = useRouter();
  const { status, logout, user } = useAuth();
  const [open, setOpen] = useState(false);
  const [projects, setProjects] = useState(null);
  const studio = useStudio();

  // ⌘K on Mac, Ctrl+K elsewhere
  useEffect(() => {
    if (status !== 'signed-in') return undefined;
    const onKey = (e) => {
      if (e.key.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [status]);

  // load the project list each time it opens, so new uploads show up
  useEffect(() => {
    if (!open) return;
    dashboardApi
      .listProjects()
      .then(setProjects)
      .catch(() => setProjects([]));
  }, [open]);

  const go = useCallback(
    (href) => {
      setOpen(false);
      router.push(href);
    },
    [router],
  );

  const signOut = async () => {
    setOpen(false);
    await logout();
    router.replace('/');
  };

  return (
    <PaletteContext.Provider value={{ open: () => setOpen(true), available: true }}>
      {children}
      <Command.Dialog
        open={open}
        onOpenChange={setOpen}
        label="Search Framity"
        overlayClassName="fixed inset-0 z-[90] bg-black/40 backdrop-blur-[2px] data-[state=open]:animate-in data-[state=open]:fade-in-0"
        contentClassName="fixed left-1/2 top-[14vh] z-[91] w-[min(640px,calc(100vw-2rem))] -translate-x-1/2 font-apple data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-[0.97] data-[state=open]:slide-in-from-top-2"
        className="glass-menu rounded-2xl overflow-hidden"
      >
        <div className="flex items-center gap-3 px-4 border-b border-white/[0.08]">
          <Search className="w-[18px] h-[18px] text-white/45" />
          <Command.Input
            placeholder="Search projects, pages and actions…"
            className="flex-1 h-14 bg-transparent text-[17px] text-white placeholder:text-white/35 outline-none"
          />
          <kbd className="hidden sm:block text-[11px] text-white/40 px-1.5 py-0.5 rounded border border-white/10">esc</kbd>
        </div>

        <Command.List className="max-h-[min(420px,60vh)] overflow-y-auto overscroll-contain py-1.5 scrollbar-none">
          <Command.Empty className="py-12 text-center text-sm text-white/45">No results</Command.Empty>

          <Command.Group heading="Actions" className={groupClass}>
            <Item icon={Plus} value="new project upload video" onSelect={() => (studio ? (setOpen(false), studio.openUpload()) : go('/dashboard?new=1'))}>
              New project
            </Item>
            <Item icon={Zap} value="upgrade plan buy minutes" onSelect={() => go('/billing')}>
              Upgrade or buy more minutes
            </Item>
          </Command.Group>

          {projects?.length > 0 && (
            <Command.Group heading="Projects" className={groupClass}>
              {projects.slice(0, 30).map((p) => (
                <Item
                  key={p.id}
                  icon={FileVideo}
                  value={`project ${p.title} ${p.id}`}
                  hint={p.status === 'done' || p.status === 'ready' ? undefined : p.status}
                  onSelect={() => go(`/studio/open/${p.id}`)}
                >
                  {p.title}
                </Item>
              ))}
            </Command.Group>
          )}

          <Command.Group heading="Go to" className={groupClass}>
            {PAGES.filter((p) => !p.feature || user?.features?.[p.feature]).map((p) => (
              <Item key={p.href} icon={p.icon} value={p.label} keywords={p.keywords} onSelect={() => (p.templates && studio ? (setOpen(false), studio.openTemplates()) : go(p.href))}>
                {p.label}
              </Item>
            ))}
          </Command.Group>

          <Command.Group heading="Account" className={groupClass}>
            <Item icon={LogOut} value="sign out log out" onSelect={signOut}>
              Sign out
            </Item>
          </Command.Group>
        </Command.List>

        <div className="flex items-center justify-end gap-4 px-4 py-2 border-t border-white/[0.08] text-[11px] text-white/35">
          <span>↑↓ to navigate</span>
          <span>↵ to open</span>
        </div>
      </Command.Dialog>
    </PaletteContext.Provider>
  );
}
