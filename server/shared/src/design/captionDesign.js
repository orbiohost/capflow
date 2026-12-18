/**
 * Caption designs: caption styles built in the admin Design Studio instead of in code.
 *
 * A design is plain JSON, so the same document is saved by the API, drawn by the motion
 * engine (client/src/features/motion) in the designer, the gallery, the Studio preview and
 * the export, and could be read by any other tool that wants styled, animated text.
 *
 *   base       a full CaptionStyle: fonts, size, position and grouping (also the fallback
 *              look if the design ever can't be drawn)
 *   wordStyles named looks with an id ("keyword", "active"...), each with a rule that
 *              decides which words wear it. Later styles override earlier ones.
 *   plates     shapes behind the whole caption or behind each line
 *   motion     keyframed tracks on the block, lines, words or letters, fired when the
 *              caption appears, when a word is spoken, before the caption leaves, or looping
 *
 * Colours can be a hex value or a token ($text, $highlight, $outline, $shadow, $box) that
 * reads the user's caption colours, so a published design can still be recoloured.
 */
import { z } from 'zod';
import { CaptionStyleSchema } from '../schema.js';
import { DEFAULT_STYLE } from '../presets.js';

export const DESIGN_VERSION = 1;

// ---- vocabulary --------------------------------------------------------------------------

export const COLOR_TOKENS = [
  { id: '$text', label: 'Text colour', key: 'textColor' },
  { id: '$highlight', label: 'Highlight colour', key: 'highlightColor' },
  { id: '$outline', label: 'Outline colour', key: 'outlineColor' },
  { id: '$shadow', label: 'Shadow colour', key: 'shadowColor' },
  { id: '$box', label: 'Box colour', key: 'boxColor' },
];

/** Which words a word style applies to. */
export const WORD_TARGETS = [
  { id: 'all', label: 'Every word' },
  { id: 'keywords', label: 'Keyword list', hint: 'Words you type in, matched without case or punctuation' },
  { id: 'tagged', label: 'Tagged words', hint: 'Words tagged with this style id in the transcript' },
  { id: 'emphasis', label: 'Longest word', hint: 'The longest word of each caption' },
  { id: 'numbers', label: 'Numbers & money', hint: 'Words with a digit, ₹, $, % ...' },
  { id: 'long', label: 'Long words', hint: 'Words with at least N letters' },
  { id: 'first', label: 'First word of caption' },
  { id: 'last', label: 'Last word of caption' },
  { id: 'lineFirst', label: 'First word of each line' },
  { id: 'lineLast', label: 'Last word of each line' },
  { id: 'nth', label: 'Every Nth word' },
];

/** When, relative to speech, a word style applies. */
export const WORD_STATES = [
  { id: 'any', label: 'Always' },
  { id: 'active', label: 'While spoken' },
  { id: 'spoken', label: 'After spoken' },
  { id: 'upcoming', label: 'Before spoken' },
  { id: 'idle', label: 'When not spoken' },
];

export const MOTION_SCOPES = [
  { id: 'block', label: 'Whole caption' },
  { id: 'line', label: 'Each line' },
  { id: 'word', label: 'Each word' },
  { id: 'char', label: 'Each letter' },
];

export const MOTION_TRIGGERS = [
  { id: 'captionIn', label: 'Caption appears', hint: 'Starts when the caption comes on screen, staggered per unit' },
  { id: 'wordActive', label: 'Word is spoken', hint: 'Starts on each word as it is spoken' },
  { id: 'captionOut', label: 'Caption leaves', hint: 'Ends exactly when the caption goes off screen' },
  { id: 'loop', label: 'Loop', hint: 'Repeats for as long as the caption is on screen' },
];

export const STAGGER_ORDERS = [
  { id: 'forward', label: 'First → last' },
  { id: 'reverse', label: 'Last → first' },
  { id: 'center', label: 'From centre' },
  { id: 'edges', label: 'From edges' },
  { id: 'random', label: 'Random' },
];

/** Animatable properties. Values are absolute; `identity` is "no change". */
export const MOTION_PROPS = {
  x: { label: 'Move X', identity: 0, min: -1080, max: 1080, step: 1, unit: 'px' },
  y: { label: 'Move Y', identity: 0, min: -1920, max: 1920, step: 1, unit: 'px' },
  scale: { label: 'Scale', identity: 100, min: 0, max: 600, step: 1, unit: '%' },
  scaleX: { label: 'Scale X', identity: 100, min: 0, max: 600, step: 1, unit: '%' },
  scaleY: { label: 'Scale Y', identity: 100, min: 0, max: 600, step: 1, unit: '%' },
  rotation: { label: 'Rotation', identity: 0, min: -1080, max: 1080, step: 1, unit: '°' },
  skew: { label: 'Skew', identity: 0, min: -80, max: 80, step: 1, unit: '°' },
  opacity: { label: 'Opacity', identity: 100, min: 0, max: 100, step: 1, unit: '%' },
  blur: { label: 'Blur', identity: 0, min: 0, max: 60, step: 0.5, unit: 'px' },
  tracking: { label: 'Tracking', identity: 0, min: -40, max: 200, step: 1, unit: 'px' },
};
export const MOTION_PROP_IDS = Object.keys(MOTION_PROPS);

