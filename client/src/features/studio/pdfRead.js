/*
 * Illustrator and PDF pages as layers. An .ai file is a PDF inside when it was saved with "Create PDF
 * Compatible File" (on by default). pdf.js reads the page as a list of drawing steps; those are sorted
 * by the file's own layers and handed on as the tree @framity/shared/studio/psd makes a composition of:
 * runs of plain outlines as shapes (`drawing`, parts as parseSvg gives them), the rest (text, photos,
 * gradients, soft masks) as pictures drawn at the size the project needs.
 */
import { readColor } from '@framity/shared/studio/svg';

const MAX_POINTS = 8000; // in one shape layer
const MAX_PIECES = 16; // in one layer of the file
const MAX_PICTURE = 4096;

let ready = null;
const load = () => (ready ||= import('pdfjs-dist').then((lib) => {
  lib.GlobalWorkerOptions.workerPort = new Worker(new URL('./pdf.worker.js', import.meta.url), { type: 'module' });
  return lib;
}).catch((e) => {
  ready = null;
  throw e;
}));

const mul = (a, b) => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];

/** pdf.js's path numbers (0 move, 1 line, 2 curve, 3 quadratic, 4 close) as contours on the page. */
function contoursOf(data, m) {
  const out = [];
  const at = (x, y) => ({ x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] });
  let c = null, last = null, start = null;
  const open = () => {
    if (!c) {
      c = { points: [{ ...at(...start), ix: 0, iy: 0, ox: 0, oy: 0 }], closed: false };
      out.push(c);
    }
  };
  const curve = (a, b, end) => {
    open();
    const p = c.points[c.points.length - 1], A = at(...a), B = at(...b), E = at(...end);
    p.ox = A.x - p.x;
    p.oy = A.y - p.y;
    c.points.push({ ...E, ix: B.x - E.x, iy: B.y - E.y, ox: 0, oy: 0 });
    last = end;
  };
  for (let i = 0; i < data.length;) {
    const op = data[i++];
    if (op === 0) {
      start = last = [data[i], data[i + 1]];
      c = null;
      i += 2;
    } else if (op === 1) {
      open();
      last = [data[i], data[i + 1]];
      c.points.push({ ...at(...last), ix: 0, iy: 0, ox: 0, oy: 0 });
      i += 2;
    } else if (op === 2) {
      curve([data[i], data[i + 1]], [data[i + 2], data[i + 3]], [data[i + 4], data[i + 5]]);
      i += 6;
    } else if (op === 3) {
      const [x0, y0] = last, [x1, y1, x2, y2] = data.slice(i, i + 4);
      curve([x0 + (2 / 3) * (x1 - x0), y0 + (2 / 3) * (y1 - y0)], [x2 + (2 / 3) * (x1 - x2), y2 + (2 / 3) * (y1 - y2)], [x2, y2]);
      i += 4;
    } else {
      if (c) {
        // a last point on top of the first one is the same corner
        const a = c.points[0], z = c.points[c.points.length - 1];
        if (c.points.length > 2 && Math.hypot(a.x - z.x, a.y - z.y) < 1e-3) {
          a.ix = z.ix;
          a.iy = z.iy;
          c.points.pop();
        }
        c.closed = true;
      }
      c = null;
      last = start;
    }
  }
  return out.filter((x) => x.points.length > 1);
}

const boxOf = (contours) => {
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  for (const c of contours) for (const p of c.points) for (const [x, y] of [[p.x, p.y], [p.x + p.ix, p.y + p.iy], [p.x + p.ox, p.y + p.oy]]) {
    b[0] = Math.min(b[0], x);
    b[1] = Math.min(b[1], y);
    b[2] = Math.max(b[2], x);
    b[3] = Math.max(b[3], y);
  }
  return b;
};
const isRect = (contours) => contours.length === 1 && contours[0].points.length === 4 && contours[0].points.every((p, i, l) => {
  const q = l[(i + 1) % 4];
  return !p.ox && !p.oy && !q.ix && !q.iy && (Math.abs(p.x - q.x) < 0.01 || Math.abs(p.y - q.y) < 0.01);
});
const inside = (a, b) => a[0] >= b[0] - 0.5 && a[1] >= b[1] - 0.5 && a[2] <= b[2] + 0.5 && a[3] <= b[3] + 0.5;

