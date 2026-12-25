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

// Prices are in INR and exclude GST. Yearly = 10x monthly (2 months free).
// The free plan is free forever, with a one-time credit of minutesPerMonth at sign-up (it never
// resets). Giving it trialDays turns it into a time-limited
// trial again: trialDays from sign-up, minutesPerMonth for the whole trial.
// storageMb is how much video a user may keep in S3 at once (uploads + preview copies + Studio
// media). retentionDays: 0 keeps files until the user deletes them, N deletes source videos after N days.
// Minutes and storage were picked so each paid plan keeps ~40% margin even when a user burns the
// whole quota and fills their storage, using DEFAULT_COSTS below (₹2.22 per video minute,
// ₹2.20 per GB-month). Re-check them in Admin -> Costs when your bills change.
export const DEFAULT_PLANS = [
  {
    // the code stays "free": it's what every account falls back to
    code: 'free',
    name: 'Free',
    category: 'Free',
    tagline: 'Try Framity on a few short clips',
    priceMonthly: 0,
    priceYearly: 0,
    minutesPerMonth: 2, // a one-time credit at sign-up: never resets
    trialDays: null, // set a number of days here to turn the free plan back into a time-limited trial
    storageMb: 200,
    retentionDays: 7,
    maxUploadMb: UNLIMITED_UPLOAD,
    maxResolution: '720p',
    watermark: true,
    transparentExport: false,
    features: ['2 free minutes at sign-up', '200 MB storage', '720p HD export', 'All caption presets', 'No credit card required'],
    isActive: true,
    isFeatured: false,
    sortOrder: 0,
  },
  {
    // the cheapest way to lose the watermark and get 1080p. At full use it costs us ~₹49
    // (20 min x ₹2.22 + 2 GB x ₹2.20) against ₹96 left after the gateway: ~48% margin.
    // Transparent export stays on Basic and up, so ₹199 is still worth the step up.
    code: 'mini',
    name: 'Mini',
    category: 'Hobby creators',
    tagline: 'For a reel or two every week',
    priceMonthly: 99,
    priceYearly: 990,
    minutesPerMonth: 20,
    storageMb: 2 * 1024,
    retentionDays: 0,
    maxUploadMb: UNLIMITED_UPLOAD,
    maxResolution: '1080p',
    watermark: false,
    transparentExport: false,
    features: ['20 minutes / month', '2 GB storage', '1080p Full HD export', 'No watermark', 'All caption presets'],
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
    minutesPerMonth: 45,
    storageMb: 5 * 1024,
    retentionDays: 0,
    maxUploadMb: UNLIMITED_UPLOAD,
    maxResolution: '1080p',
    watermark: false,
    transparentExport: true,
    features: ['45 minutes / month', '5 GB storage', '1080p Full HD export', 'No watermark', 'All caption presets', 'Transparent & green-screen export'],
    isActive: true,
    isFeatured: false,
    sortOrder: 2,
  },
  {
    code: 'starter',
    name: 'Plus',
    category: 'Individual creators',
    tagline: 'For creators posting a few reels a week',
    priceMonthly: 499,
    priceYearly: 4990,
    minutesPerMonth: 100,
    storageMb: 20 * 1024,
    retentionDays: 0,
    maxUploadMb: UNLIMITED_UPLOAD,
    maxResolution: 'original',
    watermark: false,
    transparentExport: true,
    features: ['100 minutes / month', '20 GB storage', 'Up to 4K export', 'No watermark', 'Both speech engines', 'Hindi / Hinglish / English translation', 'Transparent & green-screen export'],
    isActive: true,
    isFeatured: true,
    sortOrder: 3,
  },
  {
    code: 'creator',
    name: 'Pro',
    category: 'Professional creators',
    tagline: 'For daily posting across channels',
    priceMonthly: 1299,
    priceYearly: 12990,
    minutesPerMonth: 280,
    storageMb: 50 * 1024,
    retentionDays: 0,
    maxUploadMb: UNLIMITED_UPLOAD,
    maxResolution: 'original',
    watermark: false,
    transparentExport: true,
    features: ['280 minutes / month', '50 GB storage', 'Original resolution (up to 4K)', 'No watermark', 'Transparent WebM & green screen', 'Custom saved presets'],
    isActive: true,
    isFeatured: false,
    sortOrder: 4,
  },
  {
    code: 'business',
    name: 'Business',
    category: 'Agencies & teams',
    tagline: 'For agencies and teams editing for many clients',
    priceMonthly: 4199,
    priceYearly: 41990,
    minutesPerMonth: 850,
    storageMb: 200 * 1024,
    retentionDays: 0,
    maxUploadMb: UNLIMITED_UPLOAD,
    maxResolution: 'original',
    watermark: false,
    transparentExport: true,
    features: ['850 minutes / month', '200 GB storage', 'Original resolution (up to 4K)', 'Transparent WebM & green screen', 'GST invoice & priority support'],
    isActive: true,
    isFeatured: false,
    sortOrder: 5,
  },
];

