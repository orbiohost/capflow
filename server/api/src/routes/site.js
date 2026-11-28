import { Router } from 'express';
import { getBilling, getSite } from '../lib/settings.js';

const router = Router();

// Public: the content an admin set under Customization
router.get('/', async (_req, res) => {
  res.set('Cache-Control', 'public, max-age=60');
  // the business email / phone from Admin -> Settings (already printed on every invoice), for "Contact sales"
  const [site, billing] = await Promise.all([getSite(), getBilling()]);
  res.json({ site: { ...site, contact: { email: billing.email || '', phone: billing.phone || '' } } });
});

export default router;
