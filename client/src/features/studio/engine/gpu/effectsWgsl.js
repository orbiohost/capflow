/*
 * The WGSL twins of the effects in gfx/effects.js, by effect type. Each value is a list of passes
 * in the same order as the GLSL ones ({ fs, uniforms? }), or a function of the effect definition
 * that returns them (to share a GLSL pass's uniforms()). How to write them: gpu/wgsl.js.
 *
 * Porting notes (GLSL -> WGSL): v_uv.y is 1.0 - uv.y; `c.rgb = x` is `c = vec4f(x, c.a)` (WGSL
 * can't assign to a swizzle); `a ? b : c` is select(c, b, a); mod() is mod1 / mod2 (WGSL's % keeps
 * the sign of the dividend); atan(y, x) is atan2(y, x); step(0.5, v) needs vec3f(0.5).
 * Every port must pass Lab > GPU parity (45 dB) before it ships.
 */

const H = [1, 0], V = [0, 1];

// separable gaussian, radius `expr` in canvas pixels (twin of blurPass)
// `radius(values, unit)`: the same radius in JS, for the compute version of big blurs (compute.js)
const blur = (expr, dir, radius) => ({
  cblur: radius && { dir, radius },
  fs: /* wgsl */ `fn fx(uv: vec2f) -> vec4f {
  let r = max(0.0, ${expr});
  if (r < 0.5) { return smp(t_tex, uv); }
  let sigma = r / 2.0;
  let n = select(24, 12, u.lite > 0.5);
  let stepPx = max(1.0, r / f32(n));
  var sum = vec4f(0.0); var wsum = 0.0;
  for (var i = -n; i <= n; i++) {
    let x = f32(i) * stepPx;
    if (abs(x) > r * 1.5) { continue; }
    let w = exp(-0.5 * x * x / (sigma * sigma));
    sum += smp(t_tex, uv + u.dir * x / u.res) * w;
    wsum += w;
  }
  return sum / wsum;
}`,
  uniforms: () => ({ u_dir: dir }),
});

// box mean of radius u.radius along dir (twin of boxPass, for the guided filter)
const box = (dir) => ({
  cblur: { dir, box: true, min: 16, radius: (v, unit) => Math.max(1, (Number(v.radius) || 0) * unit) },
  fs: /* wgsl */ `fn fx(uv: vec2f) -> vec4f {
  let r = max(1.0, u.radius * u.unit);
  let taps = select(16, 8, u.lite > 0.5);
  let stepPx = max(1.0, r / f32(taps));
  var sum = vec4f(0.0); var n = 0.0;
  for (var i = -taps; i <= taps; i++) {
    let x = f32(i) * stepPx;
    if (abs(x) > r) { continue; }
    sum += smp(t_tex, uv + u.dir * x / u.res);
    n += 1.0;
  }
  return sum / n;
}`,
  uniforms: () => ({ u_dir: dir }),
});

/** A colour effect: `body` changes the unpremultiplied colour `c` (a var vec4f). */
const color = (body, helpers = '') => [{
  fs: /* wgsl */ `${helpers}
fn fx(uv: vec2f) -> vec4f {
  var c = unp(smp(t_tex, uv));
  if (c.a <= 0.0) { return vec4f(0.0); }
  ${body}
  return pre(clamp(c, vec4f(0.0), vec4f(1e4)));
}`,
}];

/** A distortion: `body` sets `q` (where to sample, in pixels) from `p`. */
const warp = (body) => [{
  fs: /* wgsl */ `fn fx(uv: vec2f) -> vec4f {
  let p = pxOf(uv);
  var q = p;
  ${body}
  return at(t_tex, q);
}`,
}];

const one = (fs) => [{ fs }];

