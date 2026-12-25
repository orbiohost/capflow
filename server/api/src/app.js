import express from 'express';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { config } from './config.js';
import { prisma } from './db.js';
import { loadUser, requireAdmin, requireUser, requireVerified } from './middleware/auth.js';
import { errorHandler, notFoundHandler } from './middleware/errors.js';
import { sameOrigin } from './middleware/same-origin.js';
import { compressedFont } from './lib/fontFiles.js';
import { rateLimit } from './lib/rate-limit.js';

import aiRoutes from './routes/ai.js';
import accountRoutes from './routes/account.js';
import adminRoutes from './routes/admin/index.js';
import authRoutes from './routes/auth.js';
import billingRoutes from './routes/billing.js';
import jobRoutes from './routes/jobs.js';
import mediaRoutes from './routes/media.js';
import planRoutes from './routes/plans.js';
import presetRoutes from './routes/presets.js';
import designRoutes from './routes/designs.js';
import reelTemplateRoutes from './routes/reelTemplates.js';
import projectRoutes from './routes/projects.js';
import siteRoutes from './routes/site.js';
import storageRoutes from './routes/storage.js';
import studioRoutes from './routes/studio.js';
import brandRoutes from './routes/brand.js';
import renderRoutes from './routes/render.js';
import uploadRoutes from './routes/upload.js';
import importRoutes from './routes/imports.js';
import mcpRoutes, { mcpErrors } from './routes/mcp.js';
import { receiveUpload } from './lib/mcp/mediaTools.js';
import { sendPreview } from './lib/mcp/previews.js';
import oauthRoutes from './routes/oauth.js';
import { razorpayWebhook } from './routes/webhooks.js';

export function createApp() {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);

  // This server only returns JSON and files, never HTML, so the CSP can be as strict as it gets.
  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: false,
        directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] },
      },
      frameguard: { action: 'deny' },
      crossOriginResourcePolicy: { policy: 'same-origin' },
      strictTransportSecurity: config.secureCookies,
    }),
  );

  // Health check comes first: no cookies, no rate limit, used by Docker
  app.get('/api/health', async (_req, res) => {
    try {
      await prisma.$runCommandRaw({ ping: 1 });
      res.json({ status: 'ok', ...(process.env.BUILD_SHA ? { build: process.env.BUILD_SHA.slice(0, 7) } : {}) }); // the deploy waits for its own build
    } catch (err) {
      console.error('health check: database unreachable', err.message);
      res.status(503).json({ status: 'error' });
    }
  });

  // Caption fonts for the editor preview (same files the renderer burns in)
  app.use(
    '/api/fonts',
    compressedFont,
    express.static(config.fontsDir, { dotfiles: 'deny', index: false, maxAge: '1d', fallthrough: false }),
  );

  // Razorpay webhook needs the raw body to check its signature, and comes from Razorpay's
  // servers (no cookies, no browser), so it sits before the JSON parser and CSRF check
  app.post(
    '/api/webhooks/razorpay',
    rateLimit({ name: 'webhook', limit: 300, windowMs: 60_000 }),
    express.raw({ type: '*/*', limit: '1mb' }),
    razorpayWebhook,
  );

  // An AI assistant sends a file to the one-time address it got (get_upload_link): the body is the
  // file itself, so this too comes before the JSON parser
  app.put('/api/mcp/uploads/:token', rateLimit({ name: 'mcp-upload', limit: 60, windowMs: 60_000 }), receiveUpload);

  // A preview video an assistant had made, played inside the chat app: no session there
  app.get('/api/mcp/previews/:file', rateLimit({ name: 'mcp-preview', limit: 600, windowMs: 60_000 }), sendPreview);

  // Studio projects are whole timeline documents, so they get a bigger body limit (the parser
  // below skips a body that was already read)
  app.use('/api/studio', express.json({ limit: '15mb' }));
  // a reel template is a whole Studio project too
  app.use('/api/admin/reel-templates', express.json({ limit: '15mb' }));
  app.use(express.json({ limit: '5mb' }));
  app.use(cookieParser());
  // MCP connector + its OAuth server: called by AI apps' servers and by browser clients on other
  // sites with bearer tokens (never cookies), so they come before the same-site check; the two
  // consent routes inside oauth.js apply it themselves
  app.use('/api/mcp', rateLimit({ name: 'mcp-ip', limit: 600, windowMs: 60_000 }), mcpRoutes);
  app.use('/api/mcp', mcpErrors);
  app.use('/api/oauth', oauthRoutes);
  app.use(sameOrigin);
  app.use('/api', rateLimit({ name: 'api', limit: 600, windowMs: 60_000 }));
  app.use('/api', loadUser);

  app.use('/api/auth', authRoutes);
  app.use('/api/plans', planRoutes);
  app.use('/api/site', siteRoutes);
  app.use('/api/presets', presetRoutes);
  app.use('/api/designs', designRoutes);
  app.use('/api/reel-templates', requireVerified, reelTemplateRoutes);
  app.use('/api/account', requireUser, accountRoutes);
  app.use('/api/billing', requireVerified, billingRoutes);
  app.use('/api/projects', requireVerified, projectRoutes);
  app.use('/api/storage', requireVerified, storageRoutes);
  app.use('/api/upload', requireVerified, uploadRoutes);
  app.use('/api/imports', requireVerified, importRoutes);
  app.use('/api/render', requireVerified, renderRoutes);
  app.use('/api/jobs', requireVerified, jobRoutes);
  app.use('/api/media', requireVerified, mediaRoutes);
  app.use('/api/studio', requireVerified, studioRoutes);
  app.use('/api/brand', requireVerified, brandRoutes);
  app.use('/api/ai', requireVerified, aiRoutes);
  app.use('/api/admin', requireAdmin, adminRoutes);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
