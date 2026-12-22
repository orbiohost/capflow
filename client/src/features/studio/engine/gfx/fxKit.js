/*
 * The building blocks effect definitions are written with (gfx/effects.js, gfx/effectsMore.js):
 * the GLSL pass makers and the parameter makers.
 */
import { COMMON } from './engine';

export const shader = (body) => `${COMMON}\n${body}`;

// one direction of a separable gaussian blur, radius from `radiusExpr` (in canvas pixels)
export const blurPass = (radiusExpr, dir) => ({
  fs: shader(`uniform vec2 u_dir;
${radiusExpr.decl || ''}
void main() {
  float r = max(0.0, ${radiusExpr.expr});
  if (r < 0.5) { o = texture(u_tex, v_uv); return; }
  float sigma = r / 2.0;
  int n = u_lite > 0.5 ? 12 : 24;
  float stepPx = max(1.0, r / float(n));
  vec4 sum = vec4(0.0); float wsum = 0.0;
  for (int i = -n; i <= n; i++) {
    float x = float(i) * stepPx;
    if (abs(x) > r * 1.5) continue;
    float w = exp(-0.5 * x * x / (sigma * sigma));
    sum += texture(u_tex, v_uv + u_dir * x / u_res) * w;
    wsum += w;
  }
  o = sum / wsum;
}`),
  uniforms: () => ({ u_dir: dir }),
});

export const H = [1, 0], V = [0, 1];
// a box mean of radius u_radius (canvas px) along H or V, for the guided filter
export const boxPass = (dir) => ({
  fs: shader(`uniform float u_radius;
uniform vec2 u_dir;
void main() {
  float r = max(1.0, u_radius * u_unit);
  int taps = u_lite > 0.5 ? 8 : 16;
  float stepPx = max(1.0, r / float(taps));
  vec4 sum = vec4(0.0); float n = 0.0;
  for (int i = -taps; i <= taps; i++) {
    float x = float(i) * stepPx;
    if (abs(x) > r) continue;
    sum += texture(u_tex, v_uv + u_dir * x / u_res);
    n += 1.0;
  }
  o = sum / n;
}`),
  uniforms: () => ({ u_dir: dir === 'H' ? [1, 0] : [0, 1] }),
});
export const num = (key, label, def, min, max, step = 0.1, extra = {}) => ({ key, label, type: 'number', def, min, max, step, ...extra });
export const pct = (key, label, def) => ({ key, label, type: 'percent', def, min: 0, max: 100, step: 0.5 });
export const ang = (key, label, def = 0) => ({ key, label, type: 'angle', def, step: 0.5 });
export const col = (key, label, def) => ({ key, label, type: 'color', def });
export const chk = (key, label, def = 0) => ({ key, label, type: 'checkbox', def });
export const sel = (key, label, options, def = 0) => ({ key, label, type: 'select', options, def });
export const grad = (key, label, colors = ['#000000', '#ffffff']) => ({ key, label, type: 'gradient', def: { type: 'linear', angle: 90, center: [0.5, 0.5], stops: colors.map((color, i) => ({ pos: i / (colors.length - 1), color })) } });
export const pt = (key, label, x = 960, y = 540) => ({ key, label, type: 'point', def: [x, y] });
// a plain value that isn't keyframed (audio settings)
export const aval = (key, label, def, min, max, step = 0.5) => ({ key, label, type: 'value', def, min, max, step });

/** A colour effect: `body` maps an unpremultiplied colour `c` (vec4) to the new colour. */
export const colorFx = (decl, body) => ({
  passes: [{ fs: shader(`${decl}
void main() {
  vec4 c = unp(texture(u_tex, v_uv));
  if (c.a <= 0.0) { o = vec4(0.0); return; }
  ${body}
  o = pre(clamp(c, 0.0, 1e4));
}`) }],
});

/** A distortion: `body` sets `vec2 q` (where to sample, in pixels) from `vec2 p`. */
export const warpFx = (decl, body) => ({
  passes: [{ fs: shader(`${decl}
void main() {
  vec2 p = pxOf();
  vec2 q = p;
  ${body}
  o = at(u_tex, q);
}`) }],
});