export const WGSL_EFFECTS = {
  // ---- Blur & Sharpen ----
  gaussianBlur: [
    blur('select(u.blurriness * u.unit, 0.0, u.dims == 2.0)', H, (v, k) => (v.dims == 2 ? 0 : v.blurriness * k)),
    blur('select(u.blurriness * u.unit, 0.0, u.dims == 1.0)', V, (v, k) => (v.dims == 1 ? 0 : v.blurriness * k)),
  ],
  directionalBlur: one(`fn fx(uv: vec2f) -> vec4f {
  let a = radians(u.direction);
  let d = vec2f(sin(a), -cos(a)) * u.length * u.unit;
  var sum = vec4f(0.0);
  let n = select(48, 20, u.lite > 0.5);
  for (var i = 0; i < n; i++) { sum += at(t_tex, pxOf(uv) + d * (f32(i) / f32(n - 1) - 0.5)); }
  return sum / f32(n);
}`),
  radialBlur: one(`fn fx(uv: vec2f) -> vec4f {
  let c = vec2f(u.centerX, u.centerY) * u.unit;
  let p = pxOf(uv) - c;
  var sum = vec4f(0.0);
  let n = select(48, 20, u.lite > 0.5);
  for (var i = 0; i < n; i++) {
    let k = f32(i) / f32(n - 1) - 0.5;
    var q: vec2f;
    if (u.kind < 0.5) { let a = k * radians(u.amount); q = vec2f(p.x * cos(a) - p.y * sin(a), p.x * sin(a) + p.y * cos(a)); }
    else { q = p * (1.0 + k * u.amount / 100.0); }
    sum += at(t_tex, c + q);
  }
  return sum / f32(n);
}`),
  sharpen: one(`fn fx(uv: vec2f) -> vec4f {
  let p = pxOf(uv);
  let c = at(t_tex, p);
  let b = (at(t_tex, p + vec2f(1.0, 0.0)) + at(t_tex, p - vec2f(1.0, 0.0)) + at(t_tex, p + vec2f(0.0, 1.0)) + at(t_tex, p - vec2f(0.0, 1.0))) * 0.25;
  let o = clamp(c + (c - b) * u.amount / 25.0, vec4f(0.0), vec4f(1e4));
  return vec4f(min(o.rgb, vec3f(o.a)), o.a);
}`),
  lensBlur: one(`fn fx(uv: vec2f) -> vec4f {
  let r = u.radius * u.unit;
  if (r < 0.5) { return smp(t_tex, uv); }
  let p = pxOf(uv);
  var sum = vec4f(0.0); var wsum = 0.0;
  let n = select(96, 40, u.lite > 0.5);
  for (var i = 0; i < n; i++) {
    let k = (f32(i) + 0.5) / f32(n);
    let a = f32(i) * 2.39996;
    let c = at(t_tex, p + vec2f(cos(a), sin(a)) * sqrt(k) * r);
    let w = 1.0 + u.gain * smoothstep(u.threshold / 100.0, 1.0, luma(unp(c).rgb)) * 4.0;
    sum += c * w;
    wsum += w;
  }
  return sum / wsum;
}`),

  // ---- Color Correction ----
  brightnessContrast: color('c = vec4f((c.rgb - 0.5) * (1.0 + u.contrast / 100.0) + 0.5 + u.brightness / 255.0, c.a);'),
  hueSaturation: color(`var h = rgb2hsv(c.rgb);
  if (u.colorize > 0.5) { h.x = fract(u.hue / 360.0); h.y = clamp(0.25 + u.saturation / 200.0, 0.0, 1.0); }
  else { h.x = fract(h.x + u.hue / 360.0); h.y = clamp(h.y * (1.0 + u.saturation / 100.0), 0.0, 1.0); }
  var rgb = hsv2rgb(h);
  if (u.lightness > 0.0) { rgb = mix(rgb, vec3f(1.0), u.lightness / 100.0); } else { rgb = rgb * (1.0 + u.lightness / 100.0); }
  c = vec4f(rgb, c.a);`),
  levels: color(`var v = clamp((c.rgb - u.inBlack / 255.0) / max(1e-3, (u.inWhite - u.inBlack) / 255.0), vec3f(0.0), vec3f(1.0));
  v = pow(v, vec3f(1.0 / max(0.01, u.gamma)));
  c = vec4f(mix(vec3f(u.outBlack / 255.0), vec3f(u.outWhite / 255.0), v), c.a);`),
  exposure: color('c = vec4f(pow(max(vec3f(0.0), c.rgb * exp2(u.exposure) + u.offset), vec3f(1.0 / max(0.01, u.gamma))), c.a);'),
  tint: color('c = vec4f(mix(c.rgb, mix(u.black, u.white, luma(c.rgb)), u.amount / 100.0), c.a);'),
  tritone: color(`let l = luma(c.rgb);
  let t = select(mix(u.midtones, u.highlights, l * 2.0 - 1.0), mix(u.shadows, u.midtones, l * 2.0), l < 0.5);
  c = vec4f(mix(t, c.rgb, u.blend / 100.0), c.a);`),
  gradientMap: color(`var l = clamp(luma(c.rgb), 0.0, 1.0);
  if (u.reverse > 0.5) { l = 1.0 - l; }
  let g = smp(t_lut, vec2f(l * 0.99609 + 0.00195, 0.5));
  c = vec4f(mix(mix(c.rgb, g.rgb, g.a), c.rgb, u.blend / 100.0), c.a);`),
  blackWhite: color('c = vec4f(mix(c.rgb, vec3f(luma(c.rgb)) * u.tint, u.amount / 100.0), c.a);'),
  vibrance: color(`let mx = max(c.r, max(c.g, c.b));
  let mn = min(c.r, min(c.g, c.b));
  let s = mx - mn;
  let k = 1.0 + u.saturation / 100.0 + (u.vibrance / 100.0) * (1.0 - s);
  let l = luma(c.rgb);
  c = vec4f(clamp(vec3f(l) + (c.rgb - vec3f(l)) * k, vec3f(0.0), vec3f(1.0)), c.a);`),
  photoFilter: color(`let l = luma(c.rgb);
  var f = mix(c.rgb, c.rgb * u.color * 1.6, u.density / 100.0);
  if (u.preserve > 0.5) { f *= l / max(1e-3, luma(f)); }
  c = vec4f(f, c.a);`),
  invert: color('c = vec4f(mix(1.0 - c.rgb, c.rgb, u.blend / 100.0), c.a);'),
  posterize: color('let n = max(2.0, floor(u.levels)); c = vec4f(floor(c.rgb * n) / (n - 1.0), c.a);'),
  threshold: color('c = vec4f(vec3f(step(u.level / 255.0, luma(c.rgb))), c.a);'),
  curves: color(`c.r = smp(t_lut, vec2f(c.r * 0.99609 + 0.00195, 0.5)).r;
  c.g = smp(t_lut, vec2f(c.g * 0.99609 + 0.00195, 0.5)).g;
  c.b = smp(t_lut, vec2f(c.b * 0.99609 + 0.00195, 0.5)).b;`),
  lumetri: color(`var x = c.rgb;
  x *= vec3f(1.0 + u.temperature / 300.0, 1.0 - u.tint / 300.0, 1.0 - u.temperature / 300.0);
  x *= exp2(u.exposure);
  var l = luma(x);
  x += (u.highlights / 250.0) * smoothstep(0.45, 1.0, l) + (u.shadows / 250.0) * (1.0 - smoothstep(0.0, 0.55, l));
  x += (u.whites / 300.0) * smoothstep(0.7, 1.0, l) + (u.blacks / 300.0) * (1.0 - smoothstep(0.0, 0.3, l));
  x = (x - 0.5) * (1.0 + u.contrast / 100.0) + 0.5;
  l = luma(x);
  let s = max(x.r, max(x.g, x.b)) - min(x.r, min(x.g, x.b));
  x = vec3f(l) + (x - vec3f(l)) * (u.saturation / 100.0 + (u.vibrance / 100.0) * (1.0 - s));
  x = mix(x, x * 0.85 + 0.12, u.faded / 100.0);
  let d = (uv - 0.5) * vec2f(u.res.x / u.res.y, 1.0);
  let vig = smoothstep(u.vigMid / 100.0, u.vigMid / 100.0 + 0.05 + u.vigFeather / 100.0, length(d) * 1.3);
  if (u.vignette < 0.0) { x = x * (1.0 + u.vignette * vig * 0.33); } else { x = mix(x, vec3f(1.0), u.vignette * vig * 0.33); }
  c = vec4f(clamp(x, vec3f(0.0), vec3f(1e4)), c.a);`),

  // ---- Distort ----
  waveWarp: warp(`let a = radians(u.direction);
  let dir = vec2f(sin(a), -cos(a));
  let nrm = vec2f(-dir.y, dir.x);
  let s = dot(p, nrm) / (u.width * u.unit);
  q = p + dir * sin(s * 2.0 * PI + radians(u.phase) - u.time * u.speed * 2.0 * PI) * u.height * u.unit;`),
  twirl: warp(`let c = vec2f(u.centerX, u.centerY) * u.unit;
  let R = u.radius / 100.0 * max(u.res.x, u.res.y) * 0.5;
  var d = p - c;
  let r = length(d);
  if (r < R) { let k = 1.0 - r / R; let a = radians(u.angle) * k * k; d = vec2f(d.x * cos(a) - d.y * sin(a), d.x * sin(a) + d.y * cos(a)); }
  q = c + d;`),
  bulge: warp(`let c = vec2f(u.centerX, u.centerY) * u.unit;
  let d = p - c;
  let r = length(d) / max(1.0, u.radius * u.unit);
  if (r < 1.0 && r > 1e-3) { q = c + d * mix(1.0, pow(r, clamp(u.height * 0.6, -0.9, 3.0)), 1.0 - smoothstep(0.0, 1.0, r)); }`),
  ripple: warp(`let c = vec2f(u.centerX, u.centerY) * u.unit;
  let d = p - c;
  let r = length(d);
  let R = u.radius / 100.0 * max(u.res.x, u.res.y);
  let fall = 1.0 - smoothstep(0.0, R, r);
  if (r > 0.5) { q = p + normalize(d) * sin(r / (u.wavelength * u.unit) * 2.0 * PI - u.time * u.speed * 2.0 * PI) * u.amplitude * u.unit * fall; }`),
  cornerPin: (def) => [{
    fs: `fn fx(uv: vec2f) -> vec4f {
  let p = vec3f(pxOf(uv), 1.0);
  let q = vec3f(dot(u.h0, p), dot(u.h1, p), dot(u.h2, p));
  if (q.z <= 1e-6) { return vec4f(0.0); }
  let s = q.xy / q.z;
  if (s.x < 0.0 || s.y < 0.0 || s.x > u.res.x || s.y > u.res.y) { return vec4f(0.0); }
  return at(t_tex, s);
}`,
    uniforms: def.passes[0].uniforms,
  }],
  mirror: warp(`let c = vec2f(u.centerX, u.centerY) * u.unit;
  let a = radians(u.angle);
  let n = vec2f(cos(a), sin(a));
  let s = dot(p - c, n);
  if (s > 0.0) { q = p - 2.0 * s * n; }`),
  offset: warp('q = mod2(p - vec2f(u.shiftX, u.shiftY) * u.unit, u.res);'),
  turbulentDisplace: warp(`let s = p / (u.size * u.unit);
  let e = u.evolution / 90.0;
  let d = vec2f(fbm(s, u.complexity, e), fbm(s + vec2f(31.7, 11.3), u.complexity, e)) - 0.5;
  q = p + d * u.amount * u.unit * 2.0;`),
  displacementMap: one(`fn fx(uv: vec2f) -> vec4f {
  let p = pxOf(uv);
  let m = unp(at(t_map, p));
  let l = select(0.5, luma(m.rgb) * m.a + 0.5 * (1.0 - m.a), u.mapLayer > 0.5);
  return at(t_tex, p + (vec2f(l) - 0.5) * 2.0 * vec2f(u.maxH, u.maxV) * u.unit);
}`),
  lensDistortion: warp(`let c = u.res * 0.5;
  let R = 0.5 * length(u.res);
  let d = (p - c) / R;
  q = c + d * (1.0 + u.amount / 100.0 * dot(d, d)) * R / max(0.01, u.zoom / 100.0);`),
  autoZoom: warp(`var k = smoothstep(0.0, 1.0, clamp(u.time / max(0.05, u.duration), 0.0, 1.0));
  if (u.direction > 0.5) { k = 1.0 - k; }
  let s = 1.0 + u.amount / 100.0 * k;
  let c = vec2f(u.centerX, u.centerY) * u.unit;
  q = c + (p - c) / s;`),
  handheld: warp(`let t = u.time * u.speed;
  let off = vec2f(fbm(vec2f(t, u.seed), 3.0, 0.0) - 0.5, fbm(vec2f(u.seed + 5.0, t), 3.0, 0.0) - 0.5) * 2.0 * u.amount * u.unit;
  let rot = radians((fbm(vec2f(t * 0.7, u.seed + 11.0), 3.0, 0.0) - 0.5) * 2.0 * u.rotation);
  let c = u.res * 0.5;
  var d = (p - c) / (1.0 + u.zoom / 100.0);
  d = vec2f(d.x * cos(rot) - d.y * sin(rot), d.x * sin(rot) + d.y * cos(rot));
  q = c + d + off;`),

  // ---- Generate ----
  fill: color('c = vec4f(mix(c.rgb, u.color, u.opacity / 100.0), c.a);'),
  gradientRamp: one(`fn fx(uv: vec2f) -> vec4f {
  let p = pxOf(uv);
  let a = vec2f(u.startX, u.startY) * u.unit;
  let b = vec2f(u.endX, u.endY) * u.unit;
  let d = b - a;
  var k: f32;
  if (u.shape < 0.5) { k = dot(p - a, d) / max(1.0, dot(d, d)); }
  else if (u.shape < 1.5) { k = length(p - a) / max(1.0, length(d)); }
  else if (u.shape < 2.5) { k = fract((atan2(p.y - a.y, p.x - a.x) - atan2(d.y, d.x)) / (2.0 * PI) + 1.0); }
  else {
    let w = normalize(d + vec2f(1e-5));
    let q = p - a;
    k = (abs(dot(q, w)) + abs(dot(q, vec2f(-w.y, w.x)))) / max(1.0, length(d));
  }
  k = clamp(k, 0.0, 1.0);
  let c = unp(smp(t_tex, uv));
  var g = vec4f(mix(u.startColor, u.endColor, k), 1.0);
  if (u.useStops > 0.5) { g = smp(t_lut, vec2f(k * 0.99609 + 0.00195, 0.5)); }
  let rgb = mix(c.rgb, g.rgb, g.a);
  return pre(vec4f(mix(rgb, c.rgb, u.blend / 100.0), c.a));
}`),
  fourColorGradient: one(`fn fx(uv: vec2f) -> vec4f {
  let p = pxOf(uv);
  let e = 2.0 * 100.0 / max(1.0, u.blend);
  let w1 = 1.0 / pow(max(1.0, distance(p, vec2f(u.p1X, u.p1Y) * u.unit)), e);
  let w2 = 1.0 / pow(max(1.0, distance(p, vec2f(u.p2X, u.p2Y) * u.unit)), e);
  let w3 = 1.0 / pow(max(1.0, distance(p, vec2f(u.p3X, u.p3Y) * u.unit)), e);
  let w4 = 1.0 / pow(max(1.0, distance(p, vec2f(u.p4X, u.p4Y) * u.unit)), e);
  let g = (u.c1 * w1 + u.c2 * w2 + u.c3 * w3 + u.c4 * w4) / (w1 + w2 + w3 + w4);
  let c = unp(smp(t_tex, uv));
  let b = c.rgb;
  var r = g;
  if (u.mode > 0.5 && u.mode < 1.5) { r = b * g; }
  else if (u.mode < 2.5 && u.mode > 1.5) { r = 1.0 - (1.0 - b) * (1.0 - g); }
  else if (u.mode < 3.5 && u.mode > 2.5) { r = mix(2.0 * b * g, 1.0 - 2.0 * (1.0 - b) * (1.0 - g), step(vec3f(0.5), b)); }
  else if (u.mode > 3.5) { r = mix(b - (1.0 - 2.0 * g) * b * (1.0 - b), b + (2.0 * g - 1.0) * (sqrt(b) - b), step(vec3f(0.5), g)); }
  return pre(vec4f(mix(b, r, u.opacity / 100.0), c.a));
}`),
  fractalNoise: one(`fn fx(uv: vec2f) -> vec4f {
  let p = pxOf(uv) / u.unit;
  var n = fbm((p + vec2f(u.offsetX, u.offsetY)) / (u.scale * 0.5), u.complexity, u.evolution / 90.0);
  n = clamp((n - 0.5) * u.contrast / 100.0 * 2.0 + 0.5 + u.brightness / 100.0, 0.0, 1.0);
  if (u.invert > 0.5) { n = 1.0 - n; }
  let c = unp(smp(t_tex, uv));
  var r = vec3f(n);
  if (u.blend > 3.5) { r = c.rgb + n; }
  else if (u.blend > 2.5) { r = mix(2.0 * c.rgb * n, 1.0 - 2.0 * (1.0 - c.rgb) * (1.0 - n), step(vec3f(0.5), c.rgb)); }
  else if (u.blend > 1.5) { r = 1.0 - (1.0 - c.rgb) * (1.0 - n); }
  else if (u.blend > 0.5) { r = c.rgb * n; }
  return pre(vec4f(clamp(r, vec3f(0.0), vec3f(1.0)), c.a));
}`),
  checkerboard: one(`fn fx(uv: vec2f) -> vec4f {
  let g = floor(pxOf(uv) / (u.size * u.unit));
  let on = mod1(g.x + g.y, 2.0);
  let c = unp(smp(t_tex, uv));
  return pre(vec4f(mix(c.rgb, u.color, on * u.opacity / 100.0), c.a));
}`),
  letterbox: one(`fn fx(uv: vec2f) -> vec4f {
  let c = smp(t_tex, uv);
  let p = pxOf(uv);
  if (u.ratio <= 0.0) { return c; }
  let fr = u.res.x / u.res.y;
  let k = u.amount / 100.0;
  var bar = false;
  if (u.ratio >= fr) { let bh = (u.res.y - u.res.x / u.ratio) * 0.5 * k; bar = p.y < bh || p.y > u.res.y - bh; }
  else { let bw = (u.res.x - u.res.y * u.ratio) * 0.5 * k; bar = p.x < bw || p.x > u.res.x - bw; }
  if (bar) { return vec4f(u.color, 1.0); }
  return c;
}`),
  lightLeak: color(`let v = vec2f(uv.x, 1.0 - uv.y);
  let t = u.time * u.speed * 0.2 + u.seed * 7.13;
  let n = fbm(v * vec2f(2.0, 1.4) + vec2f(t, -t * 0.7), 4.0, t);
  let side = max(smoothstep(0.6, 0.0, v.x + 0.15 * sin(t)), 0.8 * smoothstep(0.55, 1.0, v.y + 0.1 * cos(t * 1.3)));
  let k = clamp(n * 1.7 - 0.55 + side * 0.6, 0.0, 1.0) * side * u.intensity / 100.0;
  let leak = mix(u.color1, u.color2, smoothstep(0.3, 0.8, n));
  c = vec4f(1.0 - (1.0 - c.rgb) * (1.0 - leak * k), c.a);`),
  scanlines: color(`let y = pxOf(uv).y / max(1e-3, u.unit);
  let l = 0.5 + 0.5 * sin(y / max(1.0, 1080.0 / u.count) * PI * 2.0 + u.time * u.speed * 6.0);
  var rgb = c.rgb * (1.0 - u.intensity / 100.0 * l * 0.6);
  let roll = fract((1.0 - uv.y) + u.time * u.speed * 0.1);
  rgb += smoothstep(0.97, 1.0, roll) * 0.1 * u.intensity / 100.0;
  c = vec4f(rgb, c.a);`),

  // ---- Matte & Keying ----
  refineEdge: [
    { fs: `fn fx(uv: vec2f) -> vec4f {
  let c = smp(t_tex, uv);
  let g = unp(smp(t_map, uv));
  let a = c.a;
  let I = luma(g.rgb) * g.a;
  return vec4f(I, a, I * a, I * I);
}` },
    box(H), box(V),
    { fs: `fn fx(uv: vec2f) -> vec4f {
  let m = smp(t_tex, uv);
  let varI = m.w - m.x * m.x;
  let cov = m.z - m.x * m.y;
  let a = cov / (varI + 0.0001 + u.smooth_ * u.smooth_ * 0.00002);
  let b = m.y - a * m.x;
  return vec4f(a, b, 0.0, 1.0);
}` },
    box(H), box(V),
    { fs: `fn fx(uv: vec2f) -> vec4f {
  let ab = smp(t_tex, uv);
  let cu = unp(smp(t_in, uv));
  let orig = unp(smp(t_map, uv));
  let I = luma(orig.rgb) * orig.a;
  var q = clamp(ab.x * I + ab.y, 0.0, 1.0);
  q = clamp(q + u.shift / 200.0, 0.0, 1.0);
  let k = 1.0 + u.contrast / 25.0;
  q = clamp((q - 0.5) * k + 0.5, 0.0, 1.0);
  var rgb = select(cu.rgb, orig.rgb, orig.a > 0.01);
  if (u.decontaminate > 0.5 && cu.a < 0.5 && q > 0.0) {
    var sum = vec3f(0.0); var n = 0.0;
    for (var i = -3; i <= 3; i++) {
      for (var j = -3; j <= 3; j++) {
        let s = unp(at(t_in, pxOf(uv) + vec2f(f32(i), f32(j)) * 2.0));
        if (s.a > 0.6) { sum += s.rgb; n += 1.0; }
      }
    }
    if (n > 0.0) { rgb = sum / n; }
  }
  return pre(vec4f(rgb, q));
}` },
    blur('u.feather * u.unit', H, (v, k) => v.feather * k), blur('u.feather * u.unit', V, (v, k) => v.feather * k),
  ],
  simpleChoker: one(`fn fx(uv: vec2f) -> vec4f {
  let p = pxOf(uv);
  let r = abs(u.choke) * u.unit;
  var a = smp(t_tex, uv).a;
  let n = select(6, 3, u.lite > 0.5);
  for (var i = -n; i <= n; i++) {
    for (var j = -n; j <= n; j++) {
      if (i * i + j * j > n * n) { continue; }
      let d = vec2f(f32(i), f32(j)) / f32(n) * r;
      let s = at(t_tex, p + d).a;
      a = select(max(a, s), min(a, s), u.choke > 0.0);
    }
  }
  var c = unp(smp(t_tex, uv));
  if (c.a < 0.01) { let s = unp(at(t_tex, p + vec2f(r, 0.0))); c = vec4f(s.rgb, c.a); }
  return pre(vec4f(c.rgb, a));
}`),
  keylight: one(`fn cbcr(c: vec3f) -> vec2f { return vec2f(-0.1687 * c.r - 0.3313 * c.g + 0.5 * c.b, 0.5 * c.r - 0.4187 * c.g - 0.0813 * c.b); }
fn fx(uv: vec2f) -> vec4f {
  var c = unp(smp(t_tex, uv));
  let d = distance(cbcr(c.rgb), cbcr(u.screen));
  let tol = u.tolerance / 200.0;
  let soft = max(1e-3, u.softness / 200.0);
  let a = smoothstep(tol, tol + soft, d);
  let s = u.screen;
  if (s.g >= s.r && s.g >= s.b) { c.g = mix(c.g, min(c.g, max(c.r, c.b)), u.spill / 100.0); }
  else if (s.b >= s.r) { c.b = mix(c.b, min(c.b, max(c.r, c.g)), u.spill / 100.0); }
  else { c.r = mix(c.r, min(c.r, max(c.g, c.b)), u.spill / 100.0); }
  c.a *= a;
  if (u.matte > 0.5) { return vec4f(vec3f(c.a), 1.0); }
  return pre(c);
}`),

  // ---- Stylize ----
  glow: [
    { fs: `fn fx(uv: vec2f) -> vec4f {
  let c = unp(smp(t_tex, uv));
  let k = smoothstep(u.threshold / 100.0 - 0.05, u.threshold / 100.0 + 0.05, luma(c.rgb));
  return pre(vec4f(c.rgb * u.tint, c.a * k));
}` },
    blur('u.radius * u.unit', H, (v, k) => v.radius * k), blur('u.radius * u.unit', V, (v, k) => v.radius * k),
    { fs: `fn fx(uv: vec2f) -> vec4f {
  let base = smp(t_in, uv);
  let g = smp(t_tex, uv) * u.intensity;
  return vec4f(base.rgb + g.rgb, max(base.a, min(1.0, g.a)));
}` },
  ],
  findEdges: one(`fn L(p: vec2f) -> f32 { return luma(unp(at(t_tex, p)).rgb); }
fn fx(uv: vec2f) -> vec4f {
  let p = pxOf(uv);
  let gx = L(p + vec2f(1.0, -1.0)) + 2.0 * L(p + vec2f(1.0, 0.0)) + L(p + vec2f(1.0, 1.0)) - L(p + vec2f(-1.0, -1.0)) - 2.0 * L(p + vec2f(-1.0, 0.0)) - L(p + vec2f(-1.0, 1.0));
  let gy = L(p + vec2f(-1.0, 1.0)) + 2.0 * L(p + vec2f(0.0, 1.0)) + L(p + vec2f(1.0, 1.0)) - L(p + vec2f(-1.0, -1.0)) - 2.0 * L(p + vec2f(0.0, -1.0)) - L(p + vec2f(1.0, -1.0));
  let e = clamp(length(vec2f(gx, gy)), 0.0, 1.0);
  let c = unp(at(t_tex, p));
  let r = vec3f(select(1.0 - e, e, u.invert > 0.5));
  return pre(vec4f(mix(r, c.rgb, u.blend / 100.0), c.a));
}`),
  emboss: one(`fn fx(uv: vec2f) -> vec4f {
  let p = pxOf(uv);
  let a = radians(u.direction);
  let d = vec2f(cos(a), -sin(a)) * max(1.0, u.relief * u.unit);
  let c = unp(at(t_tex, p));
  let e = 0.5 + (luma(unp(at(t_tex, p + d)).rgb) - luma(unp(at(t_tex, p - d)).rgb)) * 2.0;
  return pre(vec4f(mix(vec3f(e), c.rgb, u.blend / 100.0), c.a));
}`),
  mosaic: warp('let cell = u.res / vec2f(max(1.0, u.h), max(1.0, u.v)); q = (floor(p / cell) + 0.5) * cell;'),
  vignette: color(`let d = (uv - 0.5) * vec2f(u.res.x / u.res.y, 1.0);
  let r = length(d) / 0.8;
  let k = smoothstep(u.size / 100.0, u.size / 100.0 + max(0.01, u.softness / 100.0), r);
  c = vec4f(c.rgb * (1.0 - k * u.amount / 100.0), c.a);`),
  multiScreen: warp(`let n = max(1.0, u.tiles);
  let cell = u.res / n;
  let i = floor(p / cell);
  var f = mod2(p, cell) / cell;
  if (u.mirror > 0.5) { f = mix(f, 1.0 - f, mod2(i, vec2f(2.0))); }
  q = f * u.res;`),

  // ---- Perspective ----
  dropShadow: [
    { fs: `fn fx(uv: vec2f) -> vec4f {
  let a = radians(u.direction);
  let off = vec2f(sin(a), -cos(a)) * u.distance * u.unit;
  let al = at(t_in, pxOf(uv) - off).a * u.opacity / 100.0;
  return vec4f(u.color * al, al);
}` },
    blur('u.softness * u.unit', H, (v, k) => v.softness * k), blur('u.softness * u.unit', V, (v, k) => v.softness * k),
    { fs: `fn fx(uv: vec2f) -> vec4f {
  let s = smp(t_tex, uv);
  let c = smp(t_in, uv);
  if (u.only > 0.5) { return s; }
  return c + s * (1.0 - c.a);
}` },
  ],
  stroke: one(`fn fx(uv: vec2f) -> vec4f {
  let p = pxOf(uv);
  let c = smp(t_tex, uv);
  let r = u.size * u.unit;
  var a = c.a;
  if (r >= 0.5) {
    let n = select(24, 12, u.lite > 0.5);
    for (var i = 0; i < n; i++) {
      let t = f32(i) / f32(n) * 2.0 * PI;
      let d = vec2f(cos(t), sin(t));
      a = max(a, at(t_tex, p + d * r).a);
      a = max(a, at(t_tex, p + d * r * 0.55).a);
    }
  }
  let s = a * u.opacity / 100.0;
  let st = vec4f(u.color * s, s);
  if (u.only > 0.5) { return st * (1.0 - c.a); }
  return c + st * (1.0 - c.a);
}`),
  longShadow: one(`fn fx(uv: vec2f) -> vec4f {
  let p = pxOf(uv);
  let c = smp(t_tex, uv);
  let a = radians(u.direction);
  let d = vec2f(sin(a), -cos(a));
  let L = u.length * u.unit;
  var s = 0.0;
  let n = select(48, 24, u.lite > 0.5);
  for (var i = 1; i <= n; i++) {
    let k = f32(i) / f32(n);
    s = max(s, at(t_tex, p - d * L * k).a * (1.0 - k * u.fade / 100.0));
  }
  s *= u.opacity / 100.0;
  return c + vec4f(u.color * s, s) * (1.0 - c.a);
}`),

  // ---- Noise & Grain ----
  noise: color(`let s = floor(pxOf(uv)) + select(vec2f(0.0), floor(u.time * 30.0) * vec2f(17.0, 31.0), u.animated > 0.5);
  let n = select(vec3f(hash(s)), vec3f(hash(s), hash(s + 3.1), hash(s + 7.7)), u.color > 0.5);
  c = vec4f(mix(c.rgb, n, u.amount / 100.0), c.a);`),
  addGrain: color(`let s = pxOf(uv) / (u.size * u.unit) + select(vec2f(0.0), floor(u.time * 24.0) * vec2f(13.0, 7.0), u.animated > 0.5);
  let g = vnoise(s) - 0.5;
  let l = luma(c.rgb);
  c = vec4f(c.rgb + g * u.intensity * 0.35 * (1.0 - abs(l - 0.5)), c.a);`),

  // ---- Transition ----
  linearWipe: one(`fn fx(uv: vec2f) -> vec4f {
  let a = radians(u.angle);
  let d = vec2f(sin(a), -cos(a));
  let p = pxOf(uv) - u.res * 0.5;
  let span = abs(d.x) * u.res.x + abs(d.y) * u.res.y;
  let s = dot(p, d) / span + 0.5;
  let f = max(1e-3, u.feather * u.unit / span);
  let k = u.completion / 100.0 * (1.0 + f);
  return smp(t_tex, uv) * smoothstep(k - f, k, s);
}`),
  radialWipe: one(`fn fx(uv: vec2f) -> vec4f {
  let d = pxOf(uv) - vec2f(u.centerX, u.centerY) * u.unit;
  let a = fract((atan2(d.x, -d.y) - radians(u.start)) / (2.0 * PI));
  let f = max(1e-3, u.feather / 360.0);
  let k = u.completion / 100.0 * (1.0 + f);
  return smp(t_tex, uv) * smoothstep(k - f, k, a);
}`),
  venetianBlinds: one(`fn fx(uv: vec2f) -> vec4f {
  let a = radians(u.direction);
  let s = fract(dot(pxOf(uv), vec2f(cos(a), sin(a))) / (u.width * u.unit));
  let f = max(1e-3, u.feather / max(1.0, u.width));
  let k = u.completion / 100.0 * (1.0 + f);
  return smp(t_tex, uv) * smoothstep(k - f, k, s);
}`),
};

/** Give each effect definition its WGSL passes (and Puppet the WebGPU mesh path). */
export function attachWgsl(defs) {
  for (const def of defs) {
    const w = WGSL_EFFECTS[def.type];
    if (w && !def.wgsl) def.wgsl = typeof w === 'function' ? w(def) : w;
    if (def.mesh) def.wgslMesh = true;
  }
}
