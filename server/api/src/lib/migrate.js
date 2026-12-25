import { CREDITS_PER_OLD_MINUTE, DEFAULT_PLANS, RETIRED_PLANS } from '@framity/shared';
import { config } from '../config.js';
import { prisma } from '../db.js';
import { grantId } from './accounts.js';
import { clearPlanCache, listPlans, trialEndFor } from './plans.js';

// Accounts created before plans/billing existed lack the new fields. Fill them in once at
// startup so filters like status = "active" match them too. Cheap when nothing is missing.
export async function migrate() {
  // The change to credits may only be made by the released server, or on a database of this computer:
  // a developer's API can be connected to the live database, whose server still counts in minutes.
  const toCredits = config.isProd || /^mongodb:\/\/(localhost|127\.0\.0\.1)[:/]/.test(process.env.DATABASE_URL || '');
  if (toCredits) await minutesToCredits(); // first: everything below reads credits
  const steps = [
    prisma.user.updateMany({ where: { status: { isSet: false } }, data: { status: 'active' } }),
    prisma.user.updateMany({ where: { bonusCredits: { isSet: false } }, data: { bonusCredits: 0 } }),
    // the old "pro" tier became Creator Pro
    prisma.user.updateMany({ where: { plan: 'pro' }, data: { plan: 'creator' } }),
  ];
  const [status, bonus, pro] = await Promise.all(steps);
  if (status.count || bonus.count || pro.count) {
    console.log(`migrate: updated ${status.count + bonus.count} user fields, moved ${pro.count} pro users to creator`);
  }
  await listPlans(); // creates the default plans on a fresh database
  if (config.isProd) await rememberGrants();

  await raiseUploadLimits();
  await addStoragePlans();
  await endFreeTrial();
  await openTransparentExport();
  await starterTo4k();
  await renamePlans();
  await featurePlus();
  await removeUploadLimits();
  await addMiniPlan();
  if (toCredits) await newPlans();

  // free accounts from before trials existed get a full trial from today instead of being cut off
  const trialEndsAt = await trialEndFor();
  if (trialEndsAt) {
    const given = await prisma.user.updateMany({
      where: { plan: 'free', trialEndsAt: { isSet: false } },
      data: { trialEndsAt, creditsUsed: 0, usageResetAt: new Date() },
    });
    if (given.count) console.log(`migrate: started a trial for ${given.count} existing free account(s)`);
  }
}

// Everybody who already has an account had their free credits (lib/accounts.js). Once.
async function rememberGrants() {
  if (await prisma.freeGrant.count()) return;
  const users = await prisma.user.findMany({ select: { email: true } });
  const ids = [...new Set(users.map((u) => grantId(u.email)))];
  if (ids.length) await prisma.freeGrant.createMany({ data: ids.map((id) => ({ id })) });
  console.log(`migrate: remembered the free credits of ${ids.length} address(es)`);
}

// Plans gained storage quotas, and the line-up was re-priced around them (new ₹199 Lite plan,
// minutes re-tuned for ~40% margin). Built-in plans saved before that (no storageMb yet) get the
// new spec once; a plan the admin creates or edits afterwards is never touched again.
async function addStoragePlans() {
  const old = await prisma.plan.findMany({ where: { storageMb: { isSet: false } } });
  let updated = 0;
  for (const plan of old) {
    const fresh = DEFAULT_PLANS.find((p) => p.code === plan.code);
    if (fresh) {
      const { code, ...spec } = fresh;
      await prisma.plan.update({ where: { id: plan.id }, data: spec });
    } else {
      // an admin-made plan: give it storage in line with its upload limit, and keep its files
      await prisma.plan.update({ where: { id: plan.id }, data: { storageMb: Math.max(plan.maxUploadMb || 0, 1024) * 5, retentionDays: 0 } });
    }
    updated += 1;
  }
  let created = 0;
  // only during this one upgrade, so a plan the admin deletes later doesn't come back
  for (const plan of old.length ? DEFAULT_PLANS : []) {
    if (await prisma.plan.findUnique({ where: { code: plan.code } })) continue;
    await prisma.plan.create({ data: plan }).catch(() => {});
    created += 1;
  }
  if (updated || created) {
    clearPlanCache();
    console.log(`migrate: added storage to ${updated} plan(s), created ${created} new plan(s)`);
  }
}

