'use client';

/*
 * Choose one of the project's media (or import a new file) for something that asks: "Replace" on
 * a clip (phones, the clip menu) and the Replace buttons of a pre-comp's media hooks.
 *
 *   const media = await pickMedia({ title, accept: (m) => m.type === 'video' });
 *
 * Resolves the media entry, or null when dismissed. Only media `accept` lets through are listed.
 */
import { useMemo, useState } from 'react';
import { create } from 'zustand';
import { Film, Image as ImageIcon, Music, Search, Upload } from 'lucide-react';
import { useStudio } from '../store';
import { formatTime } from '../model';
import { MEDIA_ACCEPT_3D } from '../formats';
import { Btn, Modal, pickFiles } from './ui';

const usePicker = create((set) => ({
  req: null,
  open: (req) => new Promise((resolve) => set({ req: { ...req, resolve } })),
  close: () => set({ req: null }),
}));

export function pickMedia({ title = 'Choose media', accept = () => true, confirmLabel = 'Replace', subtitle } = {}) {
  return usePicker.getState().open({ title, accept, confirmLabel, subtitle });
}

const ICONS = { video: Film, image: ImageIcon, gif: ImageIcon, audio: Music };

export function MediaPickerHost() {
  const req = usePicker((s) => s.req);
  return req ? <Picker key={req.title} req={req} /> : null;
}

function Picker({ req }) {
  const media = useStudio((s) => s.doc?.media || []);
  const fps = useStudio((s) => s.doc?.settings.fps || 30);
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState(null);
  const [busy, setBusy] = useState(false);
  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return media.filter((m) => req.accept(m) && (!needle || (m.name || '').toLowerCase().includes(needle)));
  }, [media, q, req]);
  const done = (m) => {
    usePicker.getState().close();
    req.resolve(m || null);
  };
  const importNew = async () => {
    const files = await pickFiles({ accept: MEDIA_ACCEPT_3D });
    if (!files?.length) return;
    setBusy(true);
    try {
      // imported here so this dialog doesn't pull the import pipeline into every page that has it
      const { importFiles } = await import('../actions');
      const added = (await importFiles([files[0]])) || [];
      const m = added.find((x) => req.accept(x));
      if (m) done(m);
      else if (added.length) useStudio.getState().notify(`“${added[0].name}” can’t go here`, 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      title={req.title}
      onClose={() => done(null)}
      width={560}
      footer={
        <>
          <Btn variant="ghost" onClick={importNew} disabled={busy}><Upload className="w-4 h-4" />{busy ? 'Importing…' : 'Import a file…'}</Btn>
          <span className="flex-1" />
          <Btn variant="ghost" onClick={() => done(null)}>Cancel</Btn>
          <Btn variant="primary" disabled={!picked} onClick={() => done(picked)}>{req.confirmLabel}</Btn>
        </>
      }
    >
      {req.subtitle && <p className="text-[12px] mb-2" style={{ color: 'var(--s-dim)' }}>{req.subtitle}</p>}
      <label className="flex items-center gap-2 rounded-lg px-2.5 h-8 mb-2.5" style={{ background: 'var(--s-bg)', boxShadow: 'inset 0 0 0 1px var(--s-line)' }}>
        <Search className="w-3.5 h-3.5 opacity-60" />
        <input className="flex-1 bg-transparent outline-none text-[12px]" placeholder="Search media" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search media" autoFocus />
      </label>
      {list.length === 0 ? (
        <div className="text-[12px] py-8 text-center" style={{ color: 'var(--s-faint)' }}>
          {q ? 'Nothing matches.' : 'No media in this project can go here yet. Import a file.'}
        </div>
      ) : (
        <div className="mp-grid" role="listbox" aria-label="Media">
          {list.map((m) => {
            const Icon = ICONS[m.type] || Film;
            const on = picked?.id === m.id;
            return (
              <button
                key={m.id}
                type="button"
                role="option"
                aria-selected={on}
                className="mp-item"
                data-on={on || undefined}
                title={m.name}
                onClick={() => setPicked(m)}
                onDoubleClick={() => done(m)}
              >
                <span className="mp-thumb">
                  {m.thumb ? <img src={m.thumb} alt="" draggable={false} /> : <Icon className="w-6 h-6 opacity-50" />}
                  {m.type === 'video' && m.duration > 0 && <span className="mp-dur">{formatTime(m.duration, fps, false)}</span>}
                </span>
                <span className="mp-name">{m.name}</span>
              </button>
            );
          })}
        </div>
      )}
    </Modal>
  );
}
