import { withCostDefaults } from '@framity/shared';
import { prisma } from '../db.js';
import { currentModel } from './cueito.js';
import { badRequest } from './errors.js';

// Seller details printed on invoices. Fill them in from Admin -> Settings.
export const DEFAULT_BILLING = {
  legalName: 'Framity',
  tradeName: '',
  gstin: '',
  state: '', // GST state code of the business, decides CGST+SGST vs IGST
  address: '',
  email: '',
  phone: '',
  pan: '',
  invoicePrefix: 'CF',
  sac: '998319', // other IT services; confirm the right SAC with your CA
  gstRate: 18,
  gstRegistered: true,
  bankDetails: '',
  terms: 'This is a computer generated invoice.',
};

async function read(key) {
  const row = await prisma.setting.findUnique({ where: { id: key } });
  if (!row) return {};
  try {
    return JSON.parse(row.value);
  } catch {
    return {};
  }
}

async function write(key, value) {
  const json = JSON.stringify(value);
  await prisma.setting.upsert({ where: { id: key }, update: { value: json }, create: { id: key, value: json } });
  return value;
}

export async function getBilling() {
  return { ...DEFAULT_BILLING, ...(await read('billing')) };
}

export async function saveBilling(values) {
  const next = { ...(await getBilling()) };
  for (const key of Object.keys(DEFAULT_BILLING)) {
    if (values[key] === undefined) continue;
    next[key] = typeof DEFAULT_BILLING[key] === 'string' ? String(values[key] ?? '').slice(0, 1000) : values[key];
  }
  next.gstRate = Math.min(Math.max(Number(next.gstRate) || 0, 0), 28);
  next.gstRegistered = next.gstRegistered !== false;
  next.invoicePrefix = next.invoicePrefix.replace(/[^A-Za-z0-9-]/g, '').slice(0, 6) || 'INV';
  next.gstin = next.gstin.toUpperCase().trim();
  return write('billing', next);
}

export async function getCosts() {
  return withCostDefaults(await read('costs'));
}

export async function saveCosts(values) {
  return write('costs', withCostDefaults(values));
}

// Admin -> Transcription: which speech service runs, read by the worker at the start of every job
// (server/worker/framity_worker/transcription.py load_settings; keep the two in step).
export const DEFAULT_TRANSCRIPTION = {
  provider: 'wapi', // 'wapi' (Cueito hosted API) | 'modal' (our GPU engines): which one runs first
  fallback: true, // when it fails, the other one takes over
  wapiModel: '', // Cueito model id; empty = CUEITO_MODEL from server/.env (wapi-core)
  modalEngine: 'user', // 'user' = the engine the uploader picked | 'studio' | 'nova' for everyone
  parallel: 4, // WAPI pieces sent at once (1-8); 1 = one by one, each with the previous text as context
};

export async function getTranscription() {
  return cleanTranscription(await read('transcription'));
}

function cleanTranscription(values = {}) {
  const v = { ...DEFAULT_TRANSCRIPTION, ...values };
  const parallel = Math.round(Number(v.parallel));
  return {
    provider: oneOf(v.provider, ['wapi', 'modal'], DEFAULT_TRANSCRIPTION.provider),
    fallback: v.fallback !== false,
    wapiModel: currentModel(String(v.wapiModel ?? '').trim().replace(/[^\w.:-]/g, '').slice(0, 64)),
    modalEngine: oneOf(v.modalEngine, ['user', 'studio', 'nova'], 'user'),
    parallel: Number.isFinite(parallel) ? Math.min(8, Math.max(1, parallel)) : DEFAULT_TRANSCRIPTION.parallel,
  };
}

export async function saveTranscription(values) {
  const next = cleanTranscription({ ...(await getTranscription()), ...(values || {}) });
  return write('transcription', next);
}

/** What the worker found when it last started (see worker main.check_engines), or null. */
export async function getTranscriptionStatus() {
  const status = await read('transcriptionStatus');
  return Object.keys(status).length ? status : null;
}

// Admin -> AI Editor (lib/ai). Off until an admin turns it on; admins can always use it, to try it out.
/** The only model of Google's that is used, for everything. Not a setting: an old name that was saved can't bring another one back. */
export const GOOGLE_MODEL = 'gemini-3.8-flash';

