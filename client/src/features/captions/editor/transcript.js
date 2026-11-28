/**
 * Pure transcript-editing helpers. Each takes the current segments and returns new ones,
 * so they are easy to test and the store only has to handle history.
 */
/** Rebuild a segment from new words, keeping its `text` in sync. */
function withWords(segment, words) {
  return { ...segment, words, text: words.map((w) => w.word).join(' ') };
}

function updateSegment(segments, id, update) {
  return segments.map((segment) => (segment.id === id ? update(segment) : segment));
}

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function setWordText(segments, id, wordIndex, text) {
  return updateSegment(segments, id, (segment) => {
    if (!segment.words[wordIndex]) return segment;
    const words = segment.words.map((w, i) => (i === wordIndex ? { ...w, word: text } : w));
    return withWords(segment, words);
  });
}

/** Remove a word; a segment left with no words is removed too. */
export function deleteWord(segments, id, wordIndex) {
  return updateSegment(segments, id, (segment) =>
    withWords(
      segment,
      segment.words.filter((_, i) => i !== wordIndex),
    ),
  ).filter((segment) => segment.words.length > 0);
}

/** Cut a word in half (by characters), splitting its time span in the middle. */
export function splitWord(segments, id, wordIndex) {
  return updateSegment(segments, id, (segment) => {
    const target = segment.words[wordIndex];
    if (!target) return segment;

    const middleTime = (target.start + target.end) / 2;
    const cut = Math.ceil(target.word.length / 2);
    const first = { ...target, word: target.word.slice(0, cut), end: middleTime };
    const second = { ...target, word: target.word.slice(cut), start: middleTime };

    return withWords(segment, [
      ...segment.words.slice(0, wordIndex),
      first,
      second,
      ...segment.words.slice(wordIndex + 1),
    ]);
  });
}

/** Join a word with the one after it. */
export function mergeWithNextWord(segments, id, wordIndex) {
  return updateSegment(segments, id, (segment) => {
    const current = segment.words[wordIndex];
    const next = segment.words[wordIndex + 1];
    if (!current || !next) return segment;

    const merged = {
      word: `${current.word} ${next.word}`,
      start: current.start,
      end: next.end,
      confidence: Math.min(current.confidence || 1, next.confidence || 1),
    };
    return withWords(segment, [...segment.words.slice(0, wordIndex), merged, ...segment.words.slice(wordIndex + 2)]);
  });
}

/** Join a segment with the one after it. */
export function mergeWithNextSegment(segments, id) {
  const index = segments.findIndex((s) => s.id === id);
  if (index === -1 || index >= segments.length - 1) return segments;

  const current = segments[index];
  const next = segments[index + 1];
  const merged = withWords({ ...current, end: next.end }, [...current.words, ...next.words]);
  return [...segments.slice(0, index), merged, ...segments.slice(index + 2)];
}

/** Start a new caption line at `wordIndex`: words before it stay, the rest move to a new line. */
export function splitSegmentAt(segments, id, wordIndex) {
  const index = segments.findIndex((s) => s.id === id);
  const segment = segments[index];
  if (!segment || wordIndex <= 0 || wordIndex >= segment.words.length) return segments;

  const before = segment.words.slice(0, wordIndex);
  const after = segment.words.slice(wordIndex);
  const first = withWords({ ...segment, end: before[before.length - 1].end }, before);
  const second = withWords({ ...segment, id: `${segment.id}-${Date.now().toString(36)}`, start: after[0].start }, after);
  return [...segments.slice(0, index), first, second, ...segments.slice(index + 1)];
}

export function deleteSegment(segments, id) {
  return segments.filter((segment) => segment.id !== id);
}

/** Case-insensitive find & replace across every word. */
export function replaceText(segments, search, replacement) {
  if (!search) return segments;
  const pattern = new RegExp(escapeRegExp(search), 'gi');
  return segments.map((segment) =>
    withWords(
      segment,
      segment.words.map((w) => ({ ...w, word: w.word.replace(pattern, replacement) })),
    ),
  );
}

/** Apply a text transform (e.g. transliteration) to every word. */
export function mapWords(segments, transform) {
  return segments.map((segment) =>
    withWords(
      segment,
      segment.words.map((w) => ({ ...w, word: transform(w.word) })),
    ),
  );
}
