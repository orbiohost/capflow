'use client';
/*
 * Native app glue, mounted once in the root layout; renders nothing in the browser.
 *   Android  the back button closes sheets, then panels (studio/mobile/back.js), then goes back
 *            a page, then leaves the app; a dark status bar
 *   Windows  menu bar clicks (handled by the editor when it's open, see studio/shell/nativeMenu.js,
 *            else here) and .framity files double-clicked in Explorer
 */
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { android, desktop, platformKind } from '.';
import { handleBack } from '../studio/mobile/back';

export function NativeBridge() {
  const router = useRouter();

  useEffect(() => {
    const kind = platformKind();
    if (kind === 'web') return;
    document.documentElement.dataset.app = kind; // styles can tell (html[data-app="tauri"])

    const A = android();
    if (A) {
      A.setStatusBar({ dark: true, color: '#0b0908' });
      return A.onBackButton(() => {
        // anything open in the page (a dialog, a sheet, a panel) gets Escape first
        if (handleBack()) return true;
        const dialog = document.querySelector('[role="dialog"]');
        if (dialog) {
          document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
          return true;
        }
        return false;
      });
    }

    const D = desktop();
    if (D) {
      // a project file: the editor opens it when it's showing, else we do
      const openFile = async (path) => {
        try {
          const file = await D.readPath(path);
          const ev = new CustomEvent('framity:open-file', { detail: file, cancelable: true });
          if (!window.dispatchEvent(ev)) return;
          const { importProjectFile } = await import('../studio/projectFile');
          const { id } = await importProjectFile(file);
          router.push(`/studio/${id}`);
        } catch (e) {
          console.error(e);
          window.alert(`Could not open ${path}\n${e.message || e}`);
        }
      };
      const openAll = (paths) => (paths || []).forEach(openFile);
      D.takeOpenedFiles().then(openAll);
      const offOpen = D.listen('open-files', openAll);

      const offMenu = D.listen('menu', (id) => {
        const ev = new CustomEvent('framity:menu', { detail: id, cancelable: true });
        if (!window.dispatchEvent(ev)) return; // the editor took it
        if (id === 'go.home' || id === 'file.open' || id === 'file.import') router.push('/studio');
        else if (id === 'go.settings') router.push('/account');
        else if (id === 'help.guides') router.push('/guides');
        else if (id === 'help.device') router.push('/lab/device');
        else if (id === 'view.reload') window.location.reload();
      });
      return () => {
        offOpen();
        offMenu();
      };
    }
  }, [router]);

  return null;
}
