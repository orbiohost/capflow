'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowLeft, ArrowRight, Clapperboard, Eye, EyeOff, ImageUp, Loader2, Pencil, Plus, SquarePen, Trash2, Upload } from 'lucide-react';
import { Badge, Button, Popup, Empty, ErrorNote, Field, Input, PageHeader, Spinner, Textarea } from '@/features/admin/components/ui';
import { adminApi } from '@/features/admin/api';
import { confirmDialog, toast } from '@/components/ui/dialogs';
import { projectFromTemplate } from '@/features/reelTemplates/api';
import { db } from '@/features/studio/db';
import { newProject } from '@/features/studio/model';
import { REEL_TEMPLATES } from '@/features/studio/reelTemplates';
import { coverFromFile } from '@/features/studio/reelTemplateSave';

function StatusBadges({ t }) {
  return (
    <div className="flex flex-wrap gap-1">
      {t.status === 'published' ? <Badge tone="emerald">Published</Badge> : <Badge tone="slate">Draft</Badge>}
      {t.hasUnpublishedChanges && <Badge tone="amber">Unpublished changes</Badge>}
    </div>
  );
}

/** Name, description, hashtag and cover. */
function DetailsPopup({ template, onClose, onSaved }) {
  const [form, setForm] = useState({ name: template.name, description: template.description, tag: template.tag, cover: template.cover });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const fileRef = useRef(null);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      onSaved(await adminApi.updateReelTemplate(template.id, form));
      onClose();
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  };

  return (
    <Popup
      title="Template details"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="brand" onClick={save} disabled={busy || !form.name.trim()}>
            {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}Save details
          </Button>
        </>
      }
    >
      <ErrorNote>{error}</ErrorNote>
      <div className="flex gap-4">
        <div className="w-[120px] shrink-0 aspect-[9/16] rounded-xl overflow-hidden bg-white/[0.04] border border-white/[0.08] flex items-center justify-center">
          {form.cover ? <img src={form.cover} alt="" className="w-full h-full object-cover" /> : <Clapperboard className="w-6 h-6 text-white/25" />}
        </div>
        <div className="flex flex-col gap-2 justify-end">
          <Button size="sm" onClick={() => fileRef.current?.click()}>
            <ImageUp className="w-3.5 h-3.5" />
            Upload cover
          </Button>
          {form.cover && (
            <Button size="sm" variant="ghost" onClick={() => setForm((f) => ({ ...f, cover: null }))}>
              Remove cover
            </Button>
          )}
          <p className="text-[12px] text-white/40 max-w-[220px]">Tall images look best (9:16). Or set it from the editor with “Current frame”.</p>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (!f) return;
              try {
                const cover = await coverFromFile(f);
                setForm((x) => ({ ...x, cover }));
              } catch (err) {
                setError(err.message);
              }
            }}
          />
        </div>
      </div>
      <Field label="Name">
        <Input value={form.name} maxLength={80} onChange={set('name')} />
      </Field>
      <Field label="Description" hint="What it is, and what clips the user needs.">
        <Textarea value={form.description} maxLength={300} onChange={set('description')} />
      </Field>
      <Field label="Hashtag">
        <Input value={form.tag} maxLength={40} onChange={set('tag')} placeholder="#2026recap" />
      </Field>
    </Popup>
  );
}

