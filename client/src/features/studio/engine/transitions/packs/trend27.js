/* 2027 trends: glass, soft gradients, liquid shapes, time and speed. How they are written: ../kit.js */
export const trend27 = [
  { id: 'glassLens', src: `
fn tr(uv: vec2f) -> vec4f {
  let q: vec2f = cen(uv);
  let c: vec2f = vec2f(mix(-u.ext.x - 0.4, 0.0, eo(part(0.0, 0.62))), 0.07 * sin(u.p * 7.0) * (1.0 - u.p));
  let R: f32 = 0.31 + length(u.ext) * 1.5 * pow(part(0.48, 1.0), 2.4);
  let d: vec2f = q - c; let r: f32 = length(d) / R;
  let bg: vec4f = dim(A(uv), 1.0 - 0.45 * shadow((r - 1.0) * R, 0.09));
  if (r > 1.0 + 2.0 * u.px / R) { return bg; }
  let bend: f32 = pow(min(r, 1.0), 5.0) * 0.62 * u.amt;
  let to: vec2f = unc(q - d * bend * 1.15);
  let split: vec2f = d / R * 0.012 * u.amt * r * r;
  var g: vec4f = cB(to, split);
  let n: vec2f = d / max(length(d), 0.0001);
  let rim: f32 = ss(0.86, 1.0, r);
  g = lit(g, vec3f(rim * (0.18 + 0.75 * pow(max(dot(n, vec2f(-0.6, -0.8)), 0.0), 3.0) + 0.35 * pow(max(dot(n, vec2f(0.6, 0.8)), 0.0), 4.0))));
  let k: vec2f = d / R - vec2f(-0.42, -0.5);
  g = lit(g, vec3f(0.22 * ss(0.3, 0.0, length(rot(k, 0.7) * vec2f(1.0, 2.3)))));
  return mix(bg, g, cov((r - 1.0) * R));
}` },
  { id: 'flutedGlass', src: `
fn tr(uv: vec2f) -> vec4f {
  let n: f32 = floor(9.0 * u.ext.x * 2.0 + 0.5) + 1.0;
  let x: f32 = uv.x * n; let f: f32 = fract(x) - 0.5; let id: f32 = floor(x) / n;
  let come: f32 = ss(id * 0.45, id * 0.45 + 0.28, u.p); let go: f32 = ss(id * 0.45 + 0.3, id * 0.45 + 0.55, u.p);
  let g: f32 = come * (1.0 - go);
  let bend: f32 = f * (0.55 + 2.2 * f * f) * 0.42 * g * u.amt;
  let to: vec2f = vec2f(uv.x + bend, uv.y + 0.015 * g * sin(f * 6.0));
  let m: f32 = ss(id * 0.45 + 0.16, id * 0.45 + 0.44, u.p + f * 0.12);
  var c: vec4f = mix(cA(to, vec2f(0.006 * g * f * 4.0, 0.0)), cB(to, vec2f(0.006 * g * f * 4.0, 0.0)), m);
  let edge: f32 = pow(abs(f) * 2.0, 6.0);
  c = dim(c, 1.0 - g * (0.35 * edge + 0.12 * ss(-0.5, 0.5, f)));
  return lit(c, vec3f(g * 0.24 * exp(-pow((f + 0.28) * 9.0, 2.0))));
}` },
  { id: 'meshGradient', src: `
fn spot(uv: vec2f, i: f32, m: f32) -> vec4f {
  let a: vec2f = h22(vec2f(i, 3.0)); let c: vec2f = vec2f(0.5) + (a - vec2f(0.5)) * 1.1 + 0.22 * vec2f(sin(u.p * 5.0 + i * 2.1), cos(u.p * 4.0 + i * 1.7));
  let d: vec2f = cen(uv) - cen(c); let w: f32 = exp(-dot(d, d) * 7.0);
  let k: vec4f = mix(tA(clamp(a, vec2f(0.1), vec2f(0.9)), 6.0), tB(clamp(a, vec2f(0.1), vec2f(0.9)), 6.0), m);
  let v: vec3f = clamp(mix(vec3f(lum(k)), k.rgb, 1.7) * 1.12, vec3f(0.0), vec3f(1.0)); return vec4f(v, 1.0) * w;
}
fn tr(uv: vec2f) -> vec4f {
  let w: vec2f = uv + 0.09 * vec2f(sin(uv.y * 7.0 + u.p * 6.0), cos(uv.x * 6.0 - u.p * 5.0));
  var s: vec4f = vec4f(0.0); let m: f32 = ss(0.3, 0.7, u.p);
  for (var i: i32 = 0; i < 9; i++) { s = s + spot(w, f32(i), m); }
  let c: vec4f = vec4f(s.rgb / max(s.a, 0.0001), 1.0);
  let n: f32 = fbm(uv * 3.0 + vec2f(2.0)) * 0.35 + uv.x * 0.35;
  let i0: f32 = ss(n, n + 0.4, u.p * 1.6); let o0: f32 = ss(n + 0.0, n + 0.4, (u.p - 0.48) * 1.95);
  let g: vec4f = lit(c, vec3f((h21(uv * u.res) - 0.5) * 0.05));
  return mix(mix(A(uv), g, i0), B(uv), o0);
}` },
  { id: 'blobMerge', src: `
fn fld(q: vec2f) -> f32 {
  var f: f32 = 0.0; let land: bool = u.asp > 1.0;
  for (var i: i32 = 0; i < 12; i++) {
    let k: f32 = f32(i); let h: vec2f = h22(vec2f(k, 7.0)); let g: vec2f = select(vec2f(mod1(k, 3.0) / 3.0, floor(k / 3.0) / 4.0), vec2f(mod1(k, 4.0) / 4.0, floor(k / 4.0) / 3.0), land); let half1: vec2f = select(vec2f(0.1667, 0.125), vec2f(0.125, 0.1667), land);
    let c: vec2f = (g + half1 - vec2f(0.5)) * u.ext * 2.0 + (h - vec2f(0.5)) * 0.24 + 0.05 * vec2f(sin(u.p * 8.0 + k), cos(u.p * 7.0 + k * 2.0));
    let t: f32 = sat((u.p - h.x * 0.34) / 0.66); let r: f32 = 0.19 * eback(sat(t * 2.4)) + 0.36 * t * t * t; let d: vec2f = q - c; f = f + exp(-dot(d, d) / max(r * r, 0.00001)) * step(0.001, t);
  }
  return f;
}
fn tr(uv: vec2f) -> vec4f {
  let q: vec2f = cen(uv); let e0: f32 = 0.004; let f: f32 = fld(q); let g: vec2f = vec2f(fld(q + vec2f(e0, 0.0)) - f, fld(q + vec2f(0.0, e0)) - f) / e0; let gl: f32 = max(length(g), 0.6); let level: f32 = 0.55 * (1.0 - ss(0.75, 0.96, u.p)) - 0.02;
  let e: f32 = (f - level) / gl; let n: vec2f = g / max(length(g), 0.3); let rim: f32 = exp(-max(f - level, 0.0) * 3.2) * (1.0 - ss(0.75, 0.96, u.p));
  let a: vec4f = dim(A(uv), 1.0 - 0.35 * exp(min(e, 0.0) * 30.0)); var b: vec4f = mB(uv + n * rim * 0.09 * u.amt);
  b = lit(b, vec3f(rim * (0.08 + 0.7 * pow(max(dot(n, vec2f(0.6, 0.8)), 0.0), 4.0)))); return mix(a, b, cov(-e));
}` },
  { id: 'slitScan', src: `
fn tr(uv: vec2f) -> vec4f {
  let e: f32 = eio(u.p) * 1.2 - 0.1; let w: f32 = 0.035 * sin(uv.x * 9.0 + u.p * 5.0) * bell(u.p); let d: f32 = uv.y + w - e; let band: f32 = 0.42 * bell(u.p) * u.amt; let a: f32 = abs(d);
  let near: f32 = a - a * band / (band + a + 0.0001) * exp(-a * 3.5); let y: f32 = e - w + sign(d) * near; let fine: f32 = 0.012 * bell(u.p) * exp(-a * 5.0) * (vn(vec2f(uv.x * 70.0, 2.0)) - 0.5); let line: f32 = 0.9 + 0.2 * vn(vec2f(uv.x * 160.0, 5.0)); let k: f32 = exp(-a * 9.0) * bell(u.p);
  let c: vec4f = mix(mB(vec2f(uv.x, y + fine)), mA(vec2f(uv.x, y + fine)), step(0.0, d)); return lit(dim(c, mix(1.0, line, k)), vec3f(0.6, 0.8, 1.0) * exp(-a * 85.0) * 0.9 * bell(u.p));
}` },
  { id: 'timeSlices', src: `
fn tr(uv: vec2f) -> vec4f {
  let n: f32 = floor(7.0 * u.ext.x * 2.0) + 2.0; let id: f32 = floor(uv.x * n); let f: f32 = fract(uv.x * n);
  let k: f32 = eio(sat((u.p - id / n * 0.55) / 0.45)); let b: f32 = bell(k);
  let z: f32 = 1.0 - 0.16 * b * u.amt; let side: f32 = select(-1.0, 1.0, mod1(id, 2.0) < 0.5);
  let mid: vec2f = vec2f((id + 0.5) / n, 0.5); let to: vec2f = mid + (uv - mid) * z;
  let a: vec4f = mA(to + vec2f(0.0, side * k * 0.35 * u.amt)); let c: vec4f = mB(to - vec2f(0.0, side * (1.0 - k) * 0.35 * u.amt));
  var o: vec4f = mix(a, c, ss(0.42, 0.58, k + (f - 0.5) * 0.3));
  let e: f32 = min(f, 1.0 - f) * 2.0 * u.ext.x / n;
  o = dim(o, 1.0 - 0.55 * b * exp(-e * 45.0));
  return lit(o, vec3f(0.35 * b * exp(-f / n * 2.0 * u.ext.x * 220.0)));
}` },
  { id: 'speedSmear', src: `
fn tr(uv: vec2f) -> vec4f {
  let k: f32 = pow(bell(u.p), 1.5); let row: f32 = floor(uv.y * 90.0) / 90.0; let j: f32 = vn(vec2f(row * 34.0, 1.0));
  let far: f32 = k * (0.35 + 0.65 * j) * 1.05 * u.amt; let slide: f32 = (eio(u.p) - step(0.5, u.p)) * 1.2;
  var s: vec4f = vec4f(0.0); var w: f32 = 0.0; let jit: f32 = h21(uv * u.res) - 0.5;
  for (var i: i32 = 0; i < 24; i++) {
    let t: f32 = (f32(i) + jit) / 24.0; let x: f32 = uv.x + slide - t * far + far * 0.5; let g: f32 = 1.0 - 0.6 * t;
    let c: vec4f = select(mA(vec2f(x, uv.y)), mB(vec2f(x, uv.y)), u.p > 0.5); s = s + c * g; w = w + g;
  }
  var c: vec4f = s / w; let line: f32 = ss(0.72, 1.0, vn(vec2f(uv.y * 160.0, uv.x * 2.0 - u.p * 9.0)));
  return lit(c, vec3f(line * k * 0.28) + vec3f(exp(-pow((u.p - 0.5) * 22.0, 2.0)) * 0.35));
}` },
  { id: 'infiniteZoom', src: `
fn tr(uv: vec2f) -> vec4f {
  let q: vec2f = rot(cen(uv), -0.5 * eio(u.p) * (1.0 - u.p) * 2.0); let step1: f32 = 0.3; let z: f32 = pow(step1, eio(u.p) * 3.0);
  var c: vec4f = mA(unc(q * z)); let push: f32 = bell(u.p);
  for (var i: i32 = 1; i < 4; i++) {
    let s: f32 = pow(step1, f32(i)) / z; if (s < 0.002) { break; }
    let d: f32 = sdR(q, u.ext * s, 0.035 * s * (1.0 - ss(1.0, 1.9, s)));
    c = dim(c, 1.0 - 0.6 * shadow(d, 0.07 * s) * cov(-d) * ss(1.6, 0.9, s));
    let pic: vec4f = select(mA(unc(q / s)), mB(unc(q / s)), i == 3 || i == 1);
    c = mix(c, lit(pic, vec3f(0.35 * exp(-abs(d) / (0.006 * s)) * ss(1.3, 0.8, s))), cov(d));
  }
  let e: f32 = length(cen(uv)); return dim(c, 1.0 - 0.35 * push * ss(0.35, 1.0, e));
}` },
  { id: 'haloRing', src: `
fn tr(uv: vec2f) -> vec4f {
  let q: vec2f = cen(uv); let far: f32 = length(u.ext) + 0.25; let R: f32 = far * ei(u.p * 0.86 + 0.14) * 1.02 - 0.02 + 0.13 * ss(0.0, 0.3, u.p) * (1.0 - u.p);
  let r: f32 = length(q); let d: f32 = r - R; let n: vec2f = q / max(r, 0.0001); let a: f32 = atan2(q.y, q.x);
  let w: f32 = exp(-d * d * 130.0); let to: vec2f = unc(q - n * w * sign(d) * 0.13 * u.amt);
  let c: vec4f = mix(cA(to, n * w * 0.012), cB(to, n * w * 0.012), cov(d));
  let k: f32 = bell(u.p * 0.92 + 0.04); let wob: f32 = 0.6 + 0.4 * sin(a * 3.0 + u.p * 9.0) * sin(a * 5.0 - u.p * 6.0);
  let line: f32 = 0.0065 / (abs(d) + 0.0045); let glow: f32 = exp(-abs(d) * 11.0) * 0.45;
  return lit(c, (mix(u.col, vec3f(1.0), sat(line * 0.6)) * line * 0.8 + u.col * glow) * k * wob);
}` },
  { id: 'grainGradient', src: `
fn tr(uv: vec2f) -> vec4f {
  let g: vec2f = floor(uv * u.res / max(1.0, floor(u.res.y / 620.0))); let h: vec2f = h22(g); let k: f32 = bell(u.p);
  let a: f32 = h.x * 6.2832; let r: f32 = pow(k, 1.6) * 0.34 * sqrt(h.y) * u.amt; let to: vec2f = unc(cen(uv) + vec2f(cos(a), sin(a)) * r);
  let l: f32 = k * 3.5; let n: f32 = fbm(uv * 2.4 + vec2f(u.p)); let m: f32 = step(h21(g + vec2f(11.0, 5.0)), ss(0.25, 0.75, u.p + (n - 0.5) * 0.5));
  let c: vec4f = mix(tA(mir(to), l), tB(mir(to), l), m);
  let v: f32 = lum(c); let rich: vec3f = mix(vec3f(v), c.rgb, 1.0 + 0.6 * k);
  return vec4f(rich + vec3f((h21(g + vec2f(u.p * 91.0)) - 0.5) * 0.28 * k), c.a);
}` },
];