export const DEFAULT_AI_EDITOR = {
  enabled: false,
  emails: [], // accounts that have it while it is off for everybody
  // The two models users see, in the Assistant and in the AI Editor. Lune Lite is Cueito's "lune" (lib/ai/lune.js); any other name here
  // means Google's model. Lune High is Google's (lib/ai/gemini.js), for plans with aiModels "all". Google's also looks at the files, and
  // at the pictures of a Lune Lite video, and stands in when Cueito is away.
  liteModel: 'lune',
  dailyDollars: 20, // no new videos for the rest of the day (UTC) once this much is spent
  // prices in credits
  videoCredits: 80,
  versionCredits: 50, // another version of a video
  replanCredits: 40, // another plan, after the free ones
  sceneCredits: 12, // one scene of a plan again, after the free ones
  // the same with Lune Lite, which is on every plan
  liteVideoCredits: 40,
  liteVersionCredits: 25,
  liteReplanCredits: 5,
  liteSceneCredits: 2,
  freeReplans: 1, // per video
  freeScenes: 3, // per video
  freeVideos: 0, // per account, on every plan
  // the Assistant in the Studio is paid by use (lib/ai/credits.js)
  rupeesPerCredit: 0.2, // what one credit may cost us
  requestCredits: 100, // the most one request takes with Lune High
  askCredits: 40, // it asks before it takes more than this
  liteCredits: 8, // the most one request takes with Lune Lite
  userDailyDollars: 1.5, // the most one user's requests cost us in a day (UTC)
  // dollars per million tokens: read, read again (Google's discount; Cueito has none), written
  liteIn: 0.2, liteAgain: 0.2, liteOut: 0.2,
  googleIn: 1.5, googleAgain: 0.15, googleOut: 7.5, // gemini-3.8-flash from 1 January 2027 (half of it until then)
};
const AI_PRICES = ['liteIn', 'liteAgain', 'liteOut', 'googleIn', 'googleAgain', 'googleOut'];

export async function getAiEditor() {
  return cleanAiEditor(await read('aiEditor'));
}

function cleanAiEditor(values = {}) {
  const v = { ...DEFAULT_AI_EDITOR, ...values };
  const number = (k, max) => (Number.isFinite(Number(v[k])) && v[k] !== '' && v[k] !== null ? Math.min(max, Math.max(0, Number(v[k]))) : DEFAULT_AI_EDITOR[k]);
  return {
    enabled: v.enabled === true,
    emails: [...new Set((Array.isArray(v.emails) ? v.emails : String(v.emails || '').split(/[\s,;]+/)).map((e) => String(e).trim().toLowerCase()).filter((e) => e.includes('@')))].slice(0, 500),
    liteModel: String(v.liteModel || 'lune').trim() === 'lune' ? 'lune' : GOOGLE_MODEL,
    dailyDollars: number('dailyDollars', 10_000),
    ...Object.fromEntries(['videoCredits', 'versionCredits', 'replanCredits', 'sceneCredits', 'liteVideoCredits', 'liteVersionCredits', 'liteReplanCredits', 'liteSceneCredits'].map((k) => [k, Math.round(number(k, 10_000))])),
    freeReplans: Math.round(number('freeReplans', 100)), freeScenes: Math.round(number('freeScenes', 100)), freeVideos: Math.round(number('freeVideos', 100)),
    rupeesPerCredit: Math.max(0.01, number('rupeesPerCredit', 100)),
    ...Object.fromEntries(['requestCredits', 'askCredits', 'liteCredits'].map((k) => [k, Math.max(1, Math.round(number(k, 1000)))])),
    userDailyDollars: number('userDailyDollars', 1000),
    ...Object.fromEntries(AI_PRICES.map((k) => [k, number(k, 1000)])),
  };
}

/** Whether this account has the AI Editor and the Assistant. Admins always do. */
export const aiEditorFor = (user, settings) => !!user && (settings.enabled || user.role === 'admin' || settings.emails.includes(String(user.email).toLowerCase()));

export async function saveAiEditor(values) {
  return write('aiEditor', cleanAiEditor({ ...(await getAiEditor()), ...(values || {}) }));
}

