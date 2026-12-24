/*
 * The WGSL twins of gfx/effectsPro.js, by effect type. Each must give the GLSL version's numbers
 * (Lab > GPU parity, 45 dB).
 */
import { color, one } from './wgslKit';

const CHANNEL = /* wgsl */ `fn channelOf(c: vec4f, k: f32) -> f32 {
  if (k < 0.5) { return luma(c.rgb); }
  if (k < 1.5) { return c.r; }
  if (k < 2.5) { return c.g; }
  if (k < 3.5) { return c.b; }
  return c.a;
}`;

const minimax = (pass) => ({
  fs: /* wgsl */ `fn fx(uv: vec2f) -> vec4f {
  let c = smp(t_tex, uv);
  let two = u.operation > 1.5;
  let off = u.radius < 0.05 || (u.second > 0.5 && !two) || (u.direction > 1.5 && u.dir.x > 0.5) || (u.direction > 0.5 && u.direction < 1.5 && u.dir.y > 0.5);
  if (off) { return c; }
  let kind = mod1(u.operation, 2.0);
  let low = select(kind, 1.0 - kind, u.second > 0.5) < 0.5;
  let r = u.radius * u.unit;
  let n = i32(clamp(ceil(r), 1.0, select(40.0, 12.0, u.lite > 0.5)));
  let me = unp(c);
  var best = me;
  if (me.a <= 0.0) { best = vec4f(select(0.0, 1e4, low)); }
  var a = me.a;
  for (var i = -n; i <= n; i++) {
    let s = unp(smp(t_tex, uv + u.dir * (f32(i) * r / f32(n)) / u.res));
    a = select(max(a, s.a), min(a, s.a), low);
    if (s.a > 0.0) { best = select(max(best, s), min(best, s), low); }
  }
  if (best.r > 9e3) { best = me; }
  var v = me;
  if (u.channel < 0.5) { v = vec4f(best.rgb, me.a); }
  else if (u.channel < 1.5) { v = vec4f(best.rgb, a); }
  else if (u.channel < 2.5) { v.r = best.r; }
  else if (u.channel < 3.5) { v.g = best.g; }
  else if (u.channel < 4.5) { v.b = best.b; }
  else { v.a = a; }
  return pre(v);
}`,
  uniforms: pass.uniforms,
});

