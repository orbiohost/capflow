/*
 * Lists in text clips (text.list): a marker before each line (each Enter starts an item).
 *
 *   text.list = {
 *     type: 'none' | 'bullet' | 'number' | 'icon' | 'image',
 *     marker: '•',     bullet: any character or emoji
 *     format: '1.',    number: '1.' | '1)' | 'a.' | 'A.' | 'i.' | 'I.'
 *     icon: 'check',   icon: a LIST_ICONS id
 *     mediaId: null,   image: a picture from the project's media
 *     color: null,     marker colour (null: the text's)
 *     size: 1,         marker size, × the text size
 *     gap: 16,         design units between the marker and the text
 *     indent: 0,       design units before the marker
 *     hanging: true,   wrapped lines line up with the text, not with the marker
 *     start: 1,        first number
 *   }
 * Empty lines get no marker and don't count.
 */

export const DEFAULT_LIST = { type: 'bullet', marker: '•', format: '1.', icon: 'check', mediaId: null, color: null, size: 1, gap: 16, indent: 0, hanging: true, start: 1 };

export const listOn = (s) => !!s?.list && !!s.list.type && s.list.type !== 'none';

export const BULLETS = ['•', '◦', '▪', '▫', '–', '✓', '✗', '→', '➤', '★', '♥', '◆', '❖', '✦', '▶', '■', '○', '●'];
export const NUMBER_FORMATS = [['1.', '1.'], ['1)', '1)'], ['a.', 'a.'], ['A.', 'A.'], ['i.', 'i.'], ['I.', 'I.']];

/**
 * Built-in icons, drawn as paths on a 24×24 grid centred on the marker. `fill`: filled shape,
 * else a 2.6-unit stroke with round ends.
 */
export const LIST_ICONS = {
  check: { label: 'Check', d: 'M4.5 12.5l5 5L19.5 6.5' },
  cross: { label: 'Cross', d: 'M6 6l12 12M18 6L6 18' },
  arrow: { label: 'Arrow', d: 'M4 12h15M13 6l6 6-6 6' },
  chevron: { label: 'Chevron', d: 'M9 5l7 7-7 7' },
  dot: { label: 'Dot', d: 'M12 6a6 6 0 1 0 0.001 0z', fill: true },
  star: { label: 'Star', d: 'M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3l-5.9 3.3 1.3-6.6-4.9-4.6 6.6-.8z', fill: true },
  heart: { label: 'Heart', d: 'M12 20.5s-8-4.8-8-10.4A4.4 4.4 0 0 1 12 7.2a4.4 4.4 0 0 1 8 2.9c0 5.6-8 10.4-8 10.4z', fill: true },
  play: { label: 'Play', d: 'M7 4.5v15l12.5-7.5z', fill: true },
  bolt: { label: 'Bolt', d: 'M13.5 2L4.5 13.5h6.5L9.5 22l10-12.5h-6.5z', fill: true },
  fire: { label: 'Fire', d: 'M12 2.5c.8 3.5 5.5 5.7 5.5 11a5.5 5.5 0 0 1-11 0c0-2.4 1.2-4 2.6-5.2.2 1.8 1.1 3 2.4 3.4-.7-3.4.2-6.6.5-9.2z', fill: true },
  pin: { label: 'Pin', d: 'M12 2.5a7 7 0 0 0-7 7c0 5.2 7 12 7 12s7-6.8 7-12a7 7 0 0 0-7-7zm0 4.3a2.7 2.7 0 1 1 0 5.4 2.7 2.7 0 0 1 0-5.4z', fill: true },
  plus: { label: 'Plus', d: 'M12 5v14M5 12h14' },
  minus: { label: 'Minus', d: 'M5 12h14' },
  sparkle: { label: 'Sparkle', d: 'M12 2.5c.9 5.2 3.3 7.6 8.5 8.5-5.2.9-7.6 3.3-8.5 8.5-.9-5.2-3.3-7.6-8.5-8.5 5.2-.9 7.6-3.3 8.5-8.5z', fill: true },
  info: { label: 'Info', d: 'M12 2.5a9.5 9.5 0 1 0 .001 0zM12 10.5v6M12 7v.01' },
};

