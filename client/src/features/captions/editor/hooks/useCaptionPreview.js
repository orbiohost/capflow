import { useCallback, useMemo } from 'react';
import { getActiveWordIndex, groupingOptions, regroupSegments, splitWordsIntoLines } from '@framity/shared';
import { useEditorStore } from '../store';

/**
 * Performance note: `currentTime` changes every video frame. Components never subscribe to it
 * directly; they subscribe to a small *derived* value (which caption / word is on screen), so
 * a long transcript re-renders only when the spoken word actually changes, a few times a second.
 */

/** Index of the item whose [start, end) contains `time` in a list sorted by start, or -1. */
export function findIndexAt(items, time, { lead = 0, tail = 0 } = {}) {
  let lo = 0;
  let hi = items.length - 1;
  let candidate = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (items[mid].start - lead <= time) {
      candidate = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  if (candidate < 0) return -1;
  return time < items[candidate].end + tail ? candidate : -1;
}

/**
 * The caption on screen at the current time, grouped and line-broken exactly
 * like the burned-in render (same shared functions the worker mirrors).
 */
export function useCaptionPreview() {
  const segments = useEditorStore((s) => s.segments);
  const style = useEditorStore((s) => s.style);

  const { maxWordsPerLine, maxCharsPerLine } = style;

  // the renderer can't draw emoji, so the preview doesn't either
  const optionsKey = JSON.stringify(groupingOptions(style, { autoEmoji: false }));
  const captions = useMemo(() => regroupSegments(segments, JSON.parse(optionsKey)), [segments, optionsKey]);

  // "captionIndex:wordIndex": a string, so the component re-renders only when it changes.
  // Same window as the rendered subtitle events: from start (inclusive) to end (exclusive).
  const activeKey = useEditorStore(
    useCallback(
      (s) => {
        const index = findIndexAt(captions, s.currentTime);
        return index < 0 ? '' : `${index}:${getActiveWordIndex(captions[index], s.currentTime)}`;
      },
      [captions],
    ),
  );

  return useMemo(() => {
    if (!activeKey) return { caption: null, activeWordIndex: -1, lines: [] };
    const [captionIndex, wordIndex] = activeKey.split(':').map(Number);
    const caption = captions[captionIndex];
    return {
      caption,
      activeWordIndex: wordIndex,
      lines: splitWordsIntoLines(caption.words, maxWordsPerLine, maxCharsPerLine),
    };
  }, [activeKey, captions, maxWordsPerLine, maxCharsPerLine]);
}

const spokenKey = (s) => {
  const index = findIndexAt(s.segments, s.currentTime, { lead: 0.05, tail: 0.1 });
  // Same rule as the caption preview: a word stays active until the next one starts
  return index < 0 ? '' : `${index}:${getActiveWordIndex(s.segments[index], s.currentTime)}`;
};

/** The transcript segment and word being spoken right now (for highlighting in the transcript list). */
export function useSpokenWord() {
  const key = useEditorStore(spokenKey);
  const segments = useEditorStore((s) => s.segments);
  return useMemo(() => {
    if (!key) return { segmentId: null, wordIndex: -1 };
    const [segmentIndex, wordIndex] = key.split(':').map(Number);
    return { segmentId: segments[segmentIndex]?.id ?? null, wordIndex };
  }, [key, segments]);
}

/** "segmentId:wordIndex" of the word being spoken, or null (re-renders once per word). */
export function useSpokenWordKey() {
  return useEditorStore((s) => {
    const index = findIndexAt(s.segments, s.currentTime, { lead: 0.05, tail: 0.1 });
    if (index < 0) return null;
    const segment = s.segments[index];
    const word = findIndexAt(segment.words || [], s.currentTime, { tail: 0.05 });
    return word < 0 ? null : `${segment.id}:${word}`;
  });
}

/** Only the id of the segment being spoken (re-renders once per line, not per word). */
export function useSpokenSegmentId() {
  return useEditorStore((s) => {
    const index = findIndexAt(s.segments, s.currentTime, { lead: 0.05, tail: 0.1 });
    return index < 0 ? null : s.segments[index].id;
  });
}
