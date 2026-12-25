import { Router } from 'express';
import { hasGemini } from '../lib/ai/gemini.js';
import { googleOn } from '../lib/google.js';
import { mailOn } from '../lib/mail.js';
import { aiEditorFor, getAiEditor, getBilling, getSite } from '../lib/settings.js';

const router = Router();

// Public: the content an admin set under Customization
router.get('/', async (req, res) => {
  // (the answer for someone signed in is theirs: they may have the AI Editor before others)
  res.set({ 'Cache-Control': req.user ? 'private, max-age=60' : 'public, max-age=60', Vary: 'Cookie' });
  // the business email / phone from Admin -> Settings (already printed on every invoice), for "Contact sales"
  // aiEditor: whether the pages may show it to everybody (Admin -> AI Editor)
  // ai: what it takes in credits, for whoever has it
  const [site, billing, ai] = await Promise.all([getSite(), getBilling(), getAiEditor()]);
  const mine = hasGemini() && (ai.enabled || aiEditorFor(req.user, ai));
  res.json({ site: { ...site, contact: { email: billing.email || '', phone: billing.phone || '' }, aiEditor: ai.enabled && hasGemini(), signIn: { google: googleOn(), mail: mailOn() }, ai: mine ? { requestMax: ai.requestCredits, liteMax: ai.liteCredits, video: ai.videoCredits, version: ai.versionCredits, liteVideo: ai.liteVideoCredits, liteVersion: ai.liteVersionCredits, freeVideos: ai.freeVideos, asksAt: ai.askCredits } : null } });
});

export default router;