// The 7-day "Free Trial" became a plain Free plan (2 minutes once at sign-up, no end date). The built-in
// trial plan gets the new spec once; after that it is named "Free" and never matches again.
// Its users' trial dates stop mattering: with no trialDays, nothing reads them.
async function endFreeTrial() {
  const free = await prisma.plan.findUnique({ where: { code: 'free' } });
  if (!free || free.name !== 'Free Trial') return;
  const { code, ...spec } = DEFAULT_PLANS.find((p) => p.code === 'free');
  await prisma.plan.update({ where: { code: 'free' }, data: spec });
  // what was used already still counts: the free credits are a one-time credit, so nobody gets a top-up
  clearPlanCache();
  console.log('migrate: free trial is now a free plan with one-time credits');
}

// Upload limits were raised (free 1 GB, starter 10 GB, creator & business unlimited). Plans still
// on an old built-in default get the new one, plus a matching feature line. A plan the admin
// already changed keeps its value, and once updated a plan never matches again.
const OLD_UPLOAD_DEFAULTS = { free: 100, starter: 200, creator: 500, business: 1024 };
const UPLOAD_FEATURE = /(\d+(\.\d+)?\s*(MB|GB)\s+uploads?|unlimited upload size)/i;

async function raiseUploadLimits() {
  const plans = await prisma.plan.findMany({ where: { code: { in: Object.keys(OLD_UPLOAD_DEFAULTS) } } });
  let updated = 0;
  for (const plan of plans) {
    const fresh = DEFAULT_PLANS.find((p) => p.code === plan.code);
    if (!fresh || plan.maxUploadMb !== OLD_UPLOAD_DEFAULTS[plan.code]) continue;
    const line = fresh.features.find((f) => UPLOAD_FEATURE.test(f));
    const others = (plan.features || []).filter((f) => !UPLOAD_FEATURE.test(f));
    // the upload line goes second, right after the minutes
    const features = line ? [...others.slice(0, 1), line, ...others.slice(1)].slice(0, 15) : plan.features;
    await prisma.plan.update({ where: { code: plan.code }, data: { maxUploadMb: fresh.maxUploadMb, features } });
    updated += 1;
  }
  if (updated) {
    clearPlanCache();
    console.log(`migrate: raised the upload limit on ${updated} plan(s)`);
  }
}

// Transparent, green-screen and captions-only exports moved down from Creator Pro to Lite and up.
// Lite / Starter plans still on the old default get the flag and a feature line. The line is the
// marker: if the admin turns the flag off again later, the plan is left alone.
const TRANSPARENT_FEATURE = /transparent/i;

async function openTransparentExport() {
  const plans = await prisma.plan.findMany({ where: { code: { in: ['lite', 'starter'] }, transparentExport: false } });
  let updated = 0;
  for (const plan of plans) {
    if ((plan.features || []).some((f) => TRANSPARENT_FEATURE.test(f))) continue;
    const features = [...(plan.features || []), 'Transparent & green-screen export'].slice(0, 15);
    await prisma.plan.update({ where: { code: plan.code }, data: { transparentExport: true, features } });
    updated += 1;
  }
  if (updated) {
    clearPlanCache();
    console.log(`migrate: turned on transparent export for ${updated} plan(s)`);
  }
}

// 4K (original resolution) export moved down from Creator Pro to Starter. A Starter plan still on
// 1080p with its old "1080p" feature line gets the change; the rewritten line is the marker, so a
// plan the admin later sets back to 1080p is left alone.
const RES_1080_FEATURE = /1080p/i;

