'use client';
/*
 * Checkpoints: saved states of the project to go back to, kept in the account (not only until the
 * tab closes, like the undo steps under them). One is made by itself before an AI assistant edits.
 */
import { useCallback, useEffect, useState } from 'react';
import { Bookmark, Bot, Loader2, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { api } from '@/lib/api';
import { backTo } from '@framity/shared/studio/checkpoint';
import { useStudio } from '../store';
import { useAgent } from '../agent/agentStore';
import { finishMedia } from '../actions';
import { fetchMissing, isSignedOut, lastSyncedAt, syncCurrent } from '../sync';
import { askConfirm, askText } from './ui';

const S = useStudio.getState;
const when = (at) => new Date(at).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export function Checkpoints() {
  const id = useStudio((s) => s.doc?.id);
  const edits = useAgent((s) => s.edits);
  const log = useAgent((s) => s.log[0]?.id);
  const [list, setList] = useState([]);
  const [busy, setBusy] = useState(null); // 'save' or the id of the one being restored
  const url = `/api/studio/projects/${encodeURIComponent(id)}/checkpoints`;

  const load = useCallback(async () => {
    if (!id || !lastSyncedAt(id)) return;
    try {
      const d = await api(`/api/studio/projects/${encodeURIComponent(id)}/checkpoints`);
      if (S().doc?.id === id) setList(d.checkpoints);
    } catch {} // signed out, offline or never synced: the list stays as it is
  }, [id]);
  // again after every edit of an assistant: it may have made one
  useEffect(() => { load(); }, [load, edits, log]);

  const tell = (e) => S().notify(isSignedOut(e) ? 'Sign in to use checkpoints: they are kept in your account.' : e.message || 'That did not work. Try again.', 'error');

  const save = async () => {
    const name = await askText({ title: 'Save a checkpoint', label: 'Name', placeholder: 'Version A', confirmLabel: 'Save', message: 'You can come back to the project as it is now, on any device.' });
    if (!name) return;
    setBusy('save');
    try {
      S().flushEdits();
      await syncCurrent({ auto: true }); // the server saves its copy: it has to be this one
      await api(url, { method: 'POST', body: { name } });
      await load();
    } catch (e) {
      tell(e);
    } finally {
      setBusy(null);
    }
  };

  const restore = async (c) => {
    const ok = await askConfirm({ title: `Go back to "${c.name}"?`, message: 'The project becomes as it was then. Ctrl+Z takes you back to how it is now.', confirmLabel: 'Go back' });
    if (!ok) return;
    setBusy(c.id);
    try {
      const { doc: then, media } = await api(`${url}/${c.id}`);
      const missing = await fetchMissing(then, media);
      if (S().doc?.id !== id) return;
      S().flushEdits();
      S().restore(backTo(S().doc, then));
      finishMedia();
      S().notify(missing.length ? `Back at "${c.name}", but these files are gone: ${missing.slice(0, 3).join(', ')}` : `Back at "${c.name}"`, missing.length ? 'error' : undefined);
    } catch (e) {
      tell(e);
    } finally {
      setBusy(null);
    }
  };

  const remove = async (c) => {
    if (!(await askConfirm({ title: `Delete the checkpoint "${c.name}"?`, message: 'The project itself stays as it is.', confirmLabel: 'Delete', danger: true }))) return;
    setList((l) => l.filter((x) => x.id !== c.id));
    await api(`${url}/${c.id}`, { method: 'DELETE' }).catch((e) => {
      tell(e);
      load();
    });
  };

  return (
    <section className="st-cp" aria-label="Checkpoints">
      <div className="st-cp-head">
        <b>Checkpoints</b>
        <button type="button" onClick={save} disabled={!!busy} title="Save the project as it is now, to come back to later">
          {busy === 'save' ? <Loader2 className="w-3 h-3 animate-spin" /> : <Plus className="w-3 h-3" />}Save
        </button>
      </div>
      {!list.length && <p className="st-cp-none">Save a version to come back to it later.</p>}
      <ul>
        {list.map((c) => (
          <li key={c.id} className="st-cp-row" data-checkpoint={c.id}>
            {c.by === 'user' ? <Bookmark className="w-3 h-3" /> : <Bot className="w-3 h-3" />}
            <span className="st-cp-name" title={`${c.name}\n${c.clips} clip${c.clips === 1 ? '' : 's'}`}>{c.name}<time>{when(c.created_at)}</time></span>
            <button type="button" onClick={() => restore(c)} disabled={!!busy} title="Go back to this" aria-label={`Go back to ${c.name}`}>
              {busy === c.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RotateCcw className="w-3.5 h-3.5" />}
            </button>
            <button type="button" onClick={() => remove(c)} disabled={!!busy} title="Delete" aria-label={`Delete ${c.name}`}><Trash2 className="w-3.5 h-3.5" /></button>
          </li>
        ))}
      </ul>
    </section>
  );
}