/** The page's painting steps: [{ i, layer, part | null, why }], part null when a shape can't show it. */
function stepsOf(ops, OPS, base) {
  const { fnArray, argsArray } = ops, out = [];
  const N = Object.fromEntries(Object.entries(OPS).map(([k, v]) => [v, k]));
  let s = { m: base, fill: '#000000', stroke: '#000000', lw: 1, ca: 1, CA: 1, blend: 'source-over', mask: false, dash: false, clips: [], odd: false };
  const stack = [], marks = [];
  let clipping = false;
  const layer = () => marks.findLast((x) => x) || '';
  for (let i = 0; i < fnArray.length; i++) {
    const op = N[fnArray[i]], a = argsArray[i];
    switch (op) {
      case 'save': case 'beginGroup': case 'paintFormXObjectBegin':
        stack.push(s);
        s = { ...s, clips: [...s.clips] };
        if (op === 'paintFormXObjectBegin' && a?.[0]) s.m = mul(s.m, a[0]);
        if (op === 'beginGroup') {
          // what the group as a whole has, its pieces get
          Object.assign(s, { ga: (s.ga ?? 1) * s.ca, ca: 1, CA: 1, mask: s.mask || !!a?.[0]?.smask, over: s.over || s.blend !== 'source-over', blend: 'source-over' });
        }
        break;
      case 'restore': case 'endGroup': case 'paintFormXObjectEnd': s = stack.pop() || s; break;
      case 'transform': s.m = mul(s.m, a.length === 1 ? a[0] : a); break;
      case 'setLineWidth': s.lw = a[0]; break;
      case 'setDash': s.dash = a[0]?.length > 0; break;
      case 'setGState':
        for (const [k, v] of a[0]) {
          if (k === 'ca' || k === 'CA') s[k] = v;
          else if (k === 'BM') s.blend = v;
          else if (k === 'SMask') s.mask = !!v;
          else if (k === 'LW') s.lw = v;
          else if (k === 'D') s.dash = v?.[0]?.length > 0;
        }
        break;
      case 'setFillRGBColor': case 'setFillGray': case 'setFillCMYKColor': case 'setFillColor': s.fill = a[0]; break;
      case 'setStrokeRGBColor': case 'setStrokeGray': case 'setStrokeCMYKColor': case 'setStrokeColor': s.stroke = a[0]; break;
      case 'setFillTransparent': s.fill = null; break;
      case 'setStrokeTransparent': s.stroke = null; break;
      case 'setFillColorN': s.fill = false; break; // a pattern or a gradient
      case 'setStrokeColorN': s.stroke = false; break;
      case 'beginMarkedContent': marks.push(null); break;
      case 'beginMarkedContentProps': marks.push(a[0] === 'OC' ? a[1]?.id || a[1]?.ids?.[0] || null : null); break;
      case 'endMarkedContent': marks.pop(); break;
      case 'clip': case 'eoClip': clipping = true; break;
      case 'constructPath': {
        const [kind, [data] = []] = a, does = N[kind];
        const contours = data && typeof data[0] === 'number' ? contoursOf(data, s.m) : [];
        if (does !== 'endPath' && contours.length) {
          const strokes = /stroke/i.test(does), fills = /fill/i.test(does), box = boxOf(contours);
          if (/^close/.test(does)) contours.forEach((c) => (c.closed = true));
          const why = s.mask ? 'soft masks' : s.blend !== 'source-over' || s.over ? 'blend modes' : (fills && s.fill === false) || (strokes && s.stroke === false) ? 'gradients and patterns'
            : s.clips.some((c) => !c || !inside(box, c)) ? 'clipping masks' : null;
          const fill = fills && s.fill ? readColor(s.fill, s.ca * (s.ga ?? 1)) : 'transparent', stroke = strokes && s.stroke ? readColor(s.stroke, s.CA * (s.ga ?? 1)) : 'transparent';
          const part = why ? null : { contours, rule: /eofill/i.test(does) ? 'evenodd' : 'nonzero', fill, stroke, strokeWidth: stroke === 'transparent' ? 0 : Math.max(s.lw * Math.sqrt(Math.abs(s.m[0] * s.m[3] - s.m[1] * s.m[2])), 0.25) };
          if (why || part.fill !== 'transparent' || part.strokeWidth) out.push({ i, layer: layer(), part, why, dash: strokes && s.dash });
        }
        if (clipping) s.clips.push(isRect(contours) ? boxOf(contours) : null);
        clipping = false;
        break;
      }
      case 'showText': case 'showSpacedText': case 'nextLineShowText': case 'nextLineSetSpacingShowText': out.push({ i, layer: layer(), part: null, why: 'text' }); break;
      case 'shadingFill': out.push({ i, layer: layer(), part: null, why: 'gradients and patterns' }); break;
      default:
        if (/^paint.*(Image|Mask)/.test(op || '')) out.push({ i, layer: layer(), part: null, why: 'photos' });
        else if (op === 'rawFillPath') out.push({ i, layer: layer(), part: null, why: 'text' });
    }
  }
  return out;
}

/** The part of a canvas that has anything on it. */
function trimmed(canvas) {
  const { width: w, height: h } = canvas, d = new Uint32Array(canvas.getContext('2d').getImageData(0, 0, w, h).data.buffer);
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[y * w + x] >>> 24) {
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    y1 = y;
  }
  if (x1 < 0) return null;
  const out = document.createElement('canvas');
  out.width = x1 - x0 + 1;
  out.height = y1 - y0 + 1;
  out.getContext('2d').drawImage(canvas, -x0, -y0);
  return { canvas: out, x: x0, y: y0 };
}

/**
 * Open an .ai or .pdf file. Resolves to { pages, layered, page(n, { shapes, long }), close() }; page gives
 * { tree, pictures }: shapes: outlines as shape layers (else a picture per layer); long: pixels
 * the longer side of the page has on screen.
 */
