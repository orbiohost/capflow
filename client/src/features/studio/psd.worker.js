/*
 * Reads a Photoshop file away from the page: { id, buffer } in; { tree, pictures } out, or { error }.
 * See @framity/shared/studio/psd for the tree. pictures: key -> PNG blob.
 */
import { initializeCanvas, readPsd } from 'ag-psd';

// (there is no document in a worker to make a canvas with)
initializeCanvas((width, height) => new OffscreenCanvas(width, height));

const px = (v) => (typeof v === 'number' ? v : v?.value || 0);
const byte = (n) => Math.max(0, Math.min(255, Math.round(n || 0)));
const hex = (n) => byte(n).toString(16).padStart(2, '0');

/** A Photoshop colour as #rrggbb. */
function css(c) {
  if (!c) return '#000000';
  if ('r' in c) return `#${hex(c.r)}${hex(c.g)}${hex(c.b)}`;
  if ('fr' in c) return `#${hex(c.fr * 255)}${hex(c.fg * 255)}${hex(c.fb * 255)}`;
  if ('c' in c) return `#${[c.c, c.m, c.y].map((v) => hex(255 * (1 - v / 255) * (1 - c.k / 255))).join('')}`;
  if ('h' in c && 's' in c) {
    const s = c.s / 100, v = (c.b ?? 0) / 100, f = (n) => { const k = (n + c.h / 60) % 6; return 255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1))); };
    return `#${hex(f(5))}${hex(f(3))}${hex(f(1))}`;
  }
  if ('k' in c) return `#${hex(255 - c.k * 2.55).repeat(3)}`;
  return '#808080';
}

/** 8-bit pixels of what the reader gives (16 and 32-bit files come as wider numbers). */
function eightBit({ data, width, height }) {
  if (data instanceof Uint8ClampedArray) return new ImageData(data, width, height);
  const out = new Uint8ClampedArray(width * height * 4);
  if (data instanceof Uint16Array) for (let i = 0; i < out.length; i++) out[i] = data[i] / 257;
  // (32-bit colours are linear light, their alpha is not)
  else if (data instanceof Float32Array) for (let i = 0; i < out.length; i++) out[i] = 255 * (i % 4 === 3 ? data[i] : data[i] <= 0.0031308 ? 12.92 * data[i] : 1.055 * data[i] ** (1 / 2.4) - 0.055);
  else out.set(data);
  return new ImageData(out, width, height);
}

const png = (canvas) => canvas.convertToBlob({ type: 'image/png' });
const canvasOf = (img) => {
  const c = new OffscreenCanvas(img.width, img.height);
  c.getContext('2d').putImageData(img, 0, 0);
  return c;
};

/** The layer's outline mask drawn over `box`, as opacity. */
function vectorMask(v, box) {
  const c = new OffscreenCanvas(box.width, box.height), g = c.getContext('2d');
  g.translate(-box.left, -box.top);
  if (v.fillStartsWithAllPixels) g.fillRect(box.left, box.top, box.width, box.height);
  for (const p of v.paths || []) {
    if (p.knots.length < 2) continue;
    const path = new Path2D();
    // a knot is [before x, y, point x, y, after x, y]
    const at = (i) => p.knots[(i + p.knots.length) % p.knots.length].points;
    path.moveTo(at(0)[2], at(0)[3]);
    for (let i = 1; i <= p.knots.length; i++) path.bezierCurveTo(at(i - 1)[4], at(i - 1)[5], at(i)[0], at(i)[1], at(i)[2], at(i)[3]);
    g.globalCompositeOperation = { subtract: 'destination-out', intersect: 'destination-in', exclude: 'xor' }[p.operation] || 'source-over';
    g.fill(path, p.fillRule === 'even-odd' ? 'evenodd' : 'nonzero');
  }
  if (v.invert) {
    g.globalCompositeOperation = 'source-out';
    g.fillRect(box.left, box.top, box.width, box.height);
  }
  return c;
}

