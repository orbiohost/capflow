// OAuth 2.1 for the MCP connector, so connectors such as Claude.ai and ChatGPT can sign the user in
// (desktop / IDE clients can use a personal access token instead):
//
//   GET  /.well-known/oauth-protected-resource[/api/mcp]   -> /api/oauth/meta/protected-resource
//   GET  /.well-known/oauth-authorization-server            -> /api/oauth/meta/authorization-server
//        (the web app forwards both, see client/next.config.mjs)
//   POST /api/oauth/register      dynamic client registration (RFC 7591), public clients + PKCE
//   GET  /connect/authorize       the consent page (web app) -> GET /api/oauth/authorize/info
//                                                              -> POST /api/oauth/authorize (signed in)
//   POST /api/oauth/token         authorization_code (PKCE S256) and refresh_token (rotated)
//   POST /api/oauth/revoke        RFC 7009
import { Router } from 'express';
import express from 'express';
import crypto from 'crypto';
import { config } from '../config.js';
import { prisma } from '../db.js';
import { badRequest, HttpError } from '../lib/errors.js';
import { rateLimit } from '../lib/rate-limit.js';
import { loadUser, requireVerified } from '../middleware/auth.js';
import { sameOrigin } from '../middleware/same-origin.js';
import { SCOPES, cleanScopes, hashToken, issueGrant, sweepExpired, verifyToken, withView } from '../lib/mcp/tokens.js';

const router = Router();
const CODE_TTL_MS = 5 * 60 * 1000;
const resource = () => `${config.appOrigin}/api/mcp`;

