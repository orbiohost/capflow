/*
 * UI scale on computers: the editor drawn as the browser draws a page at 90% zoom (denser, smaller
 * text, buttons and icons) without the user touching the browser's zoom.
 *
 * Every size in the studio is a px value (CSS, Tailwind classes, JS constants for rows and rulers),
 * so it can't be scaled through tokens. Instead the root gets CSS `zoom`, and while it is on, the
 * coordinate APIs report the studio's own CSS pixels, exactly as they do under browser zoom:
 * pointer positions, element rects, the window size and devicePixelRatio. Without that, every drag,
 * scrub and popover would be off by the zoom (the pointer is in screen pixels, layout in CSS ones).
 *
 * Only one root at a time; uninstall restores every original.
 */

let active = null; // { root, z (event factor), rz (rect factor), undo: [] }

const scaled = (node) => {
  if (!active) return false;
  if (!node || node === window || node === document || !(node instanceof Node)) return true;
  return !node.isConnected || active.root.contains(node) || node.contains?.(active.root);
};

const rect = (r, f) => new DOMRect(r.x / f, r.y / f, r.width / f, r.height / f);
const rectList = (list, f) => {
  const out = Array.from(list, (r) => rect(r, f));
  out.item = (i) => out[i] ?? null;
  return out;
};

function patchGetter(proto, key, wrap) {
  const d = proto && Object.getOwnPropertyDescriptor(proto, key);
  if (!d?.get || !d.configurable) return;
  Object.defineProperty(proto, key, { ...d, get() { return wrap.call(this, d.get.call(this)); } });
  active.undo.push(() => Object.defineProperty(proto, key, d));
}

function patchMethod(proto, key, wrap) {
  const orig = proto?.[key];
  if (typeof orig !== 'function') return;
  proto[key] = function (...args) { return wrap.call(this, orig, args); };
  active.undo.push(() => { proto[key] = orig; });
}

/** The window size in screen (unzoomed) pixels, whatever is installed. */
export function rawWindowSize() {
  if (typeof window === 'undefined') return { w: 1920, h: 1080 };
  const z = active?.z || 1;
  return { w: Math.round(window.innerWidth * z), h: Math.round(window.innerHeight * z) };
}

export function uiZoomFactor() {
  return active?.z || 1;
}

/** Zoom `root` by `z` (< 1 makes the UI smaller) and make the coordinate APIs follow it. */
export function installUiZoom(root, z) {
  uninstallUiZoom();
  if (!root || !z || z === 1 || typeof window === 'undefined') return;
  root.style.zoom = String(z);
  // what a rect reports under zoom differs between engines: measure it instead of assuming
  const rz = root.getBoundingClientRect().width / (root.offsetWidth || 1) || z;
  active = { root, z, rz, undo: [() => { root.style.zoom = ''; }] };

  // pointer, mouse, drag and wheel events (all MouseEvents), and touches
  const ev = (v) => v / z;
  const eventScaled = function (v) { return scaled(this.target) ? ev(v) : v; };
  for (const k of ['clientX', 'clientY', 'x', 'y', 'pageX', 'pageY', 'offsetX', 'offsetY', 'movementX', 'movementY']) patchGetter(MouseEvent.prototype, k, eventScaled);
  if (typeof Touch !== 'undefined') {
    for (const k of ['clientX', 'clientY', 'pageX', 'pageY']) patchGetter(Touch.prototype, k, function (v) { return scaled(this.target) ? ev(v) : v; });
  }

  // rects of elements (and text ranges) inside the zoomed root
  patchMethod(Element.prototype, 'getBoundingClientRect', function (orig, args) {
    const r = orig.apply(this, args);
    return scaled(this) ? rect(r, rz) : r;
  });
  patchMethod(Element.prototype, 'getClientRects', function (orig, args) {
    const l = orig.apply(this, args);
    return scaled(this) ? rectList(l, rz) : l;
  });
  if (typeof Range !== 'undefined') {
    patchMethod(Range.prototype, 'getBoundingClientRect', function (orig, args) {
      const r = orig.apply(this, args);
      return scaled(this.commonAncestorContainer) ? rect(r, rz) : r;
    });
    patchMethod(Range.prototype, 'getClientRects', function (orig, args) {
      const l = orig.apply(this, args);
      return scaled(this.commonAncestorContainer) ? rectList(l, rz) : l;
    });
  }

  // hit tests take the coordinates the events now give: back to screen pixels
  patchMethod(Document.prototype, 'elementFromPoint', function (orig, [x, y]) { return orig.call(this, x * z, y * z); });
  patchMethod(Document.prototype, 'elementsFromPoint', function (orig, [x, y]) { return orig.call(this, x * z, y * z); });

  // the window: its size in CSS pixels and the device pixels per CSS pixel, as under browser zoom
  for (const k of ['innerWidth', 'innerHeight', 'devicePixelRatio']) {
    const d = Object.getOwnPropertyDescriptor(window, k);
    if (!d?.get || !d.configurable) continue;
    const f = k === 'devicePixelRatio' ? z : 1 / z;
    Object.defineProperty(window, k, { ...d, get() { return d.get.call(window) * f; } });
    active.undo.push(() => Object.defineProperty(window, k, d));
  }
  // "(resolution: Ndppx)" queries are built from the devicePixelRatio above: ask for the real one
  const mm = window.matchMedia;
  if (typeof mm === 'function') {
    window.matchMedia = (q) => mm.call(window, String(q).replace(/resolution:\s*([\d.]+)dppx/g, (_, n) => `resolution: ${Number(n) / z}dppx`));
    active.undo.push(() => { window.matchMedia = mm; });
  }
}

export function uninstallUiZoom() {
  if (!active) return;
  const undo = active.undo;
  active = null;
  for (let i = undo.length - 1; i >= 0; i--) undo[i]();
}
