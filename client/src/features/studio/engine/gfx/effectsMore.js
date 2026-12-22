/*
 * More Advanced effects (WebGPU plan, phase 4), written like gfx/effects.js: each has GLSL passes
 * for WebGL and a WGSL twin in gpu/effectsMoreWgsl.js that must pass Lab > GPU parity.
 */
import { LUT_W, lutOf, spectrum, waveform } from '../soundMath';
import { H, V, aval, ang, blurPass, chk, col, colorFx, num, pct, pt, sel, shader, warpFx } from './fxKit';

// cell noise: (nearest feature distance, second nearest, the nearest cell's id, 0), cells of
// size 1; `evo` swings each feature point round its cell
export const VORO = `vec4 voro(vec2 x, float evo, float seed) {
  vec2 i = floor(x), f = fract(x);
  float d1 = 8.0, d2 = 8.0, id = 0.0;
  for (int yy = -1; yy <= 1; yy++) for (int xx = -1; xx <= 1; xx++) {
    vec2 g = vec2(float(xx), float(yy));
    vec2 cell = i + g + seed;
    vec2 ofs = 0.5 + 0.5 * sin(evo + 6.2831 * vec2(hash(cell), hash(cell + 19.19)));
    vec2 r = g + ofs - f;
    float d = dot(r, r);
    if (d < d1) { d2 = d1; d1 = d; id = hash(cell + 7.7); } else if (d < d2) { d2 = d; }
  }
  return vec4(sqrt(d1), sqrt(d2), id, 0.0);
}`;

// a generator's value n over the layer, by blending mode (as Fractal Noise)
const BLEND = `vec3 blendN(vec3 b, float n, float mode) {
  if (mode > 3.5) return b + n;
  if (mode > 2.5) return mix(2.0 * b * n, 1.0 - 2.0 * (1.0 - b) * (1.0 - n), step(0.5, b));
  if (mode > 1.5) return 1.0 - (1.0 - b) * (1.0 - n);
  if (mode > 0.5) return b * n;
  return vec3(n);
}`;
const BLENDS = [[0, 'None (replace)'], [1, 'Multiply'], [2, 'Screen'], [3, 'Overlay'], [4, 'Add']];

const glowAdd = { fs: shader(`uniform float u_intensity;
void main() {
  vec4 base = texture(u_in, v_uv), g = texture(u_tex, v_uv) * u_intensity;
  o = vec4(base.rgb + g.rgb, max(base.a, min(1.0, g.a)));
}`) };

