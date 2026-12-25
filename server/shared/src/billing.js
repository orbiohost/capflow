// Plans, GST and the running-cost model. Shared so the admin panel can recalculate live
// while you edit, and the API stores exactly the same numbers.

export const RESOLUTIONS = ['720p', '1080p', 'original'];
export const TRIAL_PLAN = 'free';
export const BILLING_CYCLES = ['monthly', 'yearly'];
export const INVOICE_STATUSES = ['unpaid', 'paid', 'void', 'refunded'];
export const PAYMENT_METHODS = ['upi', 'bank_transfer', 'card', 'razorpay', 'cash', 'other'];

// Upload size limits are in MB; 0 means unlimited (bounded only by S3's 5 TB object limit).
// Plans no longer limit the size of one file: only the storage left on the plan can stop it.
// maxUploadMb stays in the data (0 everywhere) so older saved plans and clients still read it.
export const UNLIMITED_UPLOAD = 0;
export const S3_MAX_OBJECT_MB = 5 * 1024 * 1024;
export const isUnlimitedUpload = (mb) => !mb || Number(mb) <= 0;

/** 0 -> "Unlimited", 1024 -> "1 GB", 10240 -> "10 GB", 500 -> "500 MB" */
export function formatUploadLimit(mb) {
  if (isUnlimitedUpload(mb)) return 'Unlimited';
  return formatMb(mb);
}

/** Storage amounts: 200 -> "200 MB", 5120 -> "5 GB", 0.4 -> "0.4 MB" */
export function formatMb(mb) {
  const value = Number(mb) || 0;
  if (value >= 1024) {
    const gb = value / 1024;
    return `${Number.isInteger(gb) ? gb : gb.toFixed(1)} GB`;
  }
  return `${value < 10 ? Math.round(value * 10) / 10 : Math.round(value)} MB`;
}

// ---- credits: what everything costs a user ---
//
// One balance for everything the AI does. Worked out in docs/CREDITS-AND-LUNE-PLAN.md: a credit may
// cost us about 20 paise for AI and 23 paise for captions. What the AI Editor and the Assistant take
// is set in Admin -> AI Editor (server/api/src/lib/settings.js DEFAULT_AI_EDITOR).

/** Speech to text: 1 credit for every 6 seconds begun, 10 a minute. The worker has the same rule (framity_worker/db.py). */
export const CAPTION_CREDITS_PER_MINUTE = 10;
export const captionCredits = (seconds) => (seconds > 0 ? Math.max(1, Math.ceil((seconds * CAPTION_CREDITS_PER_MINUTE) / 60 - 1e-6)) : 0);
/** AI voice: characters for one credit, 5 credits for 1,000. */
export const VOICE_CHARS_PER_CREDIT = 200;
/** AI minutes, the unit before credits (until 2026-12), became ten credits each. */
export const CREDITS_PER_OLD_MINUTE = 10;

export const creditsInWords = (n) => `${Math.round(n).toLocaleString('en-IN')} credit${Math.round(n) === 1 ? '' : 's'}`;

