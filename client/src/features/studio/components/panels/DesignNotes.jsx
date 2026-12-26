'use client';
/*
 * What the AI reads first about this project: decisions, style and parts. The server makes the text from
 * the project itself (server/api/src/lib/designNotes.js); your own lines are kept as you wrote them.
 */
import { useEffect, useState } from 'react';
import { Download, Loader2, X } from 'lucide-react';
import { api } from '@/lib/api';
import { downloadBlob } from '../../engine/export';
import { useT } from '../../i18n';
import { useStudio } from '../../store';
import { syncCurrent } from '../../sync';
import { Btn, Modal } from '../ui';

export function DesignNotes({ id, onClose }) {
  const t = useT();
  const [notes, setNotes] = useState(null), [own, setOwn] = useState(''), [busy, setBusy] = useState(false), [problem, setProblem] = useState('');
  const take = (n) => { setNotes(n); setOwn(n.own); };
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        useStudio.getState().flushEdits();
        await syncCurrent({ auto: true }); // they are made from the server's copy
        const n = await api(`/api/ai/notes?project=${encodeURIComponent(id)}`);
        if (live) take(n);
      } catch (e) { if (live) setProblem(e.message); }
    })();
    return () => { live = false; };
  }, [id]);
  const put = async (body, close) => {
    setBusy(true);
    try {
      const n = await api('/api/ai/notes', { method: 'PUT', body: { projectId: id, ...body } });
      if (close) onClose(); else { setNotes(n); }
    } catch (e) { setProblem(e.message); } finally { setBusy(false); }
  };
  const name = useStudio((s) => s.doc?.name) || 'project';
  return (
    <Modal title={t('Design notes')} width={600} onClose={onClose} footer={notes && (
      <>
        <Btn variant="ghost" className="mr-auto" onClick={() => downloadBlob(new Blob([notes.text], { type: 'text/markdown' }), `${name.replace(/[^\p{L}\p{N}_-]+/gu, '-').slice(0, 60) || 'project'}-design.md`)}><Download className="w-3.5 h-3.5" />{t('Download .md')}</Btn>
        <Btn onClick={onClose}>{t('Close')}</Btn>
        <Btn variant="primary" disabled={busy || own.trim() === notes.own.trim()} onClick={() => put({ own }, true)}>{busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}{t('Save')}</Btn>
      </>
    )}>
      <div className="st-notes">
        <p>{t('The Assistant and connected apps read this before they edit, so they know the video without looking at all of it again.')}</p>
        {problem && <p className="bad" role="alert">{problem}</p>}
        {!notes && !problem && <p className="wait"><Loader2 className="w-4 h-4 animate-spin" />{t('Reading the project')}…</p>}
        {notes && (
          <>
            <label htmlFor="st-notes-own">{t('Your own rules')}</label>
            <textarea id="st-notes-own" className="st-input" rows={3} maxLength={1500} value={own} placeholder={t('Titles are always yellow. Calm music only. No emoji.')} onChange={(e) => setOwn(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />
            {notes.made.length > 0 && (
              <>
                <b>{t('Remembered from your requests')}</b>
                <ul>{notes.made.map((d) => <li key={d.id}><span>{d.text}</span><button type="button" disabled={busy} aria-label={`${t('Forget')}: ${d.text}`} title={t('Forget')} onClick={() => put({ remove: d.id })}><X className="w-3.5 h-3.5" /></button></li>)}</ul>
              </>
            )}
            <b>{t('What the AI knows')}</b>
            <pre>{notes.text}</pre>
          </>
        )}
      </div>
    </Modal>
  );
}
