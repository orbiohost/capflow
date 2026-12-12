import { Router } from 'express';
import { prisma } from '../../db.js';
import { badRequest, notFound } from '../../lib/errors.js';
import { buildCopy, cleanMeta, clearTemplateCache, dropKeys, keysOf, parseCopy, statsOf } from '../../lib/reelTemplates.js';

// Admin: reel templates. Made in the Studio editor ("Save as reel template"); saving updates the
// draft, publishing copies it to what users see.
//   GET    /                    all templates (summaries)
//   GET    /:id                 one template's draft, to open it in the editor
//   POST   /                    { name, description, tag, cover, doc, sourceProjectId } -> new draft
//   PUT    /:id                 same body: replace the draft's project (and details)
//   PATCH  /:id                 { name, description, tag, cover }: details only
//   POST   /:id/publish | /:id/unpublish
//   PUT    /order               { ids }: the order users see
//   DELETE /:id
const router = Router();

const summary = (t) => {
  const draft = parseCopy(t.draft);
  return {
    id: t.id,
    name: t.name,
    description: t.description,
    tag: t.tag,
    cover: t.cover,
    status: t.status,
    version: t.version,
    sortOrder: t.sortOrder,
    sourceProjectId: t.sourceProjectId,
    publishedAt: t.publishedAt,
    updatedAt: t.updatedAt,
    hasUnpublishedChanges: t.status === 'published' && t.draft !== t.published,
    ...statsOf(draft?.doc),
  };
};

async function find(id) {
  const t = await prisma.reelTemplate.findUnique({ where: { id: String(id) } });
  if (!t) throw notFound('Template not found');
  return t;
}

router.get('/', async (_req, res) => {
  const rows = await prisma.reelTemplate.findMany({ orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }] });
  res.json({ templates: rows.map(summary) });
});

router.get('/:id', async (req, res) => {
  const t = await find(req.params.id);
  const draft = parseCopy(t.draft);
  res.json({ template: summary(t), doc: draft?.doc ?? null, files: Object.keys(draft?.media || {}) });
});

router.post('/', async (req, res) => {
  const meta = cleanMeta(req.body);
  const copy = await buildCopy(req.user.id, req.body?.doc);
  const last = await prisma.reelTemplate.findFirst({ orderBy: { sortOrder: 'desc' }, select: { sortOrder: true } });
  const t = await prisma.reelTemplate.create({
    data: {
      ...meta,
      draft: JSON.stringify(copy),
      mediaKeys: keysOf(copy),
      sortOrder: (last?.sortOrder ?? -1) + 1,
      sourceProjectId: req.body?.sourceProjectId ? String(req.body.sourceProjectId).slice(0, 80) : null,
      createdById: req.user.id,
    },
  });
  res.status(201).json({ template: summary(t) });
});

router.put('/order', async (req, res) => {
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(String) : [];
  if (!ids.length) throw badRequest('Invalid order');
  await prisma.$transaction(ids.map((id, i) => prisma.reelTemplate.updateMany({ where: { id }, data: { sortOrder: i } })));
  clearTemplateCache();
  res.json({ ok: true });
});

router.put('/:id', async (req, res) => {
  const t = await find(req.params.id);
  const meta = cleanMeta({ cover: t.cover, ...req.body });
  const draft = parseCopy(t.draft);
  const published = parseCopy(t.published);
  // files this template already bundles are reused, not copied again
  const aliases = req.body?.aliases && typeof req.body.aliases === 'object' ? Object.fromEntries(Object.entries(req.body.aliases).map(([a, b]) => [String(a), String(b)])) : {};
  const copy = await buildCopy(req.user.id, req.body?.doc, { ...(published?.media || {}), ...(draft?.media || {}) }, aliases);
  const keys = keysOf(copy, published);
  const updated = await prisma.reelTemplate.update({
    where: { id: t.id },
    data: { ...meta, cover: meta.cover ?? t.cover, draft: JSON.stringify(copy), mediaKeys: keys },
  });
  await dropKeys(t.mediaKeys.filter((k) => !keys.includes(k)));
  res.json({ template: summary(updated) });
});

router.patch('/:id', async (req, res) => {
  const t = await find(req.params.id);
  const meta = cleanMeta({ name: t.name, description: t.description, tag: t.tag, cover: t.cover, ...req.body });
  // cover: null (sent on purpose) removes it; an invalid image keeps the old one
  const cover = req.body?.cover === null ? null : meta.cover ?? t.cover;
  const updated = await prisma.reelTemplate.update({ where: { id: t.id }, data: { ...meta, cover } });
  clearTemplateCache();
  res.json({ template: summary(updated) });
});

router.post('/:id/publish', async (req, res) => {
  const t = await find(req.params.id);
  if (!parseCopy(t.draft)) throw badRequest('This template has no project to publish');
  const published = parseCopy(t.published);
  const keys = keysOf(parseCopy(t.draft));
  const updated = await prisma.reelTemplate.update({
    where: { id: t.id },
    data: { published: t.draft, status: 'published', version: t.version + 1, publishedAt: new Date(), mediaKeys: keys },
  });
  // files only the old published copy used
  await dropKeys(keysOf(published).filter((k) => !keys.includes(k)));
  clearTemplateCache();
  res.json({ template: summary(updated) });
});

router.post('/:id/unpublish', async (req, res) => {
  const t = await find(req.params.id);
  const updated = await prisma.reelTemplate.update({ where: { id: t.id }, data: { status: 'draft' } });
  clearTemplateCache();
  res.json({ template: summary(updated) });
});

router.delete('/:id', async (req, res) => {
  const t = await find(req.params.id);
  await prisma.reelTemplate.delete({ where: { id: t.id } });
  // projects users already made from it keep their own copies of the files
  await dropKeys(t.mediaKeys);
  clearTemplateCache();
  res.json({ ok: true });
});

export default router;