export default function ReelTemplatesAdminPage() {
  const router = useRouter();
  const [list, setList] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(null); // `${id}:${action}`
  const [editing, setEditing] = useState(null);

  const load = () =>
    adminApi
      .reelTemplates()
      .then(setList)
      .catch((e) => setError(e.message));
  useEffect(() => {
    load();
  }, []);

  const replace = (t) => setList((l) => l.map((x) => (x.id === t.id ? t : x)));
  const run = async (key, fn) => {
    if (busy) return;
    setBusy(key);
    try {
      await fn();
    } catch (e) {
      toast.error(e.message || 'Something went wrong');
    } finally {
      setBusy(null);
    }
  };

  const togglePublish = (t) =>
    run(`${t.id}:publish`, async () => {
      const next = t.status === 'published' && !t.hasUnpublishedChanges ? await adminApi.unpublishReelTemplate(t.id) : await adminApi.publishReelTemplate(t.id);
      replace(next);
      toast.success(next.status === 'published' ? `“${t.name}” is live for users` : `“${t.name}” is hidden from users`);
    });

  const openInEditor = (t) =>
    run(`${t.id}:open`, async () => {
      // linked: saving from this project updates this template instead of making a new one
      const doc = await projectFromTemplate(t.id, { draft: true, link: true, name: t.name });
      router.push(`/studio/${doc.id}`);
    });

  const remove = async (t) => {
    const ok = await confirmDialog(`Delete “${t.name}”? Users won't see it any more. Projects they already made from it are not affected.`, {
      title: 'Delete template',
      confirmLabel: 'Delete',
      danger: true,
    });
    if (!ok) return;
    run(`${t.id}:delete`, async () => {
      await adminApi.deleteReelTemplate(t.id);
      setList((l) => l.filter((x) => x.id !== t.id));
      toast.success('Template deleted');
    });
  };

  const move = (i, d) =>
    run(`order`, async () => {
      const next = [...list];
      [next[i], next[i + d]] = [next[i + d], next[i]];
      setList(next);
      await adminApi.orderReelTemplates(next.map((t) => t.id));
    });

  const newTemplate = () =>
    run('new', async () => {
      const doc = newProject({ name: 'New reel template', aspect: '9:16', resolution: '1080p', fps: 30 });
      await db.saveProject(doc);
      router.push(`/studio/${doc.id}`);
    });

  // the five starter templates, as drafts to restyle, publish or delete
  const importStarters = () =>
    run('import', async () => {
      const have = new Set(list.map((t) => t.name));
      let added = 0;
      for (const s of REEL_TEMPLATES) {
        if (have.has(s.name)) continue;
        const t = await adminApi.createReelTemplate({ name: s.name, description: s.description, tag: s.tag, doc: s.build() });
        setList((l) => [...l, t]);
        added++;
      }
      toast.success(added ? `Added ${added} starter template${added === 1 ? '' : 's'} as drafts` : 'The starter templates are already here');
    });

  const startersMissing = list && REEL_TEMPLATES.some((s) => !list.some((t) => t.name === s.name));

  return (
    <>
      <PageHeader
        title="Reel templates"
        subtitle="Templates users start from on Home and in Library → Reel templates. Build one in the Studio editor and use “Save as reel template” in the project menu; it lands here as a draft. Users only see published templates, in this order."
        actions={
          <>
            {startersMissing && (
              <Button onClick={importStarters} disabled={!!busy}>
                {busy === 'import' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                Import starter templates
              </Button>
            )}
            <Button variant="brand" onClick={newTemplate} disabled={!!busy}>
              {busy === 'new' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
              New template
            </Button>
          </>
        }
      />
      <ErrorNote>{error}</ErrorNote>
      {!list && !error && <Spinner />}
      {list?.length === 0 && (
        <Empty>
          No reel templates yet. Click <b className="text-white/70">New template</b> to build one in the editor, or import the starter templates.
        </Empty>
      )}

      {list?.length > 0 && (
        <div className="grid gap-4 grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {list.map((t, i) => {
            const live = t.status === 'published' && !t.hasUnpublishedChanges;
            const is = (a) => busy === `${t.id}:${a}`;
            return (
              <article key={t.id} className="flex flex-col rounded-[18px] p-2 bg-white/[0.03] border border-white/[0.07]">
                <div className="relative aspect-[9/16] rounded-xl overflow-hidden bg-white/[0.04] border border-white/[0.06]">
                  {t.cover ? <img src={t.cover} alt="" className="absolute inset-0 w-full h-full object-cover" /> : <Clapperboard className="absolute inset-0 m-auto w-7 h-7 text-white/20" />}
                  <div className="absolute left-2 top-2 right-2">
                    <StatusBadges t={t} />
                  </div>
                  <div className="absolute right-2 bottom-2 flex gap-1">
                    <button type="button" aria-label="Move earlier" disabled={i === 0 || !!busy} onClick={() => move(i, -1)} className="w-7 h-7 max-lg:w-9 max-lg:h-9 rounded-lg bg-black/55 backdrop-blur text-white/80 hover:text-white disabled:opacity-30 flex items-center justify-center">
                      <ArrowLeft className="w-3.5 h-3.5" />
                    </button>
                    <button type="button" aria-label="Move later" disabled={i === list.length - 1 || !!busy} onClick={() => move(i, 1)} className="w-7 h-7 max-lg:w-9 max-lg:h-9 rounded-lg bg-black/55 backdrop-blur text-white/80 hover:text-white disabled:opacity-30 flex items-center justify-center">
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                <div className="px-1 pt-2.5 flex-1 flex flex-col">
                  <h3 className="text-[13px] font-semibold text-white leading-snug line-clamp-2">{t.name}</h3>
                  <p className="mt-0.5 text-[11.5px] text-white/45 truncate">
                    {t.slots} clip{t.slots === 1 ? '' : 's'} · {t.seconds}s{t.tag ? ` · ${t.tag}` : ''}
                  </p>
                  <div className="mt-auto pt-2.5 grid grid-cols-2 gap-1.5">
                    <Button size="sm" className="max-sm:col-span-2" variant={live ? 'secondary' : 'brand'} onClick={() => togglePublish(t)} disabled={!!busy}>
                      {is('publish') ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : live ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      {live ? 'Unpublish' : t.status === 'published' ? 'Publish changes' : 'Publish'}
                    </Button>
                    <Button size="sm" className="max-sm:col-span-2" onClick={() => openInEditor(t)} disabled={!!busy} title="Open the draft in the Studio editor">
                      {is('open') ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <SquarePen className="w-3.5 h-3.5" />}
                      Editor
                    </Button>
                    <Button size="sm" variant="ghost" aria-label={`Details of ${t.name}`} onClick={() => setEditing(t)} disabled={!!busy}>
                      <Pencil className="w-3.5 h-3.5" />
                      <span className="max-sm:hidden">Details</span>
                    </Button>
                    <Button size="sm" variant="danger" aria-label={`Delete ${t.name}`} onClick={() => remove(t)} disabled={!!busy}>
                      {is('delete') ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                      <span className="max-sm:hidden">Delete</span>
                    </Button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {editing && <DetailsPopup template={editing} onClose={() => setEditing(null)} onSaved={replace} />}
    </>
  );
}
