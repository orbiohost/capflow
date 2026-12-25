import { creditsInWords, DEFAULT_PLANS, formatMb, S3_MAX_OBJECT_MB, TRIAL_PLAN } from '@framity/shared';
import { config } from '../config.js';
import { prisma } from '../db.js';
import { HttpError } from './errors.js';
import { toKey } from './s3.js';

// Plans change rarely but are read on every upload and render, so keep them for a bit
const CACHE_MS = 30_000;
let cache = null;
let cachedAt = 0;

// First run on an empty database: create the default plans so the site works out of the box
async function seedIfEmpty() {
  if ((await prisma.plan.count()) > 0) return;
  for (const plan of DEFAULT_PLANS) {
    await prisma.plan.create({ data: plan }).catch(() => {}); // another process may have won the race
  }
  console.log(`plans: created ${DEFAULT_PLANS.length} default plans`);
}

export async function listPlans() {
  if (cache && Date.now() - cachedAt < CACHE_MS) return cache;
  await seedIfEmpty();
  cache = await prisma.plan.findMany({ orderBy: [{ sortOrder: 'asc' }, { priceMonthly: 'asc' }] });
  cachedAt = Date.now();
  return cache;
}

export function clearPlanCache() {
  cache = null;
}

// Unknown or deleted plan codes fall back to free, so a user is never left without limits
export async function getPlan(code) {
  const plans = await listPlans();
  return (
    plans.find((p) => p.code === code) ||
    plans.find((p) => p.code === 'free') ||
    DEFAULT_PLANS.find((p) => p.code === 'free')
  );
}

const sameMonth = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth();
const DAY = 24 * 60 * 60 * 1000;

export const isTrialPlan = (plan) => plan.code === TRIAL_PLAN && (plan.trialDays || 0) > 0;

// When a new account's trial ends
export async function trialEndFor(start = new Date()) {
  const plan = await getPlan(TRIAL_PLAN);
  return isTrialPlan(plan) ? new Date(start.getTime() + plan.trialDays * DAY) : null;
}

function trialState(account, plan) {
  if (!isTrialPlan(plan)) return null;
  const endsAt = account.trialEndsAt ? new Date(account.trialEndsAt) : new Date(new Date(account.createdAt).getTime() + plan.trialDays * DAY);
  const msLeft = endsAt.getTime() - Date.now();
  return { endsAt, expired: msLeft <= 0, daysLeft: Math.max(Math.ceil(msLeft / DAY), 0), days: plan.trialDays };
}

const usageFields = { id: true, plan: true, planExpiresAt: true, creditsUsed: true, bonusCredits: true, topupCredits: true, usageResetAt: true, trialEndsAt: true, createdAt: true };

// Paid plans reset on the 1st of each month, lazily, the first time we look in a new month.
// Trial credits and the free plan's sign-up credits never reset, and neither do bought
// packs (topupCredits): what is spent from a pack comes straight off that balance,
// so `used` only ever counts the plan's own credits and `limit` includes what is left of packs.
export async function currentUsage(userId) {
  let account = await prisma.user.findUnique({ where: { id: userId }, select: usageFields });
  if (!account) return null;
  // here too, not only at login: AI connectors, AI videos and other work come without one
  const plan = await getPlan(await enforceExpiry(account));
  const trial = trialState(account, plan);

  // the free plan's credits are given once, at sign-up: they never reset
  const oneTime = plan.code === TRIAL_PLAN;
  const now = new Date();
  if (!trial && !oneTime && (!account.usageResetAt || !sameMonth(new Date(account.usageResetAt), now))) {
    account = await prisma.user.update({
      where: { id: userId },
      data: { creditsUsed: 0, bonusCredits: 0, usageResetAt: now },
      select: usageFields,
    });
  }

  const topup = Math.max(account.topupCredits || 0, 0);
  const own = (plan.creditsPerMonth || 0) + (account.bonusCredits || 0);
  // more can be used than the plan has, after a bigger plan ended: that must not eat the bought credits
  const used = Math.min(account.creditsUsed || 0, own);
  const limit = own + topup;
  return {
    plan,
    trial,
    oneTime,
    topup,
    used,
    limit,
    remaining: Math.max(limit - used, 0),
  };
}

// Throws the message the user should see when they can't start new work.
// needCredits: false for things that don't use credits (renders, translations).
export async function assertCanProcess(userId, { needCredits = true } = {}) {
  const usage = await currentUsage(userId);
  if (usage.trial?.expired) {
    throw new HttpError(402, `Your ${usage.trial.days}-day free trial has ended. Choose a plan to keep creating captions.`);
  }
  if (needCredits && usage.used >= usage.limit) {
    const message = usage.trial
      ? `You've used all ${creditsInWords(usage.limit)} of your trial. Choose a plan to keep going.`
      : usage.oneTime
        ? `You've used your ${creditsInWords(usage.limit)}. Choose a plan to keep going.`
        : `You've used all ${creditsInWords(usage.limit)} of your ${usage.plan.name} plan this month. Buy extra credits on the Billing page, or wait for the reset on the 1st.`;
    throw new HttpError(402, message, { code: 'CREDITS' });
  }
  return usage;
}

