import { Router } from 'express';
import { hasGemini } from '../lib/ai/gemini.js';
import { getAiEditor, getBilling, getSite } from '../lib/settings.js';

const router = Router();

// Public: the content an admin set under Customization
router.get('/', async (_req, res) => {
  res.set('Cache-Control', 'public, max-age=60');
  // the business email / phone from Admin -> Settings (already printed on every invoice), for "Contact sales"
  // aiEditor: whether the pages may show it (Admin -> AI Editor)
  const [site, billing, ai] = await Promise.all([getSite(), getBilling(), getAiEditor()]);
  res.json({ site: { ...site, contact: { email: billing.email || '', phone: billing.phone || '' }, aiEditor: ai.enabled && hasGemini() } });
});

export default router;
