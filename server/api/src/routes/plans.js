import { Router } from 'express';
import { listPlans, planStorageMb } from '../lib/plans.js';

const router = Router();

// Public: what the pricing section shows
router.get('/', async (_req, res) => {
  const plans = (await listPlans())
    .filter((p) => p.isActive)
    .map(({ code, name, category, tagline, priceMonthly, priceYearly, creditsPerMonth, aiModels, trialDays, maxResolution, watermark, features, isFeatured, ...rest }) => ({
      code, name, category, tagline, priceMonthly, priceYearly, creditsPerMonth, aiModels, trialDays, maxResolution, watermark, features, isFeatured,
      // limits for the plan comparison table
      storageMb: planStorageMb({ code, storageMb: rest.storageMb }),
      maxUploadMb: rest.maxUploadMb,
      transparentExport: Boolean(rest.transparentExport),
      retentionDays: rest.retentionDays ?? null,
    }));
  res.json({ plans });
});

export default router;
