'use client';

import { useEffect, useRef } from 'react';
import { create } from 'zustand';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';

/*
 * In-app replacements for the browser's alert() and confirm() pop-ups. Callable from anywhere
 * (components, hooks, plain functions) once <DialogHost /> is mounted:
 *
 *   toast.success('Preset saved')        toast.error(err.message)        toast.info('...')
 *   if (await confirmDialog('Delete this project?', { danger: true })) { ... }
 */

const TOAST_MS = { success: 3500, info: 5000, error: 7000 };
let nextId = 1;

const useDialogStore = create((set, get) => ({
  toasts: [],
  confirm: null, // { message, title, confirmLabel, cancelLabel, danger, resolve }

  pushToast: (type, message) => {
    const id = nextId++;
    set({ toasts: [...get().toasts.slice(-3), { id, type, message: String(message ?? '') }] });
    setTimeout(() => get().dismissToast(id), TOAST_MS[type] ?? 5000);
  },
  dismissToast: (id) => set({ toasts: get().toasts.filter((t) => t.id !== id) }),

  openConfirm: (options) =>
    new Promise((resolve) => {
      get().confirm?.resolve(false); // only one at a time: the older one counts as cancelled
      set({ confirm: { ...options, resolve } });
    }),
  closeConfirm: (answer) => {
    get().confirm?.resolve(answer);
    set({ confirm: null });
  },
}));

export const toast = {
  success: (message) => useDialogStore.getState().pushToast('success', message),
  error: (message) => useDialogStore.getState().pushToast('error', message),
  info: (message) => useDialogStore.getState().pushToast('info', message),
};

/** Resolves true (confirmed) or false (cancelled, Escape, or clicked outside). */
export function confirmDialog(message, { title = 'Are you sure?', confirmLabel = 'Confirm', cancelLabel = 'Cancel', danger = false } = {}) {
  return useDialogStore.getState().openConfirm({ message, title, confirmLabel, cancelLabel, danger });
}

const TOAST_STYLES = {
  success: { icon: CheckCircle2, className: 'border-emerald-500/40', iconClass: 'text-emerald-400' },
  error: { icon: XCircle, className: 'border-rose-500/40', iconClass: 'text-rose-400' },
  info: { icon: Info, className: 'border-indigo-500/40', iconClass: 'text-indigo-300' },
};

export function DialogHost() {
  return (
    <>
      <Toasts />
      <ConfirmDialog />
    </>
  );
}

function Toasts() {
  const toasts = useDialogStore((s) => s.toasts);
  const dismiss = useDialogStore((s) => s.dismissToast);
  if (!toasts.length) return null;

  return (
    <div className="fixed z-[100] top-3 left-1/2 -translate-x-1/2 sm:left-auto sm:translate-x-0 sm:right-4 sm:top-4 w-[calc(100%-1.5rem)] sm:w-96 flex flex-col gap-2 pointer-events-none">
      {toasts.map(({ id, type, message }) => {
        const { icon: Icon, className, iconClass } = TOAST_STYLES[type] ?? TOAST_STYLES.info;
        return (
          <div
            key={id}
            role={type === 'error' ? 'alert' : 'status'}
            className={`pointer-events-auto flex items-start gap-2.5 p-3 rounded-xl bg-slate-950/95 border ${className} shadow-2xl backdrop-blur text-sm text-slate-100 animate-fadeIn`}
          >
            <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${iconClass}`} />
            <p className="flex-1 leading-snug break-words">{message}</p>
            <button onClick={() => dismiss(id)} aria-label="Dismiss" className="p-0.5 rounded text-slate-500 hover:text-white">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}

function ConfirmDialog() {
  const confirm = useDialogStore((s) => s.confirm);
  const close = useDialogStore((s) => s.closeConfirm);
  const confirmButton = useRef(null);

  useEffect(() => {
    if (!confirm) return;
    confirmButton.current?.focus();
    const onKey = (e) => {
      if (e.key === 'Escape') close(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [confirm, close]);

  if (!confirm) return null;
  const { title, message, confirmLabel, cancelLabel, danger } = confirm;

  return (
    <div
      className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-fadeIn"
      onPointerDown={(e) => e.target === e.currentTarget && close(false)}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-title"
        className="w-full max-w-sm p-5 rounded-2xl glass-panel border border-slate-800 shadow-2xl"
      >
        <div className="flex items-start gap-3">
          <div className={`p-2 rounded-xl shrink-0 ${danger ? 'bg-rose-500/15 text-rose-400' : 'bg-indigo-500/15 text-indigo-300'}`}>
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h2 id="confirm-title" className="text-base font-bold text-white">{title}</h2>
            <p className="mt-1 text-sm text-slate-300 leading-relaxed break-words">{message}</p>
          </div>
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <button
            onClick={() => close(false)}
            className="px-4 py-2 rounded-xl border border-slate-700 text-slate-200 text-sm font-semibold hover:bg-slate-800"
          >
            {cancelLabel}
          </button>
          <button
            ref={confirmButton}
            onClick={() => close(true)}
            className={`px-4 py-2 rounded-xl text-white text-sm font-bold ${
              danger ? 'bg-rose-600 hover:bg-rose-500' : 'bg-indigo-600 hover:bg-indigo-500'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
