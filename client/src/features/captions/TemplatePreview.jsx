'use client';

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { getActiveWordIndex, groupingOptions, regroupSegments, splitWordsIntoLines } from '@framity/shared';
import { DesignPreview } from '@/features/motion/DesignPreview';
import { getDesign } from '@/features/motion/registry';
import { useNear } from '@/features/motion/useNear';
import { CaptionText } from './CaptionText';

// useLayoutEffect warns during server pre-rendering; the measurement only matters in the browser
const useBrowserLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

/** Seconds each sample word is "spoken" for, and the pause before the loop restarts. */
const WORD_SECONDS = 0.42;
const LOOP_PAUSE = 0.9;
const TICK_MS = 70;
/** A frozen preview shows the second word being spoken (so the highlight is visible). */
const STILL_TIME = WORD_SECONDS * 1.5;

function sampleSegment(text) {
  const words = text.split(/\s+/).filter(Boolean);
  return {
    id: 'sample',
    start: 0,
    end: words.length * WORD_SECONDS,
    text,
    words: words.map((word, i) => ({ word, start: i * WORD_SECONDS, end: (i + 1) * WORD_SECONDS })),
  };
}

/** Caption + active word at `time`, grouped exactly like the editor and the renderer. */
function frameAt(captions, time) {
  let caption = captions.find((c) => time >= c.start && time < c.end);
  // during the loop pause keep the last caption on screen, fully spoken
  if (!caption && time >= (captions.at(-1)?.end ?? 0)) caption = captions.at(-1);
  if (!caption) return { index: -1, word: -1 };
  const index = captions.indexOf(caption);
  const word = time >= caption.end ? caption.words.length - 1 : getActiveWordIndex(caption, time);
  return { index, word };
}

/** A template card. Animated designs are drawn by the motion engine, plain styles by CaptionText. */
export function TemplatePreview(props) {
  const { template, style } = props;
  const design = style ? getDesign(style.designId) : template?.design;
  if (!design) return <PlainPreview {...props} />;
  const { sample, play = 'view', aspect = 9 / 16, zoom = 1, centered = false, fit = false, className, transparent, children } = props;
  return (
    <DesignPreview
      design={design}
      style={style}
      sample={sample ?? template?.sample}
      mood={template?.mood}
      play={play}
      aspect={aspect}
      zoom={zoom}
      centered={centered}
      fit={fit}
      className={className}
      transparent={transparent}
    >
      {children}
    </DesignPreview>
  );
}

/**
 * A template playing its sample phrase in a 9:16 (or `aspect`) frame, drawn by the same
 * CaptionText the editor uses. Needs <CaptionFontFaces /> somewhere on the page.
 *
 * play: 'view'   animate while on screen (gallery, landing page)
 *       'hover'  still until hovered / focused (dense grids like the editor's)
 *       'always' | 'never'
 * zoom:     draw the text larger than true scale, for small cards (true scale = 1)
 * centered: place the caption in the middle of the card instead of at its own position
 * fit:      shrink the caption if it is wider than the card (keeps zoomed cards from clipping)
 * transparent: no mood gradient, so whatever is behind the card (e.g. a video) shows through
 */
function PlainPreview({
  template,
  style: styleOverride,
  sample,
  play = 'view',
  aspect = 9 / 16,
  zoom = 1,
  centered = false,
  fit = false,
  className = '',
  transparent = false,
  children,
}) {
  const baseStyle = styleOverride ?? template.style;
  const style = useMemo(
    () => (centered ? { ...baseStyle, positionX: 50, positionY: 50 } : baseStyle),
    [baseStyle, centered],
  );
  const text = sample ?? template?.sample ?? 'your captions look like this';
  const [from, to] = template?.mood ?? ['#1c1917', '#44403c'];

  const captions = useMemo(
    () =>
      regroupSegments([sampleSegment(text)], groupingOptions(style, { profanityFilter: false, autoEmoji: false })),
    [text, style],
  );

  const frameRef = useRef(null);
  const near = useNear(frameRef);
  const [height, setHeight] = useState(0);
  const [inView, setInView] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [frame, setFrame] = useState(() => frameAt(captions, STILL_TIME));

  // Frame size drives the caption scale (styles are authored for a 1920px-tall frame)
  useEffect(() => {
    const node = frameRef.current;
    if (!node) return;
    const observer = new ResizeObserver(() => setHeight(node.clientHeight));
    observer.observe(node);
    setHeight(node.clientHeight);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (play !== 'view') return;
    const node = frameRef.current;
    if (!node) return;
    const observer = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting), { rootMargin: '80px' });
    observer.observe(node);
    return () => observer.disconnect();
  }, [play]);

  const reduceMotion = useReducedMotion();
  const playing =
    !reduceMotion && (play === 'always' || (play === 'view' && inView) || (play === 'hover' && hovered));

  useEffect(() => {
    if (!playing) {
      setFrame(frameAt(captions, STILL_TIME));
      return;
    }
    const total = (captions.at(-1)?.end ?? 1) + LOOP_PAUSE;
    let time = 0;
    const timer = setInterval(() => {
      time = (time + TICK_MS / 1000) % total;
      const next = frameAt(captions, time);
      // only re-render when the caption or the spoken word changes
      setFrame((prev) => (prev.index === next.index && prev.word === next.word ? prev : next));
    }, TICK_MS);
    return () => clearInterval(timer);
  }, [playing, captions]);

  // Auto-fit: measure the caption at its natural size and scale it down to the card's width
  const fitRef = useRef(null);
  const [fitScale, setFitScale] = useState(1);
  useBrowserLayoutEffect(() => {
    if (!fit || !fitRef.current || !frameRef.current) return;
    const text = fitRef.current.firstElementChild;
    if (!text) return;
    const natural = text.getBoundingClientRect().width / fitScale;
    const room = frameRef.current.clientWidth * 0.9;
    const next = natural > room ? room / natural : 1;
    if (Math.abs(next - fitScale) > 0.02) setFitScale(next);
  });

  const caption = captions[frame.index] ?? null;
  const lines = caption ? splitWordsIntoLines(caption.words, style.maxWordsPerLine, style.maxCharsPerLine) : [];

  return (
    <div
      ref={frameRef}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      onFocus={() => setHovered(true)}
      onBlur={() => setHovered(false)}
      className={`caption-frame ${className}`.trim()}
      style={{ aspectRatio: aspect, background: transparent ? 'transparent' : `linear-gradient(160deg, ${from}, ${to})` }}
    >
      <div className="caption-frame-vignette" />
      {near && height > 0 && (
        <div
          ref={fitRef}
          className="caption-frame-layer"
          style={fit && fitScale < 1 ? { transform: `scale(${fitScale})`, transformOrigin: `${style.positionX}% ${style.positionY}%` } : undefined}
        >
          <CaptionText
            style={style}
            caption={caption}
            activeWordIndex={frame.word}
            lines={lines}
            scale={(height / 1920) * zoom}
          />
        </div>
      )}
      {children}
    </div>
  );
}

function useReducedMotion() {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    const query = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!query) return;
    setReduce(query.matches);
    const update = () => setReduce(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  return reduce;
}