// Prices are in INR and exclude GST. Yearly = 10x monthly (2 months free).
// The free plan is free forever, with creditsPerMonth given once at sign-up (it never resets).
// Giving it trialDays turns it into a time-limited trial again: creditsPerMonth for the whole trial.
// storageMb is how much video a user may keep in S3 at once (uploads + preview copies + Studio
// media). retentionDays: 0 keeps files until the user deletes them, N deletes source videos after N days.
// aiModels: "lite" = Lune Lite only, "all" = Lune High too. AI videos: with either.
export const DEFAULT_PLANS = [
  {
    // the code stays "free": it's what every account falls back to
    code: 'free',
    name: 'Free',
    category: 'Free',
    tagline: 'Try Framity on a few short clips',
    priceMonthly: 0,
    priceYearly: 0,
    creditsPerMonth: 50, // once, at sign-up: never resets
    aiModels: 'lite',
    trialDays: null, // set a number of days here to turn the free plan back into a time-limited trial
    storageMb: 200,
    retentionDays: 7,
    maxUploadMb: UNLIMITED_UPLOAD,
    maxResolution: '720p',
    watermark: true,
    transparentExport: false,
    features: ['50 free credits at sign-up', '200 MB storage', '720p HD export', 'All caption presets', 'No credit card required'],
    isActive: true,
    isFeatured: false,
    sortOrder: 0,
  },
  {
    code: 'mini',
    name: 'Mini',
    category: 'Hobby creators',
    tagline: 'For a reel or two every week',
    priceMonthly: 99,
    priceYearly: 990,
    creditsPerMonth: 200,
    aiModels: 'all',
    storageMb: 2 * 1024,
    retentionDays: 0,
    maxUploadMb: UNLIMITED_UPLOAD,
    maxResolution: '1080p',
    watermark: false,
    transparentExport: false,
    features: ['200 credits / month', '2 GB storage', '1080p Full HD export', 'No watermark', 'All caption presets'],
    isActive: true,
    isFeatured: false,
    sortOrder: 1,
  },
  {
    code: 'lite',
    name: 'Basic',
    category: 'New creators',
    tagline: 'For your first reels every week',
    priceMonthly: 199,
    priceYearly: 1990,
    creditsPerMonth: 450,
    aiModels: 'all',
    storageMb: 5 * 1024,
    retentionDays: 0,
    maxUploadMb: UNLIMITED_UPLOAD,
    maxResolution: '1080p',
    watermark: false,
    transparentExport: true,
    features: ['450 credits / month', '5 GB storage', '1080p Full HD export', 'No watermark', 'All caption presets', 'Transparent & green-screen export'],
    isActive: true,
    isFeatured: false,
    sortOrder: 2,
  },
  {
    // codes of their own: "starter" and "creator" are the old Plus and Pro, whose owners keep them
    // until their paid time ends, and migrate.js once turned the code "pro" into "creator"
    code: 'plus',
    name: 'Plus',
    category: 'Individual creators',
    tagline: 'For creators posting a few reels a week',
    priceMonthly: 399,
    priceYearly: 3990,
    creditsPerMonth: 950,
    aiModels: 'all',
    storageMb: 10 * 1024,
    retentionDays: 0,
    maxUploadMb: UNLIMITED_UPLOAD,
    maxResolution: 'original',
    watermark: false,
    transparentExport: true,
    features: ['950 credits / month', '10 GB storage', 'Up to 4K export', 'No watermark', 'Hindi / Hinglish / English translation', 'Transparent & green-screen export'],
    isActive: true,
    isFeatured: true,
    sortOrder: 3,
  },
  {
    code: 'pro27',
    name: 'Pro',
    category: 'Professional creators',
    tagline: 'For daily posting across channels',
    priceMonthly: 799,
    priceYearly: 7990,
    creditsPerMonth: 2000,
    aiModels: 'all',
    storageMb: 25 * 1024,
    retentionDays: 0,
    maxUploadMb: UNLIMITED_UPLOAD,
    maxResolution: 'original',
    watermark: false,
    transparentExport: true,
    features: ['2,000 credits / month', '25 GB storage', 'Original resolution (up to 4K)', 'No watermark', 'Transparent WebM & green screen', 'Custom saved presets', 'GST invoice'],
    isActive: true,
    isFeatured: false,
    sortOrder: 4,
  },
];

/** Plans that are no longer sold (2026-12). Whoever has one keeps it until the paid time ends. */
export const RETIRED_PLANS = ['starter', 'creator', 'business'];

/** May this plan use Lune High? A plan saved before the setting existed: all but Free. */
export const hasLuneHigh = (plan) => (plan?.aiModels ? plan.aiModels === 'all' : !!plan && plan.code !== TRIAL_PLAN);

// Extra credits a subscriber can buy on top of their plan (INR, excluding GST). They never expire and
// are spent only after the plan's own credits, so the monthly reset never touches them.
export const CREDIT_PACKS = [
  { code: 'cr100', credits: 100, price: 49 },
  { code: 'cr300', credits: 300, price: 129, isFeatured: true },
  { code: 'cr700', credits: 700, price: 279 },
];
export const findCreditPack = (code) => CREDIT_PACKS.find((p) => p.code === code) || null;

/** What one change by the Assistant usually takes, for "enough for ..." (measured; the exact price follows the work). */
export const USUAL_CHANGE = { lite: 4, high: 25 };

