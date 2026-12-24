// Custom shapes for an AI assistant: the built-in shapes, its own curves (SVG path data) and whole
// SVG drawings / icons, with outlines that draw themselves on and repeated copies.
//
// A shape's w, h, outline and repeat offsets are stored in pixels of a frame 1080 px tall, whatever
// the project's size. Assistants give width / height as fractions of the frame, like x and y.
import { badRequest } from '../errors.js';
import { frameSize, makeClip, uid } from '@framity/shared/studio/model';
import { setShapeOp } from '@framity/shared/studio/layers';
import { SHAPES, STICKER_ANIMS } from '@framity/shared/studio/catalog';
import { SvgError, boundsOf, parsePath, parseSvg } from '@framity/shared/studio/svg';
import { MAX_SVG_LAYERS, drawing, drawingBox, svgLayers } from '@framity/shared/studio/svgLayers';
import { hasItems, paintItems } from '@framity/shared/studio/shapeItems';
import { LOOK_ARGS, applyLook } from './look.js';
import { BASE, CLIP_CHANGES, EASE_HELP, P, PAINT, applyClipChanges, brief, easeArg, easeOf, editableClip, num, obj, oneOf, paint, paintArg, placeLayer, round, str } from './helpers.js';

/** Run the SVG reader; what is wrong with the drawing is the assistant's to fix. */
export function readSvg(fn) {
  try {
    return fn();
  } catch (err) {
    if (err instanceof SvgError) throw badRequest(err.message);
    throw err;
  }
}

/** The frame in shape units: 1080 high. `px` is one project pixel in those units. */
const frameUnits = (doc) => {
  const { width, height } = frameSize(doc.settings);
  return { W: (width * 1080) / height, H: 1080, px: 1080 / height, width, height };
};

const NONE = 'transparent';

/** The geometry asked for (type, path or svg) as shape fields, plus where it goes when it was drawn on the frame. */
export function geometry(doc, a, old) {
  const given = ['type', 'path', 'svg'].filter((k) => a[k] !== undefined);
  if (given.length !== 1) throw badRequest('Give one of: type (a built-in shape), path (SVG path data) or svg (SVG markup)');
  const F = frameUnits(doc);
  const wish = (v, what, full) => (v === undefined ? undefined : num(v, what, { min: 0.001, max: 10 }) * full);
  let w = wish(a.width, 'width', F.W), h = wish(a.height, 'height', F.H);
  if (a.type !== undefined) {
    const type = oneOf(a.type, SHAPES.map(([id]) => id), 'shape');
    const [dw, dh] = { line: [600, 40], arrow: [420, 200] }[type] || [300, 300];
    if (w === undefined && h === undefined) [w, h] = old ? [old.w, old.h] : [dw, dh];
    return { shape: { type, fill: type === 'line' ? '#ffffff' : '#ff6b35', stroke: '#ffffff', strokeWidth: 0, w: w ?? (h * dw) / dh, h: h ?? (type === 'line' ? dh : (w * dh) / dw) } };
  }
  const read = readSvg(() => {
    if (a.svg !== undefined) return parseSvg(str(a.svg, 'svg', 300_000));
    const contours = parsePath(str(a.path, 'path', 300_000));
    const closed = contours.some((c) => c.closed);
    return { parts: [{ contours, rule: a.fill_rule === 'evenodd' ? 'evenodd' : 'nonzero', fill: closed ? '#ff6b35' : NONE, stroke: closed ? NONE : '#ffffff', strokeWidth: 0 }], ignored: [], line: !closed };
  });
  const box = boundsOf(read.parts.flatMap((p) => p.contours));
  if (!(box.w > 0) && !(box.h > 0)) throw badRequest('The drawing has no size');
  let transform;
  if (oneOf(a.coordinates || 'box', ['box', 'frame'], 'coordinates') === 'frame') {
    w = box.w * F.px;
    h = box.h * F.px;
    transform = { x: (box.x + box.w / 2) / F.width - 0.5, y: (box.y + box.h / 2) / F.height - 0.5 };
  } else if (w === undefined && h === undefined) {
    const k = (old ? Math.max(old.w, old.h) : 300) / Math.max(box.w, box.h);
    [w, h] = [box.w * k, box.h * k];
  } else if (h === undefined) h = box.w > 0 ? (w * box.h) / box.w : w;
  else if (w === undefined) w = box.h > 0 ? (h * box.w) / box.h : h;
  // a straight line has no height (or width) of its own
  w = round(Math.max(w, 1));
  h = round(Math.max(h, 1));
  const shape = { ...drawing(read.parts, box, { w, h }), w, h };
  if (read.line) Object.assign(shape, { stroke: '#ffffff', strokeWidth: 8 });
  return { shape, transform, ignored: read.ignored };
}

