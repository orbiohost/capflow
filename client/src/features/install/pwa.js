'use client';

import { create } from 'zustand';

/*
 * Installing CapFlow as an app (a PWA: see app/manifest.js and public/sw.js).
 *
 * How "is it installed?" is worked out, per browser:
 *  - running inside the installed app (display-mode standalone / iOS navigator.standalone) -> yes
 *  - Chrome / Edge / Samsung Internet / Opera: they fire `beforeinstallprompt` only while the app
 *    is NOT installed, and `navigator.getInstalledRelatedApps()` lists it once it is
 *  - `appinstalled` fires right after an install from any surface; we remember that per device,
 *    and forget it again if the browser later offers to install (= the user uninstalled it)
 *  - iOS / macOS Safari give no signal at all, so there we show the steps and let the user say
 *    "already installed"
 */

const INSTALLED_KEY = 'capflow:app-installed';

const readFlag = () => {
  try {
    return localStorage.getItem(INSTALLED_KEY) === '1';
  } catch {
    return false;
  }
};
const writeFlag = (on) => {
  try {
    if (on) localStorage.setItem(INSTALLED_KEY, '1');
    else localStorage.removeItem(INSTALLED_KEY);
  } catch {
    /* private mode */
  }
};

export function isStandalone() {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.matchMedia('(display-mode: window-controls-overlay)').matches ||
    window.matchMedia('(display-mode: minimal-ui)').matches ||
    window.matchMedia('(display-mode: fullscreen)').matches ||
    window.navigator.standalone === true
  );
}

/** ios | android | mac-safari | desktop | other — decides which install path we offer. */
export function detectPlatform() {
  if (typeof navigator === 'undefined') return 'other';
  const ua = navigator.userAgent || '';
  // iPadOS reports itself as a Mac; touch points give it away
  const iOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (iOS) return 'ios';
  if (/Android/i.test(ua)) return 'android';
  const safari = /^((?!chrome|chromium|crios|fxios|edg|opr|android).)*safari/i.test(ua);
  if (/Macintosh/.test(ua) && safari) return 'mac-safari';
  if (/Windows|Macintosh|Linux|CrOS/.test(ua)) return 'desktop';
  return 'other';
}

export const usePwa = create((set, get) => ({
  ready: false, // false until the browser has been checked (avoids a flash of the button)
  platform: 'other',
  standalone: false,
  installed: false,
  promptEvent: null, // the deferred `beforeinstallprompt`, when the browser allows a one-click install

  /** Opens the browser's own install dialog. Resolves 'accepted' | 'dismissed' | 'unavailable'. */
  async promptInstall() {
    const evt = get().promptEvent;
    if (!evt) return 'unavailable';
    set({ promptEvent: null }); // each event can be used once
    try {
      await evt.prompt();
      const { outcome } = await evt.userChoice;
      if (outcome === 'accepted') markInstalled();
      return outcome;
    } catch {
      return 'unavailable';
    }
  },

  /** For browsers that can't tell us (Safari): the user says it's already on their device. */
  markInstalledManually() {
    markInstalled();
  },
}));

function markInstalled() {
  writeFlag(true);
  usePwa.setState({ installed: true, promptEvent: null });
}

let started = false;

/** Called once on startup (PwaRuntime): listens for install events and registers the service worker. */
export function startPwa() {
  if (started || typeof window === 'undefined') return;
  started = true;

  const standalone = isStandalone();
  usePwa.setState({ platform: detectPlatform(), standalone, installed: standalone || readFlag() });
  if (standalone) {
    writeFlag(true);
    document.documentElement.classList.add('app-standalone');
  }

  const onPrompt = (e) => {
    // keep the browser's mini-infobar away; we show our own button on the dashboard
    e.preventDefault?.();
    // the browser only offers this while the app is not installed, so any old flag is stale
    writeFlag(false);
    usePwa.setState({ promptEvent: e, installed: false, ready: true });
  };
  // the inline script in app/layout.jsx may have caught it before React started
  if (window.__capflowInstallPrompt) onPrompt(window.__capflowInstallPrompt);
  window.__capflowInstallPrompt = null;
  window.addEventListener('beforeinstallprompt', onPrompt);

  window.addEventListener('appinstalled', () => markInstalled());

  // the installed window can switch display mode (e.g. "open in browser")
  window.matchMedia('(display-mode: standalone)').addEventListener?.('change', (e) => {
    usePwa.setState({ standalone: e.matches });
    document.documentElement.classList.toggle('app-standalone', e.matches);
  });

  const checks = [];
  if (!standalone && 'getInstalledRelatedApps' in navigator) {
    checks.push(
      navigator
        .getInstalledRelatedApps()
        .then((apps) => {
          if (apps?.length) markInstalled();
        })
        .catch(() => {}),
    );
  }
  // beforeinstallprompt usually arrives within a moment of load; give it a short head start
  checks.push(new Promise((r) => setTimeout(r, 1200)));
  Promise.all(checks).then(() => usePwa.setState({ ready: true }));

  registerServiceWorker(standalone);
}

function registerServiceWorker(standalone) {
  if (!('serviceWorker' in navigator) || !window.isSecureContext) return;
  // a caching worker makes `next dev` confusing (stale chunks); opt in with NEXT_PUBLIC_PWA_DEV=1
  if (process.env.NODE_ENV !== 'production' && process.env.NEXT_PUBLIC_PWA_DEV !== '1') {
    navigator.serviceWorker.getRegistrations().then((regs) => regs.forEach((r) => r.unregister())).catch(() => {});
    return;
  }

  const register = async () => {
    try {
      const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' });
      if (standalone) warmUp(reg);
    } catch {
      /* the site works the same without it, just without the offline cache */
    }
  };
  // don't compete with the first page load for bandwidth
  if (document.readyState === 'complete') register();
  else window.addEventListener('load', register, { once: true });
}

// The installed app: ask for storage that the browser won't silently clear (the Studio keeps
// projects and cached videos locally) and pre-fetch the main screens' code while idle.
async function warmUp(reg) {
  try {
    if (navigator.storage?.persist && !(await navigator.storage.persisted())) await navigator.storage.persist();
  } catch {
    /* not granted: the browser decides */
  }

  const conn = navigator.connection;
  const metered = conn?.saveData || /(^|-)2g$/.test(conn?.effectiveType || '');
  if (metered) return;

  const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 4000));
  idle(async () => {
    const worker = (await navigator.serviceWorker.ready).active || reg.active;
    worker?.postMessage({
      type: 'WARM',
      pages: ['/dashboard', '/projects', '/studio'],
      // the Studio's on-device AI runtime (background removal, face tracking)
      assets: ['/mediapipe/vision_wasm_internal.js', '/mediapipe/vision_wasm_internal.wasm'],
    });
  });
}

/** Signing out: drop the offline copies of signed-in pages. */
export function clearOfflinePages() {
  if (typeof navigator === 'undefined' || !navigator.serviceWorker?.controller) return;
  navigator.serviceWorker.controller.postMessage({ type: 'CLEAR_PAGES' });
}
