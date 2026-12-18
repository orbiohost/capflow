/*
 * Layer maths for Advanced mode. The 2D affine part lives in @framity/shared, so the API (the MCP
 * connector) links layers with the same maths; the canvas filters here need a page.
 */
export * from '@framity/shared/studio/layerMath';

// ---- luma mattes ---------------------------------------------------------------------------

let lumaReady = null;
/** A CSS filter that turns brightness into alpha (an SVG luminanceToAlpha), or null where canvas can't use it. */
export function lumaFilter() {
  if (lumaReady !== null) return lumaReady;
  lumaReady = false;
  if (typeof document === 'undefined') return lumaReady;
  const probe = document.createElement('canvas').getContext('2d');
  if (!probe || !('filter' in probe)) return lumaReady;
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('width', '0');
  svg.setAttribute('height', '0');
  svg.style.position = 'absolute';
  svg.innerHTML = '<filter id="framity-luma" color-interpolation-filters="sRGB"><feColorMatrix type="luminanceToAlpha"/></filter>';
  document.body.appendChild(svg);
  lumaReady = 'url(#framity-luma)';
  return lumaReady;
}

const CHANNELS = {
  r: '1 0 0 0 0  1 0 0 0 0  1 0 0 0 0  0 0 0 0 1',
  g: '0 1 0 0 0  0 1 0 0 0  0 1 0 0 0  0 0 0 0 1',
  b: '0 0 1 0 0  0 0 1 0 0  0 0 1 0 0  0 0 0 0 1',
  alpha: '0 0 0 1 0  0 0 0 1 0  0 0 0 1 0  0 0 0 0 1',
};
let channelReady = null;
/** A CSS filter showing one channel as greys (viewer channel view), or null where canvas can't use it. */
export function channelFilter(ch) {
  if (!CHANNELS[ch] || typeof document === 'undefined' || lumaFilter() === false) return null;
  if (!channelReady) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('width', '0');
    svg.setAttribute('height', '0');
    svg.style.position = 'absolute';
    svg.innerHTML = Object.entries(CHANNELS).map(([k, m]) => `<filter id="framity-ch-${k}" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values="${m}"/></filter>`).join('');
    document.body.appendChild(svg);
    channelReady = true;
  }
  return `url(#framity-ch-${ch})`;
}

/** Slow path for browsers without canvas filters: rewrite alpha from brightness in place. */
export function lumaToAlpha(canvas) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    d[i + 3] = (0.2125 * d[i] + 0.7154 * d[i + 1] + 0.0721 * d[i + 2]) * (d[i + 3] / 255);
    d[i] = d[i + 1] = d[i + 2] = 0;
  }
  ctx.putImageData(img, 0, 0);
}
