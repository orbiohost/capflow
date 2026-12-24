/*
 * Several styles in one text layer: "Ship **faster**" with one word in another colour, weight, font
 * or size.
 *
 * text.runs = { of, list: [{ from, to, color?, font?, weight?, italic?, size?, shift?, track? }] },
 * from / to counted in characters of `of`, the words the styles were set on; size is a multiple of the
 * layer's size, shift how far the words stand above the baseline (a fraction of the layer's size), track
 * extra room after each letter (thousandths of the letters' size: kerning by hand).
 * When the words are changed later (typing, a template, an expression), the ranges move with them:
 * they are worked out from what the two texts have in common, so nobody who changes the content
 * needs to know about runs.
 */
export const RUN_KEYS = ['color', 'font', 'weight', 'italic', 'size', 'shift', 'track'];
/** Superscript and subscript: smaller, and off the baseline. */
export const SUPER = { size: 0.6, shift: 0.33 };
export const SUB = { size: 0.6, shift: -0.14 };

/** The ranges for `content`, in order and not overlapping. */
export function runsFor(runs, content) {
  if (!runs?.list?.length || !content) return [];
  const { of = '', list } = runs;
  if (of === content) return list;
  let head = 0;
  while (head < of.length && head < content.length && of[head] === content[head]) head++;
  let tail = 0;
  while (tail < of.length - head && tail < content.length - head && of[of.length - 1 - tail] === content[content.length - 1 - tail]) tail++;
  const oldEnd = of.length - tail, newEnd = content.length - tail, shift = content.length - of.length;
  // what replaced the styled words takes their style
  const from = (i) => (i <= head ? i : i >= oldEnd ? i + shift : head);
  const to = (i) => (i < head ? i : i >= oldEnd ? i + shift : newEnd);
  return list.map((r) => ({ ...r, from: from(r.from), to: to(r.to) })).filter((r) => r.to > r.from);
}

const same = (a, b) => RUN_KEYS.every((k) => JSON.stringify(a[k]) === JSON.stringify(b[k]));

/**
 * Style characters from..to of a text (a clip's `text`). patch: run settings; null for one takes it
 * back to the layer's own. patch null: no styles there. Neighbours that look alike are joined.
 */
export function styleRange(text, from, to, patch) {
  const content = text.content || '';
  from = Math.max(0, Math.min(content.length, from));
  to = Math.max(from, Math.min(content.length, to));
  if (to === from) return;
  const list = runsFor(text.runs, content);
  const cuts = [...new Set([0, content.length, from, to, ...list.flatMap((r) => [r.from, r.to])])].sort((a, b) => a - b);
  const out = [];
  for (let i = 1; i < cuts.length; i++) {
    const [a, b] = [cuts[i - 1], cuts[i]];
    const now = list.find((r) => r.from <= a && r.to >= b);
    const next = {};
    for (const k of RUN_KEYS) if (now?.[k] !== undefined) next[k] = now[k];
    if (a >= from && b <= to) {
      if (!patch) for (const k of RUN_KEYS) delete next[k];
      else for (const [k, v] of Object.entries(patch)) if (v === null || v === undefined) delete next[k]; else next[k] = v;
    }
    if (!Object.keys(next).length) continue;
    const last = out[out.length - 1];
    if (last && last.to === a && same(last, next)) last.to = b;
    else out.push({ from: a, to: b, ...next });
  }
  text.runs = out.length ? { of: content, list: out } : null;
}

/** The style shared by characters from..to: each setting's value, or undefined where they differ or none is set. */
export function styleOf(text, from, to) {
  const list = runsFor(text.runs, text.content || '').filter((r) => r.to > from && r.from < to);
  const covered = list.reduce((n, r) => n + Math.min(r.to, to) - Math.max(r.from, from), 0);
  const out = {};
  if (!list.length || covered < to - from) return out;
  for (const k of RUN_KEYS) if (list[0][k] !== undefined && list.every((r) => JSON.stringify(r[k]) === JSON.stringify(list[0][k]))) out[k] = list[0][k];
  return out;
}

/** A line's text cut into pieces of one style: [{ text, from, run }], run null for the layer's own. */
export function cutRuns(list, text, start = 0) {
  if (!list?.length) return [{ text, from: 0, run: null }];
  const end = start + text.length, out = [];
  let i = start;
  for (const r of list) {
    if (r.to <= i || r.from >= end) continue;
    if (r.from > i) out.push({ text: text.slice(i - start, r.from - start), from: i - start, run: null });
    const a = Math.max(i, r.from), b = Math.min(end, r.to);
    out.push({ text: text.slice(a - start, b - start), from: a - start, run: r });
    i = b;
  }
  if (i < end) out.push({ text: text.slice(i - start), from: i - start, run: null });
  return out;
}

const RTL = /[\p{Script=Arabic}\p{Script=Hebrew}]/u, LTR = /\p{L}/u; // LTR: any letter, asked only of words that aren't RTL
/**
 * cutRuns pieces from left to right as they are read on screen. Drawn one after the other, words in
 * Arabic or Hebrew would stand in the wrong order: they are cut word by word there, and each stretch
 * of them runs from right to left.
 */
export function visualOrder(cuts) {
  if (!cuts.some((c) => RTL.test(c.text))) return cuts;
  const bits = cuts.flatMap((c) => [...c.text.matchAll(/\s+|\S+/g)].map((m) => ({ text: m[0], from: c.from + m.index, run: c.run })));
  const out = [];
  for (let i = 0; i < bits.length;) {
    if (!RTL.test(bits[i].text)) {
      out.push(bits[i++]);
      continue;
    }
    // up to the last such word before one that reads the other way
    let end = i;
    for (let j = i; j < bits.length && (RTL.test(bits[j].text) || !LTR.test(bits[j].text)); j++) if (RTL.test(bits[j].text)) end = j;
    out.push(...bits.slice(i, end + 1).reverse());
    i = end + 1;
  }
  return out;
}