export const MORE_GFX = [
  // ---- Distort ----
  {
    type: 'polarCoordinates', name: 'Polar Coordinates', group: 'Distort',
    params: [pct('interp', 'Interpolation', 100), sel('kind', 'Type of Conversion', [[0, 'Rect to Polar'], [1, 'Polar to Rect']])],
    ...warpFx('uniform float u_interp, u_kind;', `vec2 c = u_res * 0.5;
  float R = min(u_res.x, u_res.y) * 0.5;
  vec2 r;
  if (u_kind < 0.5) { vec2 d = p - c; r = vec2(fract(atan(d.x, -d.y) / (2.0 * PI)) * u_res.x, length(d) / R * u_res.y); }
  else { float a = p.x / u_res.x * 2.0 * PI; r = c + vec2(sin(a), -cos(a)) * p.y / u_res.y * R; }
  q = mix(p, r, u_interp / 100.0);`),
  },
  {
    type: 'spherize', name: 'Spherize', group: 'Distort',
    params: [num('radius', 'Radius', 400, 0, 4000, 0.5), num('amount', 'Amount', 60, -100, 100, 0.5), pt('center', 'Center of Sphere')],
    ...warpFx('uniform float u_radius, u_amount, u_centerX, u_centerY;', `vec2 c = vec2(u_centerX, u_centerY) * u_unit;
  vec2 d = p - c;
  float r = length(d) / max(1.0, u_radius * u_unit);
  if (r < 1.0 && r > 1e-4) {
    float k = u_amount / 100.0;
    float s = k >= 0.0 ? mix(r, 1.0 - sqrt(1.0 - r * r), k) : mix(r, sqrt(r * (2.0 - r)), -k);
    q = c + d / r * s;
  }`),
  },
  {
    type: 'kaleidoscope', name: 'Kaleidoscope', group: 'Distort',
    params: [num('segments', 'Segments', 6, 2, 64, 1), ang('angle', 'Rotation', 0), pt('center', 'Center')],
    ...warpFx('uniform float u_segments, u_angle, u_centerX, u_centerY;', `vec2 c = vec2(u_centerX, u_centerY) * u_unit;
  vec2 d = p - c;
  float seg = 2.0 * PI / max(2.0, floor(u_segments));
  float a = mod(atan(d.y, d.x) - radians(u_angle), seg);
  a = min(a, seg - a) + radians(u_angle);
  q = c + vec2(cos(a), sin(a)) * length(d);`),
  },

  // ---- Light ----
  {
    type: 'chromaticAberration', name: 'Chromatic Aberration', group: 'Light',
    params: [num('amount', 'Amount', 8, -200, 200, 0.1), sel('kind', 'Shape', [[0, 'Radial (lens)'], [1, 'Linear']]), ang('angle', 'Direction', 0)],
    passes: [{ fs: shader(`uniform float u_amount, u_kind, u_angle;
void main() {
  vec2 p = pxOf();
  float a = radians(u_angle);
  vec2 off = u_kind < 0.5 ? (p - u_res * 0.5) / (0.5 * length(u_res)) * u_amount * u_unit : vec2(cos(a), sin(a)) * u_amount * u_unit;
  vec4 r = at(u_tex, p + off), g = at(u_tex, p), b = at(u_tex, p - off);
  o = vec4(r.r, g.g, b.b, max(g.a, max(r.a, b.a)));
}`) }],
  },
  {
    // light streaming from a point through the bright parts of the picture (god rays)
    type: 'lightRays', name: 'Light Rays', group: 'Light',
    params: [pt('center', 'Source Point', 960, 300), pct('length', 'Ray Length', 50), pct('threshold', 'Threshold', 65), num('intensity', 'Intensity', 0.8, 0, 20, 0.01), col('tint', 'Ray Color', '#ffffff')],
    passes: [{ fs: shader(`uniform float u_centerX, u_centerY, u_length, u_threshold, u_intensity; uniform vec3 u_tint;
void main() {
  vec2 p = pxOf();
  vec2 d = vec2(u_centerX, u_centerY) * u_unit - p;
  int n = u_lite > 0.5 ? 32 : 64;
  float th = u_threshold / 100.0;
  vec3 sum = vec3(0.0); float wsum = 0.0;
  for (int i = 0; i < n; i++) {
    float k = float(i) / float(n);
    vec4 s = unp(at(u_tex, p + d * k * u_length / 100.0));
    float w = 1.0 - k;
    sum += s.rgb * smoothstep(th - 0.1, th + 0.1, luma(s.rgb)) * s.a * w;
    wsum += w;
  }
  vec3 rays = sum / wsum * u_intensity * u_tint;
  vec4 base = texture(u_tex, v_uv);
  o = vec4(base.rgb + rays, max(base.a, min(1.0, max(rays.r, max(rays.g, rays.b)))));
}`) }],
  },
  {
    // the horizontal flare an anamorphic lens draws from highlights
    type: 'anamorphic', name: 'Anamorphic Streaks', group: 'Light', heavy: true,
    params: [pct('threshold', 'Threshold', 75), num('length', 'Streak Length', 250, 0, 3000, 0.5), num('intensity', 'Intensity', 1.5, 0, 20, 0.01), col('tint', 'Streak Color', '#7fb2ff')],
    passes: [
      { fs: shader(`uniform float u_threshold; uniform vec3 u_tint;
void main() {
  vec4 c = unp(texture(u_tex, v_uv));
  float k = smoothstep(u_threshold / 100.0 - 0.05, u_threshold / 100.0 + 0.05, luma(c.rgb));
  o = pre(vec4(c.rgb * u_tint, c.a * k));
}`) },
      blurPass({ decl: 'uniform float u_length;', expr: 'u_length * u_unit' }, H),
      glowAdd,
    ],
  },

  // ---- Stylize ----
  {
    type: 'halftone', name: 'Halftone', group: 'Stylize',
    params: [num('size', 'Dot Size', 12, 2, 400, 0.5), ang('angle', 'Angle', 45), sel('kind', 'Color', [[0, 'Black & White'], [1, 'CMY Color']]), pct('blend', 'Blend With Original', 0)],
    passes: [{ fs: shader(`uniform float u_size, u_angle, u_kind, u_blend;
// ink cover (0..1) of one screen at angle a for channel ch (3: luma)
float ink(vec2 p, float s, float a, int ch) {
  vec2 r = vec2(cos(a) * p.x + sin(a) * p.y, -sin(a) * p.x + cos(a) * p.y);
  vec2 cell = (floor(r / s) + 0.5) * s;
  vec2 back = vec2(cos(a) * cell.x - sin(a) * cell.y, sin(a) * cell.x + cos(a) * cell.y);
  vec3 c = unp(at(u_tex, back)).rgb;
  float v = ch == 0 ? c.r : ch == 1 ? c.g : ch == 2 ? c.b : luma(c);
  float rad = sqrt(clamp(1.0 - v, 0.0, 1.0)) * s * 0.7071;
  return 1.0 - smoothstep(rad - 0.75, rad + 0.75, length(r - cell));
}
void main() {
  vec2 p = pxOf();
  float s = max(2.0, u_size * u_unit), a = radians(u_angle);
  vec4 c = unp(texture(u_tex, v_uv));
  vec3 h = u_kind < 0.5 ? vec3(1.0 - ink(p, s, a, 3)) : vec3(1.0 - ink(p, s, a + 0.2618, 0), 1.0 - ink(p, s, a + 1.309, 1), 1.0 - ink(p, s, a, 2));
  o = pre(vec4(mix(h, c.rgb, u_blend / 100.0), c.a));
}`) }],
  },
  {
    type: 'glitch', name: 'Glitch', group: 'Stylize',
    params: [pct('amount', 'Amount', 50), num('blocks', 'Slice Height', 40, 2, 1000, 0.5), num('split', 'RGB Split', 12, 0, 400, 0.5), num('speed', 'Speed', 8, 0, 60, 0.1), num('seed', 'Random Seed', 1, 0, 9999, 1)],
    passes: [{ fs: shader(`uniform float u_amount, u_blocks, u_split, u_speed, u_seed;
void main() {
  vec2 p = pxOf();
  float t = floor(u_time * u_speed) + u_seed * 13.0;
  float row = floor(p.y / max(1.0, u_blocks * u_unit));
  float k = u_amount / 100.0;
  float on = step(1.0 - k * 0.6, hash(vec2(row, t)));
  vec2 q = p + vec2((hash(vec2(row, t + 7.0)) - 0.5) * k * 0.3 * u_res.x * on, 0.0);
  float sp = u_split * u_unit * (0.4 + 0.6 * on);
  vec4 r = at(u_tex, q + vec2(sp, 0.0)), g = at(u_tex, q), b = at(u_tex, q - vec2(sp, 0.0));
  o = vec4(r.r, g.g, b.b, max(g.a, max(r.a, b.a)));
}`) }],
  },
  {
    // Kuwahara: each pixel takes the mean of whichever of its four corner windows varies least
    type: 'oilPaint', name: 'Oil Paint', group: 'Stylize',
    params: [num('radius', 'Brush Size', 4, 1, 30, 0.25)],
    passes: [{ fs: shader(`uniform float u_radius;
void main() {
  vec2 p = pxOf();
  int n = u_lite > 0.5 ? 3 : 5;
  float st = max(1.0, u_radius * u_unit) / float(n);
  float N = float((n + 1) * (n + 1));
  vec3 best = vec3(0.0); float bestV = 1e9;
  for (int k = 0; k < 4; k++) {
    vec2 sg = vec2(k == 1 || k == 3 ? 1.0 : -1.0, k >= 2 ? 1.0 : -1.0);
    vec3 m = vec3(0.0), s2 = vec3(0.0);
    for (int j = 0; j <= n; j++) for (int i = 0; i <= n; i++) {
      vec3 c = unp(at(u_tex, p + vec2(float(i), float(j)) * st * sg)).rgb;
      m += c; s2 += c * c;
    }
    m /= N;
    vec3 v3 = s2 / N - m * m;
    float v = v3.r + v3.g + v3.b;
    if (v < bestV) { bestV = v; best = m; }
  }
  o = pre(vec4(best, texture(u_tex, v_uv).a));
}`) }],
  },
  {
    type: 'cartoon', name: 'Cartoon', group: 'Stylize',
    params: [num('levels', 'Color Levels', 6, 2, 32, 1), pct('edges', 'Edge Strength', 70), num('width', 'Edge Width', 1.5, 0.5, 20, 0.05)],
    passes: [{ fs: shader(`uniform float u_levels, u_edges, u_width;
float L(vec2 p) { return luma(unp(at(u_tex, p)).rgb); }
void main() {
  vec2 p = pxOf();
  float w = max(0.5, u_width * u_unit);
  float gx = L(p + vec2(w, -w)) + 2.0 * L(p + vec2(w, 0.0)) + L(p + vec2(w, w)) - L(p + vec2(-w, -w)) - 2.0 * L(p + vec2(-w, 0.0)) - L(p + vec2(-w, w));
  float gy = L(p + vec2(-w, w)) + 2.0 * L(p + vec2(0.0, w)) + L(p + vec2(w, w)) - L(p + vec2(-w, -w)) - 2.0 * L(p + vec2(0.0, -w)) - L(p + vec2(w, -w));
  float e = smoothstep(0.2, 0.6, length(vec2(gx, gy)));
  vec4 c = unp(at(u_tex, p));
  float n = max(2.0, floor(u_levels));
  float v = max(c.r, max(c.g, c.b));
  vec3 rgb = c.rgb * (floor(v * n + 0.5) / n / max(v, 1e-4)) * (1.0 - e * u_edges / 100.0);
  o = pre(vec4(clamp(rgb, 0.0, 1.0), c.a));
}`) }],
  },
  {
    // ordered (Bayer 4x4) dither to a few levels
    type: 'dither', name: 'Dither', group: 'Stylize', cat: 'Retro', parity: 'block',
    params: [num('levels', 'Levels', 2, 2, 16, 1), num('scale', 'Pixel Size', 2, 1, 40, 0.5), chk('mono', 'Monochrome')],
    passes: [{ fs: shader(`uniform float u_levels, u_scale, u_mono;
void main() {
  float s = max(1.0, u_scale * u_unit);
  vec2 cp = floor(pxOf() / s);
  vec4 c = unp(at(u_tex, (cp + 0.5) * s));
  float x0 = mod(cp.x, 2.0), y0 = mod(cp.y, 2.0), x1 = mod(floor(cp.x / 2.0), 2.0), y1 = mod(floor(cp.y / 2.0), 2.0);
  float b = (4.0 * (2.0 * abs(x0 - y0) + y0) + 2.0 * abs(x1 - y1) + y1 + 0.5) / 16.0;
  vec3 v = u_mono > 0.5 ? vec3(luma(c.rgb)) : c.rgb;
  float n = max(1.0, floor(u_levels) - 1.0);
  o = pre(vec4(clamp(floor(v * n + b) / n, 0.0, 1.0), c.a));
}`) }],
  },

  // ---- Color ----
  {
    type: 'channelMixer', name: 'Channel Mixer', group: 'Channel',
    params: [
      num('rr', 'Red - Red', 100, -200, 200, 0.5), num('rg', 'Red - Green', 0, -200, 200, 0.5), num('rb', 'Red - Blue', 0, -200, 200, 0.5), num('rc', 'Red - Const', 0, -200, 200, 0.5),
      num('gr', 'Green - Red', 0, -200, 200, 0.5), num('gg', 'Green - Green', 100, -200, 200, 0.5), num('gb', 'Green - Blue', 0, -200, 200, 0.5), num('gc', 'Green - Const', 0, -200, 200, 0.5),
      num('br', 'Blue - Red', 0, -200, 200, 0.5), num('bg', 'Blue - Green', 0, -200, 200, 0.5), num('bb', 'Blue - Blue', 100, -200, 200, 0.5), num('bc', 'Blue - Const', 0, -200, 200, 0.5),
      chk('mono', 'Monochrome'),
    ],
    ...colorFx('uniform float u_rr, u_rg, u_rb, u_rc, u_gr, u_gg, u_gb, u_gc, u_br, u_bg, u_bb, u_bc, u_mono;', `vec3 x = c.rgb;
  c.rgb = vec3(dot(x, vec3(u_rr, u_rg, u_rb)) + u_rc, dot(x, vec3(u_gr, u_gg, u_gb)) + u_gc, dot(x, vec3(u_br, u_bg, u_bb)) + u_bc) / 100.0;
  if (u_mono > 0.5) c.rgb = vec3(c.r);`),
  },
  {
    type: 'colorBalance', name: 'Color Balance', group: 'Color Correction',
    params: [
      num('sR', 'Shadow Red Balance', 0, -100, 100, 0.5), num('sG', 'Shadow Green Balance', 0, -100, 100, 0.5), num('sB', 'Shadow Blue Balance', 0, -100, 100, 0.5),
      num('mR', 'Midtone Red Balance', 0, -100, 100, 0.5), num('mG', 'Midtone Green Balance', 0, -100, 100, 0.5), num('mB', 'Midtone Blue Balance', 0, -100, 100, 0.5),
      num('hR', 'Highlight Red Balance', 0, -100, 100, 0.5), num('hG', 'Highlight Green Balance', 0, -100, 100, 0.5), num('hB', 'Highlight Blue Balance', 0, -100, 100, 0.5),
      chk('preserve', 'Preserve Luminosity', 1),
    ],
    ...colorFx('uniform float u_sR, u_sG, u_sB, u_mR, u_mG, u_mB, u_hR, u_hG, u_hB, u_preserve;', `float l = luma(c.rgb);
  float sh = 1.0 - smoothstep(0.0, 0.5, l), hi = smoothstep(0.5, 1.0, l), mi = 1.0 - sh - hi;
  vec3 x = c.rgb + (vec3(u_sR, u_sG, u_sB) * sh + vec3(u_mR, u_mG, u_mB) * mi + vec3(u_hR, u_hG, u_hB) * hi) / 200.0;
  if (u_preserve > 0.5) x += l - luma(x);
  c.rgb = x;`),
  },
  {
    // one hue range of the picture, shifted, (de)saturated or lightened
    type: 'changeColor', name: 'Change Color', group: 'Color Correction',
    params: [col('pick', 'Color To Change', '#ff0000'), num('hue', 'Hue Transform', 0, -180, 180, 0.5), num('saturation', 'Saturation Transform', 0, -100, 100, 0.5), num('lightness', 'Lightness Transform', 0, -100, 100, 0.5), pct('tolerance', 'Matching Tolerance', 12), pct('softness', 'Matching Softness', 8), chk('matte', 'View Correction Matte')],
    ...colorFx('uniform vec3 u_pick; uniform float u_hue, u_saturation, u_lightness, u_tolerance, u_softness, u_matte;', `vec3 h = rgb2hsv(c.rgb), t = rgb2hsv(u_pick);
  float dh = abs(h.x - t.x);
  dh = min(dh, 1.0 - dh);
  float m = (1.0 - smoothstep(u_tolerance / 200.0, u_tolerance / 200.0 + max(1e-3, u_softness / 200.0), dh)) * smoothstep(0.04, 0.15, h.y);
  if (u_matte > 0.5) c.rgb = vec3(m);
  else {
    h.x = fract(h.x + u_hue / 360.0 * m);
    h.y = clamp(h.y * (1.0 + u_saturation / 100.0 * m), 0.0, 1.0);
    vec3 rgb = hsv2rgb(h);
    c.rgb = u_lightness > 0.0 ? mix(rgb, vec3(1.0), u_lightness / 100.0 * m) : rgb * (1.0 + u_lightness / 100.0 * m);
  }`),
  },

  // ---- Keying ----
  {
    type: 'linearColorKey', name: 'Linear Color Key', group: 'Keying',
    params: [col('key', 'Key Color', '#00ff00'), sel('space', 'Match Colors', [[0, 'Using RGB'], [1, 'Using Hue'], [2, 'Using Chroma']]), pct('tolerance', 'Matching Tolerance', 15), pct('softness', 'Matching Softness', 10), chk('matte', 'View Matte')],
    passes: [{ fs: shader(`uniform vec3 u_key; uniform float u_space, u_tolerance, u_softness, u_matte;
vec2 cbcr(vec3 c) { return vec2(-0.1687 * c.r - 0.3313 * c.g + 0.5 * c.b, 0.5 * c.r - 0.4187 * c.g - 0.0813 * c.b); }
void main() {
  vec4 c = unp(texture(u_tex, v_uv));
  float d;
  if (u_space < 0.5) d = distance(c.rgb, u_key) / 1.732;
  else if (u_space < 1.5) {
    vec3 h = rgb2hsv(c.rgb), k = rgb2hsv(u_key);
    float dh = abs(h.x - k.x);
    d = mix(1.0, min(dh, 1.0 - dh) * 2.0, smoothstep(0.05, 0.2, h.y));
  } else d = distance(cbcr(c.rgb), cbcr(u_key)) * 1.5;
  float tol = u_tolerance / 100.0;
  c.a *= smoothstep(tol, tol + max(1e-3, u_softness / 100.0), d);
  o = u_matte > 0.5 ? vec4(vec3(c.a), 1.0) : pre(c);
}`) }],
  },
  {
    type: 'spillSuppressor', name: 'Spill Suppressor', group: 'Keying',
    params: [col('key', 'Color To Suppress', '#00ff00'), pct('amount', 'Suppression', 100)],
    ...colorFx('uniform vec3 u_key; uniform float u_amount;', `float k = u_amount / 100.0;
  if (u_key.g >= u_key.r && u_key.g >= u_key.b) c.g = mix(c.g, min(c.g, max(c.r, c.b)), k);
  else if (u_key.b >= u_key.r) c.b = mix(c.b, min(c.b, max(c.r, c.g)), k);
  else c.r = mix(c.r, min(c.r, max(c.g, c.b)), k);`),
  },

  // ---- Transition ----
  {
    type: 'iris', name: 'Iris Wipe', group: 'Transition',
    params: [pct('completion', 'Transition Completion', 0), sel('shape', 'Shape', [[0, 'Circle'], [1, 'Diamond'], [2, 'Square']]), pt('center', 'Iris Center'), num('feather', 'Feather', 0, 0, 2000, 0.5), chk('invert', 'Reverse (open from the middle)')],
    passes: [{ fs: shader(`uniform float u_completion, u_shape, u_centerX, u_centerY, u_feather, u_invert;
float metric(vec2 d) { vec2 a = abs(d); return u_shape < 0.5 ? length(a) : u_shape < 1.5 ? a.x + a.y : max(a.x, a.y); }
void main() {
  vec2 c = vec2(u_centerX, u_centerY) * u_unit;
  float R = max(max(metric(c), metric(c - vec2(u_res.x, 0.0))), max(metric(c - vec2(0.0, u_res.y)), metric(c - u_res)));
  float r = metric(pxOf() - c);
  float f = max(1e-3, u_feather * u_unit);
  float t = u_completion / 100.0;
  float vis = u_invert > 0.5 ? smoothstep(t * (R + f) - f, t * (R + f), r) : 1.0 - smoothstep((1.0 - t) * (R + f) - f, (1.0 - t) * (R + f), r);
  o = texture(u_tex, v_uv) * vis;
}`) }],
  },
  {
    type: 'blockDissolve', name: 'Block Dissolve', group: 'Transition',
    params: [pct('completion', 'Transition Completion', 0), num('width', 'Block Width', 40, 1, 4000, 0.5), num('height', 'Block Height', 40, 1, 4000, 0.5), num('seed', 'Random Seed', 1, 0, 9999, 1)],
    passes: [{ fs: shader(`uniform float u_completion, u_width, u_height, u_seed;
void main() {
  vec2 cell = floor(pxOf() / max(vec2(1.0), vec2(u_width, u_height) * u_unit));
  o = texture(u_tex, v_uv) * step(u_completion / 100.0, hash(cell + u_seed * 7.31));
}`) }],
  },
  {
    // the dark parts of a gradient (another layer, or this one) go first
    type: 'gradientWipe', name: 'Gradient Wipe', group: 'Transition',
    params: [pct('completion', 'Transition Completion', 0), pct('softness', 'Transition Softness', 10), { key: 'mapLayer', label: 'Gradient Layer', type: 'layer', def: null }, chk('invert', 'Invert Gradient')],
    passes: [{ fs: shader(`uniform float u_completion, u_softness, u_mapLayer, u_invert;
void main() {
  vec4 m = unp(u_mapLayer > 0.5 ? texture(u_map, v_uv) : texture(u_tex, v_uv));
  float g = luma(m.rgb);
  if (u_invert > 0.5) g = 1.0 - g;
  float s = max(1e-3, u_softness / 100.0);
  float k = u_completion / 100.0 * (1.0 + s);
  o = texture(u_tex, v_uv) * smoothstep(k - s, k, g);
}`) }],
  },

  // ---- Generate ----
  {
    type: 'cellPattern', name: 'Cell Pattern', group: 'Generate',
    params: [sel('kind', 'Cell Pattern', [[0, 'Bubbles'], [1, 'Crystals'], [2, 'Plates']]), num('size', 'Size', 80, 4, 4000, 0.5), num('evolution', 'Evolution', 0, -1e5, 1e5, 1), num('contrast', 'Contrast', 100, 0, 1000, 0.5), num('brightness', 'Brightness', 0, -200, 200, 0.5), chk('invert', 'Invert'), sel('blend', 'Blending Mode', BLENDS), num('seed', 'Random Seed', 0, 0, 9999, 1)],
    passes: [{ fs: shader(`uniform float u_kind, u_size, u_evolution, u_contrast, u_brightness, u_invert, u_blend, u_seed;
${VORO}
${BLEND}
void main() {
  vec4 v = voro(pxOf() / u_unit / max(1.0, u_size), radians(u_evolution), u_seed);
  float n = u_kind < 0.5 ? clamp(v.x, 0.0, 1.0) : u_kind < 1.5 ? clamp((v.y - v.x) * 2.0, 0.0, 1.0) : v.z;
  n = clamp((n - 0.5) * u_contrast / 100.0 + 0.5 + u_brightness / 100.0, 0.0, 1.0);
  if (u_invert > 0.5) n = 1.0 - n;
  vec4 c = unp(texture(u_tex, v_uv));
  o = pre(vec4(clamp(blendN(c.rgb, n, u_blend), 0.0, 1.0), c.a));
}`) }],
  },
  {
    type: 'grid', name: 'Grid', group: 'Generate',
    params: [num('size', 'Size', 100, 2, 4000, 0.5), num('border', 'Border', 2, 0, 400, 0.05), ang('angle', 'Angle', 0), pt('anchor', 'Anchor'), col('color', 'Color', '#ffffff'), pct('opacity', 'Opacity', 100), chk('only', 'Grid Only')],
    passes: [{ fs: shader(`uniform float u_size, u_border, u_angle, u_anchorX, u_anchorY, u_opacity, u_only; uniform vec3 u_color;
void main() {
  vec2 d = pxOf() - vec2(u_anchorX, u_anchorY) * u_unit;
  float a = radians(u_angle);
  d = vec2(cos(a) * d.x + sin(a) * d.y, -sin(a) * d.x + cos(a) * d.y);
  float s = max(1.0, u_size * u_unit);
  vec2 g = abs(mod(d + s * 0.5, s) - s * 0.5);
  float hw = u_border * u_unit * 0.5;
  float k = (1.0 - smoothstep(hw - 0.5, hw + 0.5, min(g.x, g.y))) * clamp(u_border * u_unit, 0.0, 1.0) * u_opacity / 100.0;
  vec4 base = u_only > 0.5 ? vec4(0.0) : texture(u_tex, v_uv);
  o = base * (1.0 - k) + vec4(u_color * k, k);
}`) }],
  },
  {
    // rings that keep growing out of a point and fade
    type: 'radioWaves', name: 'Radio Waves', group: 'Generate',
    params: [pt('center', 'Producer Point'), num('frequency', 'Frequency', 1, 0.05, 30, 0.05), num('speed', 'Expansion Speed', 300, 0, 10000, 1), num('width', 'Stroke Width', 6, 0.5, 400, 0.05), num('life', 'Lifespan (sec)', 2, 0.05, 30, 0.05), col('color', 'Stroke Color', '#ffffff'), pct('opacity', 'Opacity', 100), chk('only', 'Waves Only')],
    passes: [{ fs: shader(`uniform float u_centerX, u_centerY, u_frequency, u_speed, u_width, u_life, u_opacity, u_only; uniform vec3 u_color;
void main() {
  float r = length(pxOf() / u_unit - vec2(u_centerX, u_centerY));
  float period = 1.0 / max(0.05, u_frequency);
  float a = 0.0;
  for (int i = 0; i < 64; i++) {
    float age = mod(u_time, period) + float(i) * period;
    if (age > u_life || age > u_time + 1e-4) break;
    float ring = 1.0 - smoothstep(u_width * 0.5 - 0.5, u_width * 0.5 + 0.5, abs(r - age * u_speed));
    a = max(a, ring * (1.0 - age / u_life));
  }
  a *= u_opacity / 100.0;
  vec4 base = u_only > 0.5 ? vec4(0.0) : texture(u_tex, v_uv);
  o = base * (1.0 - a) + vec4(u_color * a, a);
}`) }],
  },
  {
    // the bright web of light under water
    type: 'caustics', name: 'Caustics', group: 'Generate',
    params: [num('scale', 'Scale', 220, 10, 4000, 0.5), num('speed', 'Speed', 1, 0, 20, 0.05), pct('intensity', 'Intensity', 60), col('color', 'Light Color', '#d8f4ff'), num('seed', 'Random Seed', 1, 0, 9999, 1)],
    ...colorFx(`uniform float u_scale, u_speed, u_intensity, u_seed; uniform vec3 u_color;
${VORO}`, `vec2 x = pxOf() / max(1.0, u_scale * u_unit);
  float t = u_time * u_speed;
  vec4 a = voro(x + vec2(t * 0.05, 0.0), t * 1.3, u_seed);
  vec4 b = voro(x * 1.7 + vec2(3.1 - t * 0.04, 3.1 + t * 0.03), t * 1.7, u_seed + 41.0);
  float k = pow(1.0 - smoothstep(0.0, 0.18, a.y - a.x), 3.0) + 0.6 * pow(1.0 - smoothstep(0.0, 0.15, b.y - b.x), 3.0);
  c.rgb += u_color * k * u_intensity / 100.0;`),
  },
  // ---- batch 2 ----
  {
    // soft-knee highlights spread wide and screened back over the picture
    type: 'bloom', name: 'Bloom', group: 'Light', heavy: true,
    params: [pct('threshold', 'Threshold', 70), pct('knee', 'Knee Softness', 50), num('radius', 'Radius', 60, 0, 2000, 0.5), num('intensity', 'Intensity', 1, 0, 20, 0.01), col('tint', 'Tint', '#ffffff')],
    passes: [
      { fs: shader(`uniform float u_threshold, u_knee; uniform vec3 u_tint;
void main() {
  vec4 c = unp(texture(u_tex, v_uv));
  float t = u_threshold / 100.0, s = max(0.01, u_knee / 200.0);
  o = pre(vec4(c.rgb * u_tint, c.a * smoothstep(t - s, t + s, luma(c.rgb))));
}`) },
      blurPass({ decl: 'uniform float u_radius;', expr: 'u_radius * u_unit' }, H),
      blurPass({ decl: 'uniform float u_radius;', expr: 'u_radius * u_unit' }, V),
      { fs: shader(`uniform float u_intensity;
void main() {
  vec4 b = texture(u_in, v_uv), g = clamp(texture(u_tex, v_uv) * u_intensity, 0.0, 1.0);
  o = b + g - b * g;
}`) },
    ],
  },
  {
    type: 'lensFlare', name: 'Lens Flare', group: 'Light',
    params: [pt('center', 'Flare Center', 1400, 300), pct('brightness', 'Flare Brightness', 100), sel('kind', 'Lens Type', [[0, '50-300mm Zoom'], [1, '35mm Prime'], [2, '105mm Prime']]), col('tint', 'Tint', '#ffffff'), pct('blend', 'Blend With Original', 0)],
    passes: [{ fs: shader(`uniform float u_centerX, u_centerY, u_brightness, u_kind, u_blend; uniform vec3 u_tint;
void main() {
  vec2 p = pxOf();
  vec2 L = vec2(u_centerX, u_centerY) * u_unit;
  float D = length(u_res);
  vec2 d = (p - L) / D;
  float r = length(d);
  float blades = u_kind < 0.5 ? 6.0 : u_kind < 1.5 ? 5.0 : 8.0;
  float spread = u_kind < 0.5 ? 1.0 : u_kind < 1.5 ? 0.7 : 1.3;
  vec3 f = vec3(1.0, 0.92, 0.8) * (exp(-r * r * 900.0) * 1.2 + exp(-r * 30.0) * 0.3);
  f += vec3(1.0, 0.95, 0.9) * pow(max(0.0, 0.5 + 0.5 * cos(atan(d.y, d.x + 1e-6) * blades * 2.0)), 60.0) * exp(-r * 9.0) * 0.5;
  float h = (r - 0.16 * spread) * 45.0;
  f += hsv2rgb(vec3(fract(r * 4.0 + 0.6), 0.55, 1.0)) * exp(-h * h) * 0.18;
  vec2 axis = u_res * 0.5 - L;
  for (int i = 0; i < 6; i++) {
    float fi = float(i);
    float size = (0.012 + 0.03 * fract(fi * 0.618 + 0.3)) * spread;
    float dist = length(p - (L + axis * (0.35 + fi * 0.38) * spread)) / D;
    f += hsv2rgb(vec3(fract(0.08 + fi * 0.17), 0.5, 1.0)) * (1.0 - smoothstep(size * 0.75, size, dist)) * (0.05 + 0.04 * fract(fi * 0.37));
  }
  f = clamp(f * u_tint * u_brightness / 100.0, 0.0, 1.0);
  vec4 b = texture(u_tex, v_uv);
  float fa = max(f.r, max(f.g, f.b));
  o = mix(vec4(b.rgb + f - b.rgb * f, b.a + fa - b.a * fa), b, u_blend / 100.0);
}`) }],
  },
  {
    type: 'edgeGlow', name: 'Edge Glow', group: 'Stylize', heavy: true,
    params: [pct('threshold', 'Edge Threshold', 20), num('radius', 'Glow Radius', 10, 0, 500, 0.5), num('intensity', 'Glow Intensity', 2, 0, 20, 0.01), chk('rainbow', 'Rainbow Edges', 1), col('color', 'Edge Color', '#00e5ff')],
    passes: [
      { fs: shader(`uniform float u_threshold, u_rainbow; uniform vec3 u_color;
float L(vec2 p) { return luma(at(u_tex, p).rgb); }
void main() {
  vec2 p = pxOf();
  float gx = L(p + vec2(1, -1)) + 2.0 * L(p + vec2(1, 0)) + L(p + vec2(1, 1)) - L(p + vec2(-1, -1)) - 2.0 * L(p + vec2(-1, 0)) - L(p + vec2(-1, 1));
  float gy = L(p + vec2(-1, 1)) + 2.0 * L(p + vec2(0, 1)) + L(p + vec2(1, 1)) - L(p + vec2(-1, -1)) - 2.0 * L(p + vec2(0, -1)) - L(p + vec2(1, -1));
  float e = smoothstep(u_threshold / 100.0, u_threshold / 100.0 + 0.2, length(vec2(gx, gy)));
  vec3 c = u_rainbow > 0.5 ? hsv2rgb(vec3(atan(gy, gx + 1e-6) / (2.0 * PI) + 0.5, 0.85, 1.0)) : u_color;
  o = vec4(c * e, e);
}`) },
      blurPass({ decl: 'uniform float u_radius;', expr: 'u_radius * u_unit' }, H),
      blurPass({ decl: 'uniform float u_radius;', expr: 'u_radius * u_unit' }, V),
      glowAdd,
    ],
  },
  {
    // the picture drawn in text characters, darker to brighter: . : - = + * # % @
    type: 'ascii', name: 'ASCII', group: 'Stylize', cat: 'Retro',
    params: [num('size', 'Character Size', 12, 4, 200, 0.5), sel('kind', 'Colours', [[0, 'Original colours'], [1, 'Terminal green'], [2, 'White on black']])],
    passes: [{ fs: shader(`uniform float u_size, u_kind;
// 4x5 bitmaps, top row in the high bits
const int GLYPH[10] = int[10](0, 6, 24672, 3840, 61680, 20032, 675402, 390645, 599625, 1022863);
void main() {
  float s = max(4.0, u_size * u_unit);
  vec2 cs = vec2(s * 0.75, s);
  vec2 p = pxOf();
  // the small bias keeps a pixel that falls exactly on a cell edge out of a rounding tie
  vec2 cell = floor(p / cs + 1e-3);
  vec4 c = unp(at(u_tex, (cell + 0.5) * cs));
  vec2 f = (p - cell * cs) / cs;
  int cx = int(floor(f.x * 5.0 + 1e-3)), cy = int(floor(f.y * 6.0 + 1e-3));
  int lv = int(clamp(luma(c.rgb), 0.0, 0.999) * 10.0);
  float bit = (cx < 4 && cy < 5) ? float((GLYPH[lv] >> ((4 - cy) * 4 + (3 - cx))) & 1) : 0.0;
  vec3 ink = u_kind < 0.5 ? c.rgb : u_kind < 1.5 ? vec3(0.25, 1.0, 0.45) : vec3(1.0);
  o = pre(vec4(ink * bit, c.a));
}`) }],
  },
  {
    // keys out the colours inside a box in YUV or RGB
    type: 'colorRange', name: 'Color Range', group: 'Keying',
    params: [
      sel('space', 'Color Space', [[0, 'YUV'], [1, 'RGB']]), num('fuzz', 'Fuzziness', 8, 0, 100, 0.25),
      pct('minA', 'Min (Y, Red)', 0), pct('maxA', 'Max (Y, Red)', 100), pct('minB', 'Min (U, Green)', 0), pct('maxB', 'Max (U, Green)', 45), pct('minC', 'Min (V, Blue)', 0), pct('maxC', 'Max (V, Blue)', 45),
      chk('invert', 'Invert'), chk('matte', 'View Matte'),
    ],
    passes: [{ fs: shader(`uniform float u_space, u_fuzz, u_minA, u_maxA, u_minB, u_maxB, u_minC, u_maxC, u_invert, u_matte;
vec2 cbcr(vec3 c) { return vec2(-0.1687 * c.r - 0.3313 * c.g + 0.5 * c.b, 0.5 * c.r - 0.4187 * c.g - 0.0813 * c.b); }
float inR(float v, float lo, float hi, float f) { return smoothstep(lo - f, lo, v) * (1.0 - smoothstep(hi, hi + f, v)); }
void main() {
  vec4 c = unp(texture(u_tex, v_uv));
  vec3 v = u_space < 0.5 ? vec3(luma(c.rgb), cbcr(c.rgb) + 0.5) : c.rgb;
  float f = max(1e-3, u_fuzz / 100.0);
  float k = inR(v.x, u_minA / 100.0, u_maxA / 100.0, f) * inR(v.y, u_minB / 100.0, u_maxB / 100.0, f) * inR(v.z, u_minC / 100.0, u_maxC / 100.0, f);
  c.a *= u_invert > 0.5 ? k : 1.0 - k;
  o = u_matte > 0.5 ? vec4(vec3(c.a), 1.0) : pre(c);
}`) }],
  },
  {
    // keys out what matches another layer (a clean plate)
    type: 'differenceMatte', name: 'Difference Matte', group: 'Keying',
    params: [{ key: 'mapLayer', label: 'Difference Layer', type: 'layer', def: null }, pct('tolerance', 'Matching Tolerance', 10), pct('softness', 'Matching Softness', 10), chk('matte', 'View Matte')],
    passes: [{ fs: shader(`uniform float u_mapLayer, u_tolerance, u_softness, u_matte;
void main() {
  vec4 c = unp(texture(u_tex, v_uv));
  vec4 m = unp(texture(u_map, v_uv));
  float d = u_mapLayer > 0.5 ? distance(c.rgb, m.rgb) / 1.732 + (1.0 - m.a) : 1.0;
  float tol = u_tolerance / 100.0;
  c.a *= smoothstep(tol, tol + max(1e-3, u_softness / 100.0), d);
  o = u_matte > 0.5 ? vec4(vec3(c.a), 1.0) : pre(c);
}`) }],
  },
  {
    // blur the matte, then cut it again: rounds a ragged key's edge, chokes or spreads it
    type: 'matteChoker', name: 'Matte Choker', group: 'Matte', heavy: true,
    params: [num('soften', 'Geometric Softness', 4, 0, 200, 0.1), num('choke', 'Choke', 0, -100, 100, 0.5), pct('gray', 'Gray Level Softness', 10)],
    passes: [
      blurPass({ decl: 'uniform float u_soften;', expr: 'u_soften * u_unit' }, H),
      blurPass({ decl: 'uniform float u_soften;', expr: 'u_soften * u_unit' }, V),
      { fs: shader(`uniform float u_choke, u_gray;
void main() {
  vec4 b = texture(u_tex, v_uv);
  vec4 c = unp(texture(u_in, v_uv));
  float t = 0.5 + u_choke / 200.0, s = max(0.005, u_gray / 200.0);
  o = pre(vec4(c.a > 0.01 ? c.rgb : unp(b).rgb, smoothstep(t - s, t + s, b.a)));
}`) },
    ],
  },
  {
    // a film print look: tone curve, colour of the stock, red halation round highlights, grain
    type: 'filmLook', name: 'Film Look', group: 'Color Correction', heavy: true,
    params: [sel('stock', 'Look', [[0, 'Neutral print'], [1, 'Warm print'], [2, 'Cool print'], [3, 'Bleach bypass']], 1), pct('strength', 'Strength', 100), pct('halation', 'Halation', 30), num('size', 'Halation Size', 12, 0, 300, 0.5), pct('grain', 'Grain', 20), num('grainSize', 'Grain Size', 1.2, 0.5, 10, 0.01)],
    passes: [
      { fs: shader(`void main() {
  vec4 c = unp(texture(u_tex, v_uv));
  float k = smoothstep(0.65, 1.0, luma(c.rgb)) * c.a;
  o = vec4(vec3(1.0, 0.3, 0.08) * k, k);
}`) },
      blurPass({ decl: 'uniform float u_size;', expr: 'u_size * u_unit' }, H),
      blurPass({ decl: 'uniform float u_size;', expr: 'u_size * u_unit' }, V),
      { fs: shader(`uniform float u_stock, u_strength, u_halation, u_grain, u_grainSize;
void main() {
  vec4 c = unp(texture(u_in, v_uv));
  if (c.a <= 0.0) { o = vec4(0.0); return; }
  vec3 x = clamp(c.rgb, 0.0, 1.0);
  vec3 look = mix(x, x * x * (3.0 - 2.0 * x), 0.6);
  if (u_stock > 0.5 && u_stock < 1.5) look = look * vec3(1.06, 1.0, 0.9) + vec3(0.02, 0.01, 0.0);
  else if (u_stock > 1.5 && u_stock < 2.5) look = look * vec3(0.94, 1.02, 1.06) + vec3(0.0, 0.01, 0.02);
  else if (u_stock > 2.5) { look = mix(look, vec3(luma(look)), 0.55); look = (look - 0.5) * 1.25 + 0.5; }
  x = mix(x, look, u_strength / 100.0) + texture(u_tex, v_uv).rgb * u_halation / 100.0 * 1.5;
  float l = luma(x);
  vec2 gp = pxOf() / (u_grainSize * u_unit) + floor(u_time * 24.0) * vec2(13.0, 7.0);
  x += (vnoise(gp) - 0.5) * u_grain / 100.0 * 0.35 * (1.0 - abs(l - 0.5));
  o = pre(vec4(clamp(x, 0.0, 1.0), c.a));
}`) },
    ],
  },
  // ---- batch 3: effects that look at the frame ----
  {
    // black and white points found in this frame's picture (Auto Color / Auto Contrast)
    type: 'autoLevels', name: 'Auto Levels', group: 'Color Correction',
    params: [sel('mode', 'Method', [[0, 'Per channel (Auto Color)'], [1, 'Together (Auto Contrast)']]), num('clipLo', 'Black Clip (%)', 0.1, 0, 20, 0.05), num('clipHi', 'White Clip (%)', 0.1, 0, 20, 0.05), pct('blend', 'Blend With Original', 0)],
    frame: ({ source, values }) => levelsOf(source, values),
    passes: [{
      fs: shader(`uniform vec3 u_lo, u_hi; uniform float u_blend;
void main() {
  vec4 c = unp(texture(u_tex, v_uv));
  if (c.a <= 0.0) { o = vec4(0.0); return; }
  vec3 x = (c.rgb - u_lo) / max(u_hi - u_lo, vec3(0.02));
  o = pre(vec4(clamp(mix(x, c.rgb, u_blend / 100.0), 0.0, 1.0), c.a));
}`),
      uniforms: (v, ctx) => ({ u_lo: ctx?.frame?.lo || [0, 0, 0], u_hi: ctx?.frame?.hi || [1, 1, 1] }),
    }],
  },
  {
    type: 'audioSpectrum', name: 'Audio Spectrum', group: 'Generate', sound: 'audioLayer',
    params: [
      { key: 'audioLayer', label: 'Audio Layer (none: this layer)', type: 'layer', def: null }, pt('start', 'Start Point', 360, 860), pt('end', 'End Point', 1560, 860),
      aval('bands', 'Frequency Bands', 64, 4, 256, 1), aval('fMin', 'Start Frequency (Hz)', 40, 20, 20000, 1), aval('fMax', 'End Frequency (Hz)', 12000, 20, 20000, 10),
      num('height', 'Maximum Height', 360, 0, 4000, 0.5), pct('fill', 'Bar Width', 70), num('thickness', 'Line Thickness', 4, 0.5, 200, 0.05),
      sel('display', 'Display Options', [[0, 'Bars'], [1, 'Line']]), sel('side', 'Side Options', [[0, 'Side A'], [1, 'Both Sides'], [2, 'Side B']]),
      col('color', 'Inside Color', '#00e5ff'), col('color2', 'Outside Color', '#ff3bd4'), chk('only', 'Spectrum Only'),
    ],
    frame: ({ values, sound, soundTime }) => {
      const n = Math.max(4, Math.min(LUT_W, Math.round(Number(values.bands) || 64)));
      return { lut: lutOf(spectrum(sound, soundTime, n, Number(values.fMin) || 40, Number(values.fMax) || 12000)), n };
    },
    passes: [{
      fs: shader(`uniform float u_startX, u_startY, u_endX, u_endY, u_height, u_fill, u_thickness, u_display, u_side, u_only, u_n;
uniform vec3 u_color, u_color2;
float band(float i) { return texture(u_lut, vec2((i + 0.5) / 256.0, 0.5)).r; }
float lineH(float s, float n) { float x = clamp(s * n - 0.5, 0.0, n - 1.0); return mix(band(floor(x)), band(min(n - 1.0, floor(x) + 1.0)), fract(x)); }
void main() {
  vec2 A = vec2(u_startX, u_startY) * u_unit, B = vec2(u_endX, u_endY) * u_unit;
  float L = max(1.0, length(B - A));
  vec2 dir = (B - A) / L, nrm = vec2(dir.y, -dir.x);
  vec2 d = pxOf() - A;
  float s = dot(d, dir) / L, h = dot(d, nrm);
  float n = max(1.0, u_n), Hmax = u_height * u_unit;
  float hh = u_side < 0.5 ? h : u_side < 1.5 ? abs(h) * 2.0 : -h;
  float k = 0.0;
  if (s >= 0.0 && s < 1.0) {
    if (u_display < 0.5) {
      float H = band(floor(s * n)) * Hmax;
      float aa = 0.5 * n / L, w = u_fill / 200.0;
      k = (1.0 - smoothstep(w - aa, w + aa, abs(fract(s * n) - 0.5))) * smoothstep(-0.5, 0.5, hh) * (1.0 - smoothstep(H - 0.5, H + 0.5, hh)) * clamp(H, 0.0, 1.0);
    } else {
      // the line from here to one pixel on, so steep parts stay joined
      float H = lineH(s, n) * Hmax, Hn = lineH(s + 1.0 / L, n) * Hmax;
      float t = u_thickness * u_unit * 0.5, lo = min(H, Hn) - t, hi = max(H, Hn) + t;
      k = smoothstep(lo - 0.5, lo + 0.5, hh) * (1.0 - smoothstep(hi - 0.5, hi + 0.5, hh));
    }
  }
  vec3 c = mix(u_color, u_color2, clamp(hh / max(1.0, Hmax), 0.0, 1.0));
  vec4 base = u_only > 0.5 ? vec4(0.0) : texture(u_tex, v_uv);
  o = base * (1.0 - k) + vec4(c * k, k);
}`),
      uniforms: (v, ctx) => ({ u_n: ctx?.frame?.n || 64 }),
    }],
  },
  {
    type: 'audioWaveform', name: 'Audio Waveform', group: 'Generate', sound: 'audioLayer',
    params: [
      { key: 'audioLayer', label: 'Audio Layer (none: this layer)', type: 'layer', def: null }, pt('start', 'Start Point', 360, 540), pt('end', 'End Point', 1560, 540),
      aval('span', 'Displayed Time (sec)', 0.25, 0.01, 10, 0.01), num('height', 'Maximum Height', 260, 0, 4000, 0.5), num('thickness', 'Thickness', 3, 0.5, 200, 0.05),
      sel('display', 'Display Options', [[0, 'Filled'], [1, 'Line']]), col('color', 'Color', '#ffffff'), chk('only', 'Waveform Only'),
    ],
    frame: ({ values, sound, soundTime }) => {
      const { lo, hi } = waveform(sound, soundTime, Math.max(0.01, Number(values.span) || 0.25), LUT_W);
      return { lut: lutOf(lo.map((x) => x * 0.5 + 0.5), hi.map((x) => x * 0.5 + 0.5)) };
    },
    passes: [{ fs: shader(`uniform float u_startX, u_startY, u_endX, u_endY, u_height, u_thickness, u_display, u_only;
uniform vec3 u_color;
void main() {
  vec2 A = vec2(u_startX, u_startY) * u_unit, B = vec2(u_endX, u_endY) * u_unit;
  float L = max(1.0, length(B - A));
  vec2 dir = (B - A) / L, nrm = vec2(dir.y, -dir.x);
  vec2 d = pxOf() - A;
  float s = dot(d, dir) / L, h = dot(d, nrm);
  float k = 0.0;
  if (s >= 0.0 && s < 1.0) {
    vec4 w = texture(u_lut, vec2((s * 255.0 + 0.5) / 256.0, 0.5));
    float Hmax = u_height * u_unit, t = u_thickness * u_unit * 0.5;
    float mn = (w.r * 2.0 - 1.0) * Hmax, mx = (w.g * 2.0 - 1.0) * Hmax;
    if (u_display < 0.5) {
      float lo = min(mn, -t), hi = max(mx, t);
      k = smoothstep(lo - 0.5, lo + 0.5, h) * (1.0 - smoothstep(hi - 0.5, hi + 0.5, h));
    } else {
      // the middle of each slice, joined to the next pixel's
      vec4 wn = texture(u_lut, vec2(((s + 1.0 / L) * 255.0 + 0.5) / 256.0, 0.5));
      float m0 = (w.r + w.g - 1.0) * Hmax, m1 = (wn.r + wn.g - 1.0) * Hmax;
      float lo = min(m0, m1) - t, hi = max(m0, m1) + t;
      k = smoothstep(lo - 0.5, lo + 0.5, h) * (1.0 - smoothstep(hi - 0.5, hi + 0.5, h));
    }
  }
  vec4 base = u_only > 0.5 ? vec4(0.0) : texture(u_tex, v_uv);
  o = base * (1.0 - k) + vec4(u_color * k, k);
}`) }],
  },
  {
    // runs of pixels in a brightness (hue, saturation) range sorted along each row or column;
    // a compute pass on WebGPU only (gpu/pixelSort.js): on WebGL the layer is drawn as it is
    type: 'pixelSort', name: 'Pixel Sort', group: 'Stylize', needsWebGPU: true, gpuSort: true,
    params: [sel('direction', 'Direction', [[0, 'Horizontal'], [1, 'Vertical']]), sel('sortBy', 'Sort By', [[0, 'Brightness'], [1, 'Hue'], [2, 'Saturation']]), pct('lower', 'Threshold Low', 25), pct('upper', 'Threshold High', 85), chk('reverse', 'Reverse Order'), pct('blend', 'Blend With Original', 0)],
    passes: [],
  },
  // ---- batch 4 ----
  {
    // smooths a keyed matte's edge where it chatters, and gives edge pixels back their colour
    type: 'keyCleaner', name: 'Key Cleaner', group: 'Keying', heavy: true,
    params: [num('radius', 'Additional Edge Radius', 4, 0, 100, 0.1), pct('contrast', 'Alpha Contrast', 40), pct('strength', 'Strength', 100)],
    passes: [
      blurPass({ decl: 'uniform float u_radius;', expr: 'u_radius * u_unit' }, H),
      blurPass({ decl: 'uniform float u_radius;', expr: 'u_radius * u_unit' }, V),
      { fs: shader(`uniform float u_contrast, u_strength;
void main() {
  vec4 c = unp(texture(u_in, v_uv));
  vec4 b = texture(u_tex, v_uv);
  float e = clamp(4.0 * b.a * (1.0 - b.a), 0.0, 1.0);
  float w = 0.5 - 0.49 * u_contrast / 100.0;
  float a = mix(c.a, smoothstep(0.5 - w, 0.5 + w, b.a), e * u_strength / 100.0);
  o = pre(vec4(c.a > 0.02 ? c.rgb : unp(b).rgb, a));
}`) },
    ],
  },
  {
    // falling rain in three depths, from the clock alone (scrub anywhere: the same frame)
    type: 'rain', name: 'Rain', group: 'Simulation',
    params: [pct('amount', 'Amount', 50), num('speed', 'Speed', 1400, 0, 10000, 1), ang('wind', 'Wind Angle', 10), num('length', 'Drop Length', 60, 2, 1000, 0.5), num('width', 'Drop Width', 1.5, 0.5, 40, 0.05), col('color', 'Color', '#cfe3ff'), pct('opacity', 'Opacity', 55), num('seed', 'Random Seed', 1, 0, 9999, 1), chk('only', 'Rain Only')],
    passes: [{ fs: shader(`uniform float u_amount, u_speed, u_wind, u_length, u_width, u_opacity, u_seed, u_only; uniform vec3 u_color;
float drops(vec2 p, float scale, float spd, float seed) {
  float cw = 14.0 * scale * u_unit, len = max(4.0, u_length * u_unit * scale), ch = len * 3.0;
  vec2 q = p + vec2(0.0, u_time * u_speed * spd * u_unit);
  vec2 cell = floor(q / vec2(cw, ch));
  vec2 f = q - cell * vec2(cw, ch);
  if (hash(cell + seed) > u_amount / 100.0) return 0.0;
  float x = (0.15 + 0.7 * hash(cell + seed + 17.3)) * cw;
  float t = (f.y - hash(cell + seed + 41.9) * ch * 0.66) / len;
  float w = max(0.5, u_width * u_unit * scale);
  return (1.0 - smoothstep(w * 0.5 - 0.5, w * 0.5 + 0.5, abs(f.x - x))) * smoothstep(0.0, 0.2, t) * (1.0 - smoothstep(0.7, 1.0, t));
}
void main() {
  float a = radians(u_wind);
  vec2 p = pxOf();
  vec2 r = vec2(cos(a) * p.x + sin(a) * p.y, -sin(a) * p.x + cos(a) * p.y);
  float k = drops(r, 1.0, 1.0, u_seed) + drops(r, 0.7, 0.8, u_seed + 5.0) * 0.7 + drops(r, 0.45, 0.6, u_seed + 11.0) * 0.45;
  k = clamp(k, 0.0, 1.0) * u_opacity / 100.0;
  vec4 base = u_only > 0.5 ? vec4(0.0) : texture(u_tex, v_uv);
  o = base * (1.0 - k) + vec4(u_color * k, k);
}`) }],
  },
  {
    type: 'snow', name: 'Snow', group: 'Simulation',
    params: [pct('amount', 'Amount', 45), num('speed', 'Speed', 120, 0, 3000, 0.5), ang('wind', 'Wind Angle', 0), num('size', 'Flake Size', 7, 0.5, 200, 0.05), num('sway', 'Sway', 30, 0, 500, 0.5), col('color', 'Color', '#ffffff'), pct('opacity', 'Opacity', 90), num('seed', 'Random Seed', 1, 0, 9999, 1), chk('only', 'Snow Only')],
    passes: [{ fs: shader(`uniform float u_amount, u_speed, u_wind, u_size, u_sway, u_opacity, u_seed, u_only; uniform vec3 u_color;
float flakes(vec2 p, float scale, float spd, float seed) {
  float cs = 60.0 * scale * u_unit;
  vec2 q = p + vec2(0.0, u_time * u_speed * spd * u_unit);
  vec2 cell = floor(q / cs);
  vec2 f = q - cell * cs;
  if (hash(cell + seed) > u_amount / 100.0) return 0.0;
  float h = hash(cell + seed + 29.1);
  vec2 c = vec2(0.2 + 0.6 * hash(cell + seed + 7.3), 0.2 + 0.6 * hash(cell + seed + 13.7)) * cs;
  c.x += sin(u_time * (0.6 + h) + h * 6.2831) * u_sway * u_unit * scale * 0.3;
  float r = u_size * u_unit * scale * (0.5 + 0.5 * h) * 0.5;
  return 1.0 - smoothstep(r * 0.4, r + 0.75, length(f - c));
}
void main() {
  float a = radians(u_wind);
  vec2 p = pxOf();
  vec2 r = vec2(cos(a) * p.x + sin(a) * p.y, -sin(a) * p.x + cos(a) * p.y);
  float k = flakes(r, 1.0, 1.0, u_seed) + flakes(r, 0.65, 0.7, u_seed + 5.0) * 0.75 + flakes(r, 0.4, 0.45, u_seed + 11.0) * 0.5;
  k = clamp(k, 0.0, 1.0) * u_opacity / 100.0;
  vec4 base = u_only > 0.5 ? vec4(0.0) : texture(u_tex, v_uv);
  o = base * (1.0 - k) + vec4(u_color * k, k);
}`) }],
  },
  {
    // the picture on a grid of cards that turn over in perspective, one after another, showing
    // another layer (or nothing) on their backs
    type: 'cardWipe', name: 'Card Wipe', group: 'Transition',
    params: [
      pct('completion', 'Transition Completion', 0), num('rows', 'Rows', 6, 1, 100, 1), num('cols', 'Columns', 10, 1, 100, 1), sel('axis', 'Flip Axis', [[0, 'Turn sideways'], [1, 'Turn up']]),
      sel('order', 'Flip Order', [[0, 'Left to right'], [1, 'Top to bottom'], [2, 'Random']]), num('distance', 'Camera Distance', 3, 1, 50, 0.05),
      { key: 'mapLayer', label: 'Back Layer', type: 'layer', def: null }, num('seed', 'Random Seed', 1, 0, 9999, 1),
    ],
    passes: [{ fs: shader(`uniform float u_completion, u_rows, u_cols, u_axis, u_order, u_distance, u_mapLayer, u_seed;
void main() {
  vec2 p = pxOf();
  vec2 n = vec2(max(1.0, floor(u_cols)), max(1.0, floor(u_rows)));
  vec2 cs = u_res / n;
  vec2 cell = min(floor(p / cs), n - 1.0);
  vec2 l = (p - cell * cs) / cs - 0.5;
  float ord = u_order < 0.5 ? cell.x / max(1.0, n.x - 1.0) : u_order < 1.5 ? cell.y / max(1.0, n.y - 1.0) : hash(cell + u_seed);
  float k = smoothstep(0.0, 1.0, clamp((u_completion / 100.0 - ord * 0.65) / 0.35, 0.0, 1.0));
  float c = cos(k * PI), s = sin(k * PI), D = max(1.0, u_distance);
  float x = u_axis < 0.5 ? l.x : l.y, y = u_axis < 0.5 ? l.y : l.x;
  float den = c * D - x * s;
  float xc = abs(den) > 1e-4 ? x * D / den : 9.0;
  float yc = y * (D + xc * s) / D;
  if (abs(xc) > 0.5 || abs(yc) > 0.5) { o = vec4(0.0); return; }
  float shade = mix(0.6, 1.0, abs(c));
  if (c >= 0.0) {
    vec2 q = u_axis < 0.5 ? vec2(xc, yc) : vec2(yc, xc);
    vec4 f = at(u_tex, (cell + 0.5 + q) * cs);
    o = vec4(f.rgb * shade, f.a);
  } else if (u_mapLayer > 0.5) {
    vec2 q = u_axis < 0.5 ? vec2(-xc, yc) : vec2(yc, -xc);
    vec4 b = at(u_map, (cell + 0.5 + q) * cs);
    o = vec4(b.rgb * shade, b.a);
  } else o = vec4(0.0);
}`) }],
  },
  {
    // a stroke drawn along one of the layer's masks, writing itself on (2D canvas)
    type: 'writeOn', name: 'Write-on', group: 'Generate', masks: true, canvas2d: true,
    params: [
      aval('mask', 'Mask (1 = the first)', 1, 1, 20, 1), pct('start', 'Start', 0), pct('end', 'End', 100), pct('offset', 'Offset', 0),
      num('width', 'Brush Size', 8, 0.5, 400, 0.05), col('color', 'Color', '#ffffff'), pct('opacity', 'Opacity', 100),
      sel('style', 'Paint Style', [[0, 'On original image'], [1, 'On transparent'], [2, 'Reveal original image']]),
    ],
    draw: drawWriteOn,
  },

  // ---- layer styles and motion design (step 5) ----
  {
    // the inside of the layer's edge in shadow, as if it were cut out of the page
    type: 'innerShadow', heavy: true, name: 'Inner Shadow', group: 'Perspective',
    params: [col('color', 'Shadow Color', '#000000'), pct('opacity', 'Opacity', 60), ang('direction', 'Direction', 135), num('distance', 'Distance', 12, 0, 1000, 0.5), num('softness', 'Softness', 20, 0, 500, 0.5)],
    passes: [
      { fs: shader(`uniform float u_direction, u_distance;
void main() {
  float a = radians(u_direction);
  vec2 off = vec2(sin(a), -cos(a)) * u_distance * u_unit;
  o = vec4(1.0 - at(u_in, pxOf() - off).a);
}`) },
      blurPass({ decl: 'uniform float u_softness;', expr: 'u_softness * u_unit' }, H),
      blurPass({ decl: 'uniform float u_softness;', expr: 'u_softness * u_unit' }, V),
      { fs: shader(`uniform vec3 u_color; uniform float u_opacity;
void main() {
  vec4 c = unp(texture(u_in, v_uv));
  float k = clamp(texture(u_tex, v_uv).a * u_opacity / 100.0, 0.0, 1.0);
  o = pre(vec4(mix(c.rgb, u_color, k), c.a));
}`) },
    ],
  },
  {
    type: 'innerGlow', heavy: true, name: 'Inner Glow', group: 'Light',
    params: [col('color', 'Glow Color', '#7dd3fc'), num('intensity', 'Intensity', 1, 0, 5, 0.05), num('size', 'Size', 30, 0, 500, 0.5), sel('source', 'From', [[0, 'The edge'], [1, 'The middle']])],
    passes: [
      { fs: shader('void main() { o = vec4(1.0 - texture(u_in, v_uv).a); }') },
      blurPass({ decl: 'uniform float u_size;', expr: 'u_size * u_unit' }, H),
      blurPass({ decl: 'uniform float u_size;', expr: 'u_size * u_unit' }, V),
      { fs: shader(`uniform vec3 u_color; uniform float u_intensity, u_source;
void main() {
  vec4 c = unp(texture(u_in, v_uv));
  float e = clamp(texture(u_tex, v_uv).a * 2.0, 0.0, 1.0);
  float k = clamp((u_source > 0.5 ? 1.0 - e : e) * u_intensity, 0.0, 1.0);
  vec3 g = u_color * k;
  o = pre(vec4(1.0 - (1.0 - c.rgb) * (1.0 - g), c.a));
}`) },
    ],
  },
  {
    // the layer's edge slopes: lit on the side facing the light, dark on the other
    type: 'bevel', heavy: true, name: 'Bevel & Emboss', group: 'Perspective',
    params: [num('size', 'Size', 14, 0, 200, 0.5), num('depth', 'Depth', 100, 0, 500, 1), ang('angle', 'Light Angle', -45), col('highlight', 'Highlight Color', '#ffffff'), pct('lightOpacity', 'Highlight Opacity', 70), col('shade', 'Shadow Color', '#000000'), pct('shadeOpacity', 'Shadow Opacity', 60)],
    passes: [
      { fs: shader('void main() { o = vec4(texture(u_in, v_uv).a); }') },
      blurPass({ decl: 'uniform float u_size;', expr: 'u_size * u_unit' }, H),
      blurPass({ decl: 'uniform float u_size;', expr: 'u_size * u_unit' }, V),
      { fs: shader(`uniform float u_size, u_depth, u_angle, u_lightOpacity, u_shadeOpacity;
uniform vec3 u_highlight, u_shade;
void main() {
  vec4 c = unp(texture(u_in, v_uv));
  vec2 p = pxOf();
  float s = max(1.0, u_size * u_unit * 0.5);
  // (read a little apart: next-door pixels of a wide soft edge are the same in 8 bits)
  float e = max(1.0, s * 0.3);
  vec2 g = vec2(at(u_tex, p + vec2(e, 0.0)).a - at(u_tex, p - vec2(e, 0.0)).a, at(u_tex, p + vec2(0.0, e)).a - at(u_tex, p - vec2(0.0, e)).a) * 0.5 / e * s * 2.5 * u_depth / 100.0;
  float a = radians(u_angle);
  float l = u_size < 0.5 ? 0.0 : clamp(-dot(g, vec2(sin(a), -cos(a))), -1.0, 1.0);
  vec3 r = mix(c.rgb, u_highlight, max(0.0, l) * u_lightOpacity / 100.0);
  r = mix(r, u_shade, max(0.0, -l) * u_shadeOpacity / 100.0);
  o = pre(vec4(r, c.a));
}`) },
    ],
  },
  {
    // the picture repeated in every direction (After Effects' Motion Tile): move the centre for an endless scroll
    type: 'motionTile', name: 'Motion Tile', group: 'Distort',
    params: [pt('center', 'Tile Center'), num('tileW', 'Tile Width (%)', 50, 1, 400, 0.5), num('tileH', 'Tile Height (%)', 50, 1, 400, 0.5), sel('kind', 'The Tile', [[0, 'Whole picture, resized'], [1, 'Middle of the picture, cropped']]), num('outW', 'Output Width (%)', 100, 0, 100, 0.5), num('outH', 'Output Height (%)', 100, 0, 100, 0.5), chk('mirror', 'Mirror Edges'), ang('phase', 'Phase', 0), chk('across', 'Shift Rows (not columns)')],
    passes: [{ fs: shader(`uniform float u_centerX, u_centerY, u_tileW, u_tileH, u_kind, u_outW, u_outH, u_mirror, u_phase, u_across;
void main() {
  vec2 p = pxOf();
  vec2 away = abs(p - u_res * 0.5) * 2.0;
  if (away.x > u_res.x * u_outW / 100.0 || away.y > u_res.y * u_outH / 100.0) { o = vec4(0.0); return; }
  vec2 size = max(vec2(1.0), u_res * vec2(u_tileW, u_tileH) / 100.0);
  vec2 q = (p - vec2(u_centerX, u_centerY) * u_unit) / size + 0.5;
  float ph = u_phase / 360.0;
  if (u_across > 0.5) q.x += ph * mod(floor(q.y), 2.0); else q.y += ph * mod(floor(q.x), 2.0);
  vec2 cell = floor(q), f = q - cell;
  if (u_mirror > 0.5) f = mix(f, 1.0 - f, mod(cell, 2.0));
  o = u_kind > 0.5 ? at(u_tex, u_res * 0.5 + (f - 0.5) * size) : at(u_tex, f * u_res);
}`) }],
  },
  {
    // torn paper, worn print: the layer's edge eaten away by noise
    type: 'roughenEdges', heavy: true, name: 'Roughen Edges', group: 'Stylize',
    params: [num('border', 'Border', 16, 0, 300, 0.5), num('sharp', 'Edge Sharpness', 1, 0.1, 10, 0.05), num('scale', 'Scale', 40, 1, 1000, 0.5), num('detail', 'Complexity', 4, 1, 8, 1), num('stretch', 'Stretch Width or Height', 0, -5, 5, 0.05), ang('evolution', 'Evolution', 0), num('seed', 'Random Seed', 1, 0, 1000, 1)],
    passes: [
      { fs: shader('void main() { o = vec4(texture(u_in, v_uv).a); }') },
      blurPass({ decl: 'uniform float u_border;', expr: 'u_border * u_unit' }, H),
      blurPass({ decl: 'uniform float u_border;', expr: 'u_border * u_unit' }, V),
      { fs: shader(`uniform float u_border, u_sharp, u_scale, u_detail, u_stretch, u_evolution, u_seed;
void main() {
  vec4 c = texture(u_in, v_uv);
  if (u_border < 0.5) { o = c; return; }
  vec2 s = vec2(1.0 + max(0.0, u_stretch), 1.0 + max(0.0, -u_stretch));
  float n = fbm(pxOf() / (u_unit * u_scale * s) + u_seed * 7.31, u_detail, u_evolution / 360.0 * 4.0);
  // 0 on the edge, 1 a border's width inside
  float d = clamp(texture(u_tex, v_uv).a * 2.0 - 1.0, 0.0, 1.0);
  float w = 0.12 / max(0.1, u_sharp);
  o = c * smoothstep(-w, w, d - clamp(n * 1.5 - 0.35, 0.0, 0.95));
}`) },
    ],
  },
  {
    // sharp at one point, more and more blurred towards the other (glass bars, tilt shift)
    type: 'progressiveBlur', heavy: true, name: 'Progressive Blur', group: 'Blur & Sharpen',
    params: [num('amount', 'Blur', 60, 0, 500, 0.5), pt('from', 'Sharp At', 960, 540), pt('to', 'Blurred At', 960, 1080), num('curve', 'Curve', 1, 0.2, 5, 0.05)],
    passes: [H, V].map((dir) => blurPass({ decl: `uniform float u_amount, u_fromX, u_fromY, u_toX, u_toY, u_curve;
float reach() {
  vec2 a = vec2(u_fromX, u_fromY) * u_unit, d = vec2(u_toX, u_toY) * u_unit - a;
  return pow(clamp(dot(pxOf() - a, d) / max(1.0, dot(d, d)), 0.0, 1.0), max(0.01, u_curve));
}`, expr: 'u_amount * u_unit * reach()' }, dir)),
  },
  {
    // a glowing line shooting from one point to the other
    type: 'lightBeam', name: 'Light Beam', group: 'Generate',
    params: [pt('from', 'Starting Point', 360, 540), pt('to', 'Ending Point', 1560, 540), pct('travel', 'Travel', 50), pct('length', 'Length', 40), num('startW', 'Starting Thickness', 2, 0, 400, 0.5), num('endW', 'Ending Thickness', 10, 0, 400, 0.5), num('glow', 'Glow', 40, 0, 500, 0.5), col('inside', 'Inside Color', '#ffffff'), col('outside', 'Outside Color', '#38bdf8'), chk('over', 'Composite on Original', 1)],
    passes: [{ fs: shader(`uniform float u_fromX, u_fromY, u_toX, u_toY, u_travel, u_length, u_startW, u_endW, u_glow, u_over;
uniform vec3 u_inside, u_outside;
void main() {
  vec4 base = u_over > 0.5 ? texture(u_tex, v_uv) : vec4(0.0);
  vec2 a = vec2(u_fromX, u_fromY) * u_unit, d = vec2(u_toX, u_toY) * u_unit - a;
  float len = u_length / 100.0;
  // time 0: all of it still before the start, 100: past the end
  float head = u_travel / 100.0 * (1.0 + len), tail = head - len;
  float h1 = clamp(head, 0.0, 1.0), h0 = clamp(tail, 0.0, 1.0);
  if (h1 - h0 < 1e-4) { o = base; return; }
  float k = clamp(dot(pxOf() - a, d) / max(1.0, dot(d, d)), h0, h1);
  float w = mix(u_startW, u_endW, (k - tail) / max(1e-4, len)) * 0.5 * u_unit;
  float r = length(pxOf() - a - d * k);
  float core = 1.0 - smoothstep(max(0.0, w - 0.75), w + 0.75, r);
  float g = u_glow < 0.5 ? 0.0 : exp(-max(0.0, r - w) / (u_glow * u_unit * 0.35)) * 0.8;
  float al = max(core, g);
  vec3 c = mix(u_outside, u_inside, core) * al;
  o = vec4(base.rgb + c * (1.0 - base.rgb * 0.5), max(base.a, al));
}`) }],
  },
];