const pathCache = new Map();
const pathOf = (d) => {
  let p = pathCache.get(d);
  if (!p && typeof Path2D !== 'undefined') pathCache.set(d, (p = new Path2D(d)));
  return p;
};

function roman(n) {
  const R = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']];
  let out = '';
  for (const [v, s] of R) while (n >= v) { out += s; n -= v; }
  return out;
}
function alpha(n) {
  let out = '';
  for (let k = n; k > 0; k = Math.floor((k - 1) / 26)) out = String.fromCharCode(97 + ((k - 1) % 26)) + out;
  return out;
}

/** The text of item number n (1-based) in a numbered list. */
export function numberLabel(format, n) {
  const f = format || '1.';
  const tail = f.endsWith(')') ? ')' : '.';
  const head = f[0];
  const k = Math.max(1, Math.round(n));
  const body = head === 'a' ? alpha(k) : head === 'A' ? alpha(k).toUpperCase() : head === 'i' ? roman(k) : head === 'I' ? roman(k).toUpperCase() : String(k);
  return body + tail;
}

/**
 * The marker of each paragraph (null for empty ones and when there's no list):
 * { kind: 'text' | 'icon' | 'image', text?, icon?, mediaId? }.
 */
export function listMarkers(list, paras) {
  let n = (Number.isFinite(list?.start) ? list.start : 1) - 1;
  return paras.map((p) => {
    if (!list || !p.trim()) return null;
    n++;
    if (list.type === 'number') return { kind: 'text', text: numberLabel(list.format, n) };
    if (list.type === 'icon') return { kind: 'icon', icon: LIST_ICONS[list.icon] ? list.icon : 'check' };
    if (list.type === 'image') return list.mediaId ? { kind: 'image', mediaId: list.mediaId } : { kind: 'text', text: '•' };
    return { kind: 'text', text: list.marker || '•' };
  });
}

/**
 * Draw one marker with its left edge at x, centred on the line at y. `size`: the marker's font
 * size in px. `paint`: the fill / stroke style. `image`: the loaded picture for image markers.
 * textAlign must be 'left' and textBaseline 'middle'.
 */
export function drawListMarker(ctx, m, x, y, size, paint, image) {
  if (m.kind === 'text') {
    ctx.fillStyle = paint;
    ctx.fillText(m.text, x, y);
    return;
  }
  const box = size * 0.72;
  if (m.kind === 'image') {
    if (!image) return;
    const iw = image.width || image.videoWidth || 1, ih = image.height || image.videoHeight || 1;
    const k = Math.min(box / iw, box / ih);
    ctx.drawImage(image, x + (box - iw * k) / 2, y - (ih * k) / 2, iw * k, ih * k);
    return;
  }
  const icon = LIST_ICONS[m.icon];
  const p = icon && pathOf(icon.d);
  if (!p) return;
  ctx.save();
  ctx.translate(x, y - box / 2);
  ctx.scale(box / 24, box / 24);
  if (icon.fill) {
    ctx.fillStyle = paint;
    ctx.fill(p, 'evenodd');
  } else {
    ctx.strokeStyle = paint;
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke(p);
  }
  ctx.restore();
}

/** How wide a marker is, in px (ctx.font must be the marker's). */
export function markerWidth(ctx, m, size) {
  if (!m) return 0;
  return m.kind === 'text' ? ctx.measureText(m.text).width : size * 0.72;
}

/** The parts of text.list that change the layout, as a cache key. */
export const listKey = (s) => (listOn(s) ? [s.list.type, s.list.marker, s.list.format, s.list.icon, s.list.size, s.list.gap, s.list.indent, s.list.hanging, s.list.start].join(',') : '');