export const EASE_PRESETS = [
  { id: 'linear', label: 'Linear', curve: [0, 0, 1, 1] },
  { id: 'easeIn', label: 'Ease in', curve: [0.42, 0, 1, 1] },
  { id: 'easeOut', label: 'Ease out', curve: [0, 0, 0.58, 1] },
  { id: 'easeInOut', label: 'Ease in-out', curve: [0.42, 0, 0.58, 1] },
  { id: 'easyEase', label: 'Easy ease (AE)', curve: [0.333, 0, 0.667, 1] },
  { id: 'expoOut', label: 'Expo out', curve: [0.16, 1, 0.3, 1] },
  { id: 'expoIn', label: 'Expo in', curve: [0.7, 0, 0.84, 0] },
  { id: 'circOut', label: 'Circ out', curve: [0, 0.55, 0.45, 1] },
  { id: 'backOut', label: 'Back out', curve: [0.34, 1.56, 0.64, 1] },
  { id: 'backIn', label: 'Back in', curve: [0.36, 0, 0.66, -0.56] },
  { id: 'anticipate', label: 'Anticipate', curve: [0.68, -0.6, 0.32, 1.6] },
  { id: 'elasticOut', label: 'Elastic out' },
  { id: 'bounceOut', label: 'Bounce out' },
  { id: 'spring', label: 'Spring' },
  { id: 'hold', label: 'Hold' },
];
export const EASE_IDS = EASE_PRESETS.map((e) => e.id);

// ---- schema ------------------------------------------------------------------------------

const hex = z.string().regex(/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/);
const color = z.union([hex, z.enum(COLOR_TOKENS.map((t) => t.id))]);
const id = z.string().regex(/^[a-z0-9][a-z0-9-_]{0,39}$/i, 'ids use letters, numbers, - and _');
const num = (min, max) => z.number().finite().min(min).max(max);

const FillSchema = z.object({
  type: z.enum(['solid', 'linear']).default('solid'),
  color: color.default('$text'),
  color2: color.default('$highlight'),
  angle: num(-360, 360).default(90),
  opacity: num(0, 100).optional(), // 0 leaves the letters hollow: only strokes and shadows show
});

/** Karaoke: this colour runs through each word from left to right while it is sung, and stays. */
const SweepSchema = z.object({
  color: color.default('$highlight'),
  soft: num(0, 60).default(10), // width of the soft edge, % of the word
});

const StrokeSchema = z.object({
  color: color.default('#000000'),
  width: num(0, 40).default(6),
  opacity: num(0, 100).default(100),
});

const ShadowSchema = z.object({
  color: color.default('#000000'),
  opacity: num(0, 100).default(80),
  x: num(-300, 300).default(0),
  y: num(-300, 300).default(6),
  blur: num(0, 80).default(0),
  depth: num(0, 40).default(0), // > 0: a solid extrusion this many px long instead of a single copy
});

const BoxSchema = z.object({
  color: color.default('$highlight'),
  opacity: num(0, 100).default(100),
  padX: num(0, 80).default(14),
  padY: num(0, 60).default(4),
  radius: num(0, 80).default(10),
  rotation: num(-30, 30).default(0),
  // 'fill' covers the word; 'underline' is a bar under it; 'marker' is a highlighter stroke
  shape: z.enum(['fill', 'underline', 'marker']).default('fill'),
});

const FontSchema = z.object({
  family: z.string().max(80).optional(),
  weight: z.union([z.string().max(8), z.number()]).optional(),
  sizeScale: num(20, 400).optional(), // % of the caption size
  italic: z.boolean().optional(),
  uppercase: z.boolean().optional(),
  tracking: num(-20, 60).optional(), // px on a 1920 frame, replaces letterSpacing
});

const TransformSchema = z.object({
  x: num(-400, 400).optional(),
  y: num(-400, 400).optional(),
  scale: num(10, 400).optional(),
  rotation: num(-180, 180).optional(),
  skew: num(-60, 60).optional(),
});

