// Motion for an AI assistant: positions joined by curves (motion paths), shapes that turn into other
// shapes, and words with a style of their own inside one text layer. The maths is the editor's own
// (@framity/shared/studio), so what an assistant makes here can be changed by hand afterwards.
import { badRequest } from '../errors.js';
import { EASINGS, clipEnd, ease, frameSize, valueAt } from '@framity/shared/studio/model';
import { cutBezier } from '@framity/shared/studio/easing';
import { morphShape, morphTarget } from '@framity/shared/studio/layers';
import { framesFromContour, pairKeys, pathKeys, setHandles, smoothPath, straightPath } from '@framity/shared/studio/motionPath';
import { fillOf, outlineOf } from '@framity/shared/studio/morph';
import { flatten, parsePath } from '@framity/shared/studio/svg';
import { SUB, SUPER, runsFor, styleRange } from '@framity/shared/studio/textRuns';
import { SHAPES } from '@framity/shared/studio/catalog';
import { geometry, readSvg } from './shapeTools.js';
import { BASE, EASE_HELP, P, PAINT, clipOf, easeArg, easeOf, editableClip, fontName, fontNote, fontWeight, num, obj, oneOf, paint, paintArg, round, str } from './helpers.js';

const movable = (doc, id) => {
  const clip = editableClip(doc, id);
  if (clip.kind === 'audio') throw badRequest('That clip has no picture to move');
  return clip;
};

/** Where in the clip something runs: { from, len } in seconds from its start. */
const span = (clip, a, fallback) => {
  const from = num(a.from ?? 0, 'from', { min: 0, max: clip.duration });
  const room = Math.max(0.05, clip.duration - from);
  return { from, len: Math.min(num(a.duration ?? fallback ?? room, 'duration', { min: 0.05 }), room) };
};

// ---- moving along a curve ----------------------------------------------------------------------

/** The line's points with the ones that lie on top of each other joined: they would share a moment. */
function distinct(contour) {
  const points = [];
  for (const p of contour.points) {
    const last = points.at(-1);
    if (last && Math.hypot(p.x - last.x, p.y - last.y) < 1e-6 && !last.ox && !last.oy && !p.ix && !p.iy) Object.assign(last, { ox: p.ox, oy: p.oy });
    else points.push({ ...p });
  }
  return { ...contour, points };
}

/** Many small steps instead of curves, for a move that swings back and forth over several points. */
function bakedFrames(contour, { from, len, easing, W, H }) {
  const pts = flatten(contour, 40);
  if (contour.closed) pts.push(pts[0]);
  const dist = [0];
  for (let i = 1; i < pts.length; i++) dist.push(dist[i - 1] + Math.hypot((pts[i][0] - pts[i - 1][0]) * W, (pts[i][1] - pts[i - 1][1]) * H));
  const total = dist.at(-1);
  if (!(total > 0)) return null;
  const n = Math.max(12, Math.min(240, Math.ceil(len * 30)));
  const out = { x: [], y: [], angle: [], length: total / H };
  let prev = null;
  for (let i = 0; i <= n; i++) {
    const d = (i === n ? 1 : Math.max(0, Math.min(1, ease(easing, i / n, len)))) * total;
    const j = Math.max(1, dist.findIndex((x) => x >= d - 1e-9));
    const [p, q] = [pts[j - 1], pts[j]], f = (d - dist[j - 1]) / (dist[j] - dist[j - 1] || 1);
    let angle = (Math.atan2((q[1] - p[1]) * H, (q[0] - p[0]) * W) * 180) / Math.PI;
    // the short way round, so it never spins back
    if (prev !== null) angle += 360 * Math.round((prev - angle) / 360);
    prev = angle;
    const t = from + (len * i) / n;
    out.x.push({ t, v: p[0] + (q[0] - p[0]) * f, ease: 'linear' });
    out.y.push({ t, v: p[1] + (q[1] - p[1]) * f, ease: 'linear' });
    out.angle.push({ t, v: angle, ease: 'linear' });
  }
  return out;
}

const pair = (v, what) => {
  if (v === undefined) return undefined;
  if (v === null) return null;
  if (!Array.isArray(v) || v.length !== 2) throw badRequest(`${what} must be [x, y]`);
  return v.map((n) => num(n, what, { min: -10, max: 10 }));
};

