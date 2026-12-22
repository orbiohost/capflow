/*
 * The WGSL twins of gfx/effectsMore.js (phase 4 effects), by effect type, written as in
 * gpu/effectsWgsl.js. Each must give the GLSL version's numbers (Lab > GPU parity, 45 dB).
 */
import { H, blur, color, one, warp } from './wgslKit';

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
};