// Extra AI caption minutes a subscriber can buy on top of their plan (INR, excluding GST).
// Only accounts with an active paid plan can buy them. They never expire and are spent only
// after the plan's monthly minutes run out, so the monthly reset never touches them.
// Priced close to cost on purpose (plans are ₹4.4-5/min): with DEFAULT_COSTS (₹2.22/min,
// ~2.8% gateway) break-even is ~₹2.28/min, and a fully used pack leaves only ~12% / ~1% / ~1%.
// Unused minutes are the real profit. If Admin -> Costs goes up, raise these or they lose money.
export const MINUTE_PACKS = [
  { code: 'min15', minutes: 15, price: 39 },
  { code: 'min30', minutes: 30, price: 69, isFeatured: true },
  { code: 'min60', minutes: 60, price: 139 },
];

/**
 * What a number of AI minutes is worth in AI videos and in small changes by the Assistant: one or
 * the other, they come from the same minutes. ai: prices in minutes, from GET /api/site (site.ai).
 * A small change was measured at half a minute to one minute; the whole one is promised.
 */
export const aiWorth = (minutes, ai) => ({ videos: ai.video > 0 ? Math.floor(minutes / ai.video) : 0, changes: Math.floor(minutes) });

/** The same for a plan. The Free plan gets a number of each on top of its minutes. */
export const planAi = (plan, ai) => (plan.priceMonthly ? aiWorth(plan.minutesPerMonth, ai) : { videos: ai.freeVideos, changes: ai.freeChanges });

const some = (n, one, many = `${one}s`) => `${n.toLocaleString('en-IN')} ${n === 1 ? one : many}`;
/** "12 AI videos or 100 small AI changes" */
export function aiInWords({ videos, changes }, link = 'or') {
  return [videos > 0 && some(videos, 'AI video'), changes > 0 && some(changes, 'small AI change')].filter(Boolean).join(` ${link} `);
}

export const findMinutePack = (code) => MINUTE_PACKS.find((p) => p.code === code) || null;

// What one minute of video costs us. Every number here can be changed in Admin -> Costs.
export const DEFAULT_COSTS = {
  usdToInr: 88,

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
  const gpu = (gpuSeconds / 3600) * gpuHourUsd * (1 + c.modalCpuMarkupPct / 100) * c.usdToInr;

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
  const minutes = num(plan.minutesPerMonth);

  const gst = price * (c.gstRate / 100);
  const gatewayFee = price * gatewayRate(c);
  const net = price - gatewayFee;
  const minutesCost = minutes * perMinute;
  const storageCost = storageMonthlyCost(plan, c);
  const maxCost = minutesCost + storageCost;
  const expectedCost = maxCost * (c.expectedUsagePct / 100);

  const profitMax = net - maxCost;
  const profitExpected = net - expectedCost;
  const marginMax = price > 0 ? (profitMax / price) * 100 : null;
  const marginExpected = price > 0 ? (profitExpected / price) * 100 : null;

  // price that still leaves targetMarginPct when the whole quota is used
  const divisor = 1 - gatewayRate(c) - c.targetMarginPct / 100;
  const suggested = minutes > 0 && divisor > 0 ? Math.ceil(maxCost / divisor / 100) * 100 - 1 : 0;

  return {
    price,
    gst,
    customerPays: price + gst,
    gatewayFee,
    net,
    minutesCost,
    storageCost,
    maxCost,
    expectedCost,
    profitMax,
    profitExpected,
    marginMax,
    marginExpected,
    suggestedMonthly: Math.max(suggested, 0),
    perMinute,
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
