'use client';

import { useRouter } from 'next/navigation';
import { BarChart3, CreditCard, FolderOpen, Home, LogOut, Receipt, Search, Settings } from 'lucide-react';
import { useAuth } from '@/components/AuthProvider';
import { useCommandPalette } from '@/components/CommandPalette';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/cn';
import { photoUrl, shapeOf, ShapeAvatar } from './avatars';
import { CreditsMeter } from './Credits';

export function initials(user) {
  const source = (user?.name || user?.email || '?').trim();
  const parts = source.split(/[\s@._-]+/).filter(Boolean);
  return ((parts[0]?.[0] || '?') + (parts.length > 1 ? parts[1][0] : '')).toUpperCase();
}

const SIZES = {
  md: 'w-8 h-8 text-[12px]',
  lg: 'w-11 h-11 text-[15px]',
  xl: 'w-16 h-16 text-xl',
  '2xl': 'w-24 h-24 text-[30px]',
};

// uploaded photo, one of the built-in shapes, or initials on the brand gradient
export function Avatar({ user, size = 'md', className }) {
  const shape = shapeOf(user?.avatar);
  const photo = photoUrl(user?.avatar);
  return (
    <span
      className={cn(
        SIZES[size] || SIZES.md,
        'shrink-0 rounded-full overflow-hidden text-white font-semibold flex items-center justify-center shadow-[inset_0_1px_0_rgba(255,255,255,0.3)]',
        !shape && !photo && 'bg-brand-gradient',
        className,
      )}
    >
      {photo ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={photo} alt="" className="w-full h-full object-cover" />
      ) : shape ? (
        <ShapeAvatar shape={shape} className="w-full h-full" />
      ) : (
        initials(user)
      )}
    </span>
  );
}

const LINKS = [
  { href: '/dashboard', label: 'Home', icon: Home },
  { href: '/projects', label: 'Projects', icon: FolderOpen },
  { href: '/usage', label: 'Usage', icon: BarChart3 },
  { href: '/billing', label: 'Plan & Billing', icon: CreditCard },
  { href: '/billing/invoices', label: 'Invoices', icon: Receipt },
  { href: '/account', label: 'Settings', icon: Settings },
];

// variant "avatar" is the round button for top bars; "row" is the sidebar footer
// (avatar + name, or just the avatar when the sidebar is collapsed)
export function UserMenu({ variant = 'avatar', collapsed = false }) {
  const { user, logout } = useAuth();
  const palette = useCommandPalette();
  const router = useRouter();
  if (!user) return null;

  const signOut = async () => {
    await logout();
    router.replace('/');
  };

  const row = variant === 'row';

  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        {row ? (
          <button
            aria-label="Account menu"
            className={cn(
              'flex items-center gap-2.5 rounded-[12px] outline-none text-left transition-colors hover:bg-white/[0.06] focus-visible:ring-2 focus-visible:ring-brand/70 data-[state=open]:bg-white/[0.08]',
              collapsed ? 'w-10 h-10 mx-auto justify-center' : 'w-full p-1.5',
            )}
          >
            <Avatar user={user} />
            {!collapsed && (
              <span className="min-w-0 flex-1">
                <span className="block text-[13px] font-medium text-white truncate">{user.name || 'Your account'}</span>
                <span className="block text-[11.5px] text-white/45 truncate">{user.email}</span>
              </span>
            )}
          </button>
        ) : (
          <button
            aria-label="Account menu"
            className="rounded-full p-0.5 outline-none ring-offset-0 focus-visible:ring-2 focus-visible:ring-brand/70 hover:opacity-90 transition-opacity"
          >
            <Avatar user={user} />
          </button>
        )}
      </DropdownMenuTrigger>

      <DropdownMenuContent side={row ? 'right' : 'bottom'} align="end" className="w-72">
        <div className="flex items-center gap-3 px-2.5 pt-2 pb-3">
          <Avatar user={user} size="lg" />
          <div className="min-w-0">
            <div className="text-[14px] font-semibold text-white truncate">{user.name || 'Your account'}</div>
            <div className="text-[12px] text-white/50 truncate">{user.email}</div>
          </div>
        </div>
        <CreditsMeter className="mx-1 mb-1.5" />
        <DropdownMenuSeparator />
        {LINKS.map(({ href, label, icon: Icon }) => (
          <DropdownMenuItem key={href} onSelect={() => router.push(href)}>
            <Icon />
            {label}
          </DropdownMenuItem>
        ))}
        {palette?.available && (
          <DropdownMenuItem onSelect={palette.open}>
            <Search />
            Search
            <DropdownMenuShortcut>⌘K</DropdownMenuShortcut>
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem destructive onSelect={signOut}>
          <LogOut />
          Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
