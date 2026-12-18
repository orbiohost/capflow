/*
 * Sample captions for previews: a phrase turned into timed words and grouped with the
 * style's own grouping rules, exactly like a real transcript would be.
 */
import { groupingOptions, regroupSegments } from '@framity/shared';

/**
 * @param text   the phrase
 * @param style  caption style (grouping and case)
 * @param wordSec seconds per word (longer words get a little more)
 * @param tags   optional { wordIndex: styleId } to preview "tagged" word styles
 */
export function sampleCaptions(text, style, wordSec = 0.34, tags = {}) {
  const raw = String(text || '').split(/\s+/).filter(Boolean);
  if (!raw.length) return [];
  let t = 0.25;
  const words = raw.map((word, i) => {
    const d = wordSec * (0.75 + Math.min(0.6, word.length / 14));
    const w = { word, start: t, end: t + d * 0.92, ...(tags[i] ? { tag: tags[i] } : {}) };
    t += d;
    return w;
  });
  return regroupSegments(
    [{ id: 'sample', start: words[0].start, end: words[words.length - 1].end, text, words }],
    groupingOptions(style, { autoEmoji: false, pauseSplit: 0, linger: Math.max(0.35, style.linger || 0) }),
  );
}

/** Only the first caption (cards). */
export const sampleCaption = (text, style, wordSec) => sampleCaptions(text, style, wordSec);
