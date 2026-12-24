'use client';

/* Invite links and who has joined (the owner's side). */
import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Copy, Link2, Loader2, MessageCircle, Pencil, X } from 'lucide-react';
import { api } from '@/lib/api';
import { useStudio } from '../store';
import { hasUnsynced, syncCurrent, syncedVersion } from '../sync';
import { Modal, askConfirm } from '../components/ui';
import { portalHost } from '../components/portalHost';
import { initials, useTogether } from './store';

const S = useStudio.getState;
const LINKS = [
  ['comment', MessageCircle, 'Can comment', 'They watch the project and pin comments to moments of it.'],
  ['edit', Pencil, 'Can edit', 'They change the project with you, live. Files they add use your storage.'],
];

export function ShareDialog({ onClose }) {
  const id = useStudio((s) => s.doc?.id);
  const changed = useTogether((s) => s.sharing);
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(null);
  const [copied, setCopied] = useState(null);
  const base = `/api/studio/projects/${encodeURIComponent(id)}`;

  const load = useCallback(async () => {
    try {
      setData(await api(`${base}/sharing`));
      setError(null);
    } catch (e) {
      setError(e.status === 401 ? 'Sign in to share this project.' : e.message);
    }
  }, [base]);
  useEffect(() => {
    load();
  }, [load, changed]);

  const act = (what, fn) => async () => {
    setBusy(what);
    try {
      await fn();
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(null);
    }
  };
  const urlOf = (token) => `${window.location.origin}/studio/join/${token}`;
  const copy = async (role, token) => {
    try {
      await navigator.clipboard.writeText(urlOf(token));
      setCopied(role);
      setTimeout(() => setCopied((c) => (c === role ? null : c)), 2000);
    } catch {
      S().notify("Couldn't copy. Select the link and copy it yourself.", 'error');
    }
  };
  const make = (role) => act(role, async () => {
    // the others open the account's copy: it has to be there
    if (hasUnsynced() && !(await syncCurrent({ auto: true })) && !syncedVersion(id)) throw new Error('The project could not be synced to your account, so it cannot be shared yet.');
    const { token } = await api(`${base}/sharing/${role}`, { method: 'POST' });
    await copy(role, token);
  });
  const stop = (role) => act(role, () => api(`${base}/sharing/${role}`, { method: 'DELETE' }));

  return createPortal(
    <Modal title="Share this project" onClose={onClose} width={500}>
      <div className="tg-share">
        {error && <p className="tg-error">{error}</p>}
        {LINKS.map(([role, Icon, label, about]) => {
          const token = data?.links[role];
          return (
            <section key={role}>
              <Icon className="w-4 h-4" />
              <div>
                <b>{label}</b>
                <p>{about}</p>
                {token && <input className="st-input" readOnly value={urlOf(token)} aria-label={`Link: ${label}`} onFocus={(e) => e.target.select()} />}
              </div>
              {token ? (
                <span className="tg-acts">
                  <button type="button" className="st-btn sm" onClick={() => copy(role, token)}>{copied === role ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}{copied === role ? 'Copied' : 'Copy'}</button>
                  <button type="button" className="st-btn ghost sm" disabled={busy === role} onClick={stop(role)} title="The link stops working. People who joined stay.">Turn off</button>
                </span>
              ) : (
                <button type="button" className="st-btn primary sm" disabled={!data || !!busy} onClick={make(role)}>{busy === role ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Link2 className="w-3.5 h-3.5" />}Make a link</button>
              )}
            </section>
          );
        })}
        <p className="tg-note">Anyone with a link can join after signing in to Framity.</p>
        {data?.members.length > 0 && (
          <ul className="tg-members">
            {data.members.map((m) => (
              <li key={m.id}>
                <span className="tg-face" style={{ '--tg': 'var(--s-raised)' }}>{initials(m.name)}</span>
                <span className="tg-who">{m.name}<small>Joined {new Date(m.joinedAt).toLocaleDateString()}</small></span>
                <select className="st-select" value={m.role} disabled={!!busy} aria-label={`What ${m.name} can do`} onChange={(e) => act(m.id, () => api(`${base}/members/${encodeURIComponent(m.id)}`, { method: 'PUT', body: { role: e.target.value } }))()}>
                  <option value="comment">Can comment</option>
                  <option value="edit">Can edit</option>
                </select>
                <button type="button" className="st-btn ghost icon sm" title={`Take ${m.name} out of the project`} aria-label={`Take ${m.name} out of the project`} disabled={!!busy}
                  onClick={async () => {
                    if (await askConfirm({ title: `Take ${m.name} out?`, message: 'They can no longer open this project, unless they still have a link that works.', confirmLabel: 'Take out', danger: true })) act(m.id, () => api(`${base}/members/${encodeURIComponent(m.id)}`, { method: 'DELETE' }))();
                  }}><X className="w-3.5 h-3.5" /></button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Modal>,
    portalHost(),
  );
}