/**
 * What a number of credits is worth when all of them go to one thing. ai: prices in credits, from
 * GET /api/site (site.ai), or null while the AI Editor is off. high: may use Lune High.
 */
export const creditsWorth = (credits, ai, high = true) => ({
  captionMinutes: Math.floor(credits / CAPTION_CREDITS_PER_MINUTE),
  voiceChars: Math.floor(credits) * VOICE_CHARS_PER_CREDIT,
  cutouts: Math.floor(credits / 3),
  liteChanges: ai ? Math.floor(credits / USUAL_CHANGE.lite) : 0,
  highChanges: ai && high ? Math.floor(credits / USUAL_CHANGE.high) : 0,
  videos: ai && (high ? ai.video : ai.liteVideo) > 0 ? Math.floor(credits / (high ? ai.video : ai.liteVideo)) : 0,
});
export const planWorth = (plan, ai) => creditsWorth(plan.creditsPerMonth, ai, hasLuneHigh(plan));

const some = (n, one, many = `${one}s`) => `${n.toLocaleString('en-IN')} ${n === 1 ? one : many}`;
/** "95 minutes of captions, 237 small AI changes or 11 AI videos" */
export function worthInWords({ captionMinutes, liteChanges, videos }) {
  const parts = [some(captionMinutes, 'minute of captions', 'minutes of captions'), liteChanges > 0 && some(liteChanges, 'small AI change'), videos > 0 && some(videos, 'AI video')].filter(Boolean);
  return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} or ${parts.at(-1)}` : parts[0];
}

// What one minute of video costs us. Every number here can be changed in Admin -> Costs.
export const DEFAULT_COSTS = {
  usdToInr: 96,

  // Speech to text at Cueito (Wapi Core), and the share of minutes it does; the rest runs on Modal
  cueitoPerMinuteUsd: 0.0043,
  cueitoSharePct: 100,

  // Modal GPU (transcription). Studio runs on a T4 ($0.59/hr); Nova needs an L4 ($0.80/hr).
  gpuPerHourUsd: 0.59, // Studio engine GPU
  novaGpuPerHourUsd: 0.8, // Nova engine GPU
  novaSharePct: 30, // share of minutes transcribed with Nova
  gpuSecondsPerMinute: 8, // GPU time to transcribe one minute of video (T4 is a bit slower than L4)
  overheadSecondsPerJob: 40, // cold start + 20 s idle tail, shared out over each job
  avgVideoMinutes: 2, // average upload length, spreads the per-job overhead
  modalCpuMarkupPct: 15, // CPU + RAM Modal bills next to the GPU

  // S3 (ap-south-1)
  mbPerMinute: 60, // source video size for one minute
  egressMultiplier: 3, // times each MB leaves S3: editor preview, worker download, final download
  s3EgressPerGbUsd: 0.1093,
  s3StoragePerGbMonthUsd: 0.025,
  retentionHours: 48,

  // Fixed monthly bills, INR
  vpsMonthlyInr: 1500,
  databaseMonthlyInr: 0,
  otherMonthlyInr: 300, // domain, email, monitoring...

  // Payment gateway (Razorpay ~2% + 18% GST on that fee)
  gatewayFeePct: 2,
  gatewayFeeGstPct: 18,

  gstRate: 18,
  expectedUsagePct: 60, // how much of their quota a typical paying user actually uses
  targetMarginPct: 40,
};

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const num = (v, fallback = 0) => (Number.isFinite(Number(v)) ? Number(v) : fallback);

export function withCostDefaults(costs) {
  const out = { ...DEFAULT_COSTS };
  for (const key of Object.keys(DEFAULT_COSTS)) {
    if (costs && costs[key] !== undefined && costs[key] !== '') out[key] = num(costs[key], DEFAULT_COSTS[key]);
  }
  return out;
}

// INR cost of processing one minute of video, split by where the money goes
export function minuteCost(input) {
  const c = withCostDefaults(input);
  const gpuSeconds = c.gpuSecondsPerMinute + c.overheadSecondsPerJob / Math.max(c.avgVideoMinutes, 0.1);
  // blended hourly rate: most minutes go to Studio (T4), the rest to Nova (L4)
  const novaShare = Math.min(Math.max(c.novaSharePct, 0), 100) / 100;
  const gpuHourUsd = c.gpuPerHourUsd * (1 - novaShare) + c.novaGpuPerHourUsd * novaShare;
  const cueito = Math.min(Math.max(c.cueitoSharePct, 0), 100) / 100;
  const gpu = (gpuSeconds / 3600) * gpuHourUsd * (1 + c.modalCpuMarkupPct / 100) * c.usdToInr * (1 - cueito) + c.cueitoPerMinuteUsd * c.usdToInr * cueito;

  const gb = c.mbPerMinute / 1024;
  const egress = gb * c.egressMultiplier * c.s3EgressPerGbUsd * c.usdToInr;
  // source + rendered output, kept for the retention window
  const storage = gb * 2 * c.s3StoragePerGbMonthUsd * (c.retentionHours / 730) * c.usdToInr;

  return { gpu, egress, storage, total: gpu + egress + storage, gpuSeconds, gpuHourUsd };
}

// INR to keep a plan's full storage quota in S3 for one month (a trial only pays for its days)
export function storageMonthlyCost(plan, input) {
  const c = withCostDefaults(input);
  const gb = num(plan.storageMb) / 1024;
  const months = plan.trialDays ? num(plan.trialDays) / 30 : 1;
  return gb * c.s3StoragePerGbMonthUsd * c.usdToInr * months;
}

export function fixedMonthlyCost(input) {
  const c = withCostDefaults(input);
  return c.vpsMonthlyInr + c.databaseMonthlyInr + c.otherMonthlyInr;
}

// Share of the amount collected that the gateway keeps (it charges on the GST-inclusive total)
function gatewayRate(c) {
  return (1 + c.gstRate / 100) * (c.gatewayFeePct / 100) * (1 + c.gatewayFeeGstPct / 100);
}

// Monthly economics of one subscriber on a plan
export function planEconomics(plan, input, cycle = 'monthly') {
  const c = withCostDefaults(input);
  const perMinute = minuteCost(c).total;
  const price = cycle === 'yearly' ? num(plan.priceYearly) / 12 : num(plan.priceMonthly);
  const credits = num(plan.creditsPerMonth);

  const gst = price * (c.gstRate / 100);
  const gatewayFee = price * gatewayRate(c);
  const net = price - gatewayFee;
  const creditsCost = (credits / CAPTION_CREDITS_PER_MINUTE) * perMinute; // all on captions, the dearest use
  const storageCost = storageMonthlyCost(plan, c);
  const maxCost = creditsCost + storageCost;
  const expectedCost = maxCost * (c.expectedUsagePct / 100);

  const profitMax = net - maxCost;
  const profitExpected = net - expectedCost;
  const marginMax = price > 0 ? (profitMax / price) * 100 : null;
  const marginExpected = price > 0 ? (profitExpected / price) * 100 : null;

  // price that still leaves targetMarginPct when the whole quota is used
  const divisor = 1 - gatewayRate(c) - c.targetMarginPct / 100;
  const suggested = credits > 0 && divisor > 0 ? Math.ceil(maxCost / divisor / 100) * 100 - 1 : 0;

  return {
    price,
    gst,
    customerPays: price + gst,
    gatewayFee,
    net,
    creditsCost,
    storageCost,
    maxCost,
    expectedCost,
    profitMax,
    profitExpected,
    marginMax,
    marginExpected,
    suggestedMonthly: Math.max(suggested, 0),
    perMinute,
    perCredit: perMinute / CAPTION_CREDITS_PER_MINUTE,
  };
}

// Paying users needed to cover fixed bills, from the average expected profit of paid plans
export function breakEven(plans, input) {
  const paid = plans.filter((p) => num(p.priceMonthly) > 0 && p.isActive !== false);
  if (!paid.length) return null;
  const avgProfit = paid.reduce((sum, p) => sum + planEconomics(p, input).profitExpected, 0) / paid.length;
  if (avgProfit <= 0) return Infinity;
  return Math.ceil(fixedMonthlyCost(input) / avgProfit);
}

// --- GST -------------------------------------------------------------------

// GST state codes (first two digits of a GSTIN)
export const GST_STATES = [
  ['01', 'Jammu and Kashmir'],
  ['02', 'Himachal Pradesh'],
  ['03', 'Punjab'],
  ['04', 'Chandigarh'],
  ['05', 'Uttarakhand'],
  ['06', 'Haryana'],
  ['07', 'Delhi'],
  ['08', 'Rajasthan'],
  ['09', 'Uttar Pradesh'],
  ['10', 'Bihar'],
  ['11', 'Sikkim'],
  ['12', 'Arunachal Pradesh'],
  ['13', 'Nagaland'],
  ['14', 'Manipur'],
  ['15', 'Mizoram'],
  ['16', 'Tripura'],
  ['17', 'Meghalaya'],
  ['18', 'Assam'],
  ['19', 'West Bengal'],
  ['20', 'Jharkhand'],
  ['21', 'Odisha'],
  ['22', 'Chhattisgarh'],
  ['23', 'Madhya Pradesh'],
  ['24', 'Gujarat'],
  ['26', 'Dadra and Nagar Haveli and Daman and Diu'],
  ['27', 'Maharashtra'],
  ['29', 'Karnataka'],
  ['30', 'Goa'],
  ['31', 'Lakshadweep'],
  ['32', 'Kerala'],
  ['33', 'Tamil Nadu'],
  ['34', 'Puducherry'],
  ['35', 'Andaman and Nicobar Islands'],
  ['36', 'Telangana'],
  ['37', 'Andhra Pradesh'],
  ['38', 'Ladakh'],
  ['97', 'Other Territory'],
].map(([code, name]) => ({ code, name }));

export const stateName = (code) => GST_STATES.find((s) => s.code === code)?.name || '';

const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
export const isValidGstin = (gstin) => GSTIN_RE.test(String(gstin || '').toUpperCase());

// Same state -> CGST + SGST (half each). Different state -> IGST.
// With no customer state (most B2C buyers) the place of supply is the seller's state.
export function computeGst({ amount, discount = 0, gstRate = 18, sellerState, customerState }) {
  const taxableValue = round2(Math.max(num(amount) - num(discount), 0));
  const interState = !!customerState && !!sellerState && customerState !== sellerState;
  const tax = round2((taxableValue * num(gstRate)) / 100);

  let cgst = 0;
  let sgst = 0;
  let igst = 0;
  if (interState) {
    igst = tax;
  } else {
    cgst = round2(tax / 2);
    sgst = round2(tax - cgst);
  }
  return {
    amount: round2(amount),
    discount: round2(discount),
    taxableValue,
    gstRate: num(gstRate),
    cgst,
    sgst,
    igst,
    total: round2(taxableValue + tax),
    interState,
  };
}

// Indian financial year (April - March) as "26-27"
export function financialYear(date = new Date()) {
  const d = new Date(date);
  const start = d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1;
  return `${String(start).slice(-2)}-${String(start + 1).slice(-2)}`;
}

export function formatInr(n, decimals = 2) {
  return `₹${num(n).toLocaleString('en-IN', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}`;
}

// 1234.5 -> "One Thousand Two Hundred Thirty Four Rupees and Fifty Paise Only"
export function amountInWords(n) {
  const ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve',
    'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

  const twoDigits = (x) => (x < 20 ? ones[x] : `${tens[Math.floor(x / 10)]} ${ones[x % 10]}`.trim());
  const threeDigits = (x) => {
    const h = Math.floor(x / 100);
    const rest = x % 100;
    return [h ? `${ones[h]} Hundred` : '', rest ? twoDigits(rest) : ''].filter(Boolean).join(' ');
  };

  const rupees = Math.floor(num(n));
  const paise = Math.round((num(n) - rupees) * 100);

  // Indian grouping: crore, lakh, thousand, hundred
  const parts = [];
  const crore = Math.floor(rupees / 10000000);
  const lakh = Math.floor((rupees % 10000000) / 100000);
  const thousand = Math.floor((rupees % 100000) / 1000);
  const rest = rupees % 1000;
  if (crore) parts.push(`${threeDigits(crore)} Crore`);
  if (lakh) parts.push(`${twoDigits(lakh)} Lakh`);
  if (thousand) parts.push(`${twoDigits(thousand)} Thousand`);
  if (rest) parts.push(threeDigits(rest));

  let words = `${parts.join(' ') || 'Zero'} Rupees`;
  if (paise) words += ` and ${twoDigits(paise)} Paise`;
  return `${words} Only`;
}