/** The layer's masks over `box`, as a canvas whose opacity is the mask. Null: no mask. */
function maskOf(l, box, notes) {
  const m = l.mask && !l.mask.disabled ? l.mask : null;
  const v = l.vectorMask && !l.vectorMask.disable && !l.vectorFill ? l.vectorMask : null;
  if (!m?.imageData && !(m && m.defaultColor !== undefined) && !v) return null;
  const out = new OffscreenCanvas(box.width, box.height), g = out.getContext('2d');
  if (m) {
    const density = m.userMaskDensity ?? 1;
    const value = (n) => 255 - (255 - n) * density;
    const img = new ImageData(box.width, box.height), d = img.data;
    const rest = value(m.defaultColor ?? 255);
    for (let i = 3; i < d.length; i += 4) d[i] = rest;
    const src = m.imageData && eightBit(m.imageData).data, w = m.imageData?.width || 0, h = m.imageData?.height || 0;
    const left = (m.left || 0) + (m.positionRelativeToLayer ? l.left || 0 : 0), top = (m.top || 0) + (m.positionRelativeToLayer ? l.top || 0 : 0);
    for (let y = Math.max(0, box.top - top); y < h && y + top < box.top + box.height; y++) {
      for (let x = Math.max(0, box.left - left); x < w && x + left < box.left + box.width; x++) d[((y + top - box.top) * box.width + (x + left - box.left)) * 4 + 3] = value(src[(y * w + x) * 4]);
    }
    g.putImageData(img, 0, 0);
    if (m.userMaskFeather > 0) {
      const sharp = canvasOf(img);
      g.clearRect(0, 0, box.width, box.height);
      g.filter = `blur(${m.userMaskFeather}px)`;
      g.drawImage(sharp, 0, 0);
      g.filter = 'none';
    }
  } else g.fillRect(0, 0, box.width, box.height);
  if (v && !m?.fromVectorData) {
    g.globalCompositeOperation = 'destination-in';
    g.drawImage(vectorMask(v, box), 0, 0);
  }
  if (l.vectorMask?.paths?.some((p) => p.open)) notes.add('open paths in masks are closed here');
  return out;
}

const STYLES = { innerGlow: 'inner glow', bevel: 'bevel', satin: 'satin', gradientOverlay: 'gradient overlay', patternOverlay: 'pattern overlay', outerGlow: 'outer glow', solidFill: 'colour overlay' };
function effectsOf(l, name, notes) {
  const e = l.effects;
  if (!e || e.disabled) return [];
  const on = (x) => [x].flat().filter((y) => y && y.enabled !== false && y.present !== false);
  const out = [];
  // (the angle is where the light comes from, counted from the right; ours is where the shadow goes, from the top)
  const shadow = (s) => ({ color: css(s.color), opacity: Math.round((s.opacity ?? 1) * 100), direction: Math.round((((270 - (s.angle ?? 120)) % 360) + 360) % 360), distance: px(s.distance), softness: px(s.size) });
  for (const s of on(e.innerShadow)) out.push({ type: 'innerShadow', params: shadow(s) });
  for (const s of on(e.stroke)) {
    if (s.fillType && s.fillType !== 'color') notes.add(`"${name}": its outline's gradient or pattern was left out`);
    else out.push({ type: 'stroke', params: { color: css(s.color), size: px(s.size) } });
  }
  for (const s of on(e.dropShadow)) out.push({ type: 'dropShadow', params: { ...shadow(s), only: 0 } });
  const lost = Object.keys(STYLES).filter((key) => on(e[key]).length).map((key) => STYLES[key]);
  if (lost.length) notes.add(`"${name}": the layer style ${lost.join(', ')} was left out`);
  return out;
}

/** What a text layer says and how, with the font as Photoshop names it. */
function textOf(l) {
  const t = l.text;
  if (!t?.text?.trim()) return null;
  const [a = 1, b = 0, c = 0, d = 1, e = 0, f = 0] = t.transform || [];
  const scale = Math.hypot(c, d) || 1;
  const content = t.text.replace(/\r\n?|\u2028/g, '\n').replace(/\n$/, '');
  const base = { ...(t.style || {}), ...(t.styleRuns?.[0]?.style || {}) };
  const look = (s) => ({
    ...(s.font?.name ? { font: s.font.name } : {}), ...(s.fontSize ? { size: s.fontSize * scale } : {}), ...(s.fillColor ? { color: css(s.fillColor) } : {}),
    ...(s.fauxBold !== undefined ? { bold: s.fauxBold } : {}), ...(s.fauxItalic !== undefined ? { italic: s.fauxItalic } : {}),
  });
  const size = base.fontSize || 12;
  const runs = [];
  let at = 0;
  for (const r of t.styleRuns || []) {
    if (at > 0) runs.push({ from: at, to: Math.min(content.length, at + r.length), style: look({ ...(t.style || {}), ...r.style }) });
    at += r.length;
  }
  const just = t.paragraphStyleRuns?.[0]?.style?.justification || t.paragraphStyle?.justification || 'left';
  const box = t.shapeType === 'box' && t.boxBounds?.length === 4 ? t.boxBounds : null;
  const mid = box && [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2];
  return {
    content, font: 'Arial', size: size * scale, color: '#000000', ...look(base),
    align: /center/.test(just) ? 'center' : /right/.test(just) ? 'right' : 'left',
    spacing: ((base.tracking || 0) / 1000) * size * scale, uppercase: base.fontCaps === 2,
    lineHeight: base.autoLeading === false && base.leading ? Math.max(0.5, Math.min(4, base.leading / size)) : 1.2,
    rotation: (Math.atan2(b, a) * 180) / Math.PI,
    ...(box ? { box: { w: (box[2] - box[0]) * Math.hypot(a, b), h: (box[3] - box[1]) * scale, x: a * mid[0] + c * mid[1] + e, y: b * mid[0] + d * mid[1] + f } } : {}),
    runs, warped: !!(t.warp?.style && t.warp.style !== 'none') || !!t.textPath,
  };
}