export const WordLookSchema = z.object({
  font: FontSchema.optional(),
  fill: FillSchema.optional(),
  strokes: z.array(StrokeSchema).max(4).optional(),
  shadows: z.array(ShadowSchema).max(4).optional(),
  box: BoxSchema.nullable().optional(), // null switches an inherited box off
  transform: TransformSchema.optional(),
  opacity: num(0, 100).optional(),
  blur: num(0, 60).optional(), // px on a 1920 frame
  sweep: SweepSchema.nullable().optional(),
});

const MatchSchema = z.object({
  target: z.enum(WORD_TARGETS.map((t) => t.id)).default('all'),
  state: z.enum(WORD_STATES.map((s) => s.id)).default('any'),
  words: z.array(z.string().max(40)).max(200).default([]),
  minChars: z.number().int().min(1).max(30).default(7),
  every: z.number().int().min(1).max(20).default(2),
  offset: z.number().int().min(0).max(19).default(0),
});

export const WordStyleSchema = z.object({
  id,
  name: z.string().min(1).max(40),
  color: hex.default('#ff6b4a'), // swatch in the designer only
  enabled: z.boolean().default(true),
  match: MatchSchema.default({}),
  look: WordLookSchema.default({}),
});

export const PlateSchema = z.object({
  id,
  name: z.string().min(1).max(40),
  enabled: z.boolean().default(true),
  scope: z.enum(['block', 'line']).default('block'),
  color: color.default('#000000'),
  opacity: num(0, 100).default(70),
  padX: num(0, 200).default(28),
  padY: num(0, 200).default(14),
  radius: num(0, 200).default(18),
  offsetX: num(-400, 400).default(0),
  offsetY: num(-400, 400).default(0),
  rotation: num(-30, 30).default(0),
  strokeColor: color.default('#FFFFFF'),
  strokeWidth: num(0, 20).default(0),
});

const easeValue = z.union([z.enum(EASE_IDS), z.tuple([num(0, 1), num(-3, 4), num(0, 1), num(-3, 4)])]);

export const KeyframeSchema = z.object({
  t: num(0, 1), // position within the track's duration
  ease: easeValue.default('easyEase'), // curve of the segment that leaves this keyframe
  v: z.partialRecord(z.enum(MOTION_PROP_IDS), z.number().finite()).default({}),
});

export const MotionTrackSchema = z.object({
  id,
  name: z.string().min(1).max(40),
  enabled: z.boolean().default(true),
  scope: z.enum(MOTION_SCOPES.map((s) => s.id)).default('word'),
  trigger: z.enum(MOTION_TRIGGERS.map((s) => s.id)).default('captionIn'),
  wordStyles: z.array(id).max(20).default([]), // word / letter tracks: only words wearing one of these (empty = all)
  duration: num(30, 10000).default(400), // ms
  delay: num(-5000, 10000).default(0),
  stagger: num(0, 2000).default(0),
  order: z.enum(STAGGER_ORDERS.map((s) => s.id)).default('forward'),
  gap: num(0, 10000).default(0), // loop: pause between repeats
  keys: z.array(KeyframeSchema).min(1).max(24),
});

/** The lines before and after the one being sung, as in a music player; they scroll up one by one. */
const ContextSchema = z.object({
  prev: z.number().int().min(0).max(2).default(1),
  next: z.number().int().min(0).max(3).default(2),
  opacity: num(0, 100).default(35),
  blur: num(0, 30).default(0),
  scale: num(40, 100).default(90), // % of the current line's size
  gap: num(0, 200).default(36), // px between captions
  scroll: num(0, 2000).default(550), // ms to move up one line
});

export const CaptionDesignSchema = z.object({
  v: z.literal(DESIGN_VERSION).default(DESIGN_VERSION),
  base: CaptionStyleSchema.partial().default({}),
  block: z.object({ rotation: num(-45, 45).default(0) }).default({}),
  wordStyles: z.array(WordStyleSchema).min(1).max(24),
  plates: z.array(PlateSchema).max(6).default([]),
  motion: z.array(MotionTrackSchema).max(24).default([]),
  smooth: num(0, 2000).optional(), // ms a word takes to change look when it is spoken (0 = at once)
  context: ContextSchema.nullable().optional(),
  justify: num(20, 95).nullable().optional(), // every line as wide as this % of the frame (poster type)
  wordGap: num(0, 200).optional(), // extra space between words, px (wide fonts have narrow spaces)
  fit: z.boolean().optional(), // shrink captions that are wider than the frame
  sample: z.string().max(200).default('This is how your captions will look'),
});

