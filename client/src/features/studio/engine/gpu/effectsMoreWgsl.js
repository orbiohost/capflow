/*
 * The WGSL twins of gfx/effectsMore.js (phase 4 effects), by effect type, written as in
 * gpu/effectsWgsl.js. Each must give the GLSL version's numbers (Lab > GPU parity, 45 dB).
 */
import { H, V, blur, color, one, warp } from './wgslKit';

const VORO = /* wgsl */ `fn voro(x: vec2f, evo: f32, seed: f32) -> vec4f {
  let i = floor(x);
  let f = fract(x);
  var d1 = 8.0; var d2 = 8.0; var id = 0.0;
  for (var yy = -1; yy <= 1; yy++) {
    for (var xx = -1; xx <= 1; xx++) {
      let g = vec2f(f32(xx), f32(yy));
      let cell = i + g + seed;
      let ofs = 0.5 + 0.5 * sin(evo + 6.2831 * vec2f(hash(cell), hash(cell + 19.19)));
      let r = g + ofs - f;
      let d = dot(r, r);
      if (d < d1) { d2 = d1; d1 = d; id = hash(cell + 7.7); } else if (d < d2) { d2 = d; }
    }
  }
  return vec4f(sqrt(d1), sqrt(d2), id, 0.0);
}`;

const BLEND = /* wgsl */ `fn blendN(b: vec3f, n: f32, mode: f32) -> vec3f {
  if (mode > 3.5) { return b + n; }
  if (mode > 2.5) { return mix(2.0 * b * n, 1.0 - 2.0 * (1.0 - b) * (1.0 - n), step(vec3f(0.5), b)); }
  if (mode > 1.5) { return 1.0 - (1.0 - b) * (1.0 - n); }
  if (mode > 0.5) { return b * n; }
  return vec3f(n);
}`;

const glowAdd = { fs: `fn fx(uv: vec2f) -> vec4f {
  let base = smp(t_in, uv);
  let g = smp(t_tex, uv) * u.intensity;
  return vec4f(base.rgb + g.rgb, max(base.a, min(1.0, g.a)));
}` };