const animateAlong = {
  name: 'animate_along_path',
  title: 'Move along a curve',
  description: 'Make a clip travel along your own curve (SVG path data in project pixels, 0,0 = top left of the video): a plane across a map, a dot around a logo, a card that swoops in. The centre of the clip follows the line at an even speed, shaped by ease. It becomes a motion path of a few curved keyframes the user can drag. Replaces its x / y animation. To also show the line, add_shape the same path with coordinates "frame" and draw_on.',
  scope: 'write',
  inputSchema: obj({ ...P, ...BASE, clip_id: { type: 'string' }, path: { type: 'string', description: 'One line, e.g. "M200 900 C600 100 1300 100 1700 900"' }, from: { type: 'number', description: 'Seconds from the clip start, default 0' }, duration: { type: 'number', description: 'Seconds, default to the end of the clip' }, ease: easeArg(EASE_HELP), turn: { type: 'boolean', description: 'Also turn the clip to face along the line (auto-orient). false = stop doing that' }, turn_offset: { type: 'number', description: 'Degrees added when turning (90 if the artwork points up)' } }, ['project_id', 'clip_id', 'path']),
  apply: (doc, a) => {
    const clip = movable(doc, a.clip_id);
    const lines = readSvg(() => parsePath(str(a.path, 'path', 20_000)));
    if (lines.length > 1) throw badRequest('The path must be one line (a single M)');
    const { width: W, height: H } = frameSize(doc.settings);
    const box = clip.box || { x: 0, y: 0, w: 1, h: 1 };
    const contour = distinct({
      closed: lines[0].closed,
      points: lines[0].points.map((p) => ({
        x: p.x / W - (box.x + box.w / 2), y: p.y / H - (box.y + box.h / 2),
        ix: (p.ix || 0) / W, iy: (p.iy || 0) / H, ox: (p.ox || 0) / W, oy: (p.oy || 0) / H,
      })),
    });
    const { from, len } = span(clip, a);
    const easing = easeOf(a.ease);
    const turnOffset = num(a.turn_offset ?? 0, 'turn_offset');
    const curve = Array.isArray(easing) ? easing : EASINGS[easing];
    const segments = contour.points.length - (contour.closed ? 0 : 1);
    // one curve can have any ease; over several, only a bezier can be cut up between them
    let frames = segments === 1 || curve
      ? framesFromContour(contour, { from, duration: len, asp: W / H, easing, cut: (e, marks) => (marks.length ? cutBezier(curve, marks) : [{ ease: e, end: 1 }]) })
      : null;
    // so many points that some share a moment
    if (frames?.x.some((k, i, all) => i && k.t - all[i - 1].t < 1e-3)) frames = null;
    const baked = frames ? null : bakedFrames(contour, { from, len, easing, W, H });
    const made = frames || baked;
    if (!made) throw badRequest('The path has no length');
    clip.keyframes.x = made.x;
    clip.keyframes.y = made.y;
    if (a.turn !== undefined) clip.orient = !!a.turn && !baked;
    if (a.turn) {
      delete clip.keyframes.rotation;
      clip.transform.rotation = turnOffset;
      // a swing goes back over the line: it keeps facing forward, so the angle is written down
      if (baked) clip.keyframes.rotation = baked.angle.map((k) => ({ ...k, v: k.v + turnOffset }));
    }
    return {
      clip_id: clip.id, start: round(clip.start), moves_from: round(clip.start + from), moves_to: round(Math.min(clipEnd(clip), clip.start + from + len)),
      length_px: Math.round(made.length * H), keyframes: made.x.length, ...(clip.orient ? { auto_orient: true } : {}),
    };
  },
};

