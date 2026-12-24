/* Liquid & glass: water, metal, honey, rain. How they are written: ../kit.js */
export const liquid = [
  { id: 'waterDrop', src: `
fn wave(r: f32) -> f32 { let t: f32 = part(0.16, 1.0); let f: f32 = t * (length(u.ext) + 0.5); let d: f32 = r - f; return sin(d * 42.0) * exp(-abs(d) * 7.5) * ss(0.0, 0.1, t) * (1.0 - t * 0.7) + 0.0; }
fn tr(uv: vec2f) -> vec4f {
  let q: vec2f = cen(uv); let r: f32 = length(q); let n: vec2f = q / max(r, 0.0001); let t: f32 = part(0.16, 1.0); let f: f32 = t * (length(u.ext) + 0.5); let e: f32 = 0.004; let s: f32 = (wave(r + e) - wave(r - e)) / (2.0 * e);
  let to: vec2f = unc(q + n * s * 0.0022 * u.amt); let m: f32 = ss(0.04, -0.1, r - f + 0.08); var c: vec4f = mix(cA(to, n * abs(s) * 0.00022), cB(to, n * abs(s) * 0.00022), m * step(0.001, t));
  c = lit(c, vec3f(0.75, 0.9, 1.0) * max(s * dot(n, vec2f(-0.5, -0.85)), 0.0) * 0.016); c = dim(c, 1.0 - sat(-s * dot(n, vec2f(-0.5, -0.85)) * 0.011));
  let fall: f32 = part(0.0, 0.16); let dq: vec2f = q - vec2f(0.0, mix(-u.ext.y - 0.1, 0.0, fall * fall)); let R: f32 = 0.034; let k: vec2f = vec2f(dq.x * (1.0 + 7.0 * max(-dq.y, 0.0)), dq.y * select(1.0, 0.62, dq.y < 0.0)); let dd: f32 = length(k) - R;
  if (fall < 1.0 && dd < u.px) { let g: vec4f = lit(B(vec2f(1.0) - unc(k / R * u.ext * 0.8)), vec3f(0.65 * ss(0.4, 0.0, length(k / R - vec2f(-0.35, -0.3))) + 0.25 * ss(0.7, 1.0, length(k) / R))); c = mix(c, g, cov(dd)); }
  return c;
}` },
  { id: 'mercury', src: `
fn hgt(q: vec2f) -> f32 {
  var s: f32 = 0.0; let k0: f32 = eio(part(0.0, 0.5)) - eio(part(0.5, 1.0));
  for (var i: i32 = 0; i < 10; i++) { let k: f32 = f32(i); let h: vec2f = h22(vec2f(k, 21.0)); let side: f32 = select(-1.0, 1.0, mod1(k, 2.0) < 0.5);
    let x: f32 = side * mix(u.ext.x + 0.75, (0.08 + 0.72 * h.x) * u.ext.x, sat(k0 * 1.15 - 0.15 * h.y)); let c: vec2f = vec2f(x, ((mod1(k, 5.0) + 0.5) / 5.0 - 0.5) * 2.0 * u.ext.y + 0.1 * sin(u.p * 6.0 + k * 1.9)); let d: vec2f = q - c; let r: f32 = 0.27 + 0.13 * h.x + 0.2 * k0 * max(u.ext.x, u.ext.y); s = s + exp(-dot(d, d) / (r * r)); }
  return s + 0.05 * (vn(q * 4.0 + vec2f(u.p * 3.0, 0.0)) - 0.5);
}
fn tr(uv: vec2f) -> vec4f {
  let q: vec2f = cen(uv); let e: f32 = 0.008; let h: f32 = hgt(q); let g: vec2f = vec2f(hgt(q + vec2f(e, 0.0)) - hgt(q - vec2f(e, 0.0)), hgt(q + vec2f(0.0, e)) - hgt(q - vec2f(0.0, e))) / (2.0 * e); let d: f32 = (h - 0.5) / max(length(g), 0.5);
  let m: f32 = ss(0.45, 0.55, u.p); let base: vec4f = select(A(uv), B(uv), u.p > 0.5); let round1: f32 = 0.35 / (0.25 + max(h - 0.5, 0.0)); let wob: vec2f = vec2f(vn(q * 5.0 + vec2f(u.p * 4.0, 0.0)), vn(q * 5.0 + vec2f(7.0, u.p * 4.0))) - vec2f(0.5); let n: vec3f = normalize(vec3f(-g * 0.42 * round1 + wob * 0.55, 1.0));
  let env: vec2f = vec2f(0.5) + n.xy * 0.5 + (uv - vec2f(0.5)) * 0.4; let r: vec4f = mix(tA(mir(env), 2.5), tB(mir(env), 2.5), m); let v: f32 = lum(r); let sky: f32 = ss(0.25, -0.75, n.y); let band: f32 = exp(-pow((n.y + 0.18) * 7.0, 2.0)); let spec: f32 = pow(max(dot(n, normalize(vec3f(-0.35, -0.6, 0.72))), 0.0), 60.0);
  let metal: vec3f = mix(vec3f(v), r.rgb, 0.4) * 0.62 + vec3f(0.8, 0.86, 0.95) * (sky * 0.75 + band * 0.4 + 0.1) + vec3f(spec); return mix(dim(base, 1.0 - 0.45 * exp(min(d, 0.0) * 20.0)), vec4f(metal, 1.0), cov(-d));
}` },
  { id: 'ferrofluid', src: `
fn hexd(p: vec2f) -> f32 { let s: vec2f = vec2f(1.0, 1.7320508); let a: vec2f = p - s * floor(p / s + vec2f(0.5)); let k: vec2f = p - s * 0.5; let b: vec2f = k - s * floor(k / s + vec2f(0.5)); return sqrt(min(dot(a, a), dot(b, b))); }
fn hh(q: vec2f) -> f32 {
  let k: f32 = bell(u.p); let r: f32 = length(q); let R: f32 = pow(k, 0.8) * (length(u.ext) + 0.4); let lean: vec2f = q * (1.0 - 0.22 * k * ss(0.0, 0.9, r)); let in1: f32 = ss(R, R - 0.45, r); let tip: f32 = 1.0 - sat(hexd(lean * 7.5) * 1.75);
  let spike: f32 = tip * tip * (0.6 + 0.4 * sin(u.p * 14.0 - r * 7.0)); let arms: f32 = 0.05 * pow(0.5 + 0.5 * cos(atan2(q.y, q.x) * 22.0), 3.0); return in1 * (0.35 + spike * 0.9 * u.amt) + ss(R + 0.012, R - 0.012, r - arms * ss(0.0, 0.2, k)) * 0.3;
}
fn tr(uv: vec2f) -> vec4f {
  let q: vec2f = cen(uv); let e: f32 = 0.004; let h: f32 = hh(q); let g: vec2f = vec2f(hh(q + vec2f(e, 0.0)) - hh(q - vec2f(e, 0.0)), hh(q + vec2f(0.0, e)) - hh(q - vec2f(0.0, e))) / (2.0 * e); let n: vec3f = normalize(vec3f(-g * 0.13, 1.0)); let b1: f32 = step(0.5, u.p);
  let base: vec4f = mix(A(uv), B(uv), b1); let l1: f32 = pow(max(dot(n, normalize(vec3f(-0.5, -0.65, 0.55))), 0.0), 34.0); let l2: f32 = pow(max(dot(n, normalize(vec3f(0.75, 0.35, 0.5))), 0.0), 10.0); let at: vec2f = vec2f(0.5) + n.xy * 0.45 + (uv - vec2f(0.5)) * 0.3; let r: vec4f = mix(tA(mir(at), 4.0), tB(mir(at), 4.0), ss(0.4, 0.6, u.p));
  let c: vec3f = u.col * (0.6 + 0.8 * h) + vec3f(0.95, 0.97, 1.0) * l1 * 0.9 + r.rgb * (0.05 + 0.75 * l2); return mix(dim(base, 1.0 - 0.6 * ss(0.0, 0.2, h)), vec4f(c, 1.0), ss(0.14, 0.17, h));
}` },
  { id: 'honeyPour', src: `
fn drip(x: f32, s: f32) -> f32 { return 0.42 * pow(vn(vec2f(x * 3.4 + s, s)), 1.6) + 0.2 * pow(vn(vec2f(x * 8.0 + s, s * 2.0)), 2.0); }
fn tr(uv: vec2f) -> vec4f {
  let q: vec2f = cen(uv); let H: f32 = u.ext.y * 2.0 + 0.75; let y: f32 = q.y + u.ext.y; let f1: f32 = part(0.0, 0.62); let f2: f32 = part(0.36, 1.0); let grow: f32 = ss(0.0, 0.5, f1); let a: f32 = f1 * H * 1.02 - 0.66 + drip(q.x, 3.0) * grow - y; let b: f32 = f2 * f2 * H * 1.06 - 0.7 + 0.35 * vn(vec2f(q.x * 2.2, 9.0)) - y;
  let e: f32 = 0.012; let sl: f32 = (drip(q.x + e, 3.0) - drip(q.x - e, 3.0)) / (2.0 * e) * grow; let bead: f32 = exp(-max(a, 0.0) * 13.0); let flow: vec2f = vec2f(vn(vec2f(q.x * 6.0, y * 1.6 - u.p * 5.0)), vn(vec2f(q.x * 5.0 + 9.0, y * 2.0 - u.p * 6.0))) - vec2f(0.5); let thick: f32 = sat(a * 9.0) * ss(0.02, -0.5, b);
  let n: vec3f = normalize(vec3f(-sl * bead * 0.6 + flow.x * 0.7, bead * 1.1 + flow.y * 0.5, 1.0)); let to: vec2f = uv + n.xy * 0.07 * u.amt * thick; let pic: vec4f = mix(mA(to), mB(to), ss(0.3, 0.62, u.p + y * 0.12)); let v: f32 = lum(pic);
  let gold: vec3f = u.col * (0.42 + 0.78 * v) + vec3f(0.25, 0.1, 0.0) * v * v; let sp: f32 = pow(max(dot(n, normalize(vec3f(-0.3, 0.55, 0.75))), 0.0), 42.0); let up: f32 = pow(max(dot(n, normalize(vec3f(0.4, -0.5, 0.7))), 0.0), 22.0);
  let c: vec4f = vec4f(mix(pic.rgb, gold, 0.86 * thick) + vec3f(1.0, 0.93, 0.75) * (sp * 0.85 + up * 0.25) * thick, max(pic.a, thick)); return mix(dim(A(uv), 1.0 - 0.35 * exp(min(a, 0.0) * 24.0) * step(0.01, u.p)), c, cov(-a));
}` },
  { id: 'bigWave', src: `
fn tr(uv: vec2f) -> vec4f {
  let q: vec2f = cen(uv); let R: f32 = 0.27; let w: f32 = u.ext.x * 2.0 + 1.5; let k: f32 = mix(u.p, eio(u.p), 0.35); let crest: f32 = u.ext.x + 0.12 - k * w + 0.09 * sin(q.y * 4.2 + u.p * 4.0) + 0.05 * sin(q.y * 9.0 - u.p * 6.0) + 0.035 * (fbm(vec2f(q.y * 11.0, u.p * 5.0)) - 0.5); let d: f32 = q.x - crest;
  let suck: vec4f = mA(uv + vec2f(0.07 * exp(min(d, 0.0) * 5.0) * u.amt, 0.0)); let s0: vec4f = dim(suck, 1.0 - 0.55 * exp(min(d, 0.0) * 9.0)); let kk: f32 = clamp(d / R, 0.0, 1.0); let a: f32 = kk * PI * 0.62 + 0.15; let to: vec2f = vec2f(uv.x + (a * 0.11 - d) * 0.5, uv.y + 0.025 * sin(d * 16.0 + q.y * 6.0));
  let str: f32 = vn(vec2f(q.y * 26.0 + 2.0 * vn(q * 6.0), d * 5.0 - u.p * 9.0)) * 0.6 + 0.4 * vn(vec2f(q.y * 60.0, d * 9.0 - u.p * 12.0)); let pic: vec4f = mix(mA(to), mB(uv + vec2f((1.0 - kk) * 0.1, 0.0)), ss(0.4, 1.0, kk)); let deep: vec3f = mix(vec3f(0.01, 0.16, 0.27), vec3f(0.16, 0.72, 0.74), pow(sin(a), 2.0));
  var body: vec3f = mix(deep, pic.rgb * (0.65 + 0.5 * sin(a)), 0.3 + 0.7 * ss(0.55, 1.0, kk)); body = body + vec3f(0.75, 0.95, 1.0) * (ss(0.62, 0.8, str) * 0.35 + 0.0) * (1.0 - ss(0.5, 1.0, kk)); let n: f32 = fbm(q * 13.0 + vec2f(u.p * 13.0, 0.0)); let lip: f32 = ss(0.4, 0.72, exp(-max(d, 0.0) * 13.0) * 0.75 + n * 0.55 - 0.08);
  let t: f32 = max(d - R, 0.0); let back1: vec4f = mB(uv + vec2f(n - 0.5, 0.0) * 0.04 * exp(-t * 3.0)); var c: vec4f = mix(vec4f(body, 1.0), back1, ss(0.85, 1.0, kk)); let wash: f32 = ss(0.5, 0.66, vn(q * 17.0 + vec2f(u.p * 9.0, 0.0)) * 0.45 + n * 0.55 + 0.22 * exp(-t * 2.4) - 0.03) * exp(-t * 2.3) * ss(0.25, 0.85, kk) * ss(1.0, 0.85, u.p); c = mix(c, vec4f(0.93, 0.98, 1.0, 1.0), max(lip, wash * 0.85)); return mix(s0, c, cov(-d));
}` },
  { id: 'rainGlass', src: `
fn drops(q: vec2f, n: f32, t: f32) -> vec4f {
  let g0: vec2f = q * vec2f(n * 2.2, n * 0.8); let col: f32 = floor(g0.x); let sh: f32 = h11(col + n); let y: f32 = g0.y - t * (2.4 + 2.0 * sh) + sh * 9.0; let id: vec2f = vec2f(col, floor(y)); let h: vec2f = h22(id + vec2f(n)); let f: vec2f = vec2f(fract(g0.x) - 0.5, fract(y) - 0.5);
  let x: f32 = (h.x - 0.5) * 0.55 + 0.07 * sin(q.y * 38.0 + h.y * 9.0); let dy: f32 = (0.28); let k: vec2f = vec2f((f.x - x) / 2.2, (f.y - dy) / 0.8); let r: f32 = 0.075 + 0.075 * h.y; let on: f32 = step(0.25, h.x + h.y * 0.3); let drop: f32 = ss(r, r * 0.55, length(k * vec2f(1.0, 0.85))) * on;
  let trail: f32 = ss(r * 0.75, r * 0.3, abs(k.x)) * ss(dy, dy - 0.05, f.y) * ss(-0.5, 0.2, f.y) * on; return vec4f(k / r * drop, drop, trail);
}
fn tr(uv: vec2f) -> vec4f {
  let q: vec2f = cen(uv); let k: f32 = ss(0.0, 0.3, u.p); let t: f32 = u.p * 1.5; let a: vec4f = drops(q, 4.0, t); let b: vec4f = drops(q + vec2f(3.1, 1.7), 7.0, t * 1.1); let tiny: vec2f = h22(floor(q * 46.0)); let f: vec2f = fract(q * 46.0) - vec2f(0.5); let dot1: f32 = ss(0.32 * tiny.x, 0.05, length(f)) * step(0.62, tiny.y) * k;
  let wet: f32 = sat(a.w + b.w + a.z + b.z); let clear: f32 = ss(0.35, 0.92, u.p + 0.2 * (fbm(q * 4.0) - 0.5)); let m: f32 = max(sat(wet * ss(0.12, 0.42, u.p)), clear); let nrm: vec2f = a.xy + b.xy + f * dot1; let to: vec2f = uv - nrm * 0.075 * u.amt; let blur: f32 = 0.05 * k * (1.0 - clear);
  let mist: vec4f = mix(softA(to, blur * (1.0 - wet)), softB(to, blur * 0.7 * (1.0 - wet)), ss(0.4, 0.8, u.p)); let fog: vec4f = mix(mist, vec4f(0.72, 0.78, 0.84, 1.0), 0.2 * k * (1.0 - m)); var c: vec4f = mix(fog, mB(to), m); let hi: f32 = max(dot(nrm, vec2f(-0.6, -0.8)), 0.0); return lit(dim(c, 1.0 - 0.3 * sat(dot(nrm, vec2f(0.4, 0.8)))), vec3f(0.45 * pow(hi, 3.0)));
}` },
  { id: 'soapFilm', src: `
fn tr(uv: vec2f) -> vec4f {
  let q: vec2f = cen(uv); let come: f32 = eo(part(0.0, 0.45)); let far: f32 = length(u.ext) + 0.15; let R: f32 = come * far; let hole: f32 = eio(part(0.6, 1.0)) * (far + 0.15); let o: vec2f = vec2f(0.12, -0.08); let wob: f32 = 0.05 * (fbm(vec2f(atan2(q.y - o.y, q.x - o.x) * 2.0, 3.0)) - 0.5) * ss(0.0, 0.2, hole); let r: f32 = length(q); let dh: f32 = length(q - o) - hole + wob;
  let film: f32 = cov(r - R) * cov(-dh); let n: f32 = vn(q * 1.7 + vec2f(u.p * 1.8, vn(q * 2.2 - vec2f(0.0, u.p * 2.0)) * 1.5)); let bow: vec3f = 0.5 + 0.5 * cos(6.2832 * (vec3f(n * 2.6 + q.y * 0.9) + vec3f(0.0, 0.33, 0.67))); let g: vec2f = vec2f(vn(q * 4.0 + vec2f(u.p * 3.0)) - 0.5, vn(q * 4.0 + vec2f(9.0, u.p * 3.0)) - 0.5);
  let to: vec2f = uv + g * 0.09 * u.amt * film; let m: f32 = ss(0.2, 0.58, u.p); let pic: vec4f = mix(mA(to), mB(to), m); let edge: f32 = exp(-abs(dh) * 60.0) * step(0.001, hole) * (1.0 - part(0.85, 1.0)) + exp(-abs(r - R) * 40.0) * (1.0 - part(0.3, 0.5));
  let c: vec4f = vec4f(pic.rgb * 0.82 + mix(vec3f(0.6), bow, 0.75) * (0.15 + 0.24 * r), 1.0); let sp: f32 = 0.6 * ss(0.2, 0.0, length((q - vec2f(-0.3, -0.28)) * vec2f(1.0, 1.9))); return lit(mix(mix(A(uv), B(uv), step(0.5, u.p)), lit(c, vec3f(sp * 0.45)), film), (vec3f(0.7) + bow * 0.5) * edge * 0.75);
}` },
  { id: 'underwater', src: `
fn caust(q0: vec2f) -> f32 { var q: vec2f = q0 * 5.0; var s: f32 = 0.0; let t: f32 = u.p * 4.0; for (var i: i32 = 0; i < 4; i++) { let k: f32 = f32(i) + 1.0; q = q + vec2f(sin(q.y * 1.1 + t * 1.1 + k), cos(q.x * 1.1 - t + k * 1.7)) * 0.75; s = s + 1.0 / max(length(vec2f(sin(q.x + t), cos(q.y - t * 0.8))) * 5.0, 0.35); } return pow(s * 0.42, 2.4); }
fn tr(uv: vec2f) -> vec4f {
  let q: vec2f = cen(uv); let k: f32 = ss(0.0, 0.42, u.p) * ss(1.0, 0.6, u.p); let line: f32 = u.ext.y + 0.12 - (u.ext.y * 2.0 + 0.24) * k * 1.02 + 0.03 * sin(q.x * 9.0 + u.p * 12.0) + 0.015 * sin(q.x * 23.0 - u.p * 17.0); let d: f32 = q.y - line; let wet: f32 = cov(-d);
  let w: vec2f = vec2f(sin(q.y * 13.0 + u.p * 11.0) + 0.6 * sin(q.y * 29.0 - u.p * 9.0), cos(q.x * 11.0 + u.p * 9.0)) * 0.011 * k * u.amt; let m: f32 = ss(0.36, 0.64, u.p + 0.16 * (vn(q * 3.0) - 0.5)); let dry: vec4f = mix(A(uv), B(uv), m); let v: vec2f = uv + w; let pic: vec4f = mix(softA(v, 0.016 * k), softB(v, 0.016 * k), m);
  let deep: f32 = sat(d * 0.9 + 0.35); var c: vec3f = pic.rgb * mix(vec3f(1.0), vec3f(0.24, 0.72, 0.88), 0.72 * k) + vec3f(0.0, 0.07, 0.12) * k; c = c * (1.12 - 0.5 * deep * k) + vec3f(0.6, 0.95, 1.0) * caust(q) * 0.3 * k; let ray: f32 = pow(vn(vec2f((q.x + q.y * 0.35) * 7.0, u.p * 4.0)), 3.0) * (1.0 - deep) * 0.4 * k;
  return lit(mix(dry, vec4f(c + vec3f(0.6, 0.9, 1.0) * ray, 1.0), wet), vec3f(0.6, 0.85, 0.95) * exp(-abs(d) * 75.0) * 0.55 * step(0.02, k) * step(k, 0.995));
}` },
  { id: 'lavaLamp', src: `
fn fld(q: vec2f) -> f32 {
  var s: f32 = 0.0; let full: f32 = ss(0.45, 0.95, u.p);
  for (var i: i32 = 0; i < 13; i++) { let k: f32 = f32(i); let h: vec2f = h22(vec2f(k, 51.0)); let r: f32 = 0.11 + 0.1 * h.y + 0.33 * full; let rise: f32 = u.p * (1.5 + 0.8 * h.y) - 0.45 * h11(k + 4.0); let y: f32 = u.ext.y + 0.3 - rise * (u.ext.y * 2.0 + 0.4); let c: vec2f = vec2f(((floor(mod1(k * 5.0 + 0.01, 13.0)) + 0.5) / 13.0 - 0.5) * 2.0 * u.ext.x + 0.07 * sin(u.p * 7.0 + k), max(y, -u.ext.y * (0.95 - 1.7 * h.x))); let d: vec2f = (q - c) * vec2f(1.0, 0.78); s = s + exp(-dot(d, d) / (r * r)); }
  return s + min(exp((q.y - u.ext.y - 0.2 + full * (u.ext.y * 2.0 + 0.5)) * 9.0) * 0.6, 1.6);
}
fn tr(uv: vec2f) -> vec4f {
  let q: vec2f = cen(uv); let e: f32 = 0.006; let f: f32 = min(fld(q), 4.0); let g: vec2f = vec2f(fld(q + vec2f(e, 0.0)) - fld(q - vec2f(e, 0.0)), fld(q + vec2f(0.0, e)) - fld(q - vec2f(0.0, e))) / (2.0 * e); let d: f32 = (f - 0.5) / max(length(g), 0.7); let n: vec2f = -g / max(length(g), 1.5); let k: f32 = bell(u.p * 0.92 + 0.04); let rim: f32 = exp(-max(f - 0.5, 0.0) * 3.0) * k;
  let a: vec4f = A(uv); let halo: f32 = exp(min(d, 0.0) * 8.0); let warm: vec4f = vec4f(mix(a.rgb, a.rgb * (u.col * 0.8 + vec3f(0.2)), 0.6 * k) + u.col * halo * 0.4 * k, a.a); let b: vec4f = mB(uv - n * rim * 0.07 * u.amt); let glow: vec3f = mix(b.rgb, u.col * (0.85 + 0.4 * max(-n.y, 0.0)), rim * 0.8) + vec3f(1.0, 0.9, 0.8) * pow(max(dot(n, vec2f(-0.6, -0.8)), 0.0), 5.0) * rim * 0.5; return mix(warm, vec4f(glow, b.a), cov(-d));
}` },
  { id: 'crystalTurn', src: `
fn facet(q: vec2f, a0: f32) -> vec3f { let r: f32 = length(q); let a: f32 = atan2(q.y, q.x) + a0; let n: f32 = 8.0; let s: f32 = 6.2832 / n; let i: f32 = floor(a / s + 0.5); let m: f32 = i * s - a0; let d: f32 = dot(q, vec2f(cos(m), sin(m))); let ring: f32 = step(0.16, d) + step(0.36, d) + step(0.62, d); let k: f32 = h21(vec2f(mod1(i, n), ring)); let t: f32 = m + (k - 0.5) * 1.6; return vec3f(cos(t), sin(t), k) * select(0.12, 1.0, ring > 0.5) + vec3f(0.0, 0.0, 0.0 * r); }
fn tr(uv: vec2f) -> vec4f {
  let q: vec2f = cen(uv); let k: f32 = bell(u.p); let a0: f32 = u.p * 2.4; let f: vec3f = facet(q, a0); let push: vec2f = f.xy * 0.24 * k * u.amt; let zoom: f32 = 1.0 - 0.22 * k; let to: vec2f = unc(rot(q, (f.z - 0.5) * 0.9 * k) * zoom + push); let sp: vec2f = f.xy * 0.024 * k; let m: f32 = ss(0.34, 0.66, u.p + (f.z - 0.5) * 0.24); var c: vec4f = mix(cA(to, sp), cB(to, sp), m);
  let e: f32 = 0.003; let g: f32 = length(facet(q + vec2f(e, 0.0), a0) - f) + length(facet(q + vec2f(0.0, e), a0) - f); let edge: f32 = sat(g * 1.4) * k; let flash1: f32 = pow(max(cos(f.z * 40.0 + u.p * 9.0), 0.0), 7.0) * k; let fire: vec3f = hue(f.z * 3.0 + u.p); c = dim(c, 1.0 - 0.3 * k * f.z); return lit(c, vec3f(0.42 * edge) + (fire * 0.3 + vec3f(0.25)) * flash1);
}` },
];