export const PRO_WGSL = {
  transform: one(`fn turn(v: vec2f, a: f32) -> vec2f { return vec2f(v.x * cos(a) - v.y * sin(a), v.x * sin(a) + v.y * cos(a)); }
fn fx(uv: vec2f) -> vec4f {
  var d = turn(pxOf(uv) - vec2f(u.positionX, u.positionY) * u.unit, -radians(u.rotation));
  let ax = radians(u.skewAxis);
  d = turn(d, -ax);
  d.x += d.y * tan(radians(u.skew));
  d = turn(d, ax);
  let s = vec2f(u.scale * u.stretch / 100.0, u.scale) / 100.0;
  if (abs(s.x) < 1e-5 || abs(s.y) < 1e-5) { return vec4f(0.0); }
  let q = d / s + vec2f(u.anchorX, u.anchorY) * u.unit;
  let e = min(q, u.res - q) * abs(s) + 0.5;
  return at(t_tex, q) * clamp(e.x, 0.0, 1.0) * clamp(e.y, 0.0, 1.0) * u.opacity / 100.0;
}`),
  depthBlur: one(`fn near(uv: vec2f) -> f32 {
  let z = luma(smp(t_map, uv).rgb);
  return select(z, 1.0 - z, u.invert > 0.5);
}
fn coc(z: f32) -> f32 {
  let d = abs(z - u.focus / 100.0) - u.range / 200.0;
  return clamp(d / max(0.05, 1.0 - u.range / 100.0) * 1.6, 0.0, 1.0) * u.radius * u.unit;
}
fn fx(uv0: vec2f) -> vec4f {
  let c0 = smp(t_tex, uv0);
  let R = u.radius * u.unit;
  if (u.mapLayer < 0.5 || R < 0.5) { return c0; }
  let p = pxOf(uv0);
  let z0 = near(uv0); let r0 = coc(z0);
  var sum = c0; var wsum = 1.0;
  let n = select(96, 40, u.lite > 0.5);
  for (var i = 0; i < n; i++) {
    let k = sqrt((f32(i) + 0.5) / f32(n)) * R;
    let a = f32(i) * 2.39996;
    let q = p + vec2f(cos(a), sin(a)) * k;
    let uv = vec2f(q.x / u.res.x, q.y / u.res.y);
    let z = near(uv); var r = coc(z);
    if (z < z0 - 0.02) { r = min(r, r0); }
    var w = smoothstep(k - 1.0, k + 1.0, r);
    let c = at(t_tex, q);
    w *= 1.0 + u.gain * smoothstep(0.75, 1.0, luma(unp(c).rgb)) * 3.0;
    sum += c * w;
    wsum += w;
  }
  return sum / wsum;
}`),
  depthFog: one(`fn fx(uv: vec2f) -> vec4f {
  let c = unp(smp(t_tex, uv));
  let z = luma(smp(t_map, uv).rgb);
  let far = select(1.0 - z, z, u.invert > 0.5);
  let a = min(u.start, u.end) / 100.0; let b = max(u.start, u.end) / 100.0;
  let k = select(0.0, smoothstep(a, max(a + 0.001, b), far) * u.density / 100.0, u.mapLayer > 0.5);
  return pre(vec4f(mix(c.rgb, u.color, k), c.a));
}`),
  depthLight: one(`fn near(q: vec2f) -> f32 {
  let z = luma(smp(t_map, vec2f(q.x / u.res.x, q.y / u.res.y)).rgb);
  return select(z, 1.0 - z, u.invert > 0.5);
}
fn fx(uv: vec2f) -> vec4f {
  let c = unp(smp(t_tex, uv));
  if (u.mapLayer < 0.5) { return pre(c); }
  let p = pxOf(uv);
  let deep = 500.0 * u.unit; let s = max(1.5, u.soften * u.unit);
  let z0 = near(p); let z = z0 * deep;
  var sx = 0.0; var sy = 0.0; var sw = 1e-4;
  let n0 = select(64, 24, u.lite > 0.5);
  for (var i = 0; i < n0; i++) {
    let r = sqrt((f32(i) + 0.5) / f32(n0)) * s; let a = f32(i) * 2.39996;
    let d = vec2f(cos(a), sin(a)) * r;
    let dz = near(p + d) - z0; let w = 1.0 - smoothstep(0.03, 0.1, abs(dz));
    sx += w * dz * d.x; sy += w * dz * d.y; sw += w * r * r * 0.5;
  }
  let dx = sx * deep / sw; let dy = sy * deep / sw;
  let n = normalize(vec3f(-dx * u.relief, -dy * u.relief, 1.0));
  let lamp = vec2f(u.lightX, u.lightY) * u.unit;
  let l = vec3f(lamp - p, near(lamp) * deep + u.height * u.unit * 5.0 - z);
  let d = length(l);
  let k = max(0.0, dot(n, l / max(d, 1e-3))) / (1.0 + pow(d / (u.reach * u.unit), 2.0) * 3.0);
  return pre(vec4f(c.rgb * (u.ambient / 100.0 + u.color * k * u.intensity * 1.5), c.a));
}`),
  setMatte: one(`${CHANNEL}
fn fx(uv: vec2f) -> vec4f {
  let c = unp(smp(t_tex, uv));
  let raw = select(smp(t_tex, uv), smp(t_map, uv), u.mapLayer > 0.5);
  var k = clamp(channelOf(raw, u.channel), 0.0, 1.0);
  if (u.invert > 0.5) { k = 1.0 - k; }
  return pre(vec4f(c.rgb, select(select(0.0, k, c.a > 0.0), c.a * k, u.combine > 0.5)));
}`),
  unmult: one(`fn fx(uv: vec2f) -> vec4f {
  let c = unp(smp(t_tex, uv));
  let b = u.black / 100.0;
  let v = max(c.rgb - b, vec3f(0.0)) / max(1e-3, 1.0 - b);
  let m = max(v.r, max(v.g, v.b));
  let k = clamp(m * u.gain, 0.0, 1.0);
  if (m <= 0.0) { return vec4f(0.0); }
  return pre(vec4f(min(v / m, vec3f(1.0)), c.a * k));
}`),
  minimax: (def) => def.passes.map(minimax),
  lumaKey: color(`let l = luma(c.rgb) * 255.0;
  let s = max(0.5, u.softness);
  let d = abs(l - u.threshold) - u.tolerance;
  var k: f32;
  if (u.kind < 0.5) { k = smoothstep(u.threshold - s * 0.5, u.threshold + s * 0.5, l); }
  else if (u.kind < 1.5) { k = 1.0 - smoothstep(u.threshold - s * 0.5, u.threshold + s * 0.5, l); }
  else { k = smoothstep(0.0, s, d); if (u.kind > 2.5) { k = 1.0 - k; } }
  c.a *= k;`),
  extract: color(`let v = channelOf(c, u.channel) * 255.0;
  let lo = clamp((v - u.black + u.blackSoft + 0.5) / max(0.5, u.blackSoft), 0.0, 1.0);
  let hi = clamp((u.white + u.whiteSoft + 0.5 - v) / max(0.5, u.whiteSoft), 0.0, 1.0);
  let k = lo * hi;
  c.a *= select(k, 1.0 - k, u.invert > 0.5);`, CHANNEL),
  removeGrain: (def) => [
    { fs: `fn fx(uv: vec2f) -> vec4f {
  let c = smp(t_tex, uv);
  if (u.pair < 0.5 || u.temporal <= 0.0) { return c; }
  var sum = c; var w = 1.0;
  let s = 0.03 + 0.3 * u.amount / 100.0;
  let px = 1.0 / u.res;
  for (var k = 0; k < 2; k++) {
    let side = 0.5 * f32(k);
    let f = smp(t_map, vec2f(uv.x * 0.5 + side, uv.y));
    var d = vec3f(0.0);
    for (var j = -1; j <= 1; j++) {
      for (var i = -1; i <= 1; i++) {
        let q = clamp(uv + vec2f(f32(i), f32(j)) * px * 1.5, px, 1.0 - px);
        d += smp(t_tex, q).rgb - smp(t_map, vec2f(q.x * 0.5 + side, q.y)).rgb;
      }
    }
    let e = length(d / 9.0) / s;
    let g = exp(-e * e * 4.0) * u.temporal / 100.0;
    sum += f * g; w += g;
  }
  return sum / w;
}`, uniforms: def.passes[0].uniforms },
    { fs: `fn fx(uv: vec2f) -> vec4f {
  let c = smp(t_tex, uv);
  if (u.amount <= 0.0) { return c; }
  let r = max(0.5, u.size * u.unit);
  let s = 0.015 + 0.42 * u.amount * u.amount / 10000.0;
  var sum = vec4f(0.0); var wide = vec4f(0.0); var w = 0.0;
  let n = select(4, 2, u.lite > 0.5);
  for (var j = -n; j <= n; j++) {
    for (var i = -n; i <= n; i++) {
      let d = vec2f(f32(i), f32(j)) * (r * 2.0 / f32(n));
      let t = at(t_tex, pxOf(uv) + d);
      let e = (t - c) / s;
      let k = exp(-dot(d, d) / (2.0 * r * r) - dot(e, e) * 0.5);
      sum += t * k; wide += t; w += k;
    }
  }
  sum /= w;
  wide /= f32((2 * n + 1) * (2 * n + 1));
  let v = clamp(sum + (sum - wide) * u.sharpen / 50.0, vec4f(0.0), vec4f(1e4));
  return vec4f(min(v.rgb, vec3f(max(sum.a, 0.0))), sum.a);
}` },
  ],
  deflicker: (def) => [{ fs: `fn fx(uv: vec2f) -> vec4f {
  let c = smp(t_tex, uv);
  return vec4f(min(c.rgb * u.gain, vec3f(c.a)), c.a);
}`, uniforms: def.passes[0].uniforms }],
};
