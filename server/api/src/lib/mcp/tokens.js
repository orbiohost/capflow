// Tokens for the MCP connector. Every token is random (32 bytes, base64url) with a readable
// prefix, and only its SHA-256 hash is stored:
//   cfp_...  personal access token, made on the account page (desktop / IDE clients)
//   cfa_...  OAuth access token (1 hour), for connectors such as Claude.ai and ChatGPT
//   cfr_...  OAuth refresh token (60 days), swapped for new access tokens
import crypto from 'crypto';
import { prisma } from '../../db.js';
import { needsVerify } from '../accounts.js';
import { enforceExpiry } from '../plans.js';

// read: projects and captions; write: edit them; view: see pictures of the video (frames of the
// user's footage go to the AI company, so it is its own choice)
export const SCOPES = ['read', 'write', 'view'];
const PREFIX = { pat: 'cfp_', access: 'cfa_', refresh: 'cfr_' };
export const ACCESS_TTL_S = 3600;
const REFRESH_TTL_MS = 60 * 24 * 3600 * 1000;

export const hashToken = (token) => crypto.createHash('sha256').update(String(token)).digest('hex');
const randomToken = (kind) => PREFIX[kind] + crypto.randomBytes(32).toString('base64url');

export function cleanScopes(list) {
  const out = [...new Set((Array.isArray(list) ? list : String(list || '').split(/[\s,]+/)).filter((s) => SCOPES.includes(s)))];
  return out.some((s) => s !== 'view') ? out : ['read', 'write', ...out];
}

export const withView = (scopes, on) => [...scopes.filter((s) => s !== 'view'), ...(on ? ['view'] : [])];

/** Let a connection (and every token of its OAuth grant) see the video, or stop it. */
export async function setView(userId, id, on) {
  const record = await prisma.mcpToken.findFirst({ where: { id, userId } });
  if (!record) return false;
  await prisma.mcpToken.updateMany({
    where: record.grantId ? { userId, grantId: record.grantId } : { id: record.id },
    data: { scopes: { set: withView(record.scopes, on) } },
  });
  return true;
}

/** Make a token and store its hash. Returns { token, record }: the token is shown once. */
export async function issueToken({ userId, name, kind = 'pat', scopes, clientId = null, grantId = null, expiresAt = null }) {
  const token = randomToken(kind);
  const record = await prisma.mcpToken.create({
    data: {
      userId,
      name: String(name || 'MCP token').slice(0, 80),
      hash: hashToken(token),
      prefix: token.slice(0, 10),
      kind,
      scopes: cleanScopes(scopes),
      clientId,
      grantId,
      expiresAt,
    },
  });
  return { token, record };
}

/** An access + refresh token pair for an OAuth grant. */
export async function issueGrant({ userId, clientId, clientName, scopes, grantId = crypto.randomUUID() }) {
  const access = await issueToken({ userId, name: clientName, kind: 'access', scopes, clientId, grantId, expiresAt: new Date(Date.now() + ACCESS_TTL_S * 1000) });
  const refresh = await issueToken({ userId, name: clientName, kind: 'refresh', scopes, clientId, grantId, expiresAt: new Date(Date.now() + REFRESH_TTL_MS) });
  return { access_token: access.token, token_type: 'Bearer', expires_in: ACCESS_TTL_S, refresh_token: refresh.token, scope: cleanScopes(scopes).join(' ') };
}

/** The user and scopes behind a bearer token, or null (unknown, expired, wrong kind, suspended user). */
export async function verifyToken(token, { kinds = ['pat', 'access'] } = {}) {
  if (typeof token !== 'string' || token.length < 20 || token.length > 200) return null;
  const record = await prisma.mcpToken.findUnique({ where: { hash: hashToken(token) } });
  if (!record || !kinds.includes(record.kind)) return null;
  if (record.expiresAt && record.expiresAt.getTime() < Date.now()) return null;
  const user = await prisma.user.findUnique({ where: { id: record.userId }, select: { id: true, email: true, name: true, role: true, plan: true, planExpiresAt: true, status: true, mustVerify: true } });
  if (!user || user.status === 'suspended' || needsVerify(user)) return null;
  user.plan = await enforceExpiry(user);
  // last used: at most once a minute, so busy clients don't write on every call
  if (!record.lastUsedAt || Date.now() - record.lastUsedAt.getTime() > 60_000) {
    prisma.mcpToken.update({ where: { id: record.id }, data: { lastUsedAt: new Date() } }).catch(() => {});
  }
  return { user, record, scopes: record.scopes };
}

/** Revoke a token, and with an OAuth token everything of its grant. */
export async function revokeToken(userId, id) {
  const record = await prisma.mcpToken.findFirst({ where: { id, userId } });
  if (!record) return false;
  if (record.grantId) await prisma.mcpToken.deleteMany({ where: { userId, grantId: record.grantId } });
  else await prisma.mcpToken.delete({ where: { id: record.id } });
  return true;
}

/** The account page's list: personal tokens and connected apps (one row per OAuth grant). */
export async function listConnections(userId) {
  const rows = await prisma.mcpToken.findMany({ where: { userId }, orderBy: { createdAt: 'desc' } });
  const tokens = rows.filter((r) => r.kind === 'pat').map((r) => ({ id: r.id, name: r.name, prefix: r.prefix, scopes: r.scopes, createdAt: r.createdAt, lastUsedAt: r.lastUsedAt }));
  const grants = new Map();
  for (const r of rows) {
    if (r.kind === 'pat' || !r.grantId) continue;
    if (r.expiresAt && r.expiresAt.getTime() < Date.now() && r.kind === 'refresh') continue;
    const g = grants.get(r.grantId) || { id: r.id, name: r.name, scopes: r.scopes, createdAt: r.createdAt, lastUsedAt: null };
    if (r.lastUsedAt && (!g.lastUsedAt || r.lastUsedAt > g.lastUsedAt)) g.lastUsedAt = r.lastUsedAt;
    if (r.createdAt < g.createdAt) g.createdAt = r.createdAt;
    grants.set(r.grantId, g);
  }
  return { tokens, apps: [...grants.values()] };
}

/** Drop expired OAuth tokens and codes (called now and then). */
export async function sweepExpired() {
  const now = new Date();
  await prisma.mcpToken.deleteMany({ where: { kind: { in: ['access', 'refresh'] }, expiresAt: { lt: now } } }).catch(() => {});
  await prisma.mcpAuthCode.deleteMany({ where: { expiresAt: { lt: now } } }).catch(() => {});
}
