import { getEmojiForWord } from './emoji-map.js';

const PROFANITY_LIST = new Set([
  'fuck', 'fucking', 'fucked', 'fucker', 'shit', 'shitty', 'bitch',
  'asshole', 'bastard', 'damn', 'crap', 'dick', 'pussy', 'cunt'
]);

export function maskProfanity(word) {
  const clean = word.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (PROFANITY_LIST.has(clean)) {
    if (word.length <= 2) return '*'.repeat(word.length);
    return word[0] + '*'.repeat(word.length - 2) + word[word.length - 1];
  }
  return word;
}

export function cleanWordText(rawWord, style) {
  let word = rawWord.trim();
  if (style.profanityFilter) {
    word = maskProfanity(word);
  }
  if (style.hidePunctuation) {
    word = word.replace(/[.,/#!$%^&*;:{}=\-_`~()?]/g, '');
  }
  if (style.uppercase) {
    word = word.toUpperCase();
  }
  return word;
}

/**
 * How a transcript is split into on-screen captions. Every value defaults to the behaviour
 * captions always had, so older styles group exactly as before.
 */
export const GROUPING_DEFAULTS = {
  maxWordsPerLine: 4,
  maxCharsPerLine: 32,
  maxLines: 2,
  splitOnPunctuation: true, // new caption after . ! ? ।
  splitOnComma: false, // new caption after , ; :
  pauseSplit: 0.65, // new caption after a silence longer than this (s); 0 = off
  minDuration: 0, // keep each caption on screen at least this long (s)
  linger: 0, // keep a caption up this long after its last word (s), until the next one
  avoidOrphans: false, // fold a lone word into the caption before it
};

/** Grouping options from a caption style (plus text clean-up), with `overrides` on top. */
export function groupingOptions(style = {}, overrides = {}) {
  const out = { ...GROUPING_DEFAULTS };
  for (const k of Object.keys(GROUPING_DEFAULTS)) if (style[k] !== undefined && style[k] !== null) out[k] = style[k];
  return {
    ...out,
    hidePunctuation: !!style.hidePunctuation,
    profanityFilter: !!style.profanityFilter,
    uppercase: !!style.uppercase,
    autoEmoji: !!style.autoEmoji,
    ...overrides,
  };
}

export function regroupSegments(rawSegments, options = {}) {
  const maxWordsPerLine = options.maxWordsPerLine ?? 4;
  const maxCharsPerLine = options.maxCharsPerLine ?? 32;
  const maxLines = options.maxLines ?? 2;
  const maxWordsPerSegment = maxWordsPerLine * maxLines;
  const splitOnPunctuation = options.splitOnPunctuation ?? true;
  const splitOnComma = options.splitOnComma ?? false;
  const pauseSplit = options.pauseSplit ?? 0.65;
  const minDuration = Math.max(0, options.minDuration ?? 0);
  const linger = Math.max(0, options.linger ?? 0);

  // Flatten all words in order, sanitizing timings so they never run backwards
  // (Whisper often emits overlapping word timestamps, which caused stacked captions)
  const allWords = [];
  let prevStart = 0;
  for (const seg of rawSegments) {
    for (const w of seg.words || []) {
      if (w.word && w.word.trim()) {
        const start = Math.max(Number(w.start) || 0, prevStart);
        const end = Math.max(Number(w.end) || 0, start);
        prevStart = start;
        allWords.push({ ...w, start, end });
      }
    }
  }

  if (allWords.length === 0) return [];

  const newSegments = [];
  let currentWords = [];
  let currentSegmentId = 1;
  let currentChars = 0;

  for (let i = 0; i < allWords.length; i++) {
    const rawW = allWords[i];
    let wordText = cleanWordText(rawW.word, options);

    if (options.autoEmoji) {
      const emoji = getEmojiForWord(rawW.word);
      if (emoji) {
        wordText += ` ${emoji}`;
      }
    }

    if (wordText) {
      currentWords.push({ ...rawW, word: wordText });
      currentChars += wordText.length + 1;
    }

    const rawTrailing = rawW.word.trim();
    // । is the Devanagari full stop (danda)
    const hasPunctuationBreak = (splitOnPunctuation && /[.!?।]/.test(rawTrailing)) || (splitOnComma && /[,;:،]$/.test(rawTrailing));
    const reachedWordLimit = currentWords.length >= maxWordsPerSegment;
    const reachedCharLimit = currentChars >= (maxCharsPerLine * maxLines);

    // Also look at pause duration between this word and next
    const nextWord = allWords[i + 1];
    const hasSignificantPause = pauseSplit > 0 && nextWord && (nextWord.start - rawW.end) > pauseSplit;

    if (hasPunctuationBreak || reachedWordLimit || reachedCharLimit || hasSignificantPause || i === allWords.length - 1) {
      if (currentWords.length > 0) {
        const segStart = currentWords[0].start;
        const segEnd = Math.max(currentWords[currentWords.length - 1].end, currentWords[currentWords.length - 1].start + 0.1);
        const segText = currentWords.map(w => w.word).join(' ');

        newSegments.push({
          id: `seg_${currentSegmentId++}`,
          start: Number(segStart.toFixed(2)),
          end: Number(segEnd.toFixed(2)),
          text: segText,
          words: currentWords,
          // why it ended here (used to keep sentences apart when folding lone words)
          sentenceEnd: /[.!?।]/.test(rawTrailing),
        });
        currentWords = [];
        currentChars = 0;
      }
    }
  }

  // A lone word joins the caption before it (same sentence, no real pause, a little room left)
  if (options.avoidOrphans) {
    for (let i = newSegments.length - 1; i > 0; i--) {
      const seg = newSegments[i];
      const prev = newSegments[i - 1];
      const chars = prev.text.length + 1 + seg.text.length;
      if (seg.words.length !== 1 || prev.sentenceEnd || seg.start - prev.end > 0.4) continue;
      if (prev.words.length + 1 > maxWordsPerSegment + 1 || chars > maxCharsPerLine * maxLines * 1.15) continue;
      prev.words = [...prev.words, ...seg.words];
      prev.text = `${prev.text} ${seg.text}`;
      prev.end = seg.end;
      prev.sentenceEnd = seg.sentenceEnd;
      newSegments.splice(i, 1);
    }
  }

  // Timing: a minimum time on screen, and a short hold after the last word
  for (let i = 0; i < newSegments.length; i++) {
    const seg = newSegments[i];
    const nextStart = newSegments[i + 1]?.start ?? Infinity;
    const wanted = Math.max(seg.end + linger, seg.start + minDuration);
    if (wanted > seg.end) seg.end = Number(Math.min(wanted, nextStart).toFixed(2));
  }

  // A caption must disappear before the next one appears
  for (let i = 0; i < newSegments.length - 1; i++) {
    const next = newSegments[i + 1];
    if (newSegments[i].end > next.start) {
      newSegments[i].end = Math.max(newSegments[i].start, next.start);
    }
  }

  for (const seg of newSegments) delete seg.sentenceEnd;
  return newSegments;
}

// Split a caption's words into display lines (returns word indices per line)
export function splitWordsIntoLines(words, maxWordsPerLine = 4, maxCharsPerLine = 32) {
  const lines = [];
  let current = [];
  let currentChars = 0;

  words.forEach((w, idx) => {
    const len = w.word.length;
    const exceedsWords = current.length >= Math.max(1, maxWordsPerLine);
    const exceedsChars = current.length > 0 && currentChars + 1 + len > maxCharsPerLine;
    if (exceedsWords || exceedsChars) {
      lines.push(current);
      current = [];
      currentChars = 0;
    }
    current.push(idx);
    currentChars += (currentChars > 0 ? 1 : 0) + len;
  });
  if (current.length > 0) lines.push(current);

  return lines;
}

// Index of the word that should be highlighted at time t (-1 if none)
export function getActiveWordIndex(segment, t) {
  const words = segment.words;
  for (let i = 0; i < words.length; i++) {
    const next = words[i + 1];
    const end = next ? next.start : segment.end;
    if (t >= words[i].start && t < end) return i;
  }
  return t >= segment.end && words.length > 0 && t <= segment.end + 0.1 ? words.length - 1 : -1;
}