// Write-on: the part of the mask outline from `start` to `end` (offset along it, wrapping round a
// closed one), stroked onto the layer, alone, or as the window the layer shows through
function drawWriteOn(ctx, v, info) {
  const m = info.masks?.[Math.max(0, Math.round(Number(v.mask) || 1) - 1)];
  const style = Number(v.style) || 0;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  if (style === 1) ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  const pts = m ? (m.closed ? [...m.points, m.points[0]] : m.points) : [];
  const L = [0];
  for (let i = 1; i < pts.length; i++) L.push(L[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const total = L[L.length - 1] || 0;
  const path = new Path2D();
  // the outline from length a to b, as one sub-path
  const part = (a, b) => {
    if (b - a <= 1e-6) return;
    const point = (d) => {
      let i = 1;
      while (i < L.length - 1 && L[i] < d) i++;
      const t = (d - L[i - 1]) / Math.max(1e-9, L[i] - L[i - 1]);
      return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t];
    };
    path.moveTo(...point(a));
    for (let i = 1; i < L.length; i++) if (L[i] > a && L[i] < b) path.lineTo(...pts[i]);
    path.lineTo(...point(b));
  };
  if (total > 0) {
    const s = Math.max(0, Math.min(1, (Number(v.start) || 0) / 100)), e = Math.max(s, Math.min(1, Number(v.end ?? 100) / 100));
    const off = (Number(v.offset) || 0) / 100;
    let a = s + off, b = e + off;
    if (m.closed) {
      const k = Math.floor(a);
      a -= k;
      b -= k;
      if (b > 1) {
        part(a * total, total);
        part(0, Math.min(1, b - 1) * total);
      } else part(a * total, b * total);
    } else part(Math.max(0, a) * total, Math.min(1, b) * total);
  }
  ctx.lineWidth = Math.max(0.5, (Number(v.width) || 0) * (info.unit || 1));
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (style === 2) {
    // the layer only where the stroke is
    ctx.globalCompositeOperation = 'destination-in';
    ctx.globalAlpha = Math.max(0, Math.min(1, Number(v.opacity ?? 100) / 100));
    ctx.strokeStyle = '#fff';
    if (total > 0) ctx.stroke(path);
    else ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  } else {
    ctx.globalAlpha = Math.max(0, Math.min(1, Number(v.opacity ?? 100) / 100));
    ctx.strokeStyle = v.color || '#ffffff';
    ctx.stroke(path);
  }
  ctx.restore();
}

// Auto Levels: the frame's black and white points, read from a small copy of the picture
let probe = null;
function levelsOf(source, v) {
  const W = 160, H = 90;
  probe ||= typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(W, H) : Object.assign(document.createElement('canvas'), { width: W, height: H });
  const x = probe.getContext('2d', { willReadFrequently: true });
  x.clearRect(0, 0, W, H);
  x.drawImage(source, 0, 0, W, H);
  const d = x.getImageData(0, 0, W, H).data;
  const hist = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)];
  let n = 0;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 8) continue;
    hist[0][d[i]]++;
    hist[1][d[i + 1]]++;
    hist[2][d[i + 2]]++;
    n++;
  }
  if (!n) return null;
  const cutLo = (n * Math.max(0, Number(v.clipLo) || 0)) / 100, cutHi = (n * Math.max(0, Number(v.clipHi) || 0)) / 100;
  const lo = [], hi = [];
  for (const h of hist) {
    let a = 0, s = 0;
    while (a < 255 && s + h[a] <= cutLo) s += h[a++];
    let b = 255;
    s = 0;
    while (b > 0 && s + h[b] <= cutHi) s += h[b--];
    lo.push(a / 255);
    hi.push(Math.max(a + 1, b) / 255);
  }
  if (Number(v.mode) === 1) {
    const a = Math.min(...lo), b = Math.max(...hi);
    return { lo: [a, a, a], hi: [b, b, b] };
  }
  return { lo, hi };
}

/** Texture reads a pixel of the heavier ones (gpuGuard.js), merged into effects.js' COST. */
export const MORE_COST = { lightRays: 64, anamorphic: 52, oilPaint: 144, cartoon: 10, halftone: 6, cellPattern: 20, caustics: 40, radioWaves: 12, bloom: 102, edgeGlow: 106, lensFlare: 8, matteChoker: 98, filmLook: 104, keyCleaner: 98, rain: 10, snow: 10, cardWipe: 4, innerShadow: 100, innerGlow: 100, bevel: 104, motionTile: 1, roughenEdges: 118, progressiveBlur: 98, lightBeam: 1 };
