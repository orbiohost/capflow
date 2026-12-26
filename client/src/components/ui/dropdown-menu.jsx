'use client';

import { forwardRef } from 'react';
import * as Menu from '@radix-ui/react-dropdown-menu';
import { cn } from '@/lib/cn';

// Radix dropdown (keyboard nav, focus trapping, collision handling) in a frosted macOS-menu look

export const DropdownMenu = Menu.Root;
export const DropdownMenuTrigger = Menu.Trigger;
export const DropdownMenuGroup = Menu.Group;

// container: where it is drawn. Inside a dialog that must be the dialog, or the dialog takes the keyboard focus back
export const DropdownMenuContent = forwardRef(function DropdownMenuContent({ className, sideOffset = 8, container, ...props }, ref) {
  return (
    <Menu.Portal container={container}>
      <Menu.Content
        ref={ref}
        sideOffset={sideOffset}
        className={cn(
          'glass-menu z-[70] min-w-[12rem] overflow-hidden rounded-2xl p-1.5 text-white font-apple',
          'data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0',
          'data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=top]:slide-in-from-bottom-2',
          className,
        )}
        {...props}
      />
    </Menu.Portal>
  );
});

export const DropdownMenuItem = forwardRef(function DropdownMenuItem({ className, destructive, ...props }, ref) {
  return (
    <Menu.Item
      ref={ref}
      className={cn(
        'relative flex cursor-default select-none items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-[13px] outline-none transition-colors',
        '[&_svg]:w-4 [&_svg]:h-4 [&_svg]:shrink-0',
        destructive
          ? 'text-ios-red data-[highlighted]:bg-ios-red data-[highlighted]:text-white'
          : 'text-white/85 [&_svg]:text-white/50 data-[highlighted]:bg-white/[0.08] data-[highlighted]:text-white data-[highlighted]:[&_svg]:text-white/80',
        'data-[disabled]:pointer-events-none data-[disabled]:opacity-40',
        className,
      )}
      {...props}
    />
  );
});

export function DropdownMenuLabel({ className, ...props }) {
  return <Menu.Label className={cn('px-2.5 py-1.5 text-[11px] font-medium text-white/40', className)} {...props} />;
}

export function DropdownMenuSeparator({ className, ...props }) {
  return <Menu.Separator className={cn('-mx-1.5 my-1.5 h-px bg-white/[0.08]', className)} {...props} />;
}

export function DropdownMenuShortcut({ className, ...props }) {
  return <span className={cn('ml-auto text-[11px] tracking-widest text-white/35', className)} {...props} />;
}