async function starterTo4k() {
  const plan = await prisma.plan.findUnique({ where: { code: 'starter' } });
  if (!plan || plan.maxResolution !== '1080p') return;
  const features = plan.features || [];
  if (!features.some((f) => RES_1080_FEATURE.test(f))) return;
  await prisma.plan.update({
    where: { code: 'starter' },
    data: { maxResolution: 'original', features: features.map((f) => (RES_1080_FEATURE.test(f) ? 'Up to 4K export' : f)) },
  });
  clearPlanCache();
  console.log('migrate: starter plan now exports up to 4K');
}

// The paid plans got shorter names (Lite -> Basic, Starter -> Plus, Creator Pro -> Pro). Codes stay,
// and invoices keep the name they were issued with. Only a plan still on its old built-in name changes.
const OLD_NAMES = { lite: ['Lite', 'Basic'], starter: ['Starter', 'Plus'], creator: ['Creator Pro', 'Pro'] };

async function renamePlans() {
  let renamed = 0;
  for (const [code, [from, to]] of Object.entries(OLD_NAMES)) {
    const fresh = DEFAULT_PLANS.find((p) => p.code === code);
    const { count } = await prisma.plan.updateMany({ where: { code, name: from }, data: { name: to, ...(fresh ? { tagline: fresh.tagline } : {}) } });
    renamed += count;
  }
  if (renamed) {
    clearPlanCache();
    console.log(`migrate: renamed ${renamed} plan(s)`);
  }
}

// The highlighted plan on the pricing page moved from Pro to Plus. Runs once (a Setting row marks
// it), so featuring another plan in Admin -> Plans afterwards sticks.
async function featurePlus() {
  const marker = 'migration:featured-plus';
  if (await prisma.setting.findUnique({ where: { id: marker } })) return;
  const plus = await prisma.plan.findUnique({ where: { code: 'starter' } });
  if (plus) { // (a fresh database has the new Plus, which is highlighted already)
    await prisma.plan.updateMany({ where: { isFeatured: true }, data: { isFeatured: false } });
    await prisma.plan.update({ where: { code: 'starter' }, data: { isFeatured: true } });
    clearPlanCache();
    console.log('migrate: Plus is now the highlighted plan');
  }
  await prisma.setting.create({ data: { id: marker, value: new Date().toISOString() } });
}

// A ₹99 Mini plan (20 min, 2 GB, 1080p, no watermark) went in under Basic. Runs once (a Setting
// row marks it), so a Mini the admin deletes or edits later stays that way. Its sortOrder ties with
// Basic on an older database; plans with the same sortOrder list by price, so Mini still comes first.
async function addMiniPlan() {
  const marker = 'migration:mini-plan';
  if (await prisma.setting.findUnique({ where: { id: marker } })) return;
  if (!(await prisma.plan.findUnique({ where: { code: 'mini' } }))) {
    await prisma.plan.create({ data: DEFAULT_PLANS.find((p) => p.code === 'mini') }).catch(() => {});
    clearPlanCache();
    console.log('migrate: added the ₹99 Mini plan');
  }
  await prisma.setting.create({ data: { id: marker, value: new Date().toISOString() } });
}

// Plans stopped limiting the size of one file: only the storage left can stop an upload. Runs once
// (a Setting row marks it): every saved plan gets maxUploadMb 0 and loses its "2 GB uploads" /
// "Unlimited upload size" feature line, which no longer means anything.
async function removeUploadLimits() {
  const marker = 'migration:no-upload-limit';
  if (await prisma.setting.findUnique({ where: { id: marker } })) return;
  const plans = await prisma.plan.findMany();
  let updated = 0;
  for (const plan of plans) {
    const features = (plan.features || []).filter((f) => !UPLOAD_FEATURE.test(f));
    if (plan.maxUploadMb === 0 && features.length === (plan.features || []).length) continue;
    await prisma.plan.update({ where: { id: plan.id }, data: { maxUploadMb: 0, features } });
    updated += 1;
  }
  if (updated) {
    clearPlanCache();
    console.log(`migrate: removed the file size limit from ${updated} plan(s)`);
  }
  await prisma.setting.create({ data: { id: marker, value: new Date().toISOString() } });
}

