import { Router } from 'express';
import { DesignMetaSchema, createDesign, parseDesign } from '@capflow/shared';
import { prisma } from '../../db.js';
import { badRequest, notFound } from '../../lib/errors.js';
import { clearDesignCache } from '../designs.js';

// Admin Design Studio: caption designs. Saving updates the draft; publishing copies the draft
// to `published`, which is the only version users and the public gallery ever see.
const router = Router();

const MAX_DOC = 200_000; // characters of JSON, a design is normally 3-15k

function checkDesign(input) {
  let doc;
  try {
    doc = parseDesign(input);
  } catch (e) {
    throw badRequest(`Design is not valid: ${e.message}`);
  }
  const json = JSON.stringify(doc);
  if (json.length > MAX_DOC) throw badRequest('Design is too large');
  return json;
}

function checkMeta(input) {
  const r = DesignMetaSchema.safeParse(input ?? {});
  if (!r.success) throw badRequest(r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '));
  return r.data;
}

const parse = (s) => {
  try {
    return s ? JSON.parse(s) : null;
  } catch {
    return null;
  }
};

const summary = (d) => ({
  id: d.id,
  name: d.name,
  description: d.description,
  category: d.category,
  tags: d.tags,
  mood: d.mood,
  status: d.status,
  version: d.version,
  sortOrder: d.sortOrder,
  publishedAt: d.publishedAt,
  createdAt: d.createdAt,
  updatedAt: d.updatedAt,
  // the list shows the draft so the card matches what the admin is working on
  design: parse(d.draft),
  hasUnpublishedChanges: d.status === 'published' && d.draft !== d.published,
});

router.get('/', async (_req, res) => {
  const rows = await prisma.captionDesign.findMany({ orderBy: [{ sortOrder: 'asc' }, { updatedAt: 'desc' }] });
  res.json({ designs: rows.map(summary) });
});

router.get('/:id', async (req, res) => {
  const d = await prisma.captionDesign.findUnique({ where: { id: req.params.id } });
  if (!d) throw notFound('Design not found');
  res.json({ design: summary(d) });
});

router.post('/', async (req, res) => {
  const meta = checkMeta({ name: 'Untitled style', ...req.body?.meta });
  const draft = checkDesign(req.body?.design ?? createDesign());
  const count = await prisma.captionDesign.count();
  if (count >= 500) throw badRequest('You can keep up to 500 designs');
  const d = await prisma.captionDesign.create({
    data: { ...meta, draft, status: 'draft', sortOrder: count, createdById: req.user.id },
  });
  res.status(201).json({ design: summary(d) });
});

// Save the draft (and card details). Never touches what users see.
router.put('/:id', async (req, res) => {
  const existing = await prisma.captionDesign.findUnique({ where: { id: req.params.id } });
  if (!existing) throw notFound('Design not found');
  const data = {};
  if (req.body?.meta) Object.assign(data, checkMeta(req.body.meta));
  if (req.body?.design) data.draft = checkDesign(req.body.design);
  // optimistic concurrency: refuse to overwrite a newer save from another tab
  if (req.body?.updatedAt && new Date(req.body.updatedAt).getTime() !== existing.updatedAt.getTime()) {
    return res.status(409).json({ error: 'This design was changed somewhere else. Reload to get the latest version.' });
  }
  const d = await prisma.captionDesign.update({ where: { id: existing.id }, data });
  if (existing.status === 'published' && data.name) clearDesignCache();
  res.json({ design: summary(d) });
});

router.post('/:id/publish', async (req, res) => {
  const existing = await prisma.captionDesign.findUnique({ where: { id: req.params.id } });
  if (!existing) throw notFound('Design not found');
  checkDesign(parse(existing.draft)); // re-check against the current schema
  const d = await prisma.captionDesign.update({
    where: { id: existing.id },
    data: { published: existing.draft, status: 'published', version: existing.version + 1, publishedAt: new Date() },
  });
  clearDesignCache();
  res.json({ design: summary(d) });
});

router.post('/:id/unpublish', async (req, res) => {
  const existing = await prisma.captionDesign.findUnique({ where: { id: req.params.id } });
  if (!existing) throw notFound('Design not found');
  // keep `published` so projects already using it still draw; it just leaves the gallery
  const d = await prisma.captionDesign.update({ where: { id: existing.id }, data: { status: 'archived' } });
  clearDesignCache();
  res.json({ design: summary(d) });
});

router.post('/:id/duplicate', async (req, res) => {
  const src = await prisma.captionDesign.findUnique({ where: { id: req.params.id } });
  if (!src) throw notFound('Design not found');
  const count = await prisma.captionDesign.count();
  const d = await prisma.captionDesign.create({
    data: {
      name: `${src.name} copy`.slice(0, 60),
      description: src.description,
      category: src.category,
      tags: src.tags,
      mood: src.mood,
      draft: src.draft,
      status: 'draft',
      sortOrder: count,
      createdById: req.user.id,
    },
  });
  res.status(201).json({ design: summary(d) });
});

router.put('/order/all', async (req, res) => {
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.filter((x) => typeof x === 'string').slice(0, 500) : [];
  await prisma.$transaction(ids.map((id, i) => prisma.captionDesign.update({ where: { id }, data: { sortOrder: i } })));
  clearDesignCache();
  res.json({ ok: true });
});

router.delete('/:id', async (req, res) => {
  const existing = await prisma.captionDesign.findUnique({ where: { id: req.params.id } });
  if (!existing) throw notFound('Design not found');
  if (existing.status === 'published') throw badRequest('Unpublish the design before deleting it');
  await prisma.captionDesign.delete({ where: { id: existing.id } });
  clearDesignCache();
  res.json({ ok: true });
});

export default router;