/** Shape operators: what a setting is called here -> [its key on the shape, min, max]. Sizes in px of a 1080 px tall frame. */
const OPERATORS = {
  round: { radius: ['roRadius', 0, 2000] },
  zigzag: { size: ['zzSize', -1000, 1000], ridges: ['zzRidges', 1, 60], smooth: ['zzSmooth', 0, 1] },
  pucker: { amount: ['puAmount', -2, 2] },
  twist: { angle: ['twAngle', -3600, 3600] },
  wiggle: { size: ['wiSize', 0, 1000], detail: ['wiDetail', 0.1, 50], speed: ['wiSpeed', 0, 50] },
  offset: { amount: ['ofAmount', -1000, 1000] },
  dash: { length: ['daLength', 0, 2000], gap: ['daGap', 0, 2000], offset: ['daOffset', -10000, 10000] },
  taper: { start: ['taStart', 0, 1], end: ['taEnd', 0, 1] },
  wave: { amount: ['waAmount', 0, 1], length: ['waLength', 2, 5000], phase: ['waPhase', -36000, 36000] },
};

/** Colours, outline, animation, draw-on and repeat, for a new shape or one that changes. */
function styleShape(doc, clip, a) {
  const s = clip.shape;
  if (hasItems(s)) {
    for (const k of ['draw_on', 'repeat', 'operators']) if (a[k] !== undefined) throw badRequest(`This shape has a list of contents: use edit_shape_contents for ${k}`);
    if (a.animation !== undefined) s.anim = oneOf(a.animation, STICKER_ANIMS.map(([id]) => id), 'animation');
    paintItems(s, {
      ...(a.fill !== undefined ? { fill: paint(a.fill, 'fill') } : {}), ...(a.stroke !== undefined ? { stroke: paint(a.stroke, 'stroke') } : {}),
      ...(a.stroke_width !== undefined ? { strokeWidth: num(a.stroke_width, 'stroke_width', { min: 0, max: 500 }) } : {}),
    });
    return;
  }
  const recolour = (key, value) => {
    s[key] = value;
    delete clip.keyframes[`shape.${key}`];
    for (const p of s.parts || []) if (p[key] !== NONE) delete p[key];
  };
  if (a.fill !== undefined) {
    recolour('fill', paint(a.fill, 'fill'));
    // only a closed outline can be filled
    if (s.type === 'path' && s.fill !== NONE) s.closed = true;
  }
  // a drawing with no outline anywhere can be given one
  if ((a.stroke !== undefined || a.stroke_width !== undefined) && !(s.parts || []).some((p) => p.strokeWidth !== 0)) for (const p of s.parts || []) delete p.strokeWidth;
  if (a.stroke !== undefined) {
    recolour('stroke', paint(a.stroke, 'stroke'));
    if (s.stroke === NONE) s.strokeWidth = 0;
    else if (!(s.strokeWidth > 0) && a.stroke_width === undefined) s.strokeWidth = 6;
  }
  if (a.stroke_width !== undefined) {
    s.strokeWidth = num(a.stroke_width, 'stroke_width', { min: 0, max: 500 });
    for (const p of s.parts || []) if (p.strokeWidth !== 0) delete p.strokeWidth;
  }
  if (a.animation !== undefined) s.anim = oneOf(a.animation, STICKER_ANIMS.map(([id]) => id), 'animation');
  if (a.repeat !== undefined) {
    if (a.repeat === null) s.repeat = false;
    else {
      const r = a.repeat;
      const F = frameUnits(doc);
      Object.assign(s, {
        repeat: true,
        repCopies: Math.round(num(r.copies ?? 3, 'repeat.copies', { min: 1, max: 100 })),
        repX: num(r.x ?? 0, 'repeat.x', { min: -5, max: 5 }) * F.W,
        repY: num(r.y ?? 0, 'repeat.y', { min: -5, max: 5 }) * F.H,
        repRot: num(r.rotation ?? 0, 'repeat.rotation'),
        repScale: num(r.scale ?? 1, 'repeat.scale', { min: 0, max: 10 }),
        repOpacity: num(r.opacity ?? 1, 'repeat.opacity', { min: 0, max: 1 }),
      });
    }
  }
  for (const [id, given] of Object.entries(a.operators || {})) {
    const def = Object.hasOwn(OPERATORS, id) && OPERATORS[id];
    if (!def) throw badRequest(`operators: "${id}" is not one of ${Object.keys(OPERATORS).join(', ')}`);
    // switching one on gives a shape without an outline one where the operator needs it
    setShapeOp({ clips: [clip] }, clip.id, id, given !== null && given !== false);
    if (!given || given === true) continue;
    for (const [k, v] of Object.entries(given)) {
      const set = Object.hasOwn(def, k) && def[k];
      if (!set) throw badRequest(`operators.${id}: "${k}" is not one of ${Object.keys(def).join(', ')}`);
      const [key, min, max] = set;
      s[key] = typeof v === 'boolean' ? Number(v) : num(v, `operators.${id}.${k}`, { min, max });
      delete clip.keyframes[`shape.${key}`];
    }
  }
  if (a.draw_on !== undefined) {
    for (const k of ['shape.trimStart', 'shape.trimEnd', 'shape.trimOffset']) delete clip.keyframes[k];
    Object.assign(s, { trim: false, fillIn: false, trimStart: 0, trimEnd: 1, trimOffset: 0 });
    if (a.draw_on !== null) {
      const d = a.draw_on === true ? {} : a.draw_on;
      const at = num(d.delay ?? 0, 'draw_on.delay', { min: 0, max: clip.duration });
      const len = Math.min(num(d.duration ?? Math.min(1, clip.duration), 'draw_on.duration', { min: 0.05 }), Math.max(0.05, clip.duration - at));
      const ease = easeOf(d.ease);
      s.trim = true;
      s.fillIn = true;
      clip.keyframes['shape.trimEnd'] = [{ t: at, v: 0, ease }, { t: at + len, v: 1, ease: 'linear' }];
      if (d.out_duration) {
        const out = num(d.out_duration, 'draw_on.out_duration', { min: 0.05, max: Math.max(0.05, clip.duration - at - len) });
        clip.keyframes['shape.trimStart'] = [{ t: clip.duration - out, v: 0, ease }, { t: clip.duration, v: 1, ease: 'linear' }];
      }
    }
  }
}

