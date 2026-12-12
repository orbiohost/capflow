import { Router } from 'express';
import { prisma } from '../db.js';
import { notFound } from '../lib/errors.js';
import { getPublicCache, parseCopy, setPublicCache, statsOf } from '../lib/reelTemplates.js';
import { streamThroughApp } from './media.js';

// Signed-in users: the published reel templates (Home, Library → Reel templates, the editor).
//   GET /                      the list, in the admin's order
//   GET /:id                   one template's project { doc, files }
//   GET /:id/media/:mediaId    a file bundled with it (?draft=1: the draft's, admins only)
const router = Router();

router.get('/', async (_req, res) => {
  let { list, at } = getPublicCache();
  if (!list || Date.now() - at > 60_000) {
    const rows = await prisma.reelTemplate.findMany({ where: { status: 'published', published: { not: null } }, orderBy: [{ sortOrder: 'asc' }, { publishedAt: 'desc' }] });
    list = rows.map((t) => ({ id: t.id, name: t.name, description: t.description, tag: t.tag, cover: t.cover, version: t.version, ...statsOf(parseCopy(t.published)?.doc) }));
    setPublicCache(list);
  }
  res.set('Cache-Control', 'private, max-age=60');
  res.json({ templates: list });
});

async function copyFor(req) {
  const t = await prisma.reelTemplate.findUnique({ where: { id: String(req.params.id) } });
  const draft = req.query.draft === '1' && req.user.role === 'admin';
  const copy = t && (draft ? parseCopy(t.draft) : t.status === 'published' ? parseCopy(t.published) : null);
  if (!copy) throw notFound('Template not found');
  return { t, copy };
}

router.get('/:id', async (req, res) => {
  const { t, copy } = await copyFor(req);
  res.json({ id: t.id, name: t.name, description: t.description, tag: t.tag, version: t.version, doc: copy.doc, files: Object.keys(copy.media) });
});

router.get('/:id/media/:mediaId', async (req, res) => {
  const { copy } = await copyFor(req);
  const key = copy.media[String(req.params.mediaId)];
  if (!key) throw notFound('File not found');
  res.set('Cache-Control', 'private, max-age=3600');
  return streamThroughApp(key, req, res);
});

export default router;
