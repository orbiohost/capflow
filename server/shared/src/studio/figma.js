/*
 * A Figma frame as layers. planFigma() turns the frame's node (Figma's REST API, asked for with
 * geometry=paths) into clip fields: text stays text, rectangles and ellipses become shapes, drawings
 * become vector shapes, picture fills become image layers. It fetches nothing: the editor reads
 * Figma with the user's own token (client figmaImport.js), which never comes to our server.
 *
 * Layers come bottom first. Places and sizes are in px of a 1080-high frame, from its middle.
 */
import { parseSvg } from './svg.js';
import { drawing, drawingBox } from './svgLayers.js';
import { styleRange } from './textRuns.js';
import { mul } from './layerMath.js';
import { DEFAULT_TEXT, uid } from './model.js';

/** The most layers one frame may become. */
export const MAX_FIGMA_LAYERS = 150;

export class FigmaError extends Error {}

/** The file and frame a Figma link points at: { file, node } (node null: no frame picked), or null. */
export function figmaLink(url) {
  const m = /^https:\/\/(?:www\.)?figma\.com\/(?:design|file|proto)\/([A-Za-z0-9]{10,128})(?:\/branch\/([A-Za-z0-9]{10,128}))?(?:[/?#]|$)/.exec(String(url || '').trim());
  if (!m) return null;
  const node = /[?&]node-id=([^&#]+)/.exec(url)?.[1];
  let id = null;
  if (node) {
    try { id = decodeURIComponent(node).replace(/-/g, ':'); } catch { return null; }
    if (!/^I?\d+:\d+(;\d+:\d+)*$/.test(id)) return null;
  }
  return { file: m[2] || m[1], node: id };
}

const r3 = (n) => Math.round(n * 1000) / 1000;
const hex2 = (v) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0');
/** A Figma colour (0..1 parts) as #rrggbb, or rgba() when it is see-through. */
const cssColor = (c, opacity = 1) => {
  const a = (c.a ?? 1) * opacity;
  return a > 0.999 ? `#${hex2(c.r)}${hex2(c.g)}${hex2(c.b)}` : `rgba(${Math.round(c.r * 255)}, ${Math.round(c.g * 255)}, ${Math.round(c.b * 255)}, ${r3(a)})`;
};
const shown = (list) => (list || []).filter((p) => p.visible !== false && (p.opacity ?? 1) > 0.001);

/** A Figma paint as a colour or gradient, null for a picture or something unknown. */
function paintOf(p, w, h) {
  if (p.type === 'SOLID') return cssColor(p.color, p.opacity ?? 1);
  if (!p.gradientStops?.length) return null;
  const [a, b] = p.gradientHandlePositions || [{ x: 0, y: 0.5 }, { x: 1, y: 0.5 }];
  const radial = p.type !== 'GRADIENT_LINEAR';
  return {
    type: radial ? 'radial' : 'linear',
    angle: radial ? 90 : Math.round((Math.atan2((b.y - a.y) * h, (b.x - a.x) * w) * 180) / Math.PI + 90),
    center: radial ? [r3(a.x), r3(a.y)] : [0.5, 0.5],
    stops: p.gradientStops.slice(0, 20).map((s) => ({ pos: r3(Math.max(0, Math.min(1, s.position))), color: cssColor(s.color, p.opacity ?? 1) })),
  };
}

const VECTORS = new Set(['VECTOR', 'STAR', 'REGULAR_POLYGON', 'LINE', 'BOOLEAN_OPERATION', 'ELLIPSE']);
const BOXES = new Set(['FRAME', 'RECTANGLE', 'COMPONENT', 'INSTANCE', 'SECTION', 'COMPONENT_SET']);
const GROUPS = new Set([...BOXES, 'GROUP']);
const kidsOf = (n) => (n.type === 'BOOLEAN_OPERATION' ? [] : (n.children || []).filter((c) => c.visible !== false));
const hasPicture = (n) => shown(n.fills).some((p) => p.type === 'IMAGE');
const wholeEllipse = (n) => n.type === 'ELLIPSE' && (!n.arcData || (Math.abs(n.arcData.endingAngle - n.arcData.startingAngle) >= Math.PI * 2 - 0.01 && !(n.arcData.innerRadius > 0)));

/** A group that is one drawing (an icon, a logo): only outlines inside, at least one of them drawn by hand. */
function isDrawing(n) {
  if (!GROUPS.has(n.type) || n.type === 'SECTION') return false;
  let drawn = 0;
  const only = (x) => kidsOf(x).every((c) => {
    if (c.isMask || hasPicture(c) || c.type === 'TEXT') return false;
    if (VECTORS.has(c.type)) {
      if (c.type !== 'ELLIPSE') drawn++;
      return true;
    }
    return GROUPS.has(c.type) && only(c);
  });
  return !shown(n.fills).length && !shown(n.strokes).length && !hasPicture(n) && only(n) && drawn > 0 && kidsOf(n).length > 0;
}

/**
 * The layers of a frame: { layers, images, ignored, fonts }.
 *   layers  [{ kind, name, fields, x, y, scale?, rotation, opacity, picture? }]
 *           picture { ref, w, h }: an image layer still to be fitted to that box (its file is `ref`)
 * W, H: the project's size in px. The frame is scaled to fit it.
 */
export function planFigma(root, W, H) {
  const box = root?.absoluteBoundingBox;
  const size = root?.size || (box && { x: box.width, y: box.height });
  if (!size || !(size.x > 0) || !(size.y > 0)) throw new FigmaError('That is not a frame, a component or a group with a size');
  const wide = (W * 1080) / H;
  const k = Math.min(wide / size.x, 1080 / size.y);
  const layers = [], ignored = new Set(), fonts = new Set(), images = new Set();
  // How a node is turned, and where it sits. A child's transform is relative to the frame it is in (a
  // group is not one, so its children already include its turn). The place comes from the box on the
  // page, whose middle is the node's middle however it is turned.
  const linear = (n) => { const t = n.relativeTransform; return t ? [t[0][0], t[1][0], t[0][1], t[1][1], 0, 0] : [1, 0, 0, 1, 0, 0]; };
  const up = new Map(); // a group -> how the frame around it is turned
  const turnOfChild = (node, turn, c) => {
    const frame = node.type === 'GROUP' ? up.get(node) || [1, 0, 0, 1, 0, 0] : turn;
    up.set(c, frame);
    return mul(frame, linear(c));
  };
  const placeOf = (n, turn) => {
    const s = n.size || { x: n.absoluteBoundingBox?.width || 0, y: n.absoluteBoundingBox?.height || 0 };
    const b = n.absoluteBoundingBox;
    const mid = b && box ? [b.x + b.width / 2 - box.x, b.y + b.height / 2 - box.y] : [size.x / 2, size.y / 2];
    return [turn[0], turn[1], turn[2], turn[3], mid[0] - (turn[0] * s.x + turn[2] * s.y) / 2, mid[1] - (turn[1] * s.x + turn[3] * s.y) / 2];
  };
  // project px per Figma px, for effects, which are measured in those
  const px = (k * H) / 1080;
  const put = (node, m, opacity, layer) => {
    if (layers.length >= MAX_FIGMA_LAYERS) throw new FigmaError(`That frame has more than ${MAX_FIGMA_LAYERS} layers. Pick a smaller frame, or a part of this one`);
    const s = node.size || { x: node.absoluteBoundingBox?.width || 0, y: node.absoluteBoundingBox?.height || 0 };
    const cx = m[0] * (s.x / 2) + m[2] * (s.y / 2) + m[4], cy = m[1] * (s.x / 2) + m[3] * (s.y / 2) + m[5];
    const out = { name: String(node.name || node.type).slice(0, 80), x: r3((cx - size.x / 2) * k), y: r3((cy - size.y / 2) * k), rotation: r3((Math.atan2(m[1], m[0]) * 180) / Math.PI), opacity: r3(opacity), ...layer };
    Object.assign(out.fields, effectsOf(node));
    if (node.blendMode && !['PASS_THROUGH', 'NORMAL'].includes(node.blendMode)) ignored.add('blend modes');
    layers.push(out);
    return out;
  };
  const effectsOf = (node) => {
    const out = {}, gfx = [];
    for (const e of (node.effects || []).filter((x) => x.visible !== false)) {
      const at = () => {
        const { x = 0, y = 0 } = e.offset || {};
        return { color: cssColor({ ...e.color, a: 1 }), opacity: Math.round((e.color?.a ?? 1) * 100), direction: Math.round((Math.atan2(x, -y) * 180) / Math.PI), distance: r3(Math.hypot(x, y) * px), softness: r3((e.radius || 0) * px) };
      };
      if (e.type === 'DROP_SHADOW') gfx.push({ id: uid('fx_'), type: 'dropShadow', enabled: true, params: { ...at(), only: 0 } });
      else if (e.type === 'INNER_SHADOW') {
        const p = at();
        // ours darkens the side the shadow falls from, as Figma's: the offset is the same
        gfx.push({ id: uid('fx_'), type: 'innerShadow', enabled: true, params: p });
      } else if (e.type === 'LAYER_BLUR') gfx.push({ id: uid('fx_'), type: 'gaussianBlur', enabled: true, params: { blurriness: r3((e.radius || 0) * px), dims: 0 } });
      else if (e.type === 'BACKGROUND_BLUR') out.glass = { on: true, blur: Math.min(250, r3((e.radius || 0) * k)), saturation: 0, brightness: 0 };
      else ignored.add('some effects');
    }
    if (gfx.length) out.gfx = gfx;
    return out;
  };

  /** Outlines (icons, stars, lines…) as one vector shape. */
  const paths = (node, turn, opacity) => {
    const defs = [], body = [];
    const collect = (n, t) => {
      if (n.visible === false) return;
      const at = placeOf(n, t);
      const w = n.size?.x || 1, h = n.size?.y || 1;
      const alpha = n === node ? 1 : n.opacity ?? 1;
      const fill = (p) => {
        const v = paintOf(p, w, h);
        if (!v) return null;
        if (typeof v === 'string') return v;
        const id = `g${defs.length}`, a = ((v.angle - 90) * Math.PI) / 180;
        const stops = v.stops.map((s) => `<stop offset="${s.pos}" stop-color="${s.color}"/>`).join('');
        defs.push(v.type === 'linear' ? `<linearGradient id="${id}" x1="0" y1="0" x2="${r3(Math.cos(a))}" y2="${r3(Math.sin(a))}">${stops}</linearGradient>` : `<radialGradient id="${id}">${stops}</radialGradient>`);
        return `url(#${id})`;
      };
      const draw = (geometry, paints) => {
        const p = shown(paints).at(-1);
        const c = p && fill(p);
        if (!c) return;
        // (path data and colours are the only text that goes in)
        for (const g of geometry || []) if (/^[\d\s.,+\-eEMmLlHhVvCcSsQqTtAaZz]+$/.test(g.path || '')) body.push(`<path transform="matrix(${at.map((v) => Number(v).toFixed(5)).join(' ')})" d="${g.path}" fill="${c}" fill-rule="${g.windingRule === 'EVENODD' ? 'evenodd' : 'nonzero'}" opacity="${alpha}"/>`);
      };
      draw(n.fillGeometry, n.fills);
      draw(n.strokeGeometry, n.strokes);
      for (const c of kidsOf(n)) collect(c, turnOfChild(n, t, c));
    };
    collect(node, turn);
    if (!body.length) return;
    let parts;
    try { ({ parts } = parseSvg(`<svg xmlns="http://www.w3.org/2000/svg">${defs.join('')}${body.join('')}</svg>`)); } catch { parts = []; }
    if (!parts.length) return void ignored.add('some drawings');
    const b = drawingBox(parts);
    const w = Math.max(1, b.w * k), h = Math.max(1, b.h * k);
    const shape = { ...drawing(parts, b, { w, h }), w: r3(w), h: r3(h), anim: 'none' };
    // the outlines are already turned and in place
    put(node, placeOf(node, turn), opacity, { kind: 'shape', fields: { shape }, x: r3((b.x + b.w / 2 - size.x / 2) * k), y: r3((b.y + b.h / 2 - size.y / 2) * k), rotation: 0 });
  };

  const words = (node, m, opacity) => {
    const content = String(node.characters || '');
    if (!content.trim()) return;
    const base = node.style || {};
    const look = (s, fills) => {
      const paint = shown(fills).map((p) => paintOf(p, node.size?.x || 1, node.size?.y || 1)).filter(Boolean).at(-1);
      return { ...(s.fontFamily ? { font: String(s.fontFamily).slice(0, 80) } : {}), ...(s.fontWeight ? { weight: s.fontWeight } : {}), ...(s.fontSize ? { size: r3(s.fontSize * k) } : {}), ...(s.italic !== undefined ? { italic: !!s.italic } : {}), ...(paint ? { color: paint } : {}) };
    };
    const all = look(base, node.fills);
    if (all.font) fonts.add(all.font);
    const fontSize = base.fontSize || 16;
    const auto = !base.textAutoResize || base.textAutoResize === 'NONE' ? 'NONE' : base.textAutoResize;
    const text = {
      ...structuredClone(DEFAULT_TEXT), shadow: false, ...all, content,
      align: { LEFT: 'left', CENTER: 'center', RIGHT: 'right' }[base.textAlignHorizontal] || 'left',
      lineHeight: r3(Math.max(0.5, Math.min(4, (base.lineHeightPx || fontSize * 1.2) / fontSize))),
      letterSpacing: r3((base.letterSpacing || 0) * k), uppercase: base.textCase === 'UPPER', capCenter: false,
    };
    // words wrap where they did in Figma; a little room, as fonts never measure exactly the same
    if (auto !== 'WIDTH_AND_HEIGHT' && node.size) Object.assign(text, { box: true, boxW: r3(node.size.x * k * 1.01), boxH: r3(node.size.y * k), boxFit: 'none', vAlign: { TOP: 'top', CENTER: 'middle', BOTTOM: 'bottom' }[base.textAlignVertical] || 'top' });
    // words that look different from the rest
    const marks = node.characterStyleOverrides || [], table = node.styleOverrideTable || {};
    for (let i = 0; i < marks.length;) {
      let j = i + 1;
      while (j < marks.length && marks[j] === marks[i]) j++;
      const over = marks[i] && table[marks[i]];
      if (over) {
        const own = look(over, over.fills);
        if (own.font) fonts.add(own.font);
        const patch = Object.fromEntries(Object.entries(own).filter(([key, v]) => JSON.stringify(v) !== JSON.stringify(text[key])));
        if (Object.keys(patch).length) styleRange(text, i, j, patch);
      }
      i = j;
    }
    put(node, m, opacity, { kind: 'text', fields: { text } });
  };

  const rectangle = (node, m, opacity) => {
    const w = node.size.x, h = node.size.y;
    const radii = (node.rectangleCornerRadii || Array(4).fill(node.cornerRadius || 0)).map((v) => r3(Math.min(v, w / 2, h / 2) * k));
    const corners = radii.some((v) => v > 0) ? Object.fromEntries(['tl', 'tr', 'br', 'bl'].map((c, i) => [c, radii[i]])) : null;
    const stroke = shown(node.strokes).map((p) => paintOf(p, w, h)).filter(Boolean).at(-1);
    const fills = shown(node.fills);
    const weight = r3((node.strokeWeight || 0) * k);
    const line = stroke && weight > 0 ? { stroke, strokeWidth: weight } : { stroke: '#ffffff', strokeWidth: 0 };
    const round = node.type === 'ELLIPSE';
    const boxShape = (fill, own) => ({ kind: 'shape', fields: { shape: { type: round ? 'ellipse' : 'rect', w: r3(w * k), h: r3(h * k), anim: 'none', fill, ...own }, ...(corners && !round ? { corners: { ...corners } } : {}) } });
    fills.forEach((p, i) => {
      const last = i === fills.length - 1;
      if (p.type === 'IMAGE' && p.imageRef) {
        images.add(p.imageRef);
        const layer = put(node, m, opacity * (p.opacity ?? 1), { kind: 'image', fields: { ...(corners ? { corners: { ...corners } } : {}) }, picture: { ref: p.imageRef, w: r3(w * k), h: r3(h * k) } });
        if (i > 0) delete layer.fields.gfx;
        if (round) ignored.add('round pictures (they are square here: add a mask)');
        if (last && line.strokeWidth) delete put(node, m, opacity, boxShape('transparent', line)).fields.gfx;
        return;
      }
      const paint = paintOf(p, w, h);
      if (!paint) return void ignored.add('some fills (video, pattern)');
      const layer = put(node, m, opacity, boxShape(paint, last ? line : { stroke: '#ffffff', strokeWidth: 0 }));
      // (a shadow under every fill would be drawn several times)
      if (i > 0) { delete layer.fields.gfx; delete layer.fields.glass; }
    });
    if (!fills.length && (line.strokeWidth || (node.effects || []).some((e) => e.type === 'BACKGROUND_BLUR' && e.visible !== false))) put(node, m, opacity, boxShape('transparent', line));
  };

  const walk = (node, turn, opacity) => {
    if (node.visible === false) return;
    const o = opacity * (node.opacity ?? 1);
    if (o <= 0.001) return;
    if (node.isMask) return void ignored.add('masks');
    const m = placeOf(node, turn);
    if (node.type === 'TEXT') return words(node, m, o);
    if (isDrawing(node)) return paths(node, turn, o);
    if (wholeEllipse(node) && node.size) return rectangle(node, m, o);
    if (VECTORS.has(node.type)) return paths(node, turn, o);
    if (!GROUPS.has(node.type)) return void ignored.add(`${String(node.type).toLowerCase().replace(/_/g, ' ')} layers`);
    if (BOXES.has(node.type) && node.size) rectangle(node, m, o);
    for (const c of kidsOf(node)) walk(c, turnOfChild(node, turn, c), o);
    const b = node.absoluteBoundingBox;
    if (node.clipsContent && node !== root && b && kidsOf(node).some(({ absoluteBoundingBox: c }) => c && (c.x < b.x - 1 || c.y < b.y - 1 || c.x + c.width > b.x + b.width + 1 || c.y + c.height > b.y + b.height + 1))) ignored.add('cropping by inner frames');
  };
  walk(root, [1, 0, 0, 1, 0, 0], 1);
  if (!layers.length) throw new FigmaError('There is nothing in that frame that can be shown');
  return { layers, images: [...images], ignored: [...ignored], fonts: [...fonts] };
}