// the metadata, register, token and revoke endpoints are called by other servers or by browser
// clients on other sites; they carry no cookies, so they are open to any origin
const open = (req, res, next) => {
  res.set({ 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, Authorization, Mcp-Protocol-Version', 'Cache-Control': 'no-store' });
  if (req.method === 'OPTIONS') return res.status(204).end();
  next();
};
const form = [express.urlencoded({ extended: false, limit: '32kb' }), express.json({ limit: '32kb' })];

const oauthError = (res, status, error, description) => res.status(status).json({ error, error_description: description });

// ---- discovery ----------------------------------------------------------------------------------
router.get('/meta/protected-resource', open, (_req, res) => {
  res.json({
    resource: resource(),
    authorization_servers: [config.appOrigin],
    scopes_supported: SCOPES,
    bearer_methods_supported: ['header'],
    resource_name: 'Framity Studio',
    resource_documentation: `${config.appOrigin}/account#ai-connectors`,
  });
});

router.get('/meta/authorization-server', open, (_req, res) => {
  const o = config.appOrigin;
  res.json({
    issuer: o,
    authorization_endpoint: `${o}/connect/authorize`,
    token_endpoint: `${o}/api/oauth/token`,
    registration_endpoint: `${o}/api/oauth/register`,
    revocation_endpoint: `${o}/api/oauth/revoke`,
    response_types_supported: ['code'],
    response_modes_supported: ['query'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
    scopes_supported: SCOPES,
    service_documentation: `${o}/account#ai-connectors`,
  });
});

// ---- dynamic client registration ---------------------------------------------------------------
/** https anywhere, or http on this machine (desktop clients listen on localhost); no fragments. */
function okRedirect(uri) {
  try {
    const u = new URL(uri);
    if (u.hash) return false;
    if (u.protocol === 'https:') return true;
    if (u.protocol === 'http:') return ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
    // native apps' own schemes (cursor://, vscode://...), never javascript: / data:
    return /^[a-z][a-z0-9+.-]{2,}:$/.test(u.protocol) && !['javascript:', 'data:', 'file:', 'vbscript:'].includes(u.protocol);
  } catch {
    return false;
  }
}

router.post('/register', open, rateLimit({ name: 'oauth-register', limit: 30, windowMs: 60 * 60 * 1000 }), ...form, async (req, res) => {
  const body = req.body || {};
  const uris = Array.isArray(body.redirect_uris) ? body.redirect_uris.map(String) : [];
  if (!uris.length || uris.length > 10 || !uris.every(okRedirect)) return oauthError(res, 400, 'invalid_redirect_uri', 'redirect_uris must be https URLs (or http on localhost)');
  if (body.token_endpoint_auth_method && body.token_endpoint_auth_method !== 'none') {
    // public clients only: PKCE protects the code, there is no secret to keep
    return oauthError(res, 400, 'invalid_client_metadata', 'Only public clients (token_endpoint_auth_method "none") are supported');
  }
  const client = await prisma.mcpClient.create({
    data: { clientId: `mcp_${crypto.randomBytes(16).toString('hex')}`, name: String(body.client_name || 'AI assistant').slice(0, 80), redirectUris: uris },
  });
  sweepExpired().catch(() => {});
  res.status(201).json({
    client_id: client.clientId,
    client_name: client.name,
    redirect_uris: client.redirectUris,
    token_endpoint_auth_method: 'none',
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    client_id_issued_at: Math.floor(client.createdAt.getTime() / 1000),
  });
});

// ---- authorization (the consent page in the web app calls these, signed in) --------------------
async function checkRequest(q) {
  const client = await prisma.mcpClient.findUnique({ where: { clientId: String(q.client_id || '') } });
  if (!client) throw badRequest('Unknown app: it needs to register again');
  const redirectUri = String(q.redirect_uri || '');
  if (!client.redirectUris.includes(redirectUri)) throw badRequest('This app sent a sign-in address it did not register');
  if (q.response_type && q.response_type !== 'code') throw badRequest('Unsupported response_type');
  if (!q.code_challenge || (q.code_challenge_method && q.code_challenge_method !== 'S256')) throw badRequest('PKCE (S256) is required');
  if (q.resource && q.resource !== resource()) throw badRequest('Unknown resource');
  return { client, redirectUri };
}

// the consent page is ours: the signed-in session (cookie) and the same-site check as everywhere
router.get('/authorize/info', loadUser, async (req, res) => {
  const { client, redirectUri } = await checkRequest(req.query);
  res.json({ client_name: client.name, redirect_host: new URL(redirectUri).host, scopes: cleanScopes(req.query.scope), signed_in: !!req.user, email: req.user?.email || null });
});

router.post('/authorize', sameOrigin, loadUser, requireVerified, async (req, res) => {
  if (!req.user) throw new HttpError(401, 'Please log in to continue.');
  const q = req.body || {};
  const { client, redirectUri } = await checkRequest(q);
  const target = new URL(redirectUri);
  if (q.state) target.searchParams.set('state', String(q.state));
  if (q.decision !== 'allow') {
    target.searchParams.set('error', 'access_denied');
    return res.json({ redirect: target.toString() });
  }
  const code = crypto.randomBytes(32).toString('base64url');
  await prisma.mcpAuthCode.create({
    data: {
      hash: hashToken(code),
      clientId: client.clientId,
      userId: req.user.id,
      redirectUri,
      codeChallenge: String(q.code_challenge),
      // seeing the video is the user's choice on the consent page, whatever the app asked for (the
      // token answer says which scopes were given)
      scopes: withView(cleanScopes(q.scope), q.allow_view === true),
      resource: q.resource ? String(q.resource) : null,
      expiresAt: new Date(Date.now() + CODE_TTL_MS),
    },
  });
  target.searchParams.set('code', code);
  target.searchParams.set('iss', config.appOrigin);
  res.json({ redirect: target.toString() });
});

// ---- token ---------------------------------------------------------------------------------------
router.post('/token', open, rateLimit({ name: 'oauth-token', limit: 120, windowMs: 60_000 }), ...form, async (req, res) => {
  const b = req.body || {};
  if (b.grant_type === 'authorization_code') {
    const row = await prisma.mcpAuthCode.findUnique({ where: { hash: hashToken(String(b.code || '')) } });
    // single use: gone whatever happens next
    if (row) await prisma.mcpAuthCode.delete({ where: { id: row.id } }).catch(() => {});
    if (!row || row.expiresAt.getTime() < Date.now()) return oauthError(res, 400, 'invalid_grant', 'The sign-in code expired or was already used');
    if (row.clientId !== b.client_id || row.redirectUri !== b.redirect_uri) return oauthError(res, 400, 'invalid_grant', 'The code was issued to another app');
    const verifier = String(b.code_verifier || '');
    const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
    if (verifier.length < 43 || challenge !== row.codeChallenge) return oauthError(res, 400, 'invalid_grant', 'PKCE check failed');
    const client = await prisma.mcpClient.findUnique({ where: { clientId: row.clientId } });
    return res.json(await issueGrant({ userId: row.userId, clientId: row.clientId, clientName: client?.name || 'AI assistant', scopes: row.scopes }));
  }
  if (b.grant_type === 'refresh_token') {
    const auth = await verifyToken(String(b.refresh_token || ''), { kinds: ['refresh'] });
    if (!auth || (b.client_id && auth.record.clientId !== b.client_id)) return oauthError(res, 400, 'invalid_grant', 'Sign in again');
    // rotate: the old refresh token and the grant's old access tokens stop working
    await prisma.mcpToken.deleteMany({ where: { userId: auth.user.id, grantId: auth.record.grantId } });
    // 'view' follows the switch on the connectors page, not the scopes the app remembers
    const asked = b.scope ? cleanScopes(b.scope).filter((s) => auth.scopes.includes(s)) : auth.scopes;
    const scopes = withView(asked, auth.scopes.includes('view'));
    return res.json(await issueGrant({ userId: auth.user.id, clientId: auth.record.clientId, clientName: auth.record.name, scopes, grantId: auth.record.grantId }));
  }
  return oauthError(res, 400, 'unsupported_grant_type', 'Use authorization_code or refresh_token');
});

router.post('/revoke', open, ...form, async (req, res) => {
  const row = await prisma.mcpToken.findUnique({ where: { hash: hashToken(String(req.body?.token || '')) } });
  if (row && row.kind !== 'pat') {
    if (row.grantId) await prisma.mcpToken.deleteMany({ where: { userId: row.userId, grantId: row.grantId } });
    else await prisma.mcpToken.delete({ where: { id: row.id } }).catch(() => {});
  }
  res.status(200).end(); // RFC 7009: the same answer either way
});

export default router;
