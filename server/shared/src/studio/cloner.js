/*
 * The cloner: any layer repeated in a line, a grid or a circle, drawn by the compositor. The copies
 * sit in the layer's own space, so moving, turning or scaling the layer does it to all of them.
 *
 *   clip.cloner = { on, mode, order, align, seed, ...numbers }   numbers keyframe as clone.<name>
 *
 * Distances are px of a 1080-high frame. A copy can lag behind the one before it (`delay`), which
 * turns one animated layer into a wave of them.
 */

export const MAX_CLONES = 200;

export const CLONER_NUMBERS = {
  count: { label: 'Copies', def: 6, min: 1, max: MAX_CLONES, step: 1, modes: ['line', 'circle'] },
  cols: { label: 'Columns', def: 3, min: 1, max: 40, step: 1, modes: ['grid'] },
  rows: { label: 'Rows', def: 3, min: 1, max: 40, step: 1, modes: ['grid'] },
  gapX: { label: 'Step X', def: 220, min: -2000, max: 2000, step: 1, suffix: 'px', modes: ['line', 'grid'] },
  gapY: { label: 'Step Y', def: 0, min: -2000, max: 2000, step: 1, suffix: 'px', modes: ['line', 'grid'] },
  radius: { label: 'Radius', def: 300, min: 0, max: 2000, step: 1, suffix: 'px', modes: ['circle'] },
  angle: { label: 'Start angle', def: 0, min: -720, max: 720, step: 1, suffix: '°', modes: ['circle'] },
  sweep: { label: 'Sweep', def: 360, min: -360, max: 360, step: 1, suffix: '°', modes: ['circle'] },
  turn: { label: 'Turn each', def: 0, min: -360, max: 360, step: 0.5, suffix: '°' },
  scale: { label: 'Last scale', def: 100, min: 0, max: 400, step: 1, suffix: '%' },
  opacity: { label: 'Last opacity', def: 100, min: 0, max: 100, step: 1, suffix: '%' },
  delay: { label: 'Delay each', def: 0, min: -2, max: 2, step: 0.01, suffix: 's' },
  randomMove: { label: 'Move', def: 0, min: 0, max: 1000, step: 1, suffix: 'px', random: true },
  randomTurn: { label: 'Turn', def: 0, min: 0, max: 360, step: 1, suffix: '°', random: true },
  randomScale: { label: 'Scale', def: 0, min: 0, max: 100, step: 1, suffix: '%', random: true },
  randomFade: { label: 'Fade', def: 0, min: 0, max: 100, step: 1, suffix: '%', random: true },
};
export const CLONER_MODES = [['line', 'Line'], ['grid', 'Grid'], ['circle', 'Circle']];
export const CLONER_ORDERS = [['start', 'First to last'], ['end', 'Last to first'], ['center', 'From the middle'], ['edges', 'From the edges'], ['diagonal', 'Diagonal'], ['random', 'Random']];

export const CLONER_DEFAULTS = {
  mode: 'grid', order: 'start', align: false, seed: 1,
  ...Object.fromEntries(Object.entries(CLONER_NUMBERS).map(([k, n]) => [k, n.def])),
};

/** A new cloner of a kind, with steps that suit it. */
export const newCloner = (mode = 'grid') => ({ ...CLONER_DEFAULTS, on: true, mode, gapX: 220, gapY: mode === 'grid' ? 220 : 0 });
/** Can the layer be repeated? (what draws a picture of its own) */
export const canClone = (clip) => ['video', 'image', 'gif', 'lottie', 'compound', 'placeholder', 'color', 'overlay', 'text', 'shape', 'sticker', 'motion'].includes(clip.kind);
/** Is the layer's cloner on? */
export const hasCloner = (clip) => !!clip.cloner && clip.cloner.on !== false && canClone(clip);
/** The settings a cloner of this kind uses. */
export const clonerNumbers = (mode) => Object.keys(CLONER_NUMBERS).filter((k) => !CLONER_NUMBERS[k].modes || CLONER_NUMBERS[k].modes.includes(mode));

const rnd = (n) => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/**
 * The copies to draw, back to front: [{ x, y, rot (radians), scale, opacity, lag (seconds) }].
 * `read(name)`: a number's value now (keyframes, expressions). A count between two whole numbers
 * shows the last copy partly grown, so a keyframed count grows smoothly.
 */
export function cloneList(cloner, read) {
  const v = (k) => {
    const n = Number(read(k));
    const d = CLONER_NUMBERS[k];
    return Number.isFinite(n) ? clamp(n, d.min, d.max) : d.def;
  };
  const mode = cloner.mode || 'grid';
  const out = [];
  if (mode === 'grid') {
    const cols = Math.max(1, Math.round(v('cols'))), rows = Math.max(1, Math.round(v('rows')));
    const gx = v('gapX'), gy = v('gapY');
    const mx = (cols - 1) / 2, my = (rows - 1) / 2;
    for (let r = 0; r < rows && out.length < MAX_CLONES; r++) for (let c = 0; c < cols && out.length < MAX_CLONES; c++) out.push({ x: (c - mx) * gx, y: (r - my) * gy, rot: 0, mid: Math.hypot(c - mx, r - my), diagonal: c + r });
  } else {
    const count = v('count'), n = Math.ceil(count - 1e-6);
    const circle = mode === 'circle';
    const gx = circle ? 0 : v('gapX'), gy = circle ? 0 : v('gapY');
    const radius = circle ? v('radius') : 0, from = circle ? v('angle') : 0, sweep = circle ? v('sweep') : 0;
    // a full circle has no copy on top of the first one; an arc has one at each end
    const per = Math.abs(sweep) >= 360 ? sweep / count : count > 1 ? sweep / (count - 1) : 0;
    for (let i = 0; i < n; i++) {
      const a = ((from + per * i) * Math.PI) / 180;
      out.push({
        x: circle ? Math.sin(a) * radius : i * gx, y: circle ? -Math.cos(a) * radius : i * gy,
        rot: circle && cloner.align ? a : 0, grow: Math.min(1, count - i), mid: Math.abs(i - (n - 1) / 2), diagonal: i,
      });
    }
  }
  const n = out.length;
  const seed = Number(cloner.seed) || 1;
  const turn = (v('turn') * Math.PI) / 180, scale = v('scale') / 100, opacity = v('opacity') / 100, delay = v('delay');
  const move = v('randomMove'), rTurn = (v('randomTurn') * Math.PI) / 180, rScale = v('randomScale') / 100, rFade = v('randomFade') / 100;
  const far = Math.max(0, ...out.map((c) => c.mid));
  const place = { start: (c, i) => i, end: (c, i) => n - 1 - i, center: (c) => c.mid, edges: (c) => far - c.mid, diagonal: (c) => c.diagonal, random: (c, i) => Math.floor(rnd(seed * 3.7 + i * 5.13) * n) }[cloner.order] || ((c, i) => i);
  return out.map((c, i) => {
    const k = n > 1 ? i / (n - 1) : 0;
    const r = (j) => rnd(seed * 17.31 + i * 7.77 + j * 101.3) * 2 - 1;
    return {
      x: c.x + r(1) * move, y: c.y + r(2) * move,
      rot: c.rot + turn * i + r(3) * rTurn,
      scale: Math.max(0, (1 + (scale - 1) * k) * (1 + r(4) * rScale) * (c.grow ?? 1)),
      opacity: clamp((1 + (opacity - 1) * k) * (1 - rnd(seed * 17.31 + i * 7.77 + 505) * rFade), 0, 1),
      lag: delay * place(c, i),
    };
  });
}
