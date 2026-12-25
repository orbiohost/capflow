// The ready-made steps of a skill. A recipe has blanks and steps:
//   blanks: [{ key, about, type: text | number | color | list | media, needed, value }]   (value: when it is left out)
//   steps:  [{ as, tool, args, if, each }]
//   { $each: list, … } inside a list of args: one of these for every entry; {item_1} {item_2} are its parts around "|".
// {tips_count} is how many entries a list has, {off} the discount worked out from the blanks price and was.
// In args, "{title}" is a blank, "{start+0.5}" a sum with + - * /, and "$name.clip_id" the clip an earlier step
// made. A text with a blank nobody filled in is left out, so an old price never shows as "₹".
// if: only when that blank has a value. each: once for every entry of a list, as {item}, counted by {i}.
// The steps are edits like all others: batch_edit checks and saves them, together or not at all.
import { badRequest } from '../../errors.js';

export const VARIABLES = ['start', 'end', 'item', 'item_1', 'item_2', 'item_3', 'item_4', 'i', 'off']; // start: where it begins; end: where the video ended before
/** Steps that are not edits of the document itself: they run after the others. */
export const AFTER = new Set(['add_music', 'add_sfx']);
export const mayStep = (tool) => !!tool && (AFTER.has(tool.name) || (!!tool.apply && !tool.annotations?.destructiveHint && !['batch_edit', 'update_project'].includes(tool.name)));

const NAME = /[a-z_][a-z0-9_]*/g;
const HOLE = /\{([a-z0-9_ .+\-*/]+)\}/g;
const withItem = (values, item, i) => ({ ...values, item, i, ...Object.fromEntries(String(item).split('|').map((x, k) => [`item_${k + 1}`, x.trim()])) });
const amount = (v) => Number(String(v ?? '').replace(/,(?=\d)/g, '').match(/\d+(\.\d+)?/)?.[0]);
const empty = (v) => v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length);

/** "start+i*1.2" with the values, or undefined when one is missing. */
function sum(text, values) {
  const parts = text.replace(/\s+/g, '').match(/[a-z_][a-z0-9_]*|\d+(?:\.\d+)?|[+\-*/]/g) || [];
  if (parts.join('') !== text.replace(/\s+/g, '')) throw badRequest(`"{${text}}" is not a blank or a sum`);
  if (parts.length === 1) return /^\d/.test(parts[0]) ? Number(parts[0]) : values[parts[0]];
  let total = 0, sign = 1, now = null, op = null;
  for (const p of parts) {
    if ('+-*/'.includes(p)) {
      if (p === '+' || p === '-') { total += sign * (now ?? 0); sign = p === '-' ? -1 : 1; now = null; op = null; } else op = p;
      continue;
    }
    const v = /^\d/.test(p) ? Number(p) : values[p];
    if (empty(v) || !Number.isFinite(Number(v))) return undefined;
    now = op === '*' ? now * Number(v) : op === '/' ? now / Number(v) : Number(v);
  }
  return Math.round((total + sign * (now ?? 0)) * 1000) / 1000;
}

const GONE = Symbol('gone');
/** Words of scenes and graphics: what is left out there shows an example, so it is said to be nothing. */
const NOTHING = { content: null, settings: '' };
function put(v, values, nothing = GONE) {
  if (typeof v === 'string') {
    const whole = v.match(/^\{([a-z0-9_ .+\-*/]+)\}$/);
    if (whole) { const got = sum(whole[1], values); return empty(got) ? GONE : got; }
    let gone = false;
    const text = v.replace(HOLE, (_, k) => { const got = sum(k, values); if (empty(got)) gone = true; return Array.isArray(got) ? got.join(', ') : String(got ?? ''); });
    return gone ? GONE : text;
  }
  if (Array.isArray(v)) return v.flatMap((x) => { if (x?.$each) { const { $each, ...one } = x; return (values[$each] || []).map((item, i) => put(one, withItem(values, item, i))); } const got = put(x, values); return got === GONE ? [] : typeof x === 'string' && Array.isArray(got) ? got : [got]; });
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => { let got = put(x, values, k in NOTHING ? NOTHING[k] : nothing); if (k === 'text' && typeof got === 'number') got = String(got); return [k, got === GONE ? nothing : got]; }).filter(([, x]) => x !== GONE));
  return v;
}

