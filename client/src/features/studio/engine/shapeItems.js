/*
 * Draws a shape layer's contents (shared shapeItems.js): paths, groups, fills, strokes, operators and
 * Merge Paths. The list is read from the top. Every path becomes a "cell" of points that operators
 * below it change; paints remember which cells they paint, and are drawn last to first, so what is
 * higher in the list is in front. Operators run before paints, as in After Effects.
 */
import clipper from 'clipper-lib';
import { groupMatrix, itemNumbers, mulMatrix, pathMatrix } from '@framity/shared/studio/shapeItems';
import { canvasPaint, isEmptyPaint } from './paint';
import { outline, tracePieces, trimmed } from './shapeOps';
import { bendPaths, taperedStroke } from './shapePath';

const { Clipper, ClipType, Paths, PolyFillType, PolyType } = clipper;
const ID = [1, 0, 0, 1, 0, 0];
const at = (m, [x, y]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const moveAll = (m, list) => list.map((p) => ({ ...p, pts: p.pts.map((q) => at(m, q)) }));
function inverse([a, b, c, d, e, f]) {
  const k = a * d - b * c;
  return Math.abs(k) < 1e-9 ? null : [d / k, -b / k, -c / k, a / k, (c * f - d * e) / k, (b * e - a * f) / k];
}

// ---- Merge Paths -------------------------------------------------------------------------------

const FINE = 256; // Clipper works in whole numbers: this many to a pixel
const MODES = { add: ClipType.ctUnion, subtract: ClipType.ctDifference, intersect: ClipType.ctIntersection, exclude: ClipType.ctXor };
const merged = new Map();

/** Paths joined into one. cells: [{ paths, rule }]; the first is the one the others are taken from. */
function merge(cells, mode) {
  const rings = cells.map((c) => c.paths.filter((p) => p.pts.length > 2).map((p) => p.pts.map(([x, y]) => ({ X: Math.round(x * FINE), Y: Math.round(y * FINE) }))));
  const key = `${mode}|${rings.map((r, i) => `${cells[i].rule}:${r.map((p) => p.map((q) => `${q.X},${q.Y}`).join(' ')).join(';')}`).join('|')}`;
  if (merged.has(key)) return merged.get(key);
  const fill = (c) => (c.rule === 'evenodd' ? PolyFillType.pftEvenOdd : PolyFillType.pftNonZero);
  const run = (subject, clip, type, sf, cf) => {
    const c = new Clipper(), out = new Paths();
    c.AddPaths(subject, PolyType.ptSubject, true);
    if (clip) c.AddPaths(clip, PolyType.ptClip, true);
    c.Execute(type, out, sf, cf);
    return out;
  };
  // each path on its own first, so its own holes count, then one after the other
  const clean = rings.map((r, i) => run(r, null, ClipType.ctUnion, fill(cells[i]), fill(cells[i])));
  let out = clean[0];
  for (let i = 1; i < clean.length; i++) out = run(out, clean[i], MODES[mode] ?? ClipType.ctUnion, PolyFillType.pftNonZero, PolyFillType.pftNonZero);
  const paths = out.map((p) => ({ closed: true, pts: [...p, p[0]].map((q) => [q.X / FINE, q.Y / FINE]) }));
  merged.set(key, paths);
  if (merged.size > 60) merged.delete(merged.keys().next().value);
  return paths;
}

// ---- reading the list ----------------------------------------------------------------------------

/** What a list makes: { cells: the paths, draws: what paints them, first = in front }, in the list's own space. */
function read(items, env) {
  let cells = [];
  const draws = [];
  for (const it of items) {
    if (it.on === false) continue;
    const v = (k) => it[k] ?? itemNumbers(it)[k]?.def ?? 0;
    if (it.type === 'group') {
      const inside = read(it.items || [], env), m = groupMatrix(it, env.unit), alpha = v('opacity');
      for (const c of new Set([...inside.cells, ...inside.draws.flatMap((d) => d.cells)])) {
        c.paths = moveAll(m, c.paths);
        if (c.full) c.full = moveAll(m, c.full);
      }
      for (const d of inside.draws) draws.push({ ...d, m: mulMatrix(m, d.m), alpha: d.alpha * alpha });
      cells.push(...inside.cells);
    } else if (it.type === 'path') {
      const w = v('w') * env.w, h = v('h') * env.h, r = (it.radius || 0) * env.unit;
      const paths = outline({ ...it.shape, ...(r && it.shape.type === 'rect' ? { corners: [r, r, r, r] } : {}) }, w, h, true);
      cells.push({ paths: moveAll(pathMatrix(it, env.w, env.h), paths), rule: it.shape?.rule || 'nonzero' });
    } else if (it.type === 'fill' || it.type === 'stroke') draws.push({ item: it, cells: [...cells], m: ID, alpha: v('opacity') });
    else if (it.type === 'merge') {
      if (cells.length) cells = [{ paths: merge(cells, it.mode), rule: 'nonzero' }];
    } else if (it.op === 'trim') {
      const a = Math.max(0, Math.min(1, Math.min(v('trimStart'), v('trimEnd')))), b = Math.max(0, Math.min(1, Math.max(v('trimStart'), v('trimEnd'))));
      if (b - a > 0.9995) continue;
      const from = (((a + v('trimOffset')) % 1) + 1) % 1;
      for (const c of cells) {
        if (it.fillIn) Object.assign(c, { full: c.paths, k: b - a });
        c.paths = b - a < 1e-4 ? [] : trimmed(c.paths, from, from + (b - a)).map((pts) => ({ pts, closed: false }));
      }
    } else if (it.op === 'repeat') {
      const count = Math.max(1, Math.min(100, Math.round(v('repCopies'))));
      const step = groupMatrix({ x: v('repX'), y: v('repY'), rot: v('repRot'), sx: v('repScale'), sy: v('repScale') }, env.unit);
      const own = [...cells], painted = draws.splice(0), all = [];
      const used = new Set([...own, ...painted.flatMap((d) => d.cells)]);
      cells = [];
      let m = ID;
      for (let i = 0; i < count; i++) {
        const mine = m, copy = new Map([...used].map((c) => [c, { ...c, paths: moveAll(mine, c.paths), ...(c.full ? { full: moveAll(mine, c.full) } : {}) }]));
        const fade = count > 1 ? 1 + (v('repOpacity') - 1) * (i / (count - 1)) : 1;
        cells.push(...own.map((c) => copy.get(c)));
        // later copies are in front
        all.unshift(painted.map((d) => ({ ...d, cells: d.cells.map((c) => copy.get(c)), m: mulMatrix(mine, d.m), alpha: d.alpha * fade })));
        m = mulMatrix(m, step);
      }
      draws.push(...all.flat());
    } else if (it.op) {
      const set = { [it.op]: true };
      for (const k of Object.keys(itemNumbers(it))) set[k] = v(k);
      // together, so Twist and Offset know the whole outline
      const counts = cells.map((c) => c.paths.length), bent = bendPaths(cells.flatMap((c) => c.paths), set, env.w, env.h, env.unit, env.time);
      let i = 0;
      cells.forEach((c, j) => (c.paths = bent.slice(i, (i += counts[j]))));
    }
  }
  return { cells, draws };
}

/** The outlines that get painted, as points: for extruding, masks and tracing. */
export function itemPaths(shape, w, h, unit = w / (shape.w || 300), time = 0) {
  const { cells, draws } = read(shape.items, { w, h, unit, time });
  const filled = draws.filter((d) => d.item.type === 'fill');
  return [...new Set((filled.length ? filled : draws).flatMap((d) => d.cells))].concat(draws.length ? [] : cells).flatMap((c) => c.paths);
}

/** What gets painted, first = in front: [{ item, paths, alpha, scale }], for the Lottie export. */
export function itemDraws(shape, w, h, unit, time = 0) {
  return read(shape.items, { w, h, unit, time }).draws.map((d) => ({
    item: d.item, alpha: d.alpha, scale: Math.sqrt(Math.abs(d.m[0] * d.m[3] - d.m[1] * d.m[2])), paths: d.cells.flatMap((c) => c.full || c.paths), rule: d.item.rule || (d.cells.some((c) => c.rule === 'evenodd') ? 'evenodd' : 'nonzero'),
  }));
}

function paint(ctx, d, env) {
  const { item: it } = d;
  const alpha = ctx.globalAlpha, v = (k) => it[k] ?? itemNumbers(it)[k]?.def ?? 0;
  if (!(d.alpha > 0) || isEmptyPaint(it.color)) return;
  const b = it.box || { x: -0.5, y: -0.5, w: 1, h: 1 };
  const style = () => canvasPaint(ctx, it.color, b.x * env.w, b.y * env.h, b.w * env.w, b.h * env.h);
  const trace = (list) => tracePieces(ctx, list.filter((p) => p.pts.length > 1).map((p) => p.pts));
  ctx.save();
  ctx.globalAlpha = alpha * d.alpha;
  if (it.type === 'fill') {
    const drawn = d.cells.find((c) => c.full);
    const shown = drawn ? Math.max(0, Math.min(1, (drawn.k - 0.65) / 0.35)) : 1;
    const lists = d.cells.map((c) => c.full || c.paths);
    trace(lists.flat());
    ctx.transform(...d.m);
    ctx.fillStyle = style();
    ctx.globalAlpha = alpha * d.alpha * shown;
    if (shown) ctx.fill(it.rule || (d.cells.some((c) => c.rule === 'evenodd') ? 'evenodd' : 'nonzero'));
    ctx.restore();
    // drawing on without an outline of its own: a thin one, gone again when the fill is in
    if (drawn && it.sketch && shown < 1) {
      ctx.save();
      ctx.globalAlpha = alpha * d.alpha * (1 - shown);
      trace(d.cells.flatMap((c) => c.paths));
      ctx.transform(...d.m);
      Object.assign(ctx, { strokeStyle: style(), lineWidth: Math.max(env.w, env.h) * 0.014, lineCap: 'round', lineJoin: 'round' });
      ctx.stroke();
      ctx.restore();
    }
    return;
  }
  const width = v('width') * env.unit, list = d.cells.flatMap((c) => c.paths);
  const wave = v('waAmount') > 0 ? { amount: v('waAmount'), length: v('waLength') * env.unit, phase: v('waPhase') } : null;
  if (width > 0 && (wave || v('taStart') > 0 || v('taEnd') > 0)) {
    const back = inverse(d.m);
    if (back) {
      ctx.transform(...d.m);
      ctx.fillStyle = style();
      for (const p of moveAll(back, list)) {
        const piece = taperedStroke(p.pts, width, v('taStart'), v('taEnd'), wave);
        if (!piece.length) continue;
        tracePieces(ctx, [piece]);
        ctx.fill();
      }
    }
  } else if (width > 0) {
    // the path is laid down first: the group's scale then only widens the line
    ctx.beginPath();
    for (const p of list) {
      if (p.pts.length < 2) continue;
      const last = p.pts.length - (p.closed ? 1 : 0);
      ctx.moveTo(...p.pts[0]);
      for (let i = 1; i < last; i++) ctx.lineTo(...p.pts[i]);
      if (p.closed) ctx.closePath();
    }
    ctx.transform(...d.m);
    Object.assign(ctx, { strokeStyle: style(), lineWidth: width, lineCap: it.cap || 'round', lineJoin: it.join || 'round', miterLimit: 10 });
    if (v('dash') > 0 || v('gap') > 0) {
      const round = ctx.lineCap !== 'butt', dash = v('dash') * env.unit, gap = v('gap') * env.unit;
      // the ends add a stroke width to each dash: take it off, so the gaps are as long as they say
      const own = round ? Math.max(0.01, dash - width) : dash;
      ctx.setLineDash([own, Math.max(0.5, gap + (round ? width : 0))]);
      ctx.lineDashOffset = -v('dashOffset') * env.unit;
    }
    ctx.stroke();
  }
  ctx.restore();
}

/** Draw the contents, centred on (0, 0) in w × h. `unit`: one shape pixel in canvas pixels. */
export function drawItems(ctx, shape, w, h, unit = w / (shape.w || 300), time = 0) {
  const env = { w, h, unit, time };
  const { draws } = read(shape.items, env);
  for (let i = draws.length - 1; i >= 0; i--) paint(ctx, draws[i], env);
}
