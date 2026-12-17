/*
 * The Windows app's menu bar (apps/desktop/src-tauri/src/menu.rs) sends its clicks here as a
 * 'framity:menu' event (features/platform/NativeBridge.jsx). Ids:
 *   cmd:<command id>   any command in shell/keymap.js (the same ones shortcuts use)
 *   file.open | file.import | file.export | file.saveFile | view.palette | help.shortcuts
 * The event is cancelled when the editor handled it, so the bridge doesn't do its own thing too.
 */
import { useEffect } from 'react';
import { COMMANDS } from './keymap';
import { importFiles } from '../actions';
import { MEDIA_ACCEPT } from '../formats';
import { pickFiles } from '../../platform';

// in a text box these act on the text, as they would from the keyboard
const TEXT_EDITS = { undo: 'undo', redo: 'redo', cut: 'cut', copy: 'copy', paste: 'paste', selectAll: 'selectAll' };
const inText = () => {
  const t = document.activeElement;
  return t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
};

export function useNativeMenu({ openModal, openProjectFile }) {
  useEffect(() => {
    const onMenu = (e) => {
      const id = e.detail;
      if (id.startsWith('cmd:')) {
        const name = id.slice(4);
        if (TEXT_EDITS[name] && inText()) {
          // paste can't be started from script: the WebView's own Ctrl+V still works
          if (name !== 'paste') document.execCommand(TEXT_EDITS[name]);
        } else COMMANDS.find((c) => c.id === name)?.run();
      } else if (id === 'file.open') openProjectFile();
      else if (id === 'file.import') pickFiles({ accept: MEDIA_ACCEPT }).then(importFiles);
      else if (id === 'file.export') openModal('export');
      else if (id === 'file.saveFile') openModal('saveFile');
      else if (id === 'help.shortcuts') openModal('shortcuts');
      else if (id === 'view.palette') openModal('palette');
      else return; // not ours: the bridge handles it
      e.preventDefault();
    };
    // a .framity file double-clicked in Explorer while the editor is open
    const onOpenFile = (e) => {
      e.preventDefault();
      openProjectFile(e.detail);
    };
    window.addEventListener('framity:menu', onMenu);
    window.addEventListener('framity:open-file', onOpenFile);
    return () => {
      window.removeEventListener('framity:menu', onMenu);
      window.removeEventListener('framity:open-file', onOpenFile);
    };
  }, [openModal, openProjectFile]);
}