async function read(buffer) {
  const psd = readPsd(buffer, { useImageData: true, skipThumbnail: true, skipLinkedFilesData: true, skipCompositeImageData: false, logMissingFeatures: false });
  const notes = new Set(), pictures = {};
  let n = 0;
  const keep = async (canvas) => {
    const key = `p${++n}`;
    pictures[key] = await png(canvas);
    return key;
  };
  const whole = { left: 0, top: 0, width: psd.width, height: psd.height };
  if (psd.bitsPerChannel > 8) notes.add(`${psd.bitsPerChannel}-bit colours were turned into 8-bit`);
  if (psd.colorMode === 4) notes.add('CMYK colours were turned into RGB');

  const walk = async (layers) => {
    const out = [];
    for (const l of layers || []) {
      const name = l.name || 'Layer';
      const node = { name, opacity: l.opacity ?? 1, blend: l.blendMode || 'normal', hidden: !!l.hidden, clipping: !!l.clipping, effects: effectsOf(l, name, notes) };
      if (l.fillOpacity !== undefined && l.fillOpacity < 1) {
        if (node.effects.length) notes.add(`"${name}": its Fill opacity was used as its opacity`);
        node.opacity *= l.fillOpacity;
      }
      if (l.children) {
        const inner = await walk(l.children);
        const m = maskOf(l, whole, notes);
        out.push({ ...node, kind: 'group', layers: inner, mask: m && { ...whole, picture: await keep(m) } });
        continue;
      }
      const img = l.imageData;
      if (l.adjustment && !(img?.width > 0)) {
        notes.add(`the adjustment layer "${name}" (${l.adjustment.type || 'adjustment'}) was left out`);
        continue;
      }
      const box = img?.width > 0 && img.height > 0 ? { left: l.left || 0, top: l.top || 0, width: img.width, height: img.height } : whole;
      const text = textOf(l);
      const mask = maskOf(l, box, notes);
      if (!(img?.width > 0 && img.height > 0)) {
        if (l.vectorFill?.type === 'color') out.push({ ...node, ...box, kind: 'layer', color: css(l.vectorFill.color), mask: mask && { ...box, picture: await keep(mask) } });
        else if (l.vectorFill) notes.add(`"${name}": its ${l.vectorFill.type} fill was left out`);
        continue; // (an empty layer)
      }
      const canvas = canvasOf(eightBit(img));
      if (mask && l.clipping) {
        // cut by the layer below already: its own mask goes into the picture
        const g = canvas.getContext('2d');
        g.globalCompositeOperation = 'destination-in';
        g.drawImage(mask, 0, 0);
        notes.add(`"${name}" is clipped to the layer below, so its own mask is part of its picture`);
      }
      out.push({ ...node, ...box, kind: 'layer', picture: await keep(canvas), ...(text ? { words: text } : {}), mask: mask && !l.clipping ? { ...box, picture: await keep(mask) } : null });
    }
    return out;
  };
  let layers = await walk(psd.children);
  if (!layers.length && psd.imageData) layers = [{ ...whole, name: 'Background', kind: 'layer', opacity: 1, blend: 'normal', picture: await keep(canvasOf(eightBit(psd.imageData))) }];
  return { tree: { width: psd.width, height: psd.height, layers, notes: [...notes] }, pictures };
}

self.onmessage = async (e) => {
  try {
    self.postMessage(await read(e.data.buffer));
  } catch (err) {
    self.postMessage({ error: String(err?.message || err) });
  }
};