const sized = (clip) => ({ width_px: round(clip.shape.w), height_px: round(clip.shape.h), shape: clip.shape.type });

const SHAPE_ARGS = {
  type: { type: 'string', enum: SHAPES.map(([id]) => id), description: 'A built-in shape' },
  path: { type: 'string', description: 'Your own shape or curve as SVG path data, e.g. "M0 50 C20 0 80 0 100 50". Any size: it is fitted to width / height. Several outlines make holes (a ring, a letter). An open path is a line' },
  svg: { type: 'string', description: 'SVG markup for an icon or drawing with several parts and colours: path, rect, circle, ellipse, line, polyline, polygon, g, transform, gradients. No text, images, filters or masks' },
  coordinates: { type: 'string', enum: ['box', 'frame'], description: 'frame: path / svg is drawn in project pixels (0,0 = top left of the video) and lands exactly there, which is best for pointing at something or a curve across the picture. Default box: use width / height and transform' },
  fill_rule: { type: 'string', enum: ['nonzero', 'evenodd'], description: 'evenodd: an outline inside another is always a hole' },
  width: { type: 'number', description: 'Fraction of the frame width (0.3 = 30%). Give one of width / height to keep the proportions' },
  height: { type: 'number', description: 'Fraction of the frame height' },
  fill: paintArg(`${PAINT}. Recolours every part of a drawing`),
  stroke: paintArg(`Outline. ${PAINT}`),
  stroke_width: { type: 'number', description: 'Outline width in px of a 1080 px tall frame; 0 = none' },
  draw_on: { type: ['object', 'null'], description: `The outline draws itself, then the fill fades in. null = off. ease: ${EASE_HELP}`, properties: { duration: { type: 'number', description: 'Seconds, default 1' }, delay: { type: 'number' }, ease: easeArg(), out_duration: { type: 'number', description: 'Also wipe the line away over the last seconds of the clip' } } },
  repeat: { type: ['object', 'null'], description: 'Copies, each offset from the one before: copies, x / y (fractions of the frame), rotation (degrees), scale, opacity (of the last copy). null = off. E.g. 12 copies turned 30° make a flower or a clock face', properties: { copies: { type: 'integer' }, x: { type: 'number' }, y: { type: 'number' }, rotation: { type: 'number' }, scale: { type: 'number' }, opacity: { type: 'number' } } },
  operators: { type: 'object', description: 'After Effects style shape operators, by name; null switches one off, true switches it on with its defaults. round { radius }, zigzag { size, ridges (per side), smooth }, pucker { amount -2..2: below 0 puckers, above 0 bloats }, twist { angle }, wiggle { size, detail, speed (per second) } = a hand-drawn wobble, offset { amount } grows (or shrinks) the outline, dash { length, gap, offset } (length 0 = dots), taper { start, end: 0..1 of the line }, wave { amount 0..1, length, phase } makes the line thicker and thinner along the way. Sizes in px of a 1080 px tall frame. Each setting can be keyframed with set_keyframes: ' + Object.values(OPERATORS).flatMap((o) => Object.values(o).map(([k]) => `shape.${k}`)).join(', '), properties: Object.fromEntries(Object.keys(OPERATORS).map((id) => [id, { type: ['object', 'boolean', 'null'] }])) },
  animation: { type: 'string', enum: STICKER_ANIMS.map(([id]) => id), description: 'A simple looping motion' },
  name: { type: 'string' },
  transform: CLIP_CHANGES.transform,
  ...LOOK_ARGS,
};

