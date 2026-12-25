// Plan comparison data: what each plan includes, built from the limits the app enforces, so the
// pricing page stays right when an admin changes a plan.
import { aiInWords, formatMb, planAi } from '@framity/shared';

const RES_LONG = { '720p': '720p HD', '1080p': '1080p Full HD', original: 'Up to 4K' };
const RES_SHORT = { '720p': '720p', '1080p': '1080p', original: '4K' };

export const YES = 'yes';
export const NO = 'no';

const minutes = (p) => (p.priceMonthly ? `${p.minutesPerMonth} / month` : `${p.minutesPerMonth}, one-time`);
const many = (p, n) => (n ? (p.priceMonthly ? `Up to ${n} / month` : `${n} free, one-time`) : NO);
const kept = (p) => (p.retentionDays ? `${p.retentionDays} days` : 'Until deleted');

// admin-written feature lines the generated points already cover
const COVERED = /minute|storage|upload|720p|1080p|4k|resolution|watermark|transparent|green|translat|caption preset|credit card|template|kept/i;

// plans sold through a conversation, not a card: shown in their own section under the cards
export const CONTACT_PLANS = ['business'];

/**
 * The card's feature points: [bold part, rest]. Built from the plan's limits, then the admin's
 * own feature lines that aren't about those limits. ai: site.ai, once the AI Editor is open.
 */
export function planPoints(p, ai) {
  const forAi = ai ? aiInWords(planAi(p, ai), p.priceMonthly ? 'or' : 'and') : '';
  const out = [
    [String(p.minutesPerMonth), p.priceMonthly ? ' AI minutes a month' : ' free AI minutes'],
    forAi ? ['', p.priceMonthly ? `Enough for ${forAi}` : `Plus ${forAi}, free`] : null,
    [RES_LONG[p.maxResolution] || p.maxResolution, ' export'],
    p.watermark ? null : ['', 'No watermark'],
    p.transparentExport ? ['', 'Transparent & green-screen export'] : null,
    [formatMb(p.storageMb), ' cloud storage'],
    p.retentionDays ? ['', `Videos kept for ${p.retentionDays} days`] : ['', 'Videos kept until you delete them'],
    ['', 'All templates, Hindi, Hinglish & English'],
  ].filter(Boolean);
  for (const f of p.features || []) if (!COVERED.test(f)) out.push(['', f]);
  return out;
}

/** A limit worth saying plainly on the card, not as a ticked feature. */
export const planCaveat = (p) => (p.watermark ? 'Exports carry a small Framity watermark.' : null);

/**
 * Comparison rows, grouped. value(plan) -> string | YES | NO; short(plan) is used in the
 * narrow phone columns. hint explains a term that isn't obvious.
 */
export const compareGroups = (ai) => [
  {
    name: 'AI',
    rows: [
      { label: 'AI minutes', value: minutes, short: (p) => (p.priceMonthly ? `${p.minutesPerMonth}/mo` : `${p.minutesPerMonth} once`), hint: 'Shared by captions, AI voices and everything the AI makes' },
      ...(ai ? [
        { label: 'AI videos', value: (p) => many(p, planAi(p, ai).videos), hint: `When all minutes go to videos: ${ai.video} minutes each` },
        { label: 'Small changes by the Assistant', value: (p) => many(p, planAi(p, ai).changes), hint: 'When all minutes go to changes: up to 1 minute each. Large changes take more' },
      ] : []),
    ],
  },
  {
    name: 'Captions',
    rows: [
      { label: 'Hindi, Hinglish & English', value: () => YES },
      { label: 'Translation between languages', value: () => YES, hint: 'Hindi ⇄ English ⇄ Hinglish, timing kept' },
      { label: 'Animated caption templates', value: () => YES },
      { label: 'Word-by-word editing', value: () => YES },
    ],
  },
  {
    name: 'Export',
    rows: [
      { label: 'Maximum resolution', value: (p) => RES_LONG[p.maxResolution] || p.maxResolution, short: (p) => RES_SHORT[p.maxResolution] || p.maxResolution },
      { label: 'Watermark-free', value: (p) => (p.watermark ? NO : YES) },
      { label: 'Transparent video', value: (p) => (p.transparentExport ? YES : NO), hint: 'WebM or GIF with a see-through background' },
      { label: 'Green screen', value: (p) => (p.transparentExport ? YES : NO) },
      { label: 'Captions-only export', value: (p) => (p.transparentExport ? YES : NO), hint: 'Just the captions, to layer over footage in Premiere, Resolve or CapCut' },
      { label: 'Custom quality & file size', value: () => YES, hint: 'Pick a bitrate or a target size like 16 MB for WhatsApp' },
      { label: 'Caption files', value: () => 'SRT, VTT, ASS +9', short: () => 'All', hint: 'SRT, WebVTT, ASS, LRC, SBV, TTML, TXT, CSV, JSON' },
    ],
  },
  {
    name: 'Storage',
    rows: [
      { label: 'Cloud storage', value: (p) => formatMb(p.storageMb) },
      { label: 'Videos kept', value: kept, short: (p) => (p.retentionDays ? `${p.retentionDays}d` : 'Always') },
    ],
  },
  {
    name: 'Billing',
    rows: [
      { label: 'GST invoice', value: (p) => (p.priceMonthly ? YES : NO) },
      { label: 'UPI, cards & netbanking', value: (p) => (p.priceMonthly ? YES : NO) },
    ],
  },
];

/** True when not every plan has the same value for this row. */
export const rowDiffers = (row, plans) => new Set(plans.map((p) => row.value(p))).size > 1;