const setMotionPath = {
  name: 'set_motion_path',
  title: 'Draw or reshape a motion path',
  description: 'Move a clip through positions joined by one smooth curve, as in After Effects. Give points (time, x, y in the same units as transform: 0,0 = centre of the frame, 0.5 = its right / bottom edge) to replace the x / y animation, or leave them out to reshape the one there: curve "smooth" rounds every corner, "straight" takes the curves away. auto_orient turns the clip to face where it is going. For a curve you already have as SVG path data use animate_along_path.',
  scope: 'write',
  inputSchema: obj({
    ...P, ...BASE, clip_id: { type: 'string' },
    points: {
      type: 'array', maxItems: 200, description: 'At least two, each at its own time',
      items: {
        type: 'object', required: ['time', 'x', 'y'],
        properties: {
          time: { type: 'number', description: 'Seconds from the clip start' }, x: { type: 'number' }, y: { type: 'number' },
          ease: easeArg(`Speed from here to the next point. Default linear: an even speed through all points. ${EASE_HELP}`),
          in: { type: 'array', items: { type: 'number' }, description: 'Your own curve handle arriving here, [x, y] as an offset from the point' },
          out: { type: 'array', items: { type: 'number' }, description: 'The handle leaving here' },
        },
      },
    },
    curve: { type: 'string', enum: ['smooth', 'straight'], description: 'Default smooth, or straight when you give handles of your own (points without one are corners)' },
    auto_orient: { type: 'boolean', description: 'Face the direction of travel; its own rotation is added (90 if the artwork points up)' },
    even_speed: { type: 'boolean', description: 'true: the points between the first and the last find their own time, so the whole move runs at one even speed with the first point\'s ease (roving keyframes). false: they keep the times they have now' },
  }, ['project_id', 'clip_id']),
  apply: (doc, a) => {
    const clip = movable(doc, a.clip_id);
    const { width: W, height: H } = frameSize(doc.settings);
    if (a.points === undefined && a.curve === undefined && a.auto_orient === undefined && a.even_speed === undefined) throw badRequest('Give points, curve, even_speed or auto_orient');
    const given = a.points;
    if (given !== undefined) {
      if (!Array.isArray(given) || given.length < 2 || given.length > 200) throw badRequest('points must be a list of 2 to 200 positions');
      const pts = given.map((p) => ({
        t: num(p?.time, 'time', { min: 0, max: clip.duration }), x: num(p.x, 'x', { min: -10, max: 10 }), y: num(p.y, 'y', { min: -10, max: 10 }),
        ease: easeOf(p.ease, 'linear'), in: pair(p.in, 'in'), out: pair(p.out, 'out'),
      })).sort((p, q) => p.t - q.t);
      if (pts.some((p, i) => i && p.t - pts[i - 1].t < 1e-3)) throw badRequest('Every point needs a time of its own');
      for (const axis of ['x', 'y']) clip.keyframes[axis] = pts.map((p) => ({ t: p.t, v: p[axis], ease: p.ease }));
      const own = pts.some((p) => p.in || p.out);
      if (oneOf(a.curve ?? (own ? 'straight' : 'smooth'), ['smooth', 'straight'], 'curve') === 'smooth') smoothPath(clip, W / H);
      const keys = pathKeys(clip);
      pts.forEach((p, i) => (p.in !== undefined || p.out !== undefined) && setHandles(keys[i], { in: p.in, out: p.out }, W / H));
    } else if (a.curve !== undefined) {
      const keys = pairKeys(clip, (key, t) => valueAt(clip, key, t));
      if (keys.length < 2) throw badRequest('This clip does not move yet: give points');
      if (oneOf(a.curve, ['smooth', 'straight'], 'curve') === 'smooth') {
        if (keys.length > 200) throw badRequest('This move has a keyframe for almost every frame. Thin it first with keyframe_assistant smooth');
        smoothPath(clip, W / H);
      } else straightPath(clip);
    }
    if (a.even_speed !== undefined) {
      const keys = pairKeys(clip, (key, t) => valueAt(clip, key, t));
      if (keys.length < 3) throw badRequest('even_speed needs at least three points');
      for (const k of keys.slice(1, -1)) for (const f of [k.x, k.y]) {
        if (a.even_speed) f.rove = true;
        else delete f.rove;
      }
    }
    if (a.auto_orient !== undefined) clip.orient = !!a.auto_orient;
    const keys = pathKeys(clip);
    const notes = [];
    if (keys.length === 2 && !keys.some((k) => k.x.so || k.y.so || k.x.si || k.y.si) && a.curve !== 'straight') notes.push('Two points make a straight line: add one in between, or give handles (in / out), for a curve.');
    if (clip.orient === true && keys.length < 2) notes.push('It does not move yet, so auto_orient has nothing to follow.');
    return { clip_id: clip.id, start: round(clip.start), points: keys.length, auto_orient: clip.orient || false, ...(notes.length ? { note: notes.join(' ') } : {}) };
  },
};

// ---- shapes turning into shapes ------------------------------------------------------------------

