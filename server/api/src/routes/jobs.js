import { Router } from 'express';
import { prisma } from '../db.js';
import { notFound } from '../lib/errors.js';

const router = Router();

// Polled by the editor while a render runs
router.get('/:id', async (req, res) => {
  const job = await prisma.job.findUnique({
    where: { id: req.params.id },
    include: { project: { select: { userId: true } } },
  });
  if (!job || (job.project.userId !== req.user.id && req.user.role !== 'admin')) {
    throw notFound('Job not found');
  }

  const { project, ...rest } = job;
  res.json({ job: rest });
});

export default router;