// AI minutes became credits: ten for each (docs/CREDITS-AND-LUNE-PLAN.md). Documents get the new fields
// next to the old ones, which nothing reads any more. Rounded in the user's favour. A document that has
// the new field is left alone, so this may run at every start, and a second server can't do it twice.
async function minutesToCredits() {
  const times = (field, round) => ({ [round]: { $round: [{ $multiply: [{ $ifNull: [`$${field}`, 0] }, CREDITS_PER_OLD_MINUTE] }, 4] } });
  const convert = async (collection, marker, fields) => {
    const { nModified = 0 } = await prisma.$runCommandRaw({ update: collection, updates: [{ q: { [marker]: { $exists: false } }, u: [{ $set: fields }], multi: true }] });
    if (nModified) console.log(`migrate: ${collection}: minutes of ${nModified} row(s) are credits now`);
  };
  await convert('User', 'creditsUsed', { creditsUsed: times('monthlyUsageMinutes', '$floor'), bonusCredits: times('bonusMinutes', '$ceil'), topupCredits: times('topupMinutes', '$ceil') });
  await convert('Plan', 'creditsPerMonth', { creditsPerMonth: { $toInt: times('minutesPerMonth', '$ceil') } });
  await convert('UsageEvent', 'credits', { credits: times('minutes', '$ceil') });
  await convert('Payment', 'credits', { credits: times('minutes', '$ceil') });
  await convert('AiEdit', 'credits', { credits: times('minutes', '$ceil') });
  await convert('AiRequest', 'credits', { credits: times('minutes', '$ceil') });
}

const MINUTES_FEATURE = /\b(minutes?|min)\b/i;

// The plans of 2027: Free, Mini and Basic in credits, new Plus (₹399) and Pro (₹799) with codes of their
// own, the old Plus, Pro and Business no longer sold. Runs once (a Setting row marks it), so what an
// admin changes afterwards stays.
async function newPlans() {
  const marker = 'migration:credit-plans';
  if (await prisma.setting.findUnique({ where: { id: marker } })) return;
  for (const spec of DEFAULT_PLANS) {
    const old = await prisma.plan.findUnique({ where: { code: spec.code } });
    if (!old) await prisma.plan.create({ data: spec });
    else {
      const line = spec.features.find((f) => /credits/i.test(f));
      const features = [line, ...(old.features || []).filter((f) => !MINUTES_FEATURE.test(f) && !/credits/i.test(f))];
      await prisma.plan.update({ where: { code: spec.code }, data: { creditsPerMonth: spec.creditsPerMonth, aiModels: spec.aiModels, priceMonthly: spec.priceMonthly, priceYearly: spec.priceYearly, sortOrder: spec.sortOrder, isFeatured: spec.isFeatured, isActive: true, features } });
    }
  }
  for (const plan of await prisma.plan.findMany({ where: { code: { in: RETIRED_PLANS } } })) {
    const features = [`${plan.creditsPerMonth.toLocaleString('en-IN')} credits / month`, ...(plan.features || []).filter((f) => !MINUTES_FEATURE.test(f))];
    await prisma.plan.update({ where: { code: plan.code }, data: { isActive: false, isFeatured: false, aiModels: 'all', features } });
  }
  // the prices of the AI Editor are credits now (new names, so saved ones don't count), and nobody gets a free AI video
  const read = async (id) => { const row = await prisma.setting.findUnique({ where: { id } }); try { return row && JSON.parse(row.value); } catch { return null; } };
  const keep = (id, value) => prisma.setting.update({ where: { id }, data: { value: JSON.stringify(value) } });
  const ai = await read('aiEditor'), costs = await read('costs');
  if (ai) await keep('aiEditor', { ...ai, freeVideos: 0 });
  if (Number(costs?.usdToInr) === 88) await keep('costs', { ...costs, usdToInr: 96 }); // the old default; the rupee was at 95.89 in September 2026
  clearPlanCache();
  await prisma.setting.create({ data: { id: marker, value: new Date().toISOString() } });
  console.log('migrate: the plans are in credits, with the new Plus and Pro');
}