const morph = {
  name: 'morph_shape',
  title: 'Turn a shape into another',
  description: 'A shape layer changes into another shape: a built-in one (type), your own outline (path), a one-colour icon (svg), or another shape layer of the project (into_clip_id). Outline, size and colour all change together, on the same layer. Call it again with a later `from` for the next shape. The keyframes are on shape.path, and shape.w, shape.h, shape.fill where they differ. A drawing in several colours becomes one colour. To morph words, use text_to_shapes first.',
  scope: 'write',
  inputSchema: obj({
    ...P, ...BASE, clip_id: { type: 'string' },
    type: { type: 'string', enum: SHAPES.map(([id]) => id) },
    path: { type: 'string', description: 'SVG path data, in any units' },
    svg: { type: 'string', description: 'SVG markup' },
    into_clip_id: { type: 'string', description: 'Another shape layer: its outline, size and colour. That layer stays as it is' },
    hide_target: { type: 'boolean', description: 'Hide the into_clip_id layer, when it was only made as the goal' },
    width: { type: 'number', description: 'Fraction of the frame width at the end; default about the size it has' }, height: { type: 'number', description: 'Fraction of the frame height' },
    fill: paintArg(`Colour at the end; default the one it has (or that of svg / into_clip_id). ${PAINT}`),
    from: { type: 'number', description: 'Seconds from the clip start, default 0' }, duration: { type: 'number', description: 'Seconds, default 0.8' }, ease: easeArg(EASE_HELP),
  }, ['project_id', 'clip_id']),
  apply: (doc, a) => {
    const clip = editableClip(doc, a.clip_id);
    if (clip.kind !== 'shape') throw badRequest(`That is a ${clip.kind} clip, not a shape${clip.kind === 'text' ? ': make shapes of it with text_to_shapes first' : ''}`);
    const drawn = ['type', 'path', 'svg'].some((k) => a[k] !== undefined);
    if (drawn === (a.into_clip_id !== undefined)) throw badRequest('Give one of: type, path, svg or into_clip_id');
    if (a.hide_target && drawn) throw badRequest('hide_target goes with into_clip_id');
    const { from, len } = span(clip, a, 0.8);
    let target, ignored = [], other = null;
    if (drawn) {
      const now = { ...clip.shape, w: valueAt(clip, 'shape.w', from), h: valueAt(clip, 'shape.h', from) };
      const g = geometry(doc, { type: a.type, path: a.path, svg: a.svg, width: a.width, height: a.height }, now);
      ignored = g.ignored || [];
      target = { outlines: outlineOf(g.shape), w: g.shape.w, h: g.shape.h, fill: a.svg !== undefined ? fillOf(g.shape) : undefined };
    } else {
      other = clipOf(doc, a.into_clip_id);
      if (other.kind !== 'shape' || other.id === clip.id) throw badRequest('into_clip_id must be another shape layer');
      if (a.width !== undefined || a.height !== undefined) throw badRequest('width and height go with type, path or svg: into_clip_id takes the size of that layer');
      target = morphTarget(other);
    }
    if (a.fill !== undefined) target.fill = paint(a.fill, 'fill');
    const done = morphShape(doc, clip.id, target, { at: from, duration: len, ease: easeOf(a.ease) });
    if (!done) throw badRequest('There is no outline to turn it into');
    if (a.hide_target) other.hidden = true;
    return { clip_id: clip.id, start: round(clip.start), morphs_from: round(clip.start + done.from), morphs_to: round(clip.start + done.to), shape_keyframes: clip.keyframes['shape.path'].length, ...(ignored.length ? { left_out: ignored } : {}) };
  },
};

// ---- words with a style of their own ---------------------------------------------------------------

const MAX_STYLED = 200;

/** Where `words` are in the text: exactly as written, else whatever the capitals. */
function find(content, words, which) {
  const all = (text, part) => {
    const out = [];
    for (let i = text.indexOf(part); i >= 0 && out.length < MAX_STYLED; i = text.indexOf(part, i + part.length)) out.push(i);
    return out;
  };
  let hits = all(content, words);
  // toLowerCase can change the length of a few letters: only when it does not
  const low = [content.toLowerCase(), words.toLowerCase()];
  if (!hits.length && low[0].length === content.length && low[1].length === words.length) hits = all(...low);
  if (!hits.length) throw badRequest(`"${words.slice(0, 60)}" is not in this text: "${content.slice(0, 200)}"`);
  if (which === undefined) return hits;
  if (which > hits.length) throw badRequest(`"${words.slice(0, 60)}" is in this text ${hits.length} time${hits.length === 1 ? '' : 's'}`);
  return [hits[which - 1]];
}