// Admin -> Website: what visitors see on the public site, and who can join. Grouped by section so
// new options slot in as more fields (or more sections) without a schema change.
export const DEFAULT_SITE = {
  hero: {
    videoUrl: '', // direct link to an .mp4/.webm played inside the hero phone; empty = caption demo only
    posterUrl: '', // optional still shown while the video loads
    showCaptions: true, // keep the animated template captions on top of the video
  },
  // a one-line bar at the top of every page (news, downtime, a launch)
  announcement: {
    enabled: false,
    message: '',
    linkLabel: '',
    linkUrl: '',
    tone: 'info', // info | success | warning
    audience: 'everyone', // everyone | visitors (signed out) | members (signed in)
  },
  // the countdown strip + discounted price on one plan card (display only: checkout charges the plan price)
  offer: {
    enabled: true,
    label: 'Black Friday offer',
    planCode: 'lite',
    cycle: 'yearly',
    price: 999, // rupees, excl. GST
    endsAt: '2026-12-01T23:59:59+05:30',
  },
  signups: {
    open: true,
    closedMessage: 'New sign-ups are paused for now. Please check back soon.',
  },
};

const cleanUrl = (value) => {
  const url = String(value ?? '').trim().slice(0, 2000);
  if (!url) return '';
  // only plain web links: no javascript:, data: and the like
  if (!/^https?:\/\/[^\s]+$/i.test(url)) throw badRequest('Links must start with http:// or https://');
  return url;
};
// same-site paths ("/pricing") are fine for the announcement link too
const cleanLink = (value) => {
  const v = String(value ?? '').trim();
  if (!v) return '';
  if (/^\/(?!\/)[^\s]*$/.test(v)) return v.slice(0, 500);
  return cleanUrl(v);
};
const text = (value, max) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const oneOf = (value, list, fallback) => (list.includes(value) ? value : fallback);

// the public site asks on every visit, so keep it in memory until an admin saves
let siteCache = null;

const merge = (saved = {}) =>
  Object.fromEntries(Object.entries(DEFAULT_SITE).map(([k, def]) => [k, { ...def, ...(saved[k] || {}) }]));

export async function getSite() {
  if (siteCache) return siteCache;
  siteCache = merge(await read('site'));
  return siteCache;
}

export async function saveSite(values) {
  const cur = await getSite();
  const pick = (k) => ({ ...cur[k], ...(values?.[k] || {}) });
  const hero = pick('hero');
  const ann = pick('announcement');
  const offer = pick('offer');
  const signups = pick('signups');

  if (ann.enabled && !text(ann.message, 200)) throw badRequest('Write the announcement message, or turn the announcement off');
  const endsAt = new Date(offer.endsAt);
  if (offer.enabled && Number.isNaN(endsAt.getTime())) throw badRequest('The offer needs a valid end date');
  const price = Math.round(Number(offer.price));
  if (offer.enabled && !(price > 0)) throw badRequest('The offer price must be more than ₹0');

  const next = {
    hero: {
      videoUrl: cleanUrl(hero.videoUrl),
      posterUrl: cleanUrl(hero.posterUrl),
      showCaptions: hero.showCaptions !== false,
    },
    announcement: {
      enabled: !!ann.enabled,
      message: text(ann.message, 200),
      linkLabel: text(ann.linkLabel, 40),
      linkUrl: cleanLink(ann.linkUrl),
      tone: oneOf(ann.tone, ['info', 'success', 'warning'], 'info'),
      audience: oneOf(ann.audience, ['everyone', 'visitors', 'members'], 'everyone'),
    },
    offer: {
      enabled: !!offer.enabled,
      label: text(offer.label, 40) || 'Limited-time offer',
      planCode: text(offer.planCode, 40) || 'lite',
      cycle: oneOf(offer.cycle, ['monthly', 'yearly'], 'yearly'),
      price: price > 0 ? price : DEFAULT_SITE.offer.price,
      endsAt: Number.isNaN(endsAt.getTime()) ? DEFAULT_SITE.offer.endsAt : endsAt.toISOString(),
    },
    signups: {
      open: signups.open !== false,
      closedMessage: text(signups.closedMessage, 200) || DEFAULT_SITE.signups.closedMessage,
    },
  };
  await write('site', next);
  siteCache = next;
  return next;
}
