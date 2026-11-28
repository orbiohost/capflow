import { z } from 'zod';
import { ANIMATION_IDS } from './animations.js';

export const CaptionStyleSchema = z.object({
  fontFamily: z.string().default('Montserrat'),
  fontSize: z.number().min(12).max(2000).default(48), // px on a 1920-tall frame; editor slider stops at 200, typed values go to 2000
  fontWeight: z.union([z.string(), z.number()]).default('800'),
  italic: z.boolean().default(false),
  uppercase: z.boolean().default(true),
  letterSpacing: z.number().min(-5).max(20).default(1),
  textColor: z.string().regex(/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/).default('#FFFFFF'),
  highlightColor: z.string().regex(/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/).default('#FFE600'),
  outlineColor: z.string().regex(/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/).default('#000000'),
  outlineWidth: z.number().min(0).max(12).default(0),
  shadowColor: z.string().regex(/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/).default('#000000'),
  shadowBlur: z.number().min(0).max(20).default(2),
  shadowOffsetX: z.number().min(-20).max(20).default(3),
  shadowOffsetY: z.number().min(-20).max(20).default(3),
  boxColor: z.string().regex(/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/).default('#000000'),
  boxOpacity: z.number().min(0).max(1).default(0),
  boxPaddingX: z.number().min(0).max(50).default(16),
  boxPaddingY: z.number().min(0).max(50).default(8),
  boxBorderRadius: z.number().min(0).max(30).default(8),
  position: z.enum(['top', 'middle', 'bottom', 'custom']).default('bottom'),
  positionY: z.number().min(0).max(100).default(78),
  positionX: z.number().min(0).max(100).default(50),
  alignment: z.enum(['left', 'center', 'right']).default('center'),
  lineSpacing: z.number().min(0.5).max(3).default(1.1),
  animation: z.enum(ANIMATION_IDS).default('pop'),
  highlightMode: z.enum(['karaoke', 'word-swap', 'box', 'scale', 'none']).default('word-swap'),
  wordReveal: z.boolean().default(false),
  maxWordsPerLine: z.number().min(1).max(10).default(4),
  maxCharsPerLine: z.number().min(10).max(60).default(32),
  maxLines: z.number().min(1).max(3).default(2),
  splitOnPunctuation: z.boolean().default(true),
  splitOnComma: z.boolean().default(false),
  pauseSplit: z.number().min(0).max(3).default(0.65),
  minDuration: z.number().min(0).max(3).default(0),
  linger: z.number().min(0).max(2).default(0),
  avoidOrphans: z.boolean().default(false),
  autoEmoji: z.boolean().default(true),
  hidePunctuation: z.boolean().default(false),
  profanityFilter: z.boolean().default(false),
  // set when the style comes from an admin-made caption design (Design Studio)
  designId: z.string().max(64).optional(),
});

export const RenderOptionsSchema = z.object({
  resolution: z.enum(['original', '1080p', '720p']).default('original'),
  quality: z.enum(['ultrafast', 'fast', 'high']).default('fast'),
  crf: z.number().min(16).max(32).default(21),
  transparentWebm: z.boolean().default(false),
  greenScreen: z.boolean().default(false),
  watermark: z.boolean().default(false),
  watermarkText: z.string().default('CapFlow'),
});

export const WordSchema = z.object({
  id: z.string().optional(),
  word: z.string(),
  start: z.number().min(0),
  end: z.number().min(0),
  confidence: z.number().optional(),
  punct: z.string().optional(),
});

export const SegmentSchema = z.object({
  id: z.union([z.string(), z.number()]),
  start: z.number().min(0),
  end: z.number().min(0),
  text: z.string(),
  words: z.array(WordSchema),
});

export const TranscriptSchema = z.object({
  segments: z.array(SegmentSchema),
  language: z.string().optional(),
  duration: z.number().optional(),
});
