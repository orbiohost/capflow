import { Router } from 'express';
import { prisma } from '../db.js';

// Public: the published caption designs (Design Studio). Used by the template picker, the
// gallery and the Studio renderer. Archived designs are left out of the list but can still be
// fetched by id, so projects that already use one keep drawing it.
const router = Router();

let cache = { at: 0, list: null };
export const clearDesignCache = () => {
  cache = { at: 0, list: null };
};

const toPublic = (d) => {
  let design = null;
  try {
    design = JSON.parse(d.published);
  } catch {
    return null;
  }
  return {
    id: d.id,
    name: d.name,
    description: d.description,
    category: d.category,
    tags: d.tags,
    mood: d.mood?.length === 2 ? d.mood : ['#0a0a0a', '#3a3a3a'],
    version: d.version,
    archived: d.status !== 'published',
    design,
  };
};

router.get('/', async (_req, res) => {
  if (!cache.list || Date.now() - cache.at > 60_000) {
    const rows = await prisma.captionDesign.findMany({
      where: { status: 'published', published: { not: null } },
      orderBy: [{ sortOrder: 'asc' }, { publishedAt: 'desc' }],
    });
    cache = { at: Date.now(), list: rows.map(toPublic).filter(Boolean) };
  }
  res.set('Cache-Control', 'public, max-age=60');
  res.json({ designs: cache.list });
});

router.get('/:id', async (req, res) => {
  const d = await prisma.captionDesign.findUnique({ where: { id: req.params.id } });
  const out = d?.published ? toPublic(d) : null;
  if (!out) return res.status(404).json({ error: 'Design not found' });
  res.json({ design: out });
});

export default router;