const styleWords = {
  name: 'style_words',
  title: 'Style single words',
  description: 'Give some words of a text clip a colour (or gradient), font, weight, italic or size of their own, in one layer: a headline with the key word in the brand colour. The styles stay on their words when the text is edited later, and work with text animations. Give several styles in one call.',
  scope: 'write',
  inputSchema: obj({
    ...P, ...BASE, clip_id: { type: 'string' },
    styles: {
      type: 'array', maxItems: 50,
      items: {
        type: 'object', required: ['words'],
        properties: {
          words: { type: 'string', description: 'The part of the text, as written: a word, several, or some letters' },
          occurrence: { type: 'integer', minimum: 1, description: 'Only the 1st, 2nd… time it is there. Default every time' },
          color: paintArg(PAINT), font: { type: 'string' }, weight: { type: 'integer', description: '100 to 900' }, italic: { type: 'boolean' },
          size: { type: 'number', description: 'Times the size of the text: 1.5 = half as big again' },
          shift: { type: 'number', description: 'Above the baseline (below 0: under it), as a fraction of the text\'s size' },
          track: { type: 'number', description: 'Extra room after each letter, in thousandths of its size (kerning by hand)' },
          script: { type: 'string', enum: ['super', 'sub'], description: 'super: small and raised (x²), sub: small and lowered (H₂O)' },
          clear: { type: 'boolean', description: 'Take these words back to the style of the text first' },
        },
      },
    },
    clear_all: { type: 'boolean', description: 'Remove every word style first' },
  }, ['project_id', 'clip_id']),
  apply: (doc, a) => {
    const clip = editableClip(doc, a.clip_id);
    if (clip.kind !== 'text') throw badRequest(`That is a ${clip.kind} clip, not a text`);
    const styles = a.styles ?? [];
    if (!Array.isArray(styles) || styles.length > 50) throw badRequest('styles must be a list of at most 50');
    if (!styles.length && !a.clear_all) throw badRequest('Give styles, or clear_all');
    const content = clip.text.content || '';
    // everything is checked before anything changes
    const work = styles.map((s) => {
      const words = str(s?.words, 'words', 500);
      if (!words.trim()) throw badRequest('words is empty');
      const at = find(content, words, s.occurrence === undefined || s.occurrence === null ? undefined : Math.round(num(s.occurrence, 'occurrence', { min: 1, max: MAX_STYLED })));
      const patch = {};
      if (s.script != null) Object.assign(patch, oneOf(s.script, ['super', 'sub'], 'script') === 'super' ? SUPER : SUB);
      if (s.shift != null) patch.shift = num(s.shift, 'shift', { min: -3, max: 3 });
      if (s.track != null) patch.track = num(s.track, 'track', { min: -500, max: 2000 });
      if (s.color != null) patch.color = paint(s.color, 'color');
      if (s.font != null) patch.font = fontName(doc, s.font);
      if (s.weight != null) patch.weight = fontWeight(s.weight, 'weight');
      if (s.italic != null) patch.italic = !!s.italic;
      if (s.size != null) {
        if (Number(s.size) > 10) throw badRequest('size is a multiple of the text\'s size (1.5 = half as big again), not pixels');
        patch.size = num(s.size, 'size', { min: 0.1, max: 10 });
      }
      if (!Object.keys(patch).length && !s.clear) throw badRequest(`"${words.slice(0, 60)}": give a color, font, weight, italic, size, script, shift, track or clear`);
      return { words, at, patch, clear: !!s.clear };
    });
    if (a.clear_all) clip.text.runs = null;
    for (const { words, at, patch, clear } of work) {
      for (const i of at) {
        if (clear) styleRange(clip.text, i, i + words.length, null);
        if (Object.keys(patch).length) styleRange(clip.text, i, i + words.length, patch);
      }
    }
    const note = work.map((w) => (w.patch.font ? fontNote(doc, { text: { font: w.patch.font } }).note : null)).find(Boolean);
    return { clip_id: clip.id, start: round(clip.start), word_styles: wordStyles(clip) || [], ...(note ? { note } : {}) };
  },
};

/** The styled words of a text clip, to read; null when there are none. */
export function wordStyles(clip) {
  const content = clip.text?.content || '';
  const runs = runsFor(clip.text?.runs, content);
  return runs.length ? runs.slice(0, 50).map(({ from, to, ...style }) => ({ words: content.slice(from, to).slice(0, 80), ...style })) : null;
}

export const MOVE_TOOLS = [animateAlong, setMotionPath, morph, styleWords];
