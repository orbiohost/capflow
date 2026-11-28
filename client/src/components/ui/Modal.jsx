import React, { useEffect } from 'react';
import { X } from 'lucide-react';

const WIDTHS = { md: 'max-w-lg', xl: 'max-w-4xl' };
const PADDING = { md: 'px-6 sm:px-8', xl: 'px-5 sm:px-7' };

/**
 * Centered dialog with a dimmed backdrop and a close button. Escape closes it.
 * Tall content scrolls inside the dialog, so it always fits the screen (phones included).
 * Optional header / footer stay pinned while only the body scrolls (e.g. a submit button
 * that should never disappear below the fold).
 */
export function Modal({ onClose, size = 'md', className = '', header = null, footer = null, children }) {
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose?.();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const pad = PADDING[size] ?? PADDING.md;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-sm animate-in fade-in-0 font-apple text-white">
      <div
        role="dialog"
        aria-modal="true"
        className={`w-full ${WIDTHS[size] ?? WIDTHS.md} max-h-[calc(100dvh-1.5rem)] flex flex-col glass-menu rounded-[24px] relative overflow-hidden animate-in fade-in-0 zoom-in-[0.97] duration-200 ${className}`}
      >
        <button
          onClick={onClose}
          aria-label="Close"
          className="absolute top-4 right-4 sm:top-5 sm:right-5 p-1.5 rounded-lg text-white/50 hover:text-white hover:bg-white/[0.08] transition-colors z-10"
        >
          <X className="w-[18px] h-[18px]" />
        </button>

        {header && <div className={`shrink-0 ${pad} pt-5 sm:pt-6 pb-4 pr-14`}>{header}</div>}
        <div className={`min-h-0 flex-1 overflow-y-auto overscroll-contain ${pad} ${header ? 'pt-1' : 'pt-6 sm:pt-7'} ${footer ? 'pb-5' : 'pb-6 sm:pb-7'}`}>
          {children}
        </div>
        {footer && <div className={`shrink-0 ${pad} py-4 border-t border-white/[0.07] bg-black/[0.12]`}>{footer}</div>}
      </div>
    </div>
  );
}
