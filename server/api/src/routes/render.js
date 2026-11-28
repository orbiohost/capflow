import { Router } from 'express';
import { RenderOptionsSchema } from '@capflow/shared';
import { prisma } from '../db.js';
import { badRequest, HttpError } from '../lib/errors.js';
import { assertCanProcess } from '../lib/plans.js';
import { findOwnProject } from '../lib/projects.js';
import { rateLimit } from '../lib/rate-limit.js';
import { validateStyle, validateTranscript } from '../lib/validate.js';

const router = Router();

// Body: { projectId, options, styleConfig?, transcript? }
// The editor sends its latest style/transcript so the render matches what the user sees.
router.post(
  '/',
  rateLimit({ name: 'render', limit: 30, windowMs: 60 * 60 * 1000, keyFn: (req) => req.user.id }),
  async (req, res) => {
    const { projectId, options, styleConfig, transcript } = req.body ?? {};
    if (typeof projectId !== 'string' || !projectId) throw badRequest('projectId is required');

    const project = await findOwnProject(projectId, req.user);
    if (!['ready', 'done', 'error'].includes(project.status) || !project.transcript) {
      throw new HttpError(409, 'This project is still processing. Please wait until it is ready.');
    }

    const parsed = RenderOptionsSchema.safeParse(options || {});
    if (!parsed.success) throw badRequest('Invalid export settings');
    const renderOptions = parsed.data;
    // the watermark text ends up inside an ASS subtitle file, so strip anything that could break out of it
    renderOptions.watermarkText = renderOptions.watermarkText.replace(/[{}\\\r\n]/g, '').slice(0, 40);

    // the plan decides watermark, top resolution and transparent exports, whatever the browser asked for
    const { plan } = await assertCanProcess(req.user.id, { needMinutes: false });
    if (plan.watermark) renderOptions.watermark = true;
    if (plan.maxResolution === '720p') renderOptions.resolution = '720p';
    else if (plan.maxResolution === '1080p' && renderOptions.resolution === 'original') renderOptions.resolution = '1080p';
    if (!plan.transparentExport) {
      renderOptions.transparentWebm = false;
      renderOptions.greenScreen = false;
    }

    const updates = { status: 'rendering' };
    if (styleConfig) updates.styleConfig = JSON.stringify(validateStyle(styleConfig));
    if (transcript) updates.transcript = JSON.stringify(validateTranscript(transcript));
    await prisma.project.update({ where: { id: projectId }, data: updates });

    const job = await prisma.job.create({
      data: {
        projectId,
        type: 'render',
        status: 'queued',
        progress: 0,
        renderOptions: JSON.stringify(renderOptions),
      },
    });
    res.status(201).json({ job });
  },
);

export default router;