/** Every blank a step names, for checking a recipe. */
export function namesIn(v) {
  if (typeof v === 'string') return [...v.matchAll(HOLE)].flatMap((m) => m[1].match(NAME) || []);
  if (v?.$each) { const { $each, ...one } = v; return [$each, ...namesIn(one)]; }
  return v && typeof v === 'object' ? Object.values(v).flatMap(namesIn) : [];
}
export function refsIn(v) {
  if (typeof v === 'string') return [...v.matchAll(/^\$([a-z][a-z0-9_]*)\./g)].map((m) => m[1]);
  return v && typeof v === 'object' ? Object.values(v).flatMap(refsIn) : [];
}

function valueOf(blank, v) {
  if (empty(v)) return blank.value;
  if (blank.type === 'number') {
    const n = typeof v === 'number' ? v : Number(String(v).replace(/,(?=\d)/g, '').match(/-?\d+(\.\d+)?/)?.[0]);
    if (!Number.isFinite(n)) throw badRequest(`"${blank.key}" must be a number`);
    return n;
  }
  if (blank.type === 'color') {
    if (!/^#[0-9a-f]{6}$/i.test(String(v))) throw badRequest(`"${blank.key}" must be a colour as #rrggbb`);
    return String(v);
  }
  if (blank.type === 'list' || blank.type === 'media') return (Array.isArray(v) ? v : String(v).split(/\n|;/)).map((x) => String(x).trim().slice(0, 300)).filter(Boolean).slice(0, 12);
  return (Array.isArray(v) ? v.join(', ') : typeof v === 'object' ? '' : String(v)).trim().slice(0, 500);
}

/** What was filled in -> { edits: for batch_edit, names: which step each is, after: [{ tool, args }] }. */
export function fillRecipe(recipe, fill = {}, { start = 0, end = 0 } = {}) {
  const values = { start: Number.isFinite(Number(fill.start)) && !empty(fill.start) ? Math.max(0, Number(fill.start)) : start, end };
  for (const b of recipe.blanks) {
    values[b.key] = valueOf(b, fill[b.key]);
    if (['list', 'media'].includes(b.type)) values[`${b.key}_count`] = values[b.key]?.length || 0;
  }
  // never written by the model: worked out, and only from two real prices
  if (amount(values.price) > 0 && amount(values.was) > amount(values.price)) values.off = Math.round((1 - amount(values.price) / amount(values.was)) * 100);
  const missing = recipe.blanks.filter((b) => b.needed && empty(values[b.key]));
  if (missing.length) throw badRequest(`This needs ${missing.map((b) => `"${b.key}" (${b.about})`).join(', ')}. Nothing was changed. Ask the user for what you don't know; never make up a price, a name or a phone number`);
  const edits = [], names = [], after = [], place = new Map();
  for (const s of recipe.steps) {
    if (s.if && empty(values[s.if])) continue;
    for (const [i, item] of (s.each ? values[s.each] || [] : [null]).entries()) {
      if (refsIn(s.args).some((r) => !place.has(r))) continue; // the step it builds on was left out
      // first the links, then the words: what a user wrote never becomes a link
      const steps = JSON.parse(JSON.stringify(s.args || {}).replace(/"\$([a-z][a-z0-9_]*)\./g, (_, r) => `"$${place.get(r)}.`));
      const linked = put(steps, { ...values, ...(s.each ? withItem(values, item, i) : {}) });
      if (AFTER.has(s.tool)) { after.push({ tool: s.tool, args: linked }); continue; }
      edits.push({ tool: s.tool, args: linked });
      names.push(s.as || s.tool);
      if (s.as && !place.has(s.as)) place.set(s.as, edits.length);
    }
  }
  if (!edits.length) throw badRequest('With these blanks there is nothing to do');
  return { edits, names, after };
}