export const MORE_WGSL = {
  // ---- Distort ----
  polarCoordinates: warp(`let c = u.res * 0.5;
  let R = min(u.res.x, u.res.y) * 0.5;
  var r: vec2f;
  if (u.kind < 0.5) { let d = p - c; r = vec2f(fract(atan2(d.x, -d.y) / (2.0 * PI)) * u.res.x, length(d) / R * u.res.y); }
  else { let a = p.x / u.res.x * 2.0 * PI; r = c + vec2f(sin(a), -cos(a)) * p.y / u.res.y * R; }
  q = mix(p, r, u.interp / 100.0);`),
  spherize: warp(`let c = vec2f(u.centerX, u.centerY) * u.unit;
  let d = p - c;
  let r = length(d) / max(1.0, u.radius * u.unit);
  if (r < 1.0 && r > 1e-4) {
    let k = u.amount / 100.0;
    let s = select(mix(r, sqrt(r * (2.0 - r)), -k), mix(r, 1.0 - sqrt(1.0 - r * r), k), k >= 0.0);
    q = c + d / r * s;
  }`),
  kaleidoscope: warp(`let c = vec2f(u.centerX, u.centerY) * u.unit;
  let d = p - c;
  let seg = 2.0 * PI / max(2.0, floor(u.segments));
  var a = mod1(atan2(d.y, d.x) - radians(u.angle), seg);
  a = min(a, seg - a) + radians(u.angle);
  q = c + vec2f(cos(a), sin(a)) * length(d);`),

  // ---- Light ----
  chromaticAberration: one(`fn fx(uv: vec2f) -> vec4f {
  let p = pxOf(uv);
  let a = radians(u.angle);
  let off = select(vec2f(cos(a), sin(a)) * u.amount * u.unit, (p - u.res * 0.5) / (0.5 * length(u.res)) * u.amount * u.unit, u.kind < 0.5);
  let r = at(t_tex, p + off);
  let g = at(t_tex, p);
  let b = at(t_tex, p - off);
  return vec4f(r.r, g.g, b.b, max(g.a, max(r.a, b.a)));
}`),
  lightRays: one(`fn fx(uv: vec2f) -> vec4f {
  let p = pxOf(uv);
  let d = vec2f(u.centerX, u.centerY) * u.unit - p;
  let n = select(64, 32, u.lite > 0.5);
  let th = u.threshold / 100.0;
  var sum = vec3f(0.0); var wsum = 0.0;
  for (var i = 0; i < n; i++) {
    let k = f32(i) / f32(n);
    let s = unp(at(t_tex, p + d * k * u.length / 100.0));
    let w = 1.0 - k;
    sum += s.rgb * smoothstep(th - 0.1, th + 0.1, luma(s.rgb)) * s.a * w;
    wsum += w;
  }
  let rays = sum / wsum * u.intensity * u.tint;
  let base = smp(t_tex, uv);
  return vec4f(base.rgb + rays, max(base.a, min(1.0, max(rays.r, max(rays.g, rays.b)))));
}`),
  anamorphic: [
    { fs: `fn fx(uv: vec2f) -> vec4f {
  let c = unp(smp(t_tex, uv));
  let k = smoothstep(u.threshold / 100.0 - 0.05, u.threshold / 100.0 + 0.05, luma(c.rgb));
  return pre(vec4f(c.rgb * u.tint, c.a * k));
}` },
    blur('u.length * u.unit', H, (v, k) => v.length * k),
    glowAdd,
  ],

  // ---- Stylize ----
  halftone: one(`fn ink(p: vec2f, s: f32, a: f32, ch: i32) -> f32 {
  let r = vec2f(cos(a) * p.x + sin(a) * p.y, -sin(a) * p.x + cos(a) * p.y);
  let cell = (floor(r / s) + 0.5) * s;
  let back = vec2f(cos(a) * cell.x - sin(a) * cell.y, sin(a) * cell.x + cos(a) * cell.y);
  let c = unp(at(t_tex, back)).rgb;
  var v = luma(c);
  if (ch == 0) { v = c.r; } else if (ch == 1) { v = c.g; } else if (ch == 2) { v = c.b; }
  let rad = sqrt(clamp(1.0 - v, 0.0, 1.0)) * s * 0.7071;
  return 1.0 - smoothstep(rad - 0.75, rad + 0.75, length(r - cell));
}
fn fx(uv: vec2f) -> vec4f {
  let p = pxOf(uv);
  let s = max(2.0, u.size * u.unit);
  let a = radians(u.angle);
  let c = unp(smp(t_tex, uv));
  var h: vec3f;
  if (u.kind < 0.5) { h = vec3f(1.0 - ink(p, s, a, 3)); }
  else { h = vec3f(1.0 - ink(p, s, a + 0.2618, 0), 1.0 - ink(p, s, a + 1.309, 1), 1.0 - ink(p, s, a, 2)); }
  return pre(vec4f(mix(h, c.rgb, u.blend / 100.0), c.a));
}`),
  glitch: one(`fn fx(uv: vec2f) -> vec4f {
  let p = pxOf(uv);
  let t = floor(u.time * u.speed) + u.seed * 13.0;
  let row = floor(p.y / max(1.0, u.blocks * u.unit));
  let k = u.amount / 100.0;
  let on = step(1.0 - k * 0.6, hash(vec2f(row, t)));
  let q = p + vec2f((hash(vec2f(row, t + 7.0)) - 0.5) * k * 0.3 * u.res.x * on, 0.0);
  let sp = u.split * u.unit * (0.4 + 0.6 * on);
  let r = at(t_tex, q + vec2f(sp, 0.0));
  let g = at(t_tex, q);
  let b = at(t_tex, q - vec2f(sp, 0.0));
  return vec4f(r.r, g.g, b.b, max(g.a, max(r.a, b.a)));
}`),
  oilPaint: one(`fn fx(uv: vec2f) -> vec4f {
  let p = pxOf(uv);
  let n = select(5, 3, u.lite > 0.5);
  let st = max(1.0, u.radius * u.unit) / f32(n);
  let N = f32((n + 1) * (n + 1));
  var best = vec3f(0.0); var bestV = 1e9;
  for (var k = 0; k < 4; k++) {
    let sg = vec2f(select(-1.0, 1.0, k == 1 || k == 3), select(-1.0, 1.0, k >= 2));
    var m = vec3f(0.0); var s2 = vec3f(0.0);
    for (var j = 0; j <= n; j++) {
      for (var i = 0; i <= n; i++) {
        let c = unp(at(t_tex, p + vec2f(f32(i), f32(j)) * st * sg)).rgb;
        m += c; s2 += c * c;
      }
    }
    m /= N;
    let v3 = s2 / N - m * m;
    let v = v3.r + v3.g + v3.b;
    if (v < bestV) { bestV = v; best = m; }
  }
  return pre(vec4f(best, smp(t_tex, uv).a));
}`),
  cartoon: one(`fn L(p: vec2f) -> f32 { return luma(unp(at(t_tex, p)).rgb); }
fn fx(uv: vec2f) -> vec4f {
  let p = pxOf(uv);
  let w = max(0.5, u.width * u.unit);
  let gx = L(p + vec2f(w, -w)) + 2.0 * L(p + vec2f(w, 0.0)) + L(p + vec2f(w, w)) - L(p + vec2f(-w, -w)) - 2.0 * L(p + vec2f(-w, 0.0)) - L(p + vec2f(-w, w));
  let gy = L(p + vec2f(-w, w)) + 2.0 * L(p + vec2f(0.0, w)) + L(p + vec2f(w, w)) - L(p + vec2f(-w, -w)) - 2.0 * L(p + vec2f(0.0, -w)) - L(p + vec2f(w, -w));
  let e = smoothstep(0.2, 0.6, length(vec2f(gx, gy)));
  let c = unp(at(t_tex, p));
  let n = max(2.0, floor(u.levels));
  let v = max(c.r, max(c.g, c.b));
  let rgb = c.rgb * (floor(v * n + 0.5) / n / max(v, 1e-4)) * (1.0 - e * u.edges / 100.0);
  return pre(vec4f(clamp(rgb, vec3f(0.0), vec3f(1.0)), c.a));
}`),
  dither: one(`fn fx(uv: vec2f) -> vec4f {
  let s = max(1.0, u.scale * u.unit);
  let cp = floor(pxOf(uv) / s);
  let c = unp(at(t_tex, (cp + 0.5) * s));
  let x0 = mod1(cp.x, 2.0); let y0 = mod1(cp.y, 2.0);
  let x1 = mod1(floor(cp.x / 2.0), 2.0); let y1 = mod1(floor(cp.y / 2.0), 2.0);
  let b = (4.0 * (2.0 * abs(x0 - y0) + y0) + 2.0 * abs(x1 - y1) + y1 + 0.5) / 16.0;
  let v = select(c.rgb, vec3f(luma(c.rgb)), u.mono > 0.5);
  let n = max(1.0, floor(u.levels) - 1.0);
  return pre(vec4f(clamp(floor(v * n + b) / n, vec3f(0.0), vec3f(1.0)), c.a));
}`),

  // ---- Color ----
  channelMixer: color(`let x = c.rgb;
  c = vec4f(vec3f(dot(x, vec3f(u.rr, u.rg, u.rb)) + u.rc, dot(x, vec3f(u.gr, u.gg, u.gb)) + u.gc, dot(x, vec3f(u.br, u.bg, u.bb)) + u.bc) / 100.0, c.a);
  if (u.mono > 0.5) { c = vec4f(vec3f(c.r), c.a); }`),
  colorBalance: color(`let l = luma(c.rgb);
  let sh = 1.0 - smoothstep(0.0, 0.5, l);
  let hi = smoothstep(0.5, 1.0, l);
  let mi = 1.0 - sh - hi;
  var x = c.rgb + (vec3f(u.sR, u.sG, u.sB) * sh + vec3f(u.mR, u.mG, u.mB) * mi + vec3f(u.hR, u.hG, u.hB) * hi) / 200.0;
  if (u.preserve > 0.5) { x += l - luma(x); }
  c = vec4f(x, c.a);`),
  changeColor: color(`var h = rgb2hsv(c.rgb);
  let t = rgb2hsv(u.pick);
  var dh = abs(h.x - t.x);
  dh = min(dh, 1.0 - dh);
  let m = (1.0 - smoothstep(u.tolerance / 200.0, u.tolerance / 200.0 + max(1e-3, u.softness / 200.0), dh)) * smoothstep(0.04, 0.15, h.y);
  if (u.matte > 0.5) { c = vec4f(vec3f(m), c.a); }
  else {
    h.x = fract(h.x + u.hue / 360.0 * m);
    h.y = clamp(h.y * (1.0 + u.saturation / 100.0 * m), 0.0, 1.0);
    let rgb = hsv2rgb(h);
    c = vec4f(select(rgb * (1.0 + u.lightness / 100.0 * m), mix(rgb, vec3f(1.0), u.lightness / 100.0 * m), u.lightness > 0.0), c.a);
  }`),

  // ---- Keying ----
  linearColorKey: one(`fn cbcr(c: vec3f) -> vec2f { return vec2f(-0.1687 * c.r - 0.3313 * c.g + 0.5 * c.b, 0.5 * c.r - 0.4187 * c.g - 0.0813 * c.b); }
fn fx(uv: vec2f) -> vec4f {
  var c = unp(smp(t_tex, uv));
  var d: f32;
  if (u.space < 0.5) { d = distance(c.rgb, u.key) / 1.732; }
  else if (u.space < 1.5) {
    let h = rgb2hsv(c.rgb);
    let k = rgb2hsv(u.key);
    let dh = abs(h.x - k.x);
    d = mix(1.0, min(dh, 1.0 - dh) * 2.0, smoothstep(0.05, 0.2, h.y));
  } else { d = distance(cbcr(c.rgb), cbcr(u.key)) * 1.5; }
  let tol = u.tolerance / 100.0;
  c.a *= smoothstep(tol, tol + max(1e-3, u.softness / 100.0), d);
  return select(pre(c), vec4f(vec3f(c.a), 1.0), u.matte > 0.5);
}`),
  spillSuppressor: color(`let k = u.amount / 100.0;
  if (u.key.g >= u.key.r && u.key.g >= u.key.b) { c.g = mix(c.g, min(c.g, max(c.r, c.b)), k); }
  else if (u.key.b >= u.key.r) { c.b = mix(c.b, min(c.b, max(c.r, c.g)), k); }
  else { c.r = mix(c.r, min(c.r, max(c.g, c.b)), k); }`),

  // ---- Transition ----
  iris: one(`fn metric(d: vec2f) -> f32 {
  let a = abs(d);
  if (u.shape < 0.5) { return length(a); }
  if (u.shape < 1.5) { return a.x + a.y; }
  return max(a.x, a.y);
}
fn fx(uv: vec2f) -> vec4f {
  let c = vec2f(u.centerX, u.centerY) * u.unit;
  let R = max(max(metric(c), metric(c - vec2f(u.res.x, 0.0))), max(metric(c - vec2f(0.0, u.res.y)), metric(c - u.res)));
  let r = metric(pxOf(uv) - c);
  let f = max(1e-3, u.feather * u.unit);
  let t = u.completion / 100.0;
  let vis = select(1.0 - smoothstep((1.0 - t) * (R + f) - f, (1.0 - t) * (R + f), r), smoothstep(t * (R + f) - f, t * (R + f), r), u.invert > 0.5);
  return smp(t_tex, uv) * vis;
}`),
  blockDissolve: one(`fn fx(uv: vec2f) -> vec4f {
  let cell = floor(pxOf(uv) / max(vec2f(1.0), vec2f(u.width, u.height) * u.unit));
  return smp(t_tex, uv) * step(u.completion / 100.0, hash(cell + u.seed * 7.31));
}`),
  gradientWipe: one(`fn fx(uv: vec2f) -> vec4f {
  let m = unp(select(smp(t_tex, uv), smp(t_map, uv), u.mapLayer > 0.5));
  var g = luma(m.rgb);
  if (u.invert > 0.5) { g = 1.0 - g; }
  let s = max(1e-3, u.softness / 100.0);
  let k = u.completion / 100.0 * (1.0 + s);
  return smp(t_tex, uv) * smoothstep(k - s, k, g);
}`),

  // ---- Generate ----
  cellPattern: one(`${VORO}
${BLEND}
fn fx(uv: vec2f) -> vec4f {
  let v = voro(pxOf(uv) / u.unit / max(1.0, u.size), radians(u.evolution), u.seed);
  var n = v.z;
  if (u.kind < 0.5) { n = clamp(v.x, 0.0, 1.0); } else if (u.kind < 1.5) { n = clamp((v.y - v.x) * 2.0, 0.0, 1.0); }
  n = clamp((n - 0.5) * u.contrast / 100.0 + 0.5 + u.brightness / 100.0, 0.0, 1.0);
  if (u.invert > 0.5) { n = 1.0 - n; }
  let c = unp(smp(t_tex, uv));
  return pre(vec4f(clamp(blendN(c.rgb, n, u.blend), vec3f(0.0), vec3f(1.0)), c.a));
}`),
  grid: one(`fn fx(uv: vec2f) -> vec4f {
  let d0 = pxOf(uv) - vec2f(u.anchorX, u.anchorY) * u.unit;
  let a = radians(u.angle);
  let d = vec2f(cos(a) * d0.x + sin(a) * d0.y, -sin(a) * d0.x + cos(a) * d0.y);
  let s = max(1.0, u.size * u.unit);
  let g = abs(mod2(d + s * 0.5, vec2f(s)) - s * 0.5);
  let hw = u.border * u.unit * 0.5;
  let k = (1.0 - smoothstep(hw - 0.5, hw + 0.5, min(g.x, g.y))) * clamp(u.border * u.unit, 0.0, 1.0) * u.opacity / 100.0;
  let base = select(smp(t_tex, uv), vec4f(0.0), u.only > 0.5);
  return base * (1.0 - k) + vec4f(u.color * k, k);
}`),
  radioWaves: one(`fn fx(uv: vec2f) -> vec4f {
  let r = length(pxOf(uv) / u.unit - vec2f(u.centerX, u.centerY));
  let period = 1.0 / max(0.05, u.frequency);
  var a = 0.0;
  for (var i = 0; i < 64; i++) {
    let age = mod1(u.time, period) + f32(i) * period;
    if (age > u.life || age > u.time + 1e-4) { break; }
    let ring = 1.0 - smoothstep(u.width * 0.5 - 0.5, u.width * 0.5 + 0.5, abs(r - age * u.speed));
    a = max(a, ring * (1.0 - age / u.life));
  }
  a *= u.opacity / 100.0;
  let base = select(smp(t_tex, uv), vec4f(0.0), u.only > 0.5);
  return base * (1.0 - a) + vec4f(u.color * a, a);
}`),
  caustics: color(`let x = pxOf(uv) / max(1.0, u.scale * u.unit);
  let t = u.time * u.speed;
  let a = voro(x + vec2f(t * 0.05, 0.0), t * 1.3, u.seed);
  let b = voro(x * 1.7 + vec2f(3.1 - t * 0.04, 3.1 + t * 0.03), t * 1.7, u.seed + 41.0);
  let k = pow(1.0 - smoothstep(0.0, 0.18, a.y - a.x), 3.0) + 0.6 * pow(1.0 - smoothstep(0.0, 0.15, b.y - b.x), 3.0);
  c = vec4f(c.rgb + u.color * k * u.intensity / 100.0, c.a);`, VORO),
  // ---- batch 2 ----
  bloom: [
    { fs: `fn fx(uv: vec2f) -> vec4f {
  let c = unp(smp(t_tex, uv));
  let t = u.threshold / 100.0;
  let s = max(0.01, u.knee / 200.0);
  return pre(vec4f(c.rgb * u.tint, c.a * smoothstep(t - s, t + s, luma(c.rgb))));
}` },
    blur('u.radius * u.unit', H, (v, k) => v.radius * k), blur('u.radius * u.unit', V, (v, k) => v.radius * k),
    { fs: `fn fx(uv: vec2f) -> vec4f {
  let b = smp(t_in, uv);
  let g = clamp(smp(t_tex, uv) * u.intensity, vec4f(0.0), vec4f(1.0));
  return b + g - b * g;
}` },
  ],
  lensFlare: one(`fn fx(uv: vec2f) -> vec4f {
  let p = pxOf(uv);
  let L = vec2f(u.centerX, u.centerY) * u.unit;
  let D = length(u.res);
  let d = (p - L) / D;
  let r = length(d);
  let blades = select(select(8.0, 5.0, u.kind < 1.5), 6.0, u.kind < 0.5);
  let spread = select(select(1.3, 0.7, u.kind < 1.5), 1.0, u.kind < 0.5);
  var f = vec3f(1.0, 0.92, 0.8) * (exp(-r * r * 900.0) * 1.2 + exp(-r * 30.0) * 0.3);
  f += vec3f(1.0, 0.95, 0.9) * pow(max(0.0, 0.5 + 0.5 * cos(atan2(d.y, d.x + 1e-6) * blades * 2.0)), 60.0) * exp(-r * 9.0) * 0.5;
  let h = (r - 0.16 * spread) * 45.0;
  f += hsv2rgb(vec3f(fract(r * 4.0 + 0.6), 0.55, 1.0)) * exp(-h * h) * 0.18;
  let axis = u.res * 0.5 - L;
  for (var i = 0; i < 6; i++) {
    let fi = f32(i);
    let size = (0.012 + 0.03 * fract(fi * 0.618 + 0.3)) * spread;
    let dist = length(p - (L + axis * (0.35 + fi * 0.38) * spread)) / D;
    f += hsv2rgb(vec3f(fract(0.08 + fi * 0.17), 0.5, 1.0)) * (1.0 - smoothstep(size * 0.75, size, dist)) * (0.05 + 0.04 * fract(fi * 0.37));
  }
  f = clamp(f * u.tint * u.brightness / 100.0, vec3f(0.0), vec3f(1.0));
  let b = smp(t_tex, uv);
  let fa = max(f.r, max(f.g, f.b));
  return mix(vec4f(b.rgb + f - b.rgb * f, b.a + fa - b.a * fa), b, u.blend / 100.0);
}`),
  edgeGlow: [
    { fs: `fn L(p: vec2f) -> f32 { return luma(at(t_tex, p).rgb); }
fn fx(uv: vec2f) -> vec4f {
  let p = pxOf(uv);
  let gx = L(p + vec2f(1.0, -1.0)) + 2.0 * L(p + vec2f(1.0, 0.0)) + L(p + vec2f(1.0, 1.0)) - L(p + vec2f(-1.0, -1.0)) - 2.0 * L(p + vec2f(-1.0, 0.0)) - L(p + vec2f(-1.0, 1.0));
  let gy = L(p + vec2f(-1.0, 1.0)) + 2.0 * L(p + vec2f(0.0, 1.0)) + L(p + vec2f(1.0, 1.0)) - L(p + vec2f(-1.0, -1.0)) - 2.0 * L(p + vec2f(0.0, -1.0)) - L(p + vec2f(1.0, -1.0));
  let e = smoothstep(u.threshold / 100.0, u.threshold / 100.0 + 0.2, length(vec2f(gx, gy)));
  let c = select(u.color, hsv2rgb(vec3f(atan2(gy, gx + 1e-6) / (2.0 * PI) + 0.5, 0.85, 1.0)), u.rainbow > 0.5);
  return vec4f(c * e, e);
}` },
    blur('u.radius * u.unit', H, (v, k) => v.radius * k), blur('u.radius * u.unit', V, (v, k) => v.radius * k),
    glowAdd,
  ],
  ascii: one(`fn fx(uv: vec2f) -> vec4f {
  var glyph = array<i32, 10>(0, 6, 24672, 3840, 61680, 20032, 675402, 390645, 599625, 1022863);
  let s = max(4.0, u.size * u.unit);
  let cs = vec2f(s * 0.75, s);
  let p = pxOf(uv);
  let cell = floor(p / cs + 1e-3);
  let c = unp(at(t_tex, (cell + 0.5) * cs));
  let f = (p - cell * cs) / cs;
  let cx = i32(floor(f.x * 5.0 + 1e-3));
  let cy = i32(floor(f.y * 6.0 + 1e-3));
  let lv = i32(clamp(luma(c.rgb), 0.0, 0.999) * 10.0);
  var bit = 0.0;
  if (cx < 4 && cy < 5) { bit = f32((glyph[lv] >> u32((4 - cy) * 4 + (3 - cx))) & 1); }
  var ink = vec3f(1.0);
  if (u.kind < 0.5) { ink = c.rgb; } else if (u.kind < 1.5) { ink = vec3f(0.25, 1.0, 0.45); }
  return pre(vec4f(ink * bit, c.a));
}`),
  colorRange: one(`fn cbcr(c: vec3f) -> vec2f { return vec2f(-0.1687 * c.r - 0.3313 * c.g + 0.5 * c.b, 0.5 * c.r - 0.4187 * c.g - 0.0813 * c.b); }
fn inR(v: f32, lo: f32, hi: f32, f: f32) -> f32 { return smoothstep(lo - f, lo, v) * (1.0 - smoothstep(hi, hi + f, v)); }
fn fx(uv: vec2f) -> vec4f {
  var c = unp(smp(t_tex, uv));
  let v = select(c.rgb, vec3f(luma(c.rgb), cbcr(c.rgb) + 0.5), u.space < 0.5);
  let f = max(1e-3, u.fuzz / 100.0);
  let k = inR(v.x, u.minA / 100.0, u.maxA / 100.0, f) * inR(v.y, u.minB / 100.0, u.maxB / 100.0, f) * inR(v.z, u.minC / 100.0, u.maxC / 100.0, f);
  c.a *= select(1.0 - k, k, u.invert > 0.5);
  return select(pre(c), vec4f(vec3f(c.a), 1.0), u.matte > 0.5);
}`),
  differenceMatte: one(`fn fx(uv: vec2f) -> vec4f {
  var c = unp(smp(t_tex, uv));
  let m = unp(smp(t_map, uv));
  let d = select(1.0, distance(c.rgb, m.rgb) / 1.732 + (1.0 - m.a), u.mapLayer > 0.5);
  let tol = u.tolerance / 100.0;
  c.a *= smoothstep(tol, tol + max(1e-3, u.softness / 100.0), d);
  return select(pre(c), vec4f(vec3f(c.a), 1.0), u.matte > 0.5);
}`),
  matteChoker: [
    blur('u.soften * u.unit', H, (v, k) => v.soften * k), blur('u.soften * u.unit', V, (v, k) => v.soften * k),
    { fs: `fn fx(uv: vec2f) -> vec4f {
  let b = smp(t_tex, uv);
  let c = unp(smp(t_in, uv));
  let t = 0.5 + u.choke / 200.0;
  let s = max(0.005, u.gray / 200.0);
  return pre(vec4f(select(unp(b).rgb, c.rgb, c.a > 0.01), smoothstep(t - s, t + s, b.a)));
}` },
  ],
  filmLook: [
    { fs: `fn fx(uv: vec2f) -> vec4f {
  let c = unp(smp(t_tex, uv));
  let k = smoothstep(0.65, 1.0, luma(c.rgb)) * c.a;
  return vec4f(vec3f(1.0, 0.3, 0.08) * k, k);
}` },
    blur('u.size * u.unit', H, (v, k) => v.size * k), blur('u.size * u.unit', V, (v, k) => v.size * k),
    { fs: `fn fx(uv: vec2f) -> vec4f {
  let c = unp(smp(t_in, uv));
  if (c.a <= 0.0) { return vec4f(0.0); }
  var x = clamp(c.rgb, vec3f(0.0), vec3f(1.0));
  var look = mix(x, x * x * (3.0 - 2.0 * x), 0.6);
  if (u.stock > 0.5 && u.stock < 1.5) { look = look * vec3f(1.06, 1.0, 0.9) + vec3f(0.02, 0.01, 0.0); }
  else if (u.stock > 1.5 && u.stock < 2.5) { look = look * vec3f(0.94, 1.02, 1.06) + vec3f(0.0, 0.01, 0.02); }
  else if (u.stock > 2.5) { look = mix(look, vec3f(luma(look)), 0.55); look = (look - 0.5) * 1.25 + 0.5; }
  x = mix(x, look, u.strength / 100.0) + smp(t_tex, uv).rgb * u.halation / 100.0 * 1.5;
  let l = luma(x);
  let gp = pxOf(uv) / (u.grainSize * u.unit) + floor(u.time * 24.0) * vec2f(13.0, 7.0);
  x += (vnoise(gp) - 0.5) * u.grain / 100.0 * 0.35 * (1.0 - abs(l - 0.5));
  return pre(vec4f(clamp(x, vec3f(0.0), vec3f(1.0)), c.a));
}` },
  ],
  // ---- batch 3 ----
  autoLevels: (def) => [{ uniforms: def.passes[0].uniforms, fs: `fn fx(uv: vec2f) -> vec4f {
  let c = unp(smp(t_tex, uv));
  if (c.a <= 0.0) { return vec4f(0.0); }
  let x = (c.rgb - u.lo) / max(u.hi - u.lo, vec3f(0.02));
  return pre(vec4f(clamp(mix(x, c.rgb, u.blend / 100.0), vec3f(0.0), vec3f(1.0)), c.a));
}` }],
  audioSpectrum: (def) => [{ uniforms: def.passes[0].uniforms, fs: `fn band(i: f32) -> f32 { return smp(t_lut, vec2f((i + 0.5) / 256.0, 0.5)).r; }
fn lineH(s: f32, n: f32) -> f32 { let x = clamp(s * n - 0.5, 0.0, n - 1.0); return mix(band(floor(x)), band(min(n - 1.0, floor(x) + 1.0)), fract(x)); }
fn fx(uv: vec2f) -> vec4f {
  let A = vec2f(u.startX, u.startY) * u.unit;
  let B = vec2f(u.endX, u.endY) * u.unit;
  let L = max(1.0, length(B - A));
  let dir = (B - A) / L;
  let nrm = vec2f(dir.y, -dir.x);
  let d = pxOf(uv) - A;
  let s = dot(d, dir) / L;
  let h = dot(d, nrm);
  let n = max(1.0, u.n);
  let Hmax = u.height * u.unit;
  var hh = -h;
  if (u.side < 0.5) { hh = h; } else if (u.side < 1.5) { hh = abs(h) * 2.0; }
  var k = 0.0;
  if (s >= 0.0 && s < 1.0) {
    if (u.display < 0.5) {
      let H = band(floor(s * n)) * Hmax;
      let aa = 0.5 * n / L;
      let w = u.fill / 200.0;
      k = (1.0 - smoothstep(w - aa, w + aa, abs(fract(s * n) - 0.5))) * smoothstep(-0.5, 0.5, hh) * (1.0 - smoothstep(H - 0.5, H + 0.5, hh)) * clamp(H, 0.0, 1.0);
    } else {
      let H = lineH(s, n) * Hmax;
      let Hn = lineH(s + 1.0 / L, n) * Hmax;
      let t = u.thickness * u.unit * 0.5;
      let lo = min(H, Hn) - t;
      let hi = max(H, Hn) + t;
      k = smoothstep(lo - 0.5, lo + 0.5, hh) * (1.0 - smoothstep(hi - 0.5, hi + 0.5, hh));
    }
  }
  let c = mix(u.color, u.color2, clamp(hh / max(1.0, Hmax), 0.0, 1.0));
  let base = select(smp(t_tex, uv), vec4f(0.0), u.only > 0.5);
  return base * (1.0 - k) + vec4f(c * k, k);
}` }],
  audioWaveform: one(`fn fx(uv: vec2f) -> vec4f {
  let A = vec2f(u.startX, u.startY) * u.unit;
  let B = vec2f(u.endX, u.endY) * u.unit;
  let L = max(1.0, length(B - A));
  let dir = (B - A) / L;
  let nrm = vec2f(dir.y, -dir.x);
  let d = pxOf(uv) - A;
  let s = dot(d, dir) / L;
  let h = dot(d, nrm);
  var k = 0.0;
  if (s >= 0.0 && s < 1.0) {
    let w = smp(t_lut, vec2f((s * 255.0 + 0.5) / 256.0, 0.5));
    let Hmax = u.height * u.unit;
    let t = u.thickness * u.unit * 0.5;
    let mn = (w.r * 2.0 - 1.0) * Hmax;
    let mx = (w.g * 2.0 - 1.0) * Hmax;
    if (u.display < 0.5) {
      let lo = min(mn, -t);
      let hi = max(mx, t);
      k = smoothstep(lo - 0.5, lo + 0.5, h) * (1.0 - smoothstep(hi - 0.5, hi + 0.5, h));
    } else {
      let wn = smp(t_lut, vec2f(((s + 1.0 / L) * 255.0 + 0.5) / 256.0, 0.5));
      let m0 = (w.r + w.g - 1.0) * Hmax;
      let m1 = (wn.r + wn.g - 1.0) * Hmax;
      let lo = min(m0, m1) - t;
      let hi = max(m0, m1) + t;
      k = smoothstep(lo - 0.5, lo + 0.5, h) * (1.0 - smoothstep(hi - 0.5, hi + 0.5, h));
    }
  }
  let base = select(smp(t_tex, uv), vec4f(0.0), u.only > 0.5);
  return base * (1.0 - k) + vec4f(u.color * k, k);
}`),
  // ---- batch 4 ----
  keyCleaner: [
    blur('u.radius * u.unit', H, (v, k) => v.radius * k), blur('u.radius * u.unit', V, (v, k) => v.radius * k),
    { fs: `fn fx(uv: vec2f) -> vec4f {
  let c = unp(smp(t_in, uv));
  let b = smp(t_tex, uv);
  let e = clamp(4.0 * b.a * (1.0 - b.a), 0.0, 1.0);
  let w = 0.5 - 0.49 * u.contrast / 100.0;
  let a = mix(c.a, smoothstep(0.5 - w, 0.5 + w, b.a), e * u.strength / 100.0);
  return pre(vec4f(select(unp(b).rgb, c.rgb, c.a > 0.02), a));
}` },
  ],
  rain: one(`fn drops(p: vec2f, scale: f32, spd: f32, seed: f32) -> f32 {
  let cw = 14.0 * scale * u.unit;
  let len = max(4.0, u.length * u.unit * scale);
  let ch = len * 3.0;
  let q = p + vec2f(0.0, u.time * u.speed * spd * u.unit);
  let cell = floor(q / vec2f(cw, ch));
  let f = q - cell * vec2f(cw, ch);
  if (hash(cell + seed) > u.amount / 100.0) { return 0.0; }
  let x = (0.15 + 0.7 * hash(cell + seed + 17.3)) * cw;
  let t = (f.y - hash(cell + seed + 41.9) * ch * 0.66) / len;
  let w = max(0.5, u.width * u.unit * scale);
  return (1.0 - smoothstep(w * 0.5 - 0.5, w * 0.5 + 0.5, abs(f.x - x))) * smoothstep(0.0, 0.2, t) * (1.0 - smoothstep(0.7, 1.0, t));
}
fn fx(uv: vec2f) -> vec4f {
  let a = radians(u.wind);
  let p = pxOf(uv);
  let r = vec2f(cos(a) * p.x + sin(a) * p.y, -sin(a) * p.x + cos(a) * p.y);
  var k = drops(r, 1.0, 1.0, u.seed) + drops(r, 0.7, 0.8, u.seed + 5.0) * 0.7 + drops(r, 0.45, 0.6, u.seed + 11.0) * 0.45;
  k = clamp(k, 0.0, 1.0) * u.opacity / 100.0;
  let base = select(smp(t_tex, uv), vec4f(0.0), u.only > 0.5);
  return base * (1.0 - k) + vec4f(u.color * k, k);
}`),
  snow: one(`fn flakes(p: vec2f, scale: f32, spd: f32, seed: f32) -> f32 {
  let cs = 60.0 * scale * u.unit;
  let q = p + vec2f(0.0, u.time * u.speed * spd * u.unit);
  let cell = floor(q / cs);
  let f = q - cell * cs;
  if (hash(cell + seed) > u.amount / 100.0) { return 0.0; }
  let h = hash(cell + seed + 29.1);
  var c = vec2f(0.2 + 0.6 * hash(cell + seed + 7.3), 0.2 + 0.6 * hash(cell + seed + 13.7)) * cs;
  c.x += sin(u.time * (0.6 + h) + h * 6.2831) * u.sway * u.unit * scale * 0.3;
  let r = u.size * u.unit * scale * (0.5 + 0.5 * h) * 0.5;
  return 1.0 - smoothstep(r * 0.4, r + 0.75, length(f - c));
}
fn fx(uv: vec2f) -> vec4f {
  let a = radians(u.wind);
  let p = pxOf(uv);
  let r = vec2f(cos(a) * p.x + sin(a) * p.y, -sin(a) * p.x + cos(a) * p.y);
  var k = flakes(r, 1.0, 1.0, u.seed) + flakes(r, 0.65, 0.7, u.seed + 5.0) * 0.75 + flakes(r, 0.4, 0.45, u.seed + 11.0) * 0.5;
  k = clamp(k, 0.0, 1.0) * u.opacity / 100.0;
  let base = select(smp(t_tex, uv), vec4f(0.0), u.only > 0.5);
  return base * (1.0 - k) + vec4f(u.color * k, k);
}`),
  cardWipe: one(`fn fx(uv: vec2f) -> vec4f {
  let p = pxOf(uv);
  let n = vec2f(max(1.0, floor(u.cols)), max(1.0, floor(u.rows)));
  let cs = u.res / n;
  let cell = min(floor(p / cs), n - 1.0);
  let l = (p - cell * cs) / cs - 0.5;
  var ord = hash(cell + u.seed);
  if (u.order < 0.5) { ord = cell.x / max(1.0, n.x - 1.0); } else if (u.order < 1.5) { ord = cell.y / max(1.0, n.y - 1.0); }
  let k = smoothstep(0.0, 1.0, clamp((u.completion / 100.0 - ord * 0.65) / 0.35, 0.0, 1.0));
  let c = cos(k * PI);
  let s = sin(k * PI);
  let D = max(1.0, u.distance);
  let x = select(l.y, l.x, u.axis < 0.5);
  let y = select(l.x, l.y, u.axis < 0.5);
  let den = c * D - x * s;
  let xc = select(9.0, x * D / den, abs(den) > 1e-4);
  let yc = y * (D + xc * s) / D;
  if (abs(xc) > 0.5 || abs(yc) > 0.5) { return vec4f(0.0); }
  let shade = mix(0.6, 1.0, abs(c));
  if (c >= 0.0) {
    let q = select(vec2f(yc, xc), vec2f(xc, yc), u.axis < 0.5);
    let f = at(t_tex, (cell + 0.5 + q) * cs);
    return vec4f(f.rgb * shade, f.a);
  }
  if (u.mapLayer > 0.5) {
    let q = select(vec2f(yc, -xc), vec2f(-xc, yc), u.axis < 0.5);
    let b = at(t_map, (cell + 0.5 + q) * cs);
    return vec4f(b.rgb * shade, b.a);
  }
  return vec4f(0.0);
}`),

  // ---- layer styles and motion design ----
  innerShadow: [
    { fs: `fn fx(uv: vec2f) -> vec4f {
  let a = radians(u.direction);
  let off = vec2f(sin(a), -cos(a)) * u.distance * u.unit;
  return vec4f(1.0 - at(t_in, pxOf(uv) - off).a);
}` },
    blur('u.softness * u.unit', H, (v, k) => v.softness * k),
    blur('u.softness * u.unit', V, (v, k) => v.softness * k),
    { fs: `fn fx(uv: vec2f) -> vec4f {
  let c = unp(smp(t_in, uv));
  let k = clamp(smp(t_tex, uv).a * u.opacity / 100.0, 0.0, 1.0);
  return pre(vec4f(mix(c.rgb, u.color, k), c.a));
}` },
  ],
  innerGlow: [
    { fs: 'fn fx(uv: vec2f) -> vec4f { return vec4f(1.0 - smp(t_in, uv).a); }' },
    blur('u.size * u.unit', H, (v, k) => v.size * k),
    blur('u.size * u.unit', V, (v, k) => v.size * k),
    { fs: `fn fx(uv: vec2f) -> vec4f {
  let c = unp(smp(t_in, uv));
  let e = clamp(smp(t_tex, uv).a * 2.0, 0.0, 1.0);
  let k = clamp(select(e, 1.0 - e, u.source > 0.5) * u.intensity, 0.0, 1.0);
  let g = u.color * k;
  return pre(vec4f(1.0 - (1.0 - c.rgb) * (1.0 - g), c.a));
}` },
  ],
  bevel: [
    { fs: 'fn fx(uv: vec2f) -> vec4f { return vec4f(smp(t_in, uv).a); }' },
    blur('u.size * u.unit', H, (v, k) => v.size * k),
    blur('u.size * u.unit', V, (v, k) => v.size * k),
    { fs: `fn fx(uv: vec2f) -> vec4f {
  let c = unp(smp(t_in, uv));
  let p = pxOf(uv);
  let s = max(1.0, u.size * u.unit * 0.5);
  let e = max(1.0, s * 0.3);
  let g = vec2f(at(t_tex, p + vec2f(e, 0.0)).a - at(t_tex, p - vec2f(e, 0.0)).a, at(t_tex, p + vec2f(0.0, e)).a - at(t_tex, p - vec2f(0.0, e)).a) * 0.5 / e * s * 2.5 * u.depth / 100.0;
  let a = radians(u.angle);
  let l = select(clamp(-dot(g, vec2f(sin(a), -cos(a))), -1.0, 1.0), 0.0, u.size < 0.5);
  var r = mix(c.rgb, u.highlight, max(0.0, l) * u.lightOpacity / 100.0);
  r = mix(r, u.shade, max(0.0, -l) * u.shadeOpacity / 100.0);
  return pre(vec4f(r, c.a));
}` },
  ],
  motionTile: one(`fn fx(uv: vec2f) -> vec4f {
  let p = pxOf(uv);
  let away = abs(p - u.res * 0.5) * 2.0;
  if (away.x > u.res.x * u.outW / 100.0 || away.y > u.res.y * u.outH / 100.0) { return vec4f(0.0); }
  let size = max(vec2f(1.0), u.res * vec2f(u.tileW, u.tileH) / 100.0);
  var q = (p - vec2f(u.centerX, u.centerY) * u.unit) / size + 0.5;
  let ph = u.phase / 360.0;
  if (u.across > 0.5) { q.x += ph * mod1(floor(q.y), 2.0); } else { q.y += ph * mod1(floor(q.x), 2.0); }
  let cell = floor(q);
  var f = q - cell;
  if (u.mirror > 0.5) { f = mix(f, 1.0 - f, vec2f(mod1(cell.x, 2.0), mod1(cell.y, 2.0))); }
  if (u.kind > 0.5) { return at(t_tex, u.res * 0.5 + (f - 0.5) * size); }
  return at(t_tex, f * u.res);
}`),
  roughenEdges: [
    { fs: 'fn fx(uv: vec2f) -> vec4f { return vec4f(smp(t_in, uv).a); }' },
    blur('u.border * u.unit', H, (v, k) => v.border * k),
    blur('u.border * u.unit', V, (v, k) => v.border * k),
    { fs: `fn fx(uv: vec2f) -> vec4f {
  let c = smp(t_in, uv);
  if (u.border < 0.5) { return c; }
  let s = vec2f(1.0 + max(0.0, u.stretch), 1.0 + max(0.0, -u.stretch));
  let n = fbm(pxOf(uv) / (u.unit * u.scale * s) + u.seed * 7.31, u.detail, u.evolution / 360.0 * 4.0);
  let d = clamp(smp(t_tex, uv).a * 2.0 - 1.0, 0.0, 1.0);
  let w = 0.12 / max(0.1, u.sharp);
  return c * smoothstep(-w, w, d - clamp(n * 1.5 - 0.35, 0.0, 0.95));
}` },
  ],
  // (its radius changes over the picture: no compute version)
  progressiveBlur: [H, V].map((dir) => blur('u.amount * u.unit * pow(clamp(dot(pxOf(uv) - vec2f(u.fromX, u.fromY) * u.unit, vec2f(u.toX - u.fromX, u.toY - u.fromY) * u.unit) / max(1.0, dot(vec2f(u.toX - u.fromX, u.toY - u.fromY), vec2f(u.toX - u.fromX, u.toY - u.fromY)) * u.unit * u.unit), 0.0, 1.0), max(0.01, u.curve))', dir)),
  lightBeam: [{ fs: `fn fx(uv: vec2f) -> vec4f {
  let base = select(vec4f(0.0), smp(t_tex, uv), u.over > 0.5);
  let a = vec2f(u.fromX, u.fromY) * u.unit;
  let d = vec2f(u.toX, u.toY) * u.unit - a;
  let len = u.length / 100.0;
  let head = u.travel / 100.0 * (1.0 + len);
  let tail = head - len;
  let h1 = clamp(head, 0.0, 1.0);
  let h0 = clamp(tail, 0.0, 1.0);
  if (h1 - h0 < 1e-4) { return base; }
  let k = clamp(dot(pxOf(uv) - a, d) / max(1.0, dot(d, d)), h0, h1);
  let w = mix(u.startW, u.endW, (k - tail) / max(1e-4, len)) * 0.5 * u.unit;
  let r = length(pxOf(uv) - a - d * k);
  let core = 1.0 - smoothstep(max(0.0, w - 0.75), w + 0.75, r);
  let g = select(exp(-max(0.0, r - w) / (max(0.5, u.glow) * u.unit * 0.35)) * 0.8, 0.0, u.glow < 0.5);
  let al = max(core, g);
  let c = mix(u.outside, u.inside, core) * al;
  return vec4f(base.rgb + c * (1.0 - base.rgb * 0.5), max(base.a, al));
}` }],
};