export const SHAPE_TOOLS = [
  {
    name: 'add_shape',
    title: 'Draw a shape or icon',
    description: 'Add a shape layer: a built-in shape, your own curve or outline (path), or a whole SVG icon / drawing (svg). It stays sharp at any size, can draw itself on, repeat, take gradients, and be animated with set_keyframes (position, shape.w, shape.h, shape.fill, shape.trimEnd…). New layers go on top of what is there. Look at it with get_frame afterwards.',
    scope: 'write',
    inputSchema: obj({ ...P, ...BASE, ...SHAPE_ARGS, start: { type: 'number', description: 'Timeline seconds, default 0' }, duration: { type: 'number', description: 'Default 5' }, track_id: { type: 'string' } }, ['project_id']),
    apply: (doc, a) => {
      const g = geometry(doc, a);
      const clip = makeClip('shape', {
        name: a.name ? str(a.name, 'name', 200) : a.type ? SHAPES.find(([id]) => id === a.type)[1] : a.svg ? 'Drawing' : 'Custom shape',
        duration: a.duration !== undefined ? num(a.duration, 'duration', { min: 0.1, max: 3600 }) : 5,
        shape: { anim: 'none', ...g.shape },
      });
      if (g.transform) Object.assign(clip.transform, g.transform);
      if (a.transform) applyClipChanges(doc, clip, { transform: a.transform });
      styleShape(doc, clip, a);
      applyLook(clip, a);
      return { ...placeLayer(doc, clip, a), ...sized(clip), transform: { x: round(clip.transform.x), y: round(clip.transform.y) }, ...(g.ignored?.length ? { left_out: g.ignored } : {}) };
    },
  },
  {
    name: 'update_shape',
    title: 'Change a shape',
    description: 'Change a shape layer: another outline (type, path or svg), size, colours, outline, draw-on, repeat, animation. Only what you give changes.',
    scope: 'write',
    inputSchema: obj({ ...P, ...BASE, clip_id: { type: 'string' }, ...brief(SHAPE_ARGS, 'add_shape') }, ['project_id', 'clip_id']),
    apply: (doc, a) => {
      const clip = editableClip(doc, a.clip_id);
      if (clip.kind !== 'shape') throw badRequest(`That is a ${clip.kind} clip, not a shape`);
      let ignored = [];
      if (a.type !== undefined || a.path !== undefined || a.svg !== undefined) {
        const g = geometry(doc, a, clip.shape);
        const { type, points, closed, parts, w, h } = g.shape;
        const keep = { ...clip.shape };
        for (const k of ['points', 'closed', 'parts', 'items', 'cap']) delete keep[k];
        // the old colours stay, unless the new drawing brings its own
        clip.shape = { ...keep, ...(a.svg !== undefined ? g.shape : { type, points, closed, parts, w, h, ...(g.shape.cap ? { cap: g.shape.cap } : {}) }) };
        if (!(clip.shape.strokeWidth > 0) && closed === false) Object.assign(clip.shape, { stroke: g.shape.stroke, strokeWidth: g.shape.strokeWidth || 8 });
        if (g.transform) Object.assign(clip.transform, g.transform);
        ignored = g.ignored || [];
      } else if (a.width !== undefined || a.height !== undefined) {
        if (clip.keyframes['shape.w']?.length || clip.keyframes['shape.h']?.length) throw badRequest('The size of this shape is animated: change it with set_keyframes (shape.w, shape.h)');
        const F = frameUnits(doc);
        const { w, h } = clip.shape;
        const nw = a.width !== undefined ? num(a.width, 'width', { min: 0.001, max: 10 }) * F.W : undefined;
        const nh = a.height !== undefined ? num(a.height, 'height', { min: 0.001, max: 10 }) * F.H : undefined;
        clip.shape.w = round(nw ?? (w * nh) / h);
        clip.shape.h = round(nh ?? (h * nw) / w);
      }
      if (a.name !== undefined || a.transform) applyClipChanges(doc, clip, { name: a.name, transform: a.transform });
      styleShape(doc, clip, a);
      applyLook(clip, a);
      return { clip_id: clip.id, start: round(clip.start), ...sized(clip), ...(ignored.length ? { left_out: ignored } : {}) };
    },
  },
  {
    name: 'import_svg',
    title: 'Import an SVG drawing',
    description: `Bring in a whole SVG drawing (a logo, an icon, a product mockup) as editable shape layers. layers "parts" makes a layer of every part, in place and grouped (at most ${MAX_SVG_LAYERS}), so each can be animated on its own; "one" keeps it together. Give svg, or media_id of an SVG in the project's media that has \`svg\`: true in get_project. Colours, gradients and simple style sheets are kept; text, images, filters and masks are left out and reported.`,
    scope: 'write',
    inputSchema: obj({
      ...P, ...BASE, svg: SHAPE_ARGS.svg, media_id: { type: 'string' },
      layers: { type: 'string', enum: ['one', 'parts'], description: 'Default one' },
      coordinates: { type: 'string', enum: ['box', 'frame'], description: 'frame: the drawing is in project pixels (0,0 = top left of the video) and lands exactly there. Default box: use width / height and x / y' },
      width: { type: 'number', description: 'Fraction of the frame width. The proportions are kept; default: about a third of the frame' }, height: { type: 'number', description: 'Fraction of the frame height' },
      x: { type: 'number', description: 'Where the middle of the drawing goes: offset from the middle of the frame, as in transform' }, y: { type: 'number' },
      name: { type: 'string' }, start: { type: 'number', description: 'Timeline seconds, default 0' }, duration: { type: 'number', description: 'Default 5' },
    }, ['project_id']),
    apply: (doc, a) => {
      if ((a.svg === undefined) === (a.media_id === undefined)) throw badRequest('Give svg or media_id');
      const media = a.media_id !== undefined ? doc.media.find((m) => m.id === a.media_id) : null;
      if (a.media_id !== undefined && !media) throw badRequest('There is no such media in the project');
      if (media && !media.svg) throw badRequest('That media has no SVG source: give the drawing as svg');
      const F = frameUnits(doc);
      const name = a.name ? str(a.name, 'name', 200) : media ? media.name.replace(/\.\w+$/, '') : 'Drawing';
      const split = oneOf(a.layers || 'one', ['one', 'parts'], 'layers') === 'parts';
      const { parts, ignored, scale, at, list } = readSvg(() => {
        const read = parseSvg(media ? media.svg : str(a.svg, 'svg', 300_000));
        const box = drawingBox(read.parts);
        const wish = (v, what, full, size) => (v === undefined ? Infinity : (num(v, what, { min: 0.001, max: 10 }) * full) / (size || 1e-9));
        let scale = Math.min(wish(a.width, 'width', F.W, box.w), wish(a.height, 'height', F.H, box.h));
        if (!Number.isFinite(scale)) scale = Math.min(F.W / (box.w || 1e-9), F.H / (box.h || 1e-9)) / 3;
        const at = { x: num(a.x ?? 0, 'x', { min: -5, max: 5 }), y: num(a.y ?? 0, 'y', { min: -5, max: 5 }) };
        if (oneOf(a.coordinates || 'box', ['box', 'frame'], 'coordinates') === 'frame') {
          scale = F.px;
          at.x = (box.x + box.w / 2) / F.width - 0.5;
          at.y = (box.y + box.h / 2) / F.height - 0.5;
        }
        return { ...read, scale, at, list: svgLayers(read.parts, { scale, split, name }) };
      });
      const groupId = list.length > 1 ? uid('g_') : null;
      const duration = a.duration !== undefined ? num(a.duration, 'duration', { min: 0.1, max: 3600 }) : 5;
      // bottom first, each on top of the one before
      const made = list.map((l) => {
        const clip = makeClip('shape', { name: l.name, duration, groupId, shape: l.shape });
        Object.assign(clip.transform, { x: at.x + l.x / F.W, y: at.y + l.y / F.H });
        return { clip, placed: placeLayer(doc, clip, a) };
      });
      const box = drawingBox(parts);
      return {
        ...(made.length === 1 ? made[0].placed : { start: made[0].placed.start, end: made[0].placed.end }),
        layers: made.map(({ clip }) => ({ clip_id: clip.id, name: clip.name, x: round(clip.transform.x), y: round(clip.transform.y) })),
        width: round((box.w * scale) / F.W), height: round((box.h * scale) / F.H),
        ...(ignored.length ? { left_out: ignored } : {}),
      };
    },
  },
];