export async function openPdf(file) {
  const lib = await load();
  const doc = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()), verbosity: 0 }).promise.catch((e) => {
    throw new Error(e.name === 'PasswordException' ? `${file.name} is locked with a password` : `${file.name} could not be read. Save it from Illustrator with "Create PDF Compatible File" switched on`, { cause: e });
  });
  const close = () => doc.loadingTask.destroy();
  try {
    const first = await doc.getPage(1);
    if (/\.ait?$/i.test(file.name)) {
      const words = (await first.getTextContent()).items.map((x) => x.str).join(' ');
      if (/saved without\s+PDF\s+Content/i.test(words)) throw new Error(`${file.name} was saved without its PDF part, so only Illustrator can open it. In Illustrator, choose Save As and switch on "Create PDF Compatible File"`);
    }
    const groups = new Map([...(await doc.getOptionalContentConfig())].map(([id, g]) => [id, g]));
    const page = async (n, { shapes, long }) => {
      const p = await doc.getPage(n), view = p.getViewport({ scale: 1 });
      const steps = stepsOf(await p.getOperatorList(), lib.OPS, view.transform);
      const scale = Math.min(8, Math.min(MAX_PICTURE, long) / Math.max(view.width, view.height)), notes = new Set(), pictures = {};
      const draw = async (list) => {
        const want = new Set(list.map((x) => x.i)), paints = new Set(steps.map((x) => x.i));
        const canvas = document.createElement('canvas'), viewport = p.getViewport({ scale });
        canvas.width = Math.max(1, Math.ceil(viewport.width));
        canvas.height = Math.max(1, Math.ceil(viewport.height));
        // hidden layers are drawn too: they come in hidden
        const all = await doc.getOptionalContentConfig();
        for (const [id] of groups) all.setVisibility(id, true);
        // (given the canvas alone, pdf.js makes it opaque)
        await p.render({ canvas: null, canvasContext: canvas.getContext('2d'), viewport, background: 'rgba(0,0,0,0)', optionalContentConfigPromise: Promise.resolve(all), operationsFilter: (i) => want.has(i) || !paints.has(i) }).promise;
        const cut = trimmed(canvas);
        canvas.width = canvas.height = 0;
        if (!cut) return null;
        const key = `p${n}_${Object.keys(pictures).length}`;
        pictures[key] = await new Promise((r) => cut.canvas.toBlob(r, 'image/png'));
        return { picture: key, left: cut.x / scale, top: cut.y / scale, width: cut.canvas.width / scale, height: cut.canvas.height / scale };
      };
      // the file's layers, in the order they are painted
      const by = new Map();
      for (const x of steps) {
        if (!by.has(x.layer)) by.set(x.layer, []);
        by.get(x.layer).push(x);
      }
      const layers = [];
      for (const [id, list] of by) {
        const name = groups.get(id)?.name || (by.size > 1 ? 'Other' : file.name.replace(/\.\w+$/, '')), hidden = groups.get(id)?.visible === false;
        const node = { kind: 'layer', name, hidden, opacity: 1, blend: 'normal' };
        let pieces = [list];
        if (shapes) {
          pieces = [];
          for (const x of list) {
            const run = pieces[pieces.length - 1];
            if (run && !run[0].part === !x.part) run.push(x);
            else pieces.push([x]);
          }
          const why = new Set(list.map((x) => x.why).filter(Boolean));
          const big = pieces.some((run) => run[0].part && run.reduce((s, x) => s + x.part.contours.reduce((k, c) => k + c.points.length, 0), 0) > MAX_POINTS);
          if (big || pieces.length > MAX_PIECES) {
            notes.add(`"${name}" is too detailed for shapes, so it came in as a picture`);
            pieces = [list];
          } else if (why.size) notes.add(`"${name}": ${[...why].join(', ')} ${why.size > 1 || !why.has('photos') ? 'came in as pictures' : 'stay pictures'}`);
          if (pieces.length > 1 && list.some((x) => x.dash && x.part)) notes.add(`"${name}": dashed lines are solid now`);
        }
        const made = [];
        for (const run of pieces) {
          const plain = shapes && run.every((x) => x.part) && !(pieces.length === 1 && run.reduce((s, x) => s + x.part.contours.reduce((k, c) => k + c.points.length, 0), 0) > MAX_POINTS);
          const got = plain ? { drawing: run.map((x) => x.part) } : await draw(run);
          if (got) made.push({ ...node, ...got });
        }
        if (made.length === 1) layers.push(made[0]);
        else if (made.length) layers.push({ ...node, kind: 'group', layers: made.map((m, i) => ({ ...m, hidden: false, name: `${name} ${i + 1}` })) });
      }
      if (!layers.length) throw new Error(`${file.name}${doc.numPages > 1 ? `, page ${n}` : ''}: the page is empty`);
      return { tree: { width: view.width, height: view.height, layers, notes: [...notes], sharp: true }, pictures };
    };
    return { pages: doc.numPages, layered: groups.size > 1, page, close };
  } catch (e) {
    close();
    throw e;
  }
}
