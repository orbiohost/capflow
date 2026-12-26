// The design notes of a Studio project: what the Assistant and connected apps read first, so an edit
// starts with knowing the video instead of looking at all of it again.
//
// The facts (shape, colours, fonts, the parts of the video, usual animation, sound) are made here from
// the project itself each time they are read: no AI, no credits, never out of date. Kept in
// StudioProject.notes is only what can't be read from it:
//   { own: the user's lines, made: [{ id, text, from, at }] decisions the AI wrote down, seen: what the
//     files show (ai/sight.js) }
// `from` is the Assistant's request, so undoing it takes its decisions back.
import { clipEnd, clipsOnTrack, frameSize, projectDuration } from '@framity/shared/studio/model';
import { timelineSegments } from '@framity/shared/studio/transcript';
import { prisma } from '../db.js';
import { badRequest } from './errors.js';
import { parseJson } from './studioProjects.js';
import { shotsOf } from './ai/shots.js';

export const NOTES_MOST = 3000, NOTES_SHORT = 1500, OWN_MOST = 1500;
const MOST_MADE = 24, MADE_LONG = 160;
const round = (n) => Math.round(n * 100) / 100;
// eslint-disable-next-line no-control-regex
const line = (s, max) => { const t = String(s ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim(); return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t; };
const key = (userId, clientId) => ({ userId_clientId: { userId, clientId } });

const clean = (n) => ({ own: typeof n?.own === 'string' ? n.own : '', made: Array.isArray(n?.made) ? n.made : [], seen: n?.seen && typeof n.seen === 'object' ? n.seen : {} });
export const notesIn = (row) => clean(parseJson(row?.notes, {}));

const turns = new Map(); // "user:project" -> the last change in line, so two at once don't lose one
/** change(notes) alters them in place. Never makes a new version of the project. */
export async function changeNotes(userId, clientId, change) {
  const id = `${userId}:${clientId}`, work = async () => {
    const row = await prisma.studioProject.findUnique({ where: key(userId, clientId), select: { notes: true } });
    if (!row) return null;
    const notes = notesIn(row), before = JSON.stringify(notes);
    change(notes);
    notes.made = notes.made.slice(-MOST_MADE);
    if (JSON.stringify(notes) !== before) await prisma.studioProject.update({ where: key(userId, clientId), data: { notes: JSON.stringify(notes) } });
    return notes;
  };
  const turn = (turns.get(id) || Promise.resolve()).then(work, work);
  turns.set(id, turn);
  try { return await turn; } finally { if (turns.get(id) === turn) turns.delete(id); }
}

const same = (a, b) => a.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim() === b.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/** A decision worth knowing at the next edit. from: the Assistant's request, or 'app'. */
export function addDecision(userId, clientId, text, from) {
  const t = line(text, MADE_LONG);
  if (!t) throw badRequest('Say what was decided');
  return changeNotes(userId, clientId, (n) => { n.made = [...n.made.filter((m) => !same(m.text, t)), { id: Math.random().toString(36).slice(2, 10), text: t, from, at: Date.now() }]; });
}
export const dropDecisions = (userId, clientId, from) => changeNotes(userId, clientId, (n) => { n.made = n.made.filter((m) => m.from !== from); });
export const setOwn = (userId, clientId, text) => changeNotes(userId, clientId, (n) => { n.own = String(text ?? '').replace(/\r/g, '').slice(0, OWN_MOST).trim(); });
export const removeDecision = (userId, clientId, id) => changeNotes(userId, clientId, (n) => { n.made = n.made.filter((m) => m.id !== id); });
export const addSeen = (userId, clientId, seen) => changeNotes(userId, clientId, (n) => { n.seen = Object.fromEntries(Object.entries({ ...n.seen, ...seen }).slice(-120)); });
/** A copy of a project takes its notes along; its files have new ids. */
export async function copyNotes(userId, from, to, map) {
  const was = notesIn(await prisma.studioProject.findUnique({ where: key(userId, from), select: { notes: true } }));
  if (!was.own && !was.made.length && !Object.keys(was.seen).length) return;
  await changeNotes(userId, to, (n) => Object.assign(n, { own: was.own, made: was.made.map((m) => ({ ...m, from: 'copy' })), seen: Object.fromEntries(Object.entries(was.seen).map(([id, s]) => [map[id] || id, s])) }));
}

// ---- the facts ---

const count = (list) => { const m = new Map(); for (const v of list) if (v) m.set(v, (m.get(v) || 0) + 1); return [...m].sort((a, b) => b[1] - a[1]); };
const often = (list, most) => count(list).slice(0, most).map(([v, n]) => (n > 1 ? `${v} (${n})` : v)).join(', ');
const hex = (c) => (typeof c === 'string' && /^(#[0-9a-f]{3,8}|rgba?\([^)]*\))$/i.test(c.trim()) ? c.trim().toLowerCase() : null);

function styleOf(doc) {
  const clips = [...doc.clips, ...(doc.comps || []).flatMap((c) => c.nested?.clips || [])], texts = clips.filter((c) => c.text), out = [], { width, height } = frameSize(doc.settings || {});
  out.push(`- ${width} x ${height} (${doc.settings?.aspect || 'custom'}), ${doc.settings?.fps || 30} fps, ${round(projectDuration(doc))} s, background ${doc.settings?.background || '#000000'}`);
  const colours = often([...texts.flatMap((c) => [hex(c.text.color), c.text.background && hex(c.text.bgColor)]), ...clips.flatMap((c) => [hex(c.shape?.fill), hex(c.fill), hex(c.motion?.color)])], 7);
  if (colours) out.push(`- Colours: ${colours}`);
  if (texts.length) {
    const fonts = count(texts.map((c) => c.text.font)).slice(0, 4).map(([f]) => { const sizes = texts.filter((c) => c.text.font === f).map((c) => Math.round((c.text.size || 0) * (c.transform?.scale ?? 1))); return `${f} ${Math.min(...sizes) === Math.max(...sizes) ? sizes[0] : `${Math.min(...sizes)} to ${Math.max(...sizes)}`} px`; });
    out.push(`- Fonts: ${fonts.join(', ')}`);
    const come = often(texts.flatMap((c) => [c.moves?.in?.id, c.text.anim?.in !== 'none' && c.text.anim?.in, ...(c.text.animators || []).map((a) => a.name)]), 5), go = often(texts.map((c) => c.text.anim?.out !== 'none' && c.text.anim?.out), 3);
    if (come || go) out.push(`- Texts come in with ${come || 'nothing'}${go ? `, leave with ${go}` : ''}`);
  }
  const cuts = often(clips.map((c) => c.transitionIn?.type), 4), looks = often(clips.map((c) => c.color?.filter), 3), effects = often(clips.flatMap((c) => [...(c.effects || []), ...(c.gfx || [])].map((e) => e.type)), 5);
  if (cuts) out.push(`- Transitions: ${cuts}`);
  if (looks || effects) out.push(`- Look: ${[looks && `filter ${looks}`, effects && `effects ${effects}`].filter(Boolean).join('; ')}`);
  const sounds = doc.clips.filter((c) => c.kind === 'audio'), name = (c) => line(c.name || doc.media.find((m) => m.id === c.mediaId)?.name || 'sound', 40), role = (r) => sounds.filter((c) => c.audio?.role === r);
  if (sounds.length) out.push(`- Sound: ${[role('music').length && `music ${[...new Set(role('music').map(name))].slice(0, 2).join(', ')}`, role('voice').length && `${role('voice').length} voice clips`, role('sfx').length && `${role('sfx').length} sound effects`, sounds.filter((c) => !['music', 'voice', 'sfx'].includes(c.audio?.role)).slice(0, 3).map(name).join(', ')].filter(Boolean).join('; ')}`);
  const lines = doc.captions?.segments?.length || 0;
  if (lines) out.push(`- Captions: ${lines} lines, ${doc.captions.enabled === false ? 'hidden' : `style ${doc.captions.presetId || 'own'}`}`);
  return out;
}

/** The video in its parts: each clip of the main row, or stretches of time when it has none. */
function partsOf(doc, seen, size) {
  const main = doc.tracks.find((t) => t.main), row = main ? clipsOnTrack(doc, main.id) : [], end = projectDuration(doc), n = Math.min(12, Math.ceil(end / 5));
  const parts = row.length ? row.map((c) => ({ c, from: c.start, to: clipEnd(c) })) : Array.from({ length: n }, (_, i) => ({ from: (end * i) / n, to: (end * (i + 1)) / n }));
  const speech = doc.captions ? timelineSegments(doc) : [];
  return parts.map(({ c, from, to }) => {
    const during = (x) => Math.min(x.end ?? clipEnd(x), to) - Math.max(x.start, from) > 0.2, starts = (x) => x.start >= from - 0.05 && x.start < to - 0.05;
    const shows = c ? shotsOf(c, seen).map((s) => s.what).join('; ') : '', said = speech.filter((s) => starts(s)).map((s) => s.text).join(' ');
    const over = doc.clips.filter((x) => x !== c && !['audio', 'adjustment', 'null', 'camera', 'light'].includes(x.kind) && during(x) && starts(x)).map((x) => (x.text ? `"${line(x.text.content, 40)}"` : x.motion ? `${x.motion.type} graphic` : x.name ? line(x.name, 30) : x.kind));
    return [`- ${round(from)}-${round(to)} s${c ? ` ${line(c.name || doc.media.find((m) => m.id === c.mediaId)?.name || c.kind, 40)} [${c.id}]` : ''}`, shows && `shows ${line(shows, size)}`, over.length && `on it ${over.slice(0, 5).join(', ')}`, said && `said "${line(said, size)}"`].filter(Boolean).join('; ');
  });
}
/** As many lines as fit; the middle goes first. */
function fit(lines, max) {
  const all = lines.join('\n');
  if (all.length <= max) return all;
  const head = [], tail = [];
  let left = max - 40;
  for (let i = 0, j = lines.length - 1; i <= j; i++, j--) {
    if (lines[i].length + 1 > left) break;
    head.push(lines[i]); left -= lines[i].length + 1;
    if (i === j || lines[j].length + 1 > left) continue;
    tail.unshift(lines[j]); left -= lines[j].length + 1;
  }
  return [...head, `- (${lines.length - head.length - tail.length} more parts)`, ...tail].join('\n');
}

/** The user's lines and the decisions: the newest in full, the older ones shorter. */
function decisions(notes, max) {
  const own = line(notes.own.replace(/\n+/g, '; '), Math.round(max * 0.6)), out = own ? [`- The user wrote: ${own}`] : [], list = notes.made.map((m, i) => `- ${line(m.text, i >= notes.made.length - 8 ? MADE_LONG : 60)}`);
  let left = max - own.length;
  const kept = [];
  for (const l of list.reverse()) { if (l.length + 1 > left) break; left -= l.length + 1; kept.unshift(l); }
  return [...out, ...kept];
}

/**
 * The notes as text, at most `max` characters. parts: false leaves out what the Assistant's own list of
 * clips says anyway.
 */
export function notesText(doc, notes, { max = NOTES_MOST, parts = true, name = doc.name } = {}) {
  const decided = decisions(notes, Math.round(max * 0.4)), out = [`# ${line(name || 'Untitled project', 80)}`];
  if (decided.length) out.push('', '## Decided', ...decided);
  out.push('', '## Style', ...fit(styleOf(doc), Math.round(max * 0.35)).split('\n'));
  if (parts) { const left = max - out.join('\n').length - 14, n = Math.max(1, doc.clips.length); out.push('', '## Parts', fit(partsOf(doc, notes.seen, Math.max(40, Math.min(160, Math.round(left / n)))), left)); }
  return out.join('\n').slice(0, max);
}