/** Card / gallery metadata kept next to the design (not part of the drawing). */
export const DesignMetaSchema = z.object({
  name: z.string().trim().min(1).max(60),
  description: z.string().trim().max(200).default(''),
  category: z.string().max(40).default('creator'),
  tags: z.array(z.string().trim().min(1).max(24)).max(8).default([]),
  mood: z.tuple([hex, hex]).default(['#0a0a0a', '#3a3a3a']),
});

/** Validates and fills defaults. Throws a readable Error. */
export function parseDesign(input) {
  const r = CaptionDesignSchema.safeParse(input);
  if (!r.success) {
    const msg = r.error.issues.slice(0, 4).map((i) => `${i.path.join('.') || 'design'}: ${i.message}`).join('; ');
    throw new Error(msg);
  }
  const ids = new Set();
  for (const ws of r.data.wordStyles) {
    if (ids.has(ws.id)) throw new Error(`wordStyles: id "${ws.id}" is used twice`);
    ids.add(ws.id);
  }
  return r.data;
}

/** The caption style a user gets when they apply a design: its base, plus the link to it. */
export function designStyle(design, designId) {
  return { ...DEFAULT_STYLE, autoEmoji: false, ...(design?.base || {}), designId };
}

export const resolveColor = (value, style) => {
  if (typeof value !== 'string') return '#FFFFFF';
  if (value[0] !== '$') return value;
  const token = COLOR_TOKENS.find((t) => t.id === value);
  return (token && style?.[token.key]) || DEFAULT_STYLE[token?.key] || '#FFFFFF';
};

// ---- defaults ----------------------------------------------------------------------------

let seq = 0;
export const designUid = (prefix) => `${prefix}-${Date.now().toString(36).slice(-4)}${(seq++).toString(36)}`;

export function makeKey(t, v = {}, ease = 'easyEase') {
  return { t, ease, v };
}

export function makeTrack(over = {}) {
  return {
    id: designUid('m'),
    name: 'New motion',
    enabled: true,
    scope: 'word',
    trigger: 'captionIn',
    wordStyles: [],
    duration: 400,
    delay: 0,
    stagger: 0,
    order: 'forward',
    gap: 0,
    keys: [makeKey(0, { opacity: 0 }), makeKey(1, { opacity: 100 })],
    ...over,
  };
}

export function makeWordStyle(over = {}) {
  return {
    id: designUid('style'),
    name: 'New style',
    color: '#7c9cff',
    enabled: true,
    match: { target: 'keywords', state: 'any', words: [], minChars: 7, every: 2, offset: 0 },
    look: {},
    ...over,
  };
}

export function makePlate(over = {}) {
  return PlateSchema.parse({ id: designUid('plate'), name: 'Plate', ...over });
}

/** A good starting point: bold outlined caps, spoken word in the highlight colour with a pop. */
export function createDesign() {
  return parseDesign({
    v: DESIGN_VERSION,
    base: {
      fontFamily: 'Montserrat',
      fontSize: 72,
      fontWeight: '800',
      uppercase: true,
      letterSpacing: 0,
      textColor: '#FFFFFF',
      highlightColor: '#FFE600',
      positionX: 50,
      positionY: 68,
      maxWordsPerLine: 3,
      maxCharsPerLine: 18,
      maxLines: 2,
      lineSpacing: 1.1,
    },
    block: { rotation: 0 },
    wordStyles: [
      {
        id: 'base',
        name: 'Base',
        color: '#d4d4d8',
        match: { target: 'all', state: 'any' },
        look: {
          fill: { type: 'solid', color: '$text' },
          strokes: [{ color: '#000000', width: 6, opacity: 100 }],
          shadows: [{ color: '#000000', opacity: 80, x: 0, y: 7, blur: 0, depth: 0 }],
        },
      },
      {
        id: 'active',
        name: 'Spoken word',
        color: '#ffd60a',
        match: { target: 'all', state: 'active' },
        look: { fill: { type: 'solid', color: '$highlight' }, transform: { scale: 108 } },
      },
    ],
    plates: [],
    motion: [
      {
        id: 'enter',
        name: 'Words pop in',
        scope: 'word',
        trigger: 'captionIn',
        duration: 320,
        stagger: 55,
        keys: [makeKey(0, { scale: 40, opacity: 0, y: 30 }, 'backOut'), makeKey(1, { scale: 100, opacity: 100, y: 0 })],
      },
      {
        id: 'beat',
        name: 'Beat on spoken word',
        scope: 'word',
        trigger: 'wordActive',
        wordStyles: [],
        duration: 260,
        keys: [makeKey(0, { scale: 100 }, 'easeOut'), makeKey(0.4, { scale: 116 }, 'easeInOut'), makeKey(1, { scale: 100 })],
      },
    ],
    sample: 'Stop scrolling, this changes everything',
  });
}
