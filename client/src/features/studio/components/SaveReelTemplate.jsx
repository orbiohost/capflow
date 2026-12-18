'use client';

import { useMemo, useRef, useState } from 'react';
import { Camera, ImageUp, Loader2 } from 'lucide-react';
import { adminApi } from '@/features/admin/api';
import { useStudio } from '../store';
import { pushProject } from '../sync';
import { usedMediaIds } from '../advanced/reduce';
import { SWAPPABLE, captureCover, coverFromFile, defaultChoice, templateDoc } from '../reelTemplateSave';
import { Btn, Modal } from './ui';

const S = () => useStudio.getState();
const KIND = { video: 'Video', image: 'Photo', gif: 'GIF', audio: 'Sound' };

/**
 * Admin only: save the open project as a reel template (a draft in Admin → Reel templates, which
 * users see once it is published there). A project opened from a template updates that template.
 */
export function SaveReelTemplateDialog({ onClose }) {
  const doc = useStudio((s) => s.doc);
  const existing = doc.templateSource?.id || null;
  const [name, setName] = useState(doc.templateSource?.name || doc.name);
  const [description, setDescription] = useState(doc.templateSource?.description || '');
  const [tag, setTag] = useState(doc.templateSource?.tag || '');
  const [cover, setCover] = useState(() => captureCover() || doc.thumb || null);
  const [asNew, setAsNew] = useState(!existing);
  const swappable = useMemo(() => doc.media.filter((m) => SWAPPABLE.includes(m.type)), [doc.media]);
  const [choice, setChoice] = useState(() => Object.fromEntries(doc.media.map((m) => [m.id, defaultChoice(m)])));
  const [busy, setBusy] = useState(null); // progress label
  const [error, setError] = useState(null);
  const fileRef = useRef(null);

  const usedIds = useMemo(() => usedMediaIds(doc), [doc]);
  const used = (id) => usedIds.has(id);

  const save = async () => {
    setError(null);
    try {
      setBusy('Saving project');
      if (S().dirty) await S().save();
      // bundled files have to be in the account before the server can copy them into the template
      const updating = existing && !asNew;
      const src = doc.templateSource || {};
      // files the template already holds (under this id, or the id it had before the draft was opened)
      const bundled = new Set(updating ? [...(src.files || []), ...Object.keys(src.aliases || {})] : []);
      const keepIds = [...doc.media.filter((m) => choice[m.id] === 'keep').map((m) => m.id), ...(doc.fonts || []).map((f) => f.mediaId).filter(Boolean)];
      if (keepIds.some((id) => !bundled.has(id))) {
        await pushProject(doc.id, { force: true, onProgress: (label) => setBusy(label) });
      }
      setBusy('Saving template');
      const userIds = doc.media.filter((m) => choice[m.id] === 'user').map((m) => m.id);
      const body = { name, description, tag, cover, doc: templateDoc(S().doc, userIds), sourceProjectId: doc.id, aliases: updating ? src.aliases || {} : {} };
      const tpl = updating ? await adminApi.replaceReelTemplate(existing, body) : await adminApi.createReelTemplate(body);
      // remember the link, so the next save from this project updates the same template (and
      // knows which files it already holds)
      S().commit((d) => {
        d.templateSource = { id: tpl.id, name: tpl.name, description: tpl.description, tag: tpl.tag, files: keepIds, aliases: {} };
      });
      S().notify(
        tpl.status === 'published'
          ? 'Template saved as a draft change. Publish it in Admin → Reel templates to update what users see.'
          : 'Template saved as a draft. Publish it in Admin → Reel templates when it is ready.',
      );
      onClose();
    } catch (e) {
      setError(e.message || 'Could not save the template');
      setBusy(null);
    }
  };

  return (
    <Modal
      title={existing && !asNew ? 'Update reel template' : 'Save as reel template'}
      onClose={busy ? undefined : onClose}
      width={620}
      footer={
        <>
          {error && <span className="st-label flex-1" style={{ color: '#ff6b6b' }}>{error}</span>}
          {busy && !error && <span className="st-label flex-1">{busy}…</span>}
          <Btn onClick={onClose} disabled={!!busy}>Cancel</Btn>
          <Btn variant="primary" onClick={save} disabled={!!busy || !name.trim()}>
            {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            {existing && !asNew ? 'Update template' : 'Save template'}
          </Btn>
        </>
      }
    >
      <div className="flex gap-4">
        <div className="w-[132px] shrink-0 flex flex-col gap-2">
          <div className="aspect-[9/16] rounded-lg overflow-hidden bg-black/40 border border-white/10 flex items-center justify-center">
            {cover ? <img src={cover} alt="" className="w-full h-full object-cover" /> : <span className="st-label text-center px-2">No cover</span>}
          </div>
          <Btn size="sm" onClick={() => setCover(captureCover() || cover)} title="Use the frame in the viewer">
            <Camera className="w-3.5 h-3.5" />
            Current frame
          </Btn>
          <Btn size="sm" onClick={() => fileRef.current?.click()}>
            <ImageUp className="w-3.5 h-3.5" />
            Upload cover
          </Btn>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) setCover(await coverFromFile(f).catch(() => cover));
            }}
          />
        </div>

        <div className="flex-1 min-w-0 flex flex-col gap-2.5">
          {existing && (
            <div className="flex gap-1.5">
              <Btn size="sm" pressed={!asNew} onClick={() => setAsNew(false)}>Update “{doc.templateSource?.name || 'template'}”</Btn>
              <Btn size="sm" pressed={asNew} onClick={() => setAsNew(true)}>Save as a new one</Btn>
            </div>
          )}
          <label className="flex flex-col gap-1">
            <span className="st-label">Name</span>
            <input className="st-input" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="2026 recap: a random day in…" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="st-label">Description</span>
            <textarea className="st-input !h-auto py-1.5" rows={2} maxLength={300} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="What it is, and what clips the user needs" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="st-label">Hashtag</span>
            <input className="st-input" value={tag} maxLength={40} onChange={(e) => setTag(e.target.value)} placeholder="#2026recap" />
          </label>

          <div className="mt-1">
            <div className="st-label mb-1">Media in this project</div>
            {swappable.length === 0 && <p className="st-label">No videos, photos or sounds. Users get the template exactly as it is.</p>}
            <div className="flex flex-col gap-1 max-h-[220px] overflow-auto pr-1">
              {swappable.map((m) => (
                <div key={m.id} className="st-row !gap-2">
                  <span className="st-badge shrink-0">{KIND[m.type] || m.type}</span>
                  <span className="flex-1 truncate" title={m.name}>
                    {m.name}
                    {!used(m.id) && <span className="st-label"> · not on the timeline</span>}
                  </span>
                  <div className="flex gap-1 shrink-0">
                    <Btn size="sm" pressed={choice[m.id] === 'user'} onClick={() => setChoice((c) => ({ ...c, [m.id]: 'user' }))} title="It becomes a placeholder the user fills with their own clip">
                      {m.type === 'audio' ? "User's sound" : "User's clip"}
                    </Btn>
                    <Btn size="sm" pressed={choice[m.id] === 'keep'} onClick={() => setChoice((c) => ({ ...c, [m.id]: 'keep' }))} title="The file ships with the template; every user gets it">
                      Keep in template
                    </Btn>
                  </div>
                </div>
              ))}
            </div>
            <p className="st-label mt-1.5">Text, effects, transitions, keyframes, Advanced layers, colour and the caption style are saved as they are. Fonts and animations always ship with the template.</p>
          </div>
        </div>
      </div>
    </Modal>
  );
}
