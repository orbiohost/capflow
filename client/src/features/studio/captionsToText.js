/*
 * Captions → text layers (Premiere's "Upgrade caption to graphic").
 *
 * The caption layer (captions.js) is one special layer drawn from the transcript. This turns what
 * it shows into ordinary text clips, so each line can be edited, moved, keyframed and given effects:
 *
 *   split 'caption'  one text clip per caption (its lines joined with line breaks)
 *         'line'     one text clip per line, stacked where the caption's lines were
 *         'word'     one text clip per word, shown while it is spoken
 *
 * The look is mapped from the caption style (font, size, colours, outline, shadow, line boxes,
 * position). The spoken-word highlight (word swap, karaoke, scale, box) and word-by-word reveal
 * become text animators whose expression selectors use the word times, so they play exactly
 * when the captions did. Pure: no store, no DOM (tests run it in node).
 */
import { splitWordsIntoLines } from '@framity/shared';
import { makeClip, uid } from './model';

// captions are designed on a 1080 × 1920 frame (H / 1920 per px); text uses H / 1080
const K = 1080 / 1920;
const r3 = (v) => Math.round(v * 1000) / 1000;

const hexA = (hex, a) => {
  const h = String(hex || '#000000').replace('#', '');
  const f = h.length === 3 ? h.split('').map((x) => x + x).join('') : h.padEnd(6, '0');
  return `rgba(${parseInt(f.slice(0, 2), 16)},${parseInt(f.slice(2, 4), 16)},${parseInt(f.slice(4, 6), 16)},${r3(Math.max(0, Math.min(1, a)))})`;
};

/** The text fields that look like the caption style. `gradient`: the studio's word gradient, if any. */
export function captionTextFields(style, gradient = null) {
  const box = (style.boxOpacity ?? 0) > 0.05;
  const shadow = !box && (style.shadowBlur > 0 || style.shadowOffsetX || style.shadowOffsetY);
  return {
    font: style.fontFamily || 'Montserrat',
    weight: Number(style.fontWeight) || 700,
    italic: !!style.italic,
    uppercase: !!style.uppercase,
    size: r3((style.fontSize || 48) * K),
    color: gradient || style.textColor || '#ffffff',
    letterSpacing: r3((style.letterSpacing || 0) * K),
    lineHeight: style.lineSpacing || 1.15,
    align: style.alignment || 'center',
    strokeColor: style.outlineColor || '#000000',
    strokeWidth: box ? 0 : r3((style.outlineWidth || 0) * K),
    shadow: !!shadow,
    shadowColor: style.shadowColor ? hexA(style.shadowColor, 0.8) : 'rgba(0,0,0,0.6)',
    shadowBlur: r3(Math.max(2, (style.shadowBlur || 0) * K)),
    background: box,
    bgMode: 'fit',
    bgColor: hexA(style.boxColor, style.boxOpacity ?? 0),
    bgPadding: r3((style.boxPaddingX || 16) * K),
    bgRadius: r3((style.boxBorderRadius || 0) * K),
    box: false,
    anim: { in: style.animation && style.animation !== 'none' ? 'pop' : 'none', out: 'none', loop: 'none', inDuration: 0.2, outDuration: 0.2 },
  };
}

/** A sum of "this word, in this time window" terms; 100 where it holds (textIndex is 1-based, by word). */
function windowsExpr(windows) {
  const terms = windows.map(([i, a, b]) => `(textIndex == ${i}) * (time >= ${r3(a)})${b == null ? '' : ` * (time < ${r3(b)})`}`);
  return terms.length ? `(${terms.join(' + ')}) * 100` : '0';
}

const exprAnimator = (name, props, expression) => ({
  id: uid('anim'), name, enabled: true, props,
  selectors: [{ id: uid('sel'), type: 'expression', mode: 'add', basedOn: 'words', amount: 100, expression }],
});

/**
 * Animators for one text clip showing `words` (timeline times) from `start`. Highlight: the word
 * being spoken (until the next one starts, so there's no flicker in between); karaoke keeps the
 * sung words lit. Reveal: words appear as they are spoken.
 */
export function wordAnimators(style, words, start, end) {
  const out = [];
  const mode = style.highlightMode || 'none';
  if (mode !== 'none' && words.length > 1) {
    const win = words.map((w, k) => [k + 1, w.start - start, mode === 'karaoke' ? null : (words[k + 1]?.start ?? end) - start]);
    const props = { color: style.highlightColor || '#ffe600' };
    if (mode === 'scale') props.scale = 115;
    out.push(exprAnimator('Spoken word', props, windowsExpr(win)));
  }
  if ((style.wordReveal || style.animation === 'typewriter') && words.length > 1) {
    // not spoken yet: hidden
    const win = words.map((w, k) => [k + 1, 0, w.start - start]);
    out.push(exprAnimator('Reveal words', { opacity: 0 }, windowsExpr(win)));
  }
  return out;
}

const clean = (w) => String(w.word ?? '').replace(/\s+/g, '');

/**
 * Text clips for `captions` (timelineCaptions: [{ start, end, words: [{ word, start, end }] }]).
 * Returns [{ clip, lane }]: `lane` 0, 1, … tells which of the new tracks it goes on (lines of one
 * caption overlap in time, so they need tracks of their own).
 */
export function captionsToTextClips(captions, style, { split = 'caption', gradient = null } = {}) {
  const base = captionTextFields(style, gradient);
  const lineH = (base.size * base.lineHeight) / 1080; // one line, as a fraction of the frame height
  const x = r3((style.positionX ?? 50) / 100 - 0.5);
  const y0 = (style.positionY ?? 78) / 100 - 0.5;
  const out = [];
  const group = uid('g_');
  const make = (name, content, start, end, y, animators, lane) => {
    const text = { ...structuredClone(base), content };
    if (animators.length) Object.assign(text, { advanced: true, animators });
    const clip = makeClip('text', { name, start: r3(start), duration: r3(Math.max(0.05, end - start)), text });
    clip.transform = { ...clip.transform, x, y: r3(y) };
    clip.groupId = group;
    clip.captionText = true; // made from captions (the inspector offers "style all like this")
    out.push({ clip, lane });
  };
  const named = (s) => (s.length > 28 ? `${s.slice(0, 27)}…` : s);

  for (const cap of captions) {
    const words = (cap.words || []).filter((w) => clean(w));
    if (!words.length) continue;
    const end = cap.end ?? words[words.length - 1].end;
    if (split === 'word') {
      words.forEach((w, k) => {
        const until = Math.max(w.end, Math.min(words[k + 1]?.start ?? end, end));
        make(clean(w), clean(w), w.start, until, y0, [], 0);
      });
      continue;
    }
    const lines = splitWordsIntoLines(words, style.maxWordsPerLine, style.maxCharsPerLine);
    if (split === 'line') {
      lines.forEach((line, li) => {
        const lw = line.map((i) => words[i]);
        const content = lw.map(clean).join(' ');
        const y = y0 + (li - (lines.length - 1) / 2) * lineH;
        make(named(content), content, cap.start, end, y, wordAnimators(style, lw, cap.start, end), li);
      });
      continue;
    }
    const content = lines.map((line) => line.map((i) => clean(words[i])).join(' ')).join('\n');
    make(named(content.replace(/\n/g, ' ')), content, cap.start, end, y0, wordAnimators(style, words, cap.start, end), 0);
  }
  return out;
}
