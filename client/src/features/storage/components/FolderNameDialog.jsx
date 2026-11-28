'use client';

import { useEffect, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Folder, X } from 'lucide-react';
import { cn } from '@/lib/cn';

function Frame({ open, onOpenChange, title, children, width = 'w-[min(420px,calc(100vw-2rem))]' }) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[80] bg-black/55 backdrop-blur-sm data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <Dialog.Content
          aria-describedby={undefined}
          className={cn(
            'fixed left-1/2 top-[18vh] z-[81] -translate-x-1/2 glass-menu rounded-[22px] font-apple text-white outline-none',
            'data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-[0.97] data-[state=open]:slide-in-from-top-2',
            width,
          )}
        >
          <div className="flex items-center justify-between px-5 pt-4 pb-3">
            <Dialog.Title className="text-[16px] font-semibold tracking-[-0.01em]">{title}</Dialog.Title>
            <Dialog.Close aria-label="Close" className="p-1.5 -mr-1.5 rounded-lg text-white/50 hover:text-white hover:bg-white/[0.08]">
              <X className="w-4 h-4" />
            </Dialog.Close>
          </div>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

const btn = 'h-9 px-4 rounded-[10px] text-[13.5px] font-semibold transition-all disabled:opacity-40 disabled:cursor-not-allowed';

/** "New folder" / "Rename folder". onSubmit(name) may throw; the message is shown inline. */
export function FolderNameDialog({ open, onOpenChange, title, initialName = '', submitLabel, onSubmit }) {
  const [name, setName] = useState(initialName);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) {
      setName(initialName);
      setError('');
      setBusy(false);
    }
  }, [open, initialName]);

  const submit = async (e) => {
    e.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    setError('');
    try {
      await onSubmit(name.trim());
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong');
      setBusy(false);
    }
  };

  return (
    <Frame open={open} onOpenChange={onOpenChange} title={title}>
      <form onSubmit={submit} className="px-5 pb-5">
        <div className="relative">
          <Folder className="w-4 h-4 text-brand-soft absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            autoFocus
            value={name}
            maxLength={80}
            onChange={(e) => setName(e.target.value)}
            onFocus={(e) => e.target.select()}
            placeholder="e.g. B-roll, Music, Client logos"
            className="w-full h-11 pl-9 pr-3 rounded-[12px] bg-white/[0.06] border border-white/[0.08] text-[14px] text-white placeholder-white/30 outline-none focus:border-brand/60 focus:ring-4 focus:ring-brand/15"
          />
        </div>
        {error && <p className="mt-2 text-[12.5px] text-ios-red">{error}</p>}
        <div className="mt-5 flex justify-end gap-2">
          <Dialog.Close className={cn(btn, 'text-white/70 hover:text-white hover:bg-white/[0.07]')}>Cancel</Dialog.Close>
          <button type="submit" disabled={!name.trim() || busy} className={cn(btn, 'bg-brand-gradient text-white hover:brightness-110')}>
            {busy ? 'Saving…' : submitLabel}
          </button>
        </div>
      </form>
    </Frame>
  );
}
