/*
 * Reel templates made by the admin in the Studio editor and published from the admin panel.
 * Users open one as their own new project: the document is copied, every media id gets a fresh
 * value (so two projects from one template never share files), and the files bundled with the
 * template are downloaded into this browser's storage.
 */
import { api } from '@/lib/api';
import { db, remapMedia } from '@/features/studio/db';
import { uid } from '@/features/studio/model';
import { instantiate } from '@/features/studio/templates';

export const reelTemplatesApi = {
  list: () => api('/api/reel-templates').then((d) => d.templates || []),
  get: (id, { draft = false } = {}) => api(`/api/reel-templates/${encodeURIComponent(id)}${draft ? '?draft=1' : ''}`),
};

async function download(url, onBytes) {
  const res = await fetch(url, { credentials: 'same-origin' });
  if (!res.ok) throw new Error(`Could not download a template file (${res.status})`);
  const total = Number(res.headers.get('content-length')) || 0;
  if (!res.body) return res.blob();
  const reader = res.body.getReader();
  const parts = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    got += value.length;
    onBytes?.(got, total);
  }
  return new Blob(parts, { type: res.headers.get('content-type') || '' });
}

/**
 * Make a new local project from a template. `draft`: the admin opening the unpublished draft.
 * `link` (admin): remember the template, so "Update reel template" saves back into it and reuses
 * its files instead of uploading them again. onProgress(label, fraction). Resolves to the saved document.
 */
export async function projectFromTemplate(id, { draft = false, link = false, name, onProgress } = {}) {
  onProgress?.('Loading template', null);
  const tpl = await reelTemplatesApi.get(id, { draft });
  const doc = instantiate(tpl.doc, name || tpl.name);
  doc.thumb = null;
  doc.folders ||= [];
  doc.fonts ||= [];
  doc.media ||= [];

  const idMap = {};
  const files = tpl.files || [];
  for (let i = 0; i < files.length; i++) {
    const oldId = files[i];
    const newId = uid(oldId.startsWith('font_') ? 'font_' : 'm_');
    idMap[oldId] = newId;
    const meta = doc.media.find((m) => m.id === oldId);
    const label = meta?.name || 'font';
    const blob = await download(`/api/reel-templates/${encodeURIComponent(id)}/media/${encodeURIComponent(oldId)}${draft ? '?draft=1' : ''}`, (got, total) =>
      onProgress?.(`Downloading ${label}`, (i + (total ? got / total : 0.5)) / files.length),
    );
    await db.putBlob(newId, meta?.mime && blob.type !== meta.mime ? new Blob([blob], { type: meta.mime }) : blob);
  }
  remapMedia(doc, idMap);
  if (link) {
    // new id -> the id the template's files are stored under
    const aliases = Object.fromEntries(Object.entries(idMap).map(([from, to]) => [to, from]));
    doc.templateSource = { id: tpl.id, name: tpl.name, description: tpl.description || '', tag: tpl.tag || '', aliases, files: [] };
  }
  // proxies are made again on this device when needed
  for (const m of doc.media) if (m.proxy && m.proxy !== 'none') m.proxy = 'none';
  await db.saveProject(doc);
  onProgress?.('Ready', 1);
  return doc;
}
