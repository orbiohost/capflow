import { forwardRef } from 'react';
import Link from 'next/link';
import { cva } from 'class-variance-authority';
import { cn } from '@/lib/cn';

export const buttonVariants = cva(
  'inline-flex items-center justify-center gap-1.5 whitespace-nowrap font-medium transition-all duration-200 ease-apple select-none ' +
    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/60 focus-visible:ring-offset-0 ' +
    'disabled:opacity-40 disabled:pointer-events-none active:scale-[0.97] [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        primary: 'bg-brand-gradient text-white hover:brightness-110 shadow-[0_1px_0_rgba(255,255,255,0.15)_inset,0_4px_14px_-4px_rgba(255,51,119,0.55)]',
        secondary: 'bg-white/[0.08] text-white hover:bg-white/[0.13] border border-white/[0.08]',
        ghost: 'text-white/70 hover:text-white hover:bg-white/[0.07]',
        danger: 'bg-ios-red/90 text-white hover:bg-ios-red',
        'danger-outline': 'text-ios-red border border-ios-red/35 hover:bg-ios-red/10',
        link: 'text-brand-soft hover:underline underline-offset-4 px-0 h-auto',
      },
      size: {
        sm: 'h-8 px-3 text-[13px] rounded-lg [&_svg]:w-3.5 [&_svg]:h-3.5',
        md: 'h-9 px-4 text-sm rounded-[10px] [&_svg]:w-4 [&_svg]:h-4',
        lg: 'h-11 px-5 text-[15px] rounded-xl [&_svg]:w-4 [&_svg]:h-4',
        icon: 'h-8 w-8 rounded-lg [&_svg]:w-4 [&_svg]:h-4',
      },
    },
    defaultVariants: { variant: 'secondary', size: 'md' },
  },
);

export const Button = forwardRef(function Button({ className, variant, size, href, ...props }, ref) {
  const classes = cn(buttonVariants({ variant, size }), className);
  if (href) return <Link ref={ref} href={href} className={classes} {...props} />;
  return <button ref={ref} className={classes} {...props} />;
});