// A paid plan past its expiry date goes back to free. Returns the plan code to use.
export async function enforceExpiry(user) {
  if (user.plan === 'free' || !user.planExpiresAt || new Date(user.planExpiresAt) > new Date()) return user.plan;
  // only if it still has ended: a renewal may have been paid for since `user` was read
  const { count } = await prisma.user.updateMany({ where: { id: user.id, planExpiresAt: { lte: new Date() } }, data: { plan: 'free', planExpiresAt: null, billingCycle: null } });
  if (count) return 'free';
  return (await prisma.user.findUnique({ where: { id: user.id }, select: { plan: true } }))?.plan || 'free';
}

// Adds one billing cycle to a date. 31 January + a month is the last day of February, not 3 March.
export function addCycle(from, cycle) {
  const d = new Date(from), day = d.getDate();
  if (cycle === 'yearly') d.setFullYear(d.getFullYear() + 1);
  else d.setMonth(d.getMonth() + 1);
  if (d.getDate() !== day) d.setDate(0);
  return d;
}

const MB = 1024 * 1024;

/** Biggest file anyone may upload, in bytes. Plans no longer limit the size of one file (only the
 *  storage left on the plan can stop it); what remains is the optional server-wide
 *  MAX_UPLOAD_SIZE_MB and S3's own 5 TB per-object limit. `plan` is unused, kept for callers. */
export function uploadLimitBytes(plan) {
  const serverMb = config.maxUploadMb > 0 ? config.maxUploadMb : S3_MAX_OBJECT_MB;
  return Math.min(serverMb, S3_MAX_OBJECT_MB) * MB;
}

/** What the upload dialog shows: the limit in MB, or 0 when it is effectively unlimited. */
export function uploadLimitMb(plan) {
  const mb = uploadLimitBytes(plan) / MB;
  return mb >= S3_MAX_OBJECT_MB ? 0 : mb;
}

// --- Storage -----------------------------------------------------------------

// A plan saved before storage existed uses the built-in default for its code (200 MB otherwise)
export function planStorageMb(plan) {
  if (plan.storageMb != null) return Math.max(Number(plan.storageMb) || 0, 0);
  return DEFAULT_PLANS.find((p) => p.code === plan.code)?.storageMb ?? 200;
}

export const storageLimitBytes = (plan) => planStorageMb(plan) * MB;

/** Bytes a user keeps in S3: the source video and preview copy of every project whose video has
 *  not expired, Studio media, Storage files and brand kit files. One object can back several of
 *  these (duplicated projects, a caption video used in the Studio, a Storage file imported into
 *  projects), so each object is counted once. */
export async function storageUsedBytes(userId) {
  const [projects, studio, files, brand] = await Promise.all([
    prisma.project.findMany({
      where: { userId, isExpired: false },
      select: { videoPath: true, sizeBytes: true, previewPath: true, previewSizeBytes: true },
    }),
    prisma.studioMedia.findMany({ where: { userId }, select: { key: true, size: true } }),
    prisma.storageFile.findMany({ where: { userId }, select: { key: true, size: true } }),
    prisma.brandAsset.aggregate({ where: { userId }, _sum: { size: true } }),
  ]);
  const objects = new Map();
  const add = (key, size) => key && objects.set(key, Math.max(objects.get(key) || 0, size || 0));
  for (const p of projects) {
    add(toKey(p.videoPath), p.sizeBytes);
    add(toKey(p.previewPath), p.previewSizeBytes);
  }
  for (const r of [...studio, ...files]) add(r.key, r.size);
  let total = brand._sum.size || 0;
  for (const size of objects.values()) total += size;
  return total;
}

/** { used, limit, remaining } in bytes for the user's current plan */
export async function storageUsage(userId, plan) {
  const used = await storageUsedBytes(userId);
  const limit = storageLimitBytes(plan);
  return { used, limit, remaining: Math.max(limit - used, 0) };
}

/**
 * Throws when adding `size` bytes would go over the plan's storage. The error carries the code
 * STORAGE_FULL with neededBytes / usedBytes / limitBytes, so the app can open the upgrade window
 * with a plan that fits already picked.
 */
export async function assertStorageFor(userId, plan, size) {
  const { used, limit } = await storageUsage(userId, plan);
  if (used + size <= limit) return;
  throw storageFullError(plan, { needed: size, used, limit });
}

export function storageFullError(plan, { needed, used, limit }) {
  const free = Math.max(limit - used, 0) / MB;
  const total = formatMb(planStorageMb(plan));
  return new HttpError(
    402,
    used >= limit
      ? `Your ${total} of storage on the ${plan.name} plan is full. Delete old files or upgrade for more space.`
      : `This file needs ${formatMb(needed / MB)} but only ${formatMb(free)} of your ${total} storage is free. Delete old files or upgrade for more space.`,
    { code: 'STORAGE_FULL', details: { neededBytes: needed, usedBytes: used, limitBytes: limit, plan: plan.code } },
  );
}

/** Hours a plan keeps source videos, or null to keep them until the user deletes them. */
export function retentionHours(plan) {
  if (plan.retentionDays === 0) return null;
  if (plan.retentionDays > 0) return plan.retentionDays * 24;
  return config.autoDeleteHours;
}
