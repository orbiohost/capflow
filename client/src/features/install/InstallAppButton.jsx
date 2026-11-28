'use client';

import { useState } from 'react';
import { AppWindow, Check, Download, Gauge, Loader2, PlusSquare, Share, ShieldCheck, WifiOff } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { toast } from '@/components/ui/dialogs';
import { cn } from '@/lib/cn';
import { usePwa } from './pwa';

const BENEFITS = [
  {
    icon: AppWindow,
    title: 'Its own app window',
    body: 'Opens from your home screen, dock or Start menu: no tabs, no address bar, just CapFlow.',
  },
  {
    icon: Gauge,
    title: 'Faster start and previews',
    body: 'App code, fonts and the on-device AI engine are kept on your device instead of re-downloaded.',
  },
  {
    icon: ShieldCheck,
    title: 'Your Studio work stays put',
    body: 'Asks your device for protected storage, so local projects and cached videos aren’t cleared.',
  },
  { icon: WifiOff, title: 'Handles bad connections', body: 'Opens even when the internet drops and picks up when it’s back.' },
];

const label = (platform) => (platform === 'desktop' || platform === 'mac-safari' ? 'Install desktop app' : 'Install app');

/** Whether there is anything to offer: not installed, not already the app, and a way to install. */
export function useCanInstall() {
  const { ready, installed, standalone, promptEvent, platform } = usePwa();
  if (!ready || installed || standalone) return false;
  return !!promptEvent || platform === 'ios' || platform === 'mac-safari';
}

/** Dashboard button: shown only until CapFlow is installed on this device. */
export function InstallAppButton({ className }) {
  const platform = usePwa((s) => s.platform);
  const canInstall = useCanInstall();
  const [open, setOpen] = useState(false);

  if (!canInstall) return null;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cn(
          'group inline-flex items-center gap-2 h-9 pl-1.5 pr-3.5 rounded-full shrink-0',
          'bg-white/[0.06] hover:bg-white/[0.1] border border-white/[0.09] hover:border-white/[0.16]',
          'text-[13px] font-semibold text-white transition-colors outline-none focus-visible:ring-2 focus-visible:ring-brand/60',
          className,
        )}
      >
        <span className="w-6 h-6 rounded-full bg-brand-gradient shadow-brand flex items-center justify-center transition-transform duration-200 group-hover:translate-y-[1px]">
          <Download className="w-3.5 h-3.5 text-white" strokeWidth={2.6} />
        </span>
        {label(platform)}
      </button>
      {open && <InstallSheet onClose={() => setOpen(false)} />}
    </>
  );
}

function InstallSheet({ onClose }) {
  const { platform, promptEvent, promptInstall, markInstalledManually } = usePwa();
  const [busy, setBusy] = useState(false);

  const install = async () => {
    setBusy(true);
    const outcome = await promptInstall();
    setBusy(false);
    if (outcome === 'accepted') {
      toast.success('CapFlow is installed. Open it from your apps any time.');
      onClose();
    }
  };

  const alreadyInstalled = () => {
    markInstalledManually();
    onClose();
  };

  return (
    <Modal
      onClose={onClose}
      header={
        <div className="flex items-center gap-3.5">
          <img src="/icons/icon-192.png" alt="" width={48} height={48} className="w-12 h-12 rounded-[13px] shadow-brand" />
          <div className="min-w-0">
            <h2 className="text-[18px] font-bold tracking-[-0.02em] text-white">Install CapFlow</h2>
            <p className="text-[13px] text-white/50">
              {platform === 'desktop' || platform === 'mac-safari' ? 'A desktop app for Windows, macOS and Linux' : 'An app on your home screen'}
            </p>
          </div>
        </div>
      }
      footer={
        promptEvent ? (
          <div className="flex items-center justify-end gap-2">
            <button type="button" onClick={onClose} className="h-10 px-4 rounded-[12px] text-[13.5px] font-medium text-white/60 hover:text-white hover:bg-white/[0.06]">
              Not now
            </button>
            <button
              type="button"
              onClick={install}
              disabled={busy}
              className="h-10 px-5 inline-flex items-center gap-2 rounded-[12px] bg-brand-gradient shadow-brand text-[13.5px] font-semibold text-white disabled:opacity-70"
            >
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" strokeWidth={2.4} />}
              Install
            </button>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-2">
            <button type="button" onClick={alreadyInstalled} className="text-[12.5px] font-medium text-white/45 hover:text-white/80">
              I’ve already installed it
            </button>
            <button type="button" onClick={onClose} className="h-10 px-5 rounded-[12px] bg-white text-black text-[13.5px] font-semibold hover:bg-white/90">
              Done
            </button>
          </div>
        )
      }
    >
      <ul className="space-y-3.5">
        {BENEFITS.map(({ icon: Icon, title, body }) => (
          <li key={title} className="flex gap-3">
            <span className="w-8 h-8 rounded-[9px] bg-white/[0.06] border border-white/[0.07] flex items-center justify-center shrink-0">
              <Icon className="w-4 h-4 text-brand-soft" strokeWidth={2.2} />
            </span>
            <span className="min-w-0">
              <span className="block text-[13.5px] font-semibold text-white">{title}</span>
              <span className="block text-[12.5px] leading-snug text-white/50">{body}</span>
            </span>
          </li>
        ))}
      </ul>

      {!promptEvent && platform === 'ios' && (
        <Steps
          title="Add it in three taps"
          steps={[
            <>
              Tap <Share className="inline w-4 h-4 -mt-0.5 text-sky-400" /> <b>Share</b> in the browser toolbar
            </>,
            <>
              Choose <PlusSquare className="inline w-4 h-4 -mt-0.5" /> <b>Add to Home Screen</b>
            </>,
            <>
              Tap <b>Add</b>, then open CapFlow from your home screen
            </>,
          ]}
        />
      )}

      {!promptEvent && platform === 'mac-safari' && (
        <Steps
          title="Add it to your Dock"
          steps={[
            <>
              In the menu bar, open <b>File</b>
            </>,
            <>
              Choose <b>Add to Dock…</b> (Safari 17 or later)
            </>,
            <>
              Click <b>Add</b>, then open CapFlow from your Dock or Launchpad
            </>,
          ]}
        />
      )}
    </Modal>
  );
}

function Steps({ title, steps }) {
  return (
    <div className="mt-5 p-4 rounded-[16px] bg-white/[0.04] border border-white/[0.07]">
      <div className="mb-3 text-[11px] font-semibold uppercase tracking-wider text-white/40">{title}</div>
      <ol className="space-y-2.5">
        {steps.map((step, i) => (
          <li key={i} className="flex items-start gap-3 text-[13.5px] text-white/80">
            <span className="w-5 h-5 mt-[1px] rounded-full bg-brand-gradient text-[11px] font-bold text-white flex items-center justify-center shrink-0">{i + 1}</span>
            <span className="min-w-0">{step}</span>
          </li>
        ))}
      </ol>
      <p className="mt-3 flex items-center gap-1.5 text-[12px] text-white/40">
        <Check className="w-3.5 h-3.5" /> Done already? Tap “I’ve already installed it” to hide this button.
      </p>
    </div>
  );
}
