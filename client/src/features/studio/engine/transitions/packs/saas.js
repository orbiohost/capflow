/* App & SaaS: windows, tiles, buttons and phones. How they are written: ../kit.js */
export const saas = [
  { id: 'browserWindow', src: `
fn win(q: vec2f, x: f32, s: f32, isB: f32) -> vec4f {
  let bar: f32 = 0.062; let show: f32 = ss(1.0, 0.93, s); let c: vec2f = q - vec2f(x, bar * 0.5 * show); let h: vec2f = u.ext * s; let r: f32 = 0.026 * show;
  let k: vec2f = c + vec2f(0.0, bar * 0.5 * show); let d: f32 = sdR(k, h + vec2f(0.0, bar * 0.5 * show), r);
  var o: vec4f = vec4f(0.0, 0.0, 0.0, 0.42 * shadow(d - 0.0, 0.055) * show);
  let v: vec2f = unc(c / s); let pic: vec4f = select(A(v), B(v), isB > 0.5);
  var top: vec3f = vec3f(0.93, 0.935, 0.95); let y: f32 = c.y + h.y + bar * 0.5; let left: f32 = c.x + h.x;
  for (var i: i32 = 0; i < 3; i++) { let dot1: f32 = cov(length(vec2f(left - 0.036 - f32(i) * 0.03, y)) - 0.0095); top = mix(top, select(select(vec3f(0.16, 0.79, 0.25), vec3f(1.0, 0.74, 0.18), i == 1), vec3f(1.0, 0.37, 0.34), i == 0), dot1); }
  top = mix(top, vec3f(1.0), cov(sdR(vec2f(c.x, y), vec2f(h.x * 0.46, 0.0185), 0.0185))); top = mix(top, vec3f(0.72, 0.74, 0.78), cov(sdR(vec2f(c.x, y), vec2f(h.x * 0.2, 0.0045), 0.0045)));
  let f: vec4f = select(pic, vec4f(top, 1.0), c.y < -h.y); return mix(o, f, cov(d));
}
fn tr(uv: vec2f) -> vec4f {
  let q: vec2f = cen(uv); let s: f32 = mix(1.0, 0.68, eio(part(0.0, 0.36)) - eio(part(0.64, 1.0))); let m: f32 = eio(part(0.26, 0.74)); let w: f32 = u.ext.x * (0.36 + 1.74 * s);
  let bg: vec3f = mix(mix(tA(vec2f(0.5), 7.0).rgb, tB(vec2f(0.5), 7.0).rgb, m), vec3f(0.09, 0.1, 0.16), 0.55) * (1.15 - 0.6 * length(q));
  return over(over(vec4f(bg, 1.0), win(q, -m * w, s, 0.0)), win(q, (1.0 - m) * w, s, 1.0));
}` },
  { id: 'intoPhone', src: `
fn tr(uv: vec2f) -> vec4f {
  let q0: vec2f = cen(uv); let e: f32 = eio(part(0.12, 1.0)); let turn: f32 = (1.0 - e) * 0.5;
  let tall: vec2f = vec2f(0.185, 0.4); let fit: f32 = max(u.ext.x / tall.x, u.ext.y / tall.y) * 1.02; let z: f32 = mix(0.72, fit, pow(e, 2.2));
  let q1: vec2f = q0 - vec2f(0.0, (1.0 - eback(part(0.0, 0.4))) * 1.5); let persp: f32 = 1.0 + q1.x * turn * 0.9; let q: vec2f = rot(vec2f(q1.x / (persp * cos(turn)), q1.y / persp), turn * 0.35) / z;
  let bg: vec4f = dim(softA(uv, 0.05 * part(0.0, 0.4)), 1.0 - 0.45 * part(0.0, 0.4));
  let d: f32 = sdR(q, tall + vec2f(0.013), 0.058); let dz: f32 = d * z; var c: vec4f = dim(bg, 1.0 - 0.6 * shadow(dz, 0.1));
  let metal: f32 = 0.34 + 0.4 * pow(sat(0.5 + 0.5 * sin(atan2(q.y, q.x) * 2.0 + 1.0)), 3.0);
  c = mix(c, vec4f(vec3f(metal), 1.0), cov(dz)); c = mix(c, vec4f(vec3f(0.015), 1.0), cov(dz + 0.0045 * z));
  let s: f32 = sdR(q, tall, 0.046) * z; let full: vec2f = unc(q0); let crop: vec2f = unc(q * max(u.ext.x / tall.x, u.ext.y / tall.y));
  var pic: vec4f = B(mix(crop, full, ss(0.75, 1.0, e))); pic = lit(pic, vec3f(0.1 * (1.0 - e) * step(q.x + q.y * 0.5, 0.02)));
  c = mix(c, pic, cov(s)); return mix(c, vec4f(0.0, 0.0, 0.0, 1.0), cov(sdR(q - vec2f(0.0, -0.365), vec2f(0.048, 0.0125), 0.0125) * z) * (1.0 - ss(0.45, 0.8, e)));
}` },
  { id: 'bentoGrid', src: `
fn tile(g: vec2f) -> vec4f {
  let big: vec2f = floor(g / 2.0); let k: f32 = h21(big + vec2f(4.0, 9.0)); let i: vec2f = g - big * 2.0;
  if (k < 0.3) { return vec4f(big * 2.0, 2.0, 2.0); }
  if (k < 0.55) { return vec4f(big.x * 2.0, floor(g.y), 2.0, 1.0); }
  if (k < 0.8) { return vec4f(floor(g.x), big.y * 2.0, 1.0, 2.0); }
  return vec4f(floor(g) + i * 0.0, 1.0, 1.0);
}
fn tr(uv: vec2f) -> vec4f {
  let n: vec2f = select(vec2f(4.0, 6.0), vec2f(6.0, 4.0), u.asp > 1.0); let t: vec4f = tile(floor(uv * n) + vec2f(0.0)); let lo: vec2f = t.xy / n; let sz: vec2f = t.zw / n;
  let mid: vec2f = lo + sz * 0.5; let gap: f32 = 0.014 * ss(0.0, 0.16, u.p) * ss(1.0, 0.84, u.p);
  let k: f32 = eio(sat((u.p - 0.1 - 0.42 * (h21(t.xy) * 0.35 + 0.65 * (mid.x + mid.y) * 0.5)) / 0.38)); let a: f32 = k * PI; let w: f32 = abs(cos(a));
  let half1: vec2f = sz * u.ext; let q: vec2f = cen(uv) - cen(mid); let p: f32 = 1.0 + q.y * sin(a) * 0.55; let l: vec2f = vec2f(q.x / max(w, 0.02), q.y) / p;
  let d: f32 = sdR(l, half1 - vec2f(gap), 0.05 * ss(0.0, 0.014, gap)); let at: vec2f = mid + l / (u.ext * 2.0);
  let bg: vec3f = mix(tA(vec2f(0.5), 6.0).rgb, tB(vec2f(0.5), 6.0).rgb, u.p) * 0.22 + vec3f(0.025);
  let pic: vec4f = select(A(at), B(at), k > 0.5); let light: f32 = 1.0 - 0.45 * sin(a) + 0.5 * exp(-pow((a - 2.2) * 3.0, 2.0)) * sat(0.5 - l.x * 2.0);
  return mix(vec4f(bg, 1.0), dim(pic, light), cov(d * w));
}` },
  { id: 'dashboardBuild', grid: (q, asp) => (asp > 1 ? [4, 3] : [2, 5]), src: `
fn back(uv: vec2f) -> vec4f { let k: f32 = ss(0.0, 0.5, u.p); return mix(dim(softA(uv, 0.06 * k), 1.0 - 0.72 * k), vec4f(0.045, 0.05, 0.08, 1.0), 0.6 * k); }
fn vert(i: i32, c: vec2f) -> V {
  let g: vec2f = cellOf(i); let h: vec2f = h22(g + vec2f(3.0)); let k: f32 = eo(sat((u.p - 0.05 - h.x * 0.3) / 0.6)); let r: f32 = 1.0 - k;
  let pad: f32 = 0.05; let e: vec2f = c * (1.0 + 2.0 * pad) - vec2f(pad); let mid: vec2f = cen((g + vec2f(0.5)) / u.grid); let half1: vec2f = u.ext / u.grid;
  var p: vec3f = vec3f((e - vec2f(0.5)) * 2.0 * half1, 0.0); p = ry(rx(p, r * (h.y - 0.5) * 2.2), r * (h.x - 0.5) * 2.6);
  p = p + vec3f(mid * (1.0 + r * 1.5), r * (0.95 + 0.35 * h.y) + 0.0004 * f32(i) * r); return V(proj(p), vec4f((g + e) / u.grid, e), vec4f(half1, k, h.x));
}
fn frag(a: vec4f, b: vec4f) -> vec4f {
  let gap: f32 = 0.011 * ss(1.0, 0.9, u.p); let r: f32 = 0.034 * ss(1.0, 0.9, u.p); let l: vec2f = (a.zw - vec2f(0.5)) * 2.0 * b.xy; let d: f32 = sdR(l, b.xy - vec2f(gap), r); let m: f32 = max(cov(d), ss(0.93, 0.99, u.p));
  let s: f32 = ss(0.0, 0.2, b.z); let edge: f32 = exp(-abs(d) * 260.0) * (1.0 - ss(0.88, 1.0, u.p)); let pic: vec4f = lit(B(a.xy), vec3f(0.35 * edge + 0.18 * exp(-pow((b.z - 0.8 + l.x) * 7.0, 2.0)) * (1.0 - ss(0.85, 1.0, u.p))));
  return pic * m * s;
}` },
  { id: 'buttonPress', src: `
fn tr(uv: vec2f) -> vec4f {
  let q: vec2f = cen(uv); let press: f32 = bell(part(0.2, 0.42)); let pop: f32 = eback(part(0.0, 0.2)); let s: f32 = pop * (1.0 - 0.13 * press); let half1: vec2f = vec2f(0.17, 0.055) * s;
  let far: f32 = length(u.ext) + 0.1; let g: f32 = ei(part(0.34, 0.72)) * far; let h: f32 = ei(part(0.56, 1.0)) * far;
  let d: f32 = sdR(q, half1 + vec2f(g), min(half1.y + g, half1.y + g)); let d2: f32 = length(q) - h;
  var c: vec4f = dim(A(uv), 1.0 - 0.28 * part(0.0, 0.2)); c = dim(c, 1.0 - 0.5 * shadow(sdR(q - vec2f(0.0, 0.016 * (1.0 - press)), half1 + vec2f(g), half1.y + g), 0.035) * pop);
  let up: f32 = 0.16 * sat(-q.y / 0.055) * (1.0 - part(0.34, 0.5)); let face: vec3f = u.col * (1.0 - 0.2 * press) + vec3f(up); c = mix(c, vec4f(face, 1.0), cov(d) * step(0.001, pop));
  let k: f32 = (1.0 - part(0.32, 0.42)) * ss(0.7, 1.0, pop); let word: f32 = cov(sdR(q + vec2f(0.02, 0.0), vec2f(0.068, 0.0085), 0.0085)); let tip: f32 = min(sdSeg(q, vec2f(0.075, -0.012), vec2f(0.088, 0.0)), sdSeg(q, vec2f(0.088, 0.0), vec2f(0.075, 0.012))) - 0.0036;
  c = mix(c, vec4f(1.0), max(word, cov(tip)) * k);
  let rp: f32 = part(0.3, 0.6); let ring: f32 = exp(-abs(length(q) - rp * 0.7) * 34.0) * (1.0 - rp) * step(0.001, rp); c = lit(c, vec3f(0.32 * ring));
  return mix(c, B(unc(q * mix(1.12, 1.0, eo(part(0.56, 1.0))))), cov(d2) * step(0.001, h));
}` },
  { id: 'dragDrop', src: `
fn tr(uv: vec2f) -> vec4f {
  let q: vec2f = cen(uv); let lift: f32 = eio(part(0.0, 0.34)); let go: f32 = ei(part(0.3, 1.0)); let s: f32 = mix(1.0, 0.56, lift); let sway: f32 = sin(u.p * 13.0) * 0.035 * lift;
  let c0: vec2f = vec2f(go * (u.ext.x * 2.3 + 0.2), -0.05 * lift + go * 0.45); let k: vec2f = rot(q - c0, -(0.1 * lift + 0.55 * go + sway)); let r: f32 = 0.045 * lift; let d: f32 = sdR(k, u.ext * s, r);
  let grow: f32 = eo(part(0.12, 0.85)); var c: vec4f = cardB(q, vec2f(0.0), mix(0.88, 1.0, grow), 0.04 * (1.0 - grow)); c = over(vec4f(0.07, 0.075, 0.1, 1.0), dim(c, mix(0.55, 1.0, grow)));
  let dd: f32 = sdR(rot(q - c0 - vec2f(0.02, 0.05) * lift, -(0.1 * lift + 0.55 * go + sway)), u.ext * s, r); c = dim(c, 1.0 - 0.55 * shadow(dd, 0.09) * lift);
  c = mix(c, A(unc(k / s)), cov(d)); c = lit(c, vec3f(0.3) * exp(-abs(d) * 300.0) * lift);
  let m: vec2f = (q - c0 - rot(vec2f(0.12, 0.12) * s, 0.1 * lift)) / 0.055; let hand: f32 = max(max(-m.x, m.y - 1.0 - 0.0 * m.x), max(m.x * 0.76 - m.y * 0.0 - 0.72, -(m.y - m.x * 1.12))); let show: f32 = ss(0.04, 0.16, u.p);
  c = mix(c, vec4f(vec3f(0.06), 1.0), cov((hand - 0.08) * 0.055) * show); return mix(c, vec4f(1.0), cov(hand * 0.055) * show);
}` },
  { id: 'islandExpand', src: `
fn tr(uv: vec2f) -> vec4f {
  let q: vec2f = cen(uv); let y0: f32 = -u.ext.y + 0.085; let a: f32 = eback(part(0.0, 0.18)); let b: f32 = eio(part(0.2, 0.42)); let e: f32 = eio(part(0.42, 1.0)); let wide: f32 = min(u.ext.x * 0.8, 0.52);
  var h: vec2f = mix(vec2f(0.105, 0.031) * a, vec2f(wide, 0.075), b); h = mix(h, u.ext, e); let c0: vec2f = vec2f(0.0, mix(y0 + 0.045 * b, 0.0, e)); let r: f32 = mix(min(h.y, 0.075), 0.0, ss(0.6, 1.0, e)) ;
  let d: f32 = sdR(q - c0, h, min(r, h.y)); var c: vec4f = dim(A(uv), 1.0 - 0.5 * part(0.1, 0.8)); c = dim(c, 1.0 - 0.5 * shadow(d, 0.07) * a);
  let s: f32 = max(h.x / u.ext.x, h.y / u.ext.y); let pic: vec4f = B(unc((q - c0) / max(s, 0.01))); let show: f32 = ss(0.02, 0.4, e);
  let l: vec2f = q - c0; var ui: vec3f = vec3f(0.012); let on: f32 = b * (1.0 - show);
  ui = mix(ui, u.col, cov(sdR(l + vec2f(wide - 0.075, 0.0), vec2f(0.042), 0.014)) * on); ui = mix(ui, vec3f(0.92), cov(sdR(l + vec2f(wide - 0.27, 0.02), vec2f(0.115, 0.0085), 0.0085)) * on); ui = mix(ui, vec3f(0.42), cov(sdR(l + vec2f(wide - 0.31, -0.02), vec2f(0.155, 0.0065), 0.0065)) * on);
  return mix(c, mix(vec4f(ui, 1.0), pic, show), cov(d) * step(0.01, a));
}` },
  { id: 'uiLayers', grid: () => [1, 3], src: `
fn back(uv: vec2f) -> vec4f { let c: vec3f = mix(tA(vec2f(0.5), 7.0).rgb, tB(vec2f(0.5), 7.0).rgb, u.p); return vec4f(mix(vec3f(0.05, 0.055, 0.09), c, 0.22) * (1.3 - length(cen(uv))), 1.0); }
fn vert(i0: i32, c: vec2f) -> V {
  let i: i32 = i32(select(f32(i0), 2.0 - f32(i0), true)); let f: f32 = f32(2 - i) - 1.0; let k: f32 = eio(part(0.0, 0.38)) - eio(part(0.62, 1.0)); let e: vec2f = c * 1.0;
  var p: vec3f = vec3f((e - vec2f(0.5)) * 2.0 * u.ext, 0.0); p = p * mix(1.0, 0.62, k); p.z = p.z + f * 0.3 * k + 0.0006 * f; p = rx(p, 0.95 * k); p = rz(p, -0.0); p = ry(p, 0.62 * k); p.y = p.y + 0.02 * k;
  return V(proj(p), vec4f(e, f, k), vec4f(0.0));
}
fn frag(a: vec4f, b: vec4f) -> vec4f {
  let q: vec2f = cen(a.xy); let d: f32 = sdR(q, u.ext, 0.05 * a.w + 0.0001); let m: f32 = ss(0.36, 0.64, u.p + a.z * 0.07); let c: vec4f = mix(A(a.xy), B(a.xy), m); let v: f32 = lum(c);
  var w: f32 = 1.0; if (a.z > 0.5) { w = ss(0.5, 0.66, v); } if (a.z < -0.5) { w = 1.0; } if (abs(a.z) < 0.5) { w = ss(0.22, 0.4, v); }
  let keep: f32 = mix(1.0, w, a.w); let edge: f32 = exp(-abs(d) * 170.0) * a.w * 0.8; let glass: vec4f = vec4f(vec3f(0.1), 0.16) * a.w * (1.0 - keep);
  let o: vec4f = select(dim(c, 1.0 - 0.45 * a.w), c, a.z > -0.5) * keep + glass; return lit(o, vec3f(0.5, 0.65, 1.0) * edge) * select(1.0, cov(d), a.w > 0.02);
}` },
  { id: 'skeletonLoad', src: `
fn tr(uv: vec2f) -> vec4f {
  let q: vec2f = cen(uv); let g: vec2f = q + u.ext; let w: f32 = u.ext.x * 2.0; let y: f32 = g.y; let hgt: f32 = u.ext.y * 2.0; var d: f32 = 9.0; var id: f32 = 0.0;
  let top: f32 = sdR(g - vec2f(w * 0.5, 0.06), vec2f(w * 0.5 - 0.045, 0.028), 0.014); d = top; let hero: f32 = sdR(g - vec2f(w * 0.5, 0.12 + hgt * 0.19), vec2f(w * 0.5 - 0.045, hgt * 0.19 - 0.015), 0.03); if (hero < d) { d = hero; id = 1.0; }
  for (var i: i32 = 0; i < 3; i++) { let cw: f32 = (w - 0.09 + 0.03) / 3.0; let k: f32 = sdR(g - vec2f(0.045 + cw * (f32(i) + 0.5) - 0.015, 0.12 + hgt * 0.5), vec2f(cw * 0.5 - 0.015, hgt * 0.1), 0.024); if (k < d) { d = k; id = 2.0 + f32(i); } }
  let y0: f32 = 0.12 + hgt * 0.63; for (var i: i32 = 0; i < 7; i++) { let yy: f32 = y0 + f32(i) * 0.055; if (yy < hgt - 0.03) { let len: f32 = w * 0.5 * (0.9 - 0.35 * h11(f32(i) + 2.0)); let k: f32 = sdR(g - vec2f(0.045 + len, yy), vec2f(len, 0.013), 0.013); if (k < d) { d = k; id = 5.0 + f32(i); } } }
  let shine: f32 = exp(-pow(fract((g.x + g.y * 0.35) / (w + 0.6) - u.p * 2.6) - 0.5, 2.0) * 60.0); let base: vec4f = mix(vec4f(0.965, 0.968, 0.978, 1.0), vec4f(vec3f(0.875 + 0.075 * shine), 1.0), cov(d));
  let row: f32 = y / hgt; let come: f32 = ss(0.0, 0.22, u.p - 0.08 * row); let load: f32 = eo(sat((u.p - 0.46 - 0.2 * h11(id + 1.0) - 0.1 * row) / 0.18)); let all: f32 = ss(0.8, 0.97, u.p);
  let pic: vec4f = softB(uv, 0.045 * (1.0 - load)); let page: vec4f = mix(base, pic, max(cov(d) * load, all)); return mix(A(uv), page, come);
}` },
  { id: 'toggleSwitch', src: `
fn tr(uv: vec2f) -> vec4f {
  let q: vec2f = cen(uv); let z: f32 = mix(1.0, 0.0, eio(part(0.0, 0.3)) - eio(part(0.68, 1.0))); let on: f32 = eio(part(0.32, 0.62)); let far: f32 = length(u.ext) * 1.1;
  let hw: f32 = 0.33; let hh: f32 = 0.165; let kx: f32 = mix(-hw + hh, hw - hh, on); let kr0: f32 = hh - 0.018; let squash: f32 = 0.055 * bell(on); let c0: vec2f = vec2f(kx * (1.0 - z), 0.0); let kr: f32 = mix(kr0, far, z);
  let bg: vec3f = mix(vec3f(0.955, 0.958, 0.97), mix(vec3f(1.0), u.col, 0.16), on); let d: f32 = sdR(q, vec2f(hw, hh), hh); var c: vec4f = vec4f(bg * (1.0 - 0.15 * shadow(sdR(q - vec2f(0.0, 0.02), vec2f(hw, hh), hh), 0.05)), 1.0);
  c = mix(c, vec4f(mix(vec3f(0.78, 0.79, 0.82), u.col, on) * (0.93 + 0.07 * ss(-hh, hh * 0.4, q.y)), 1.0), cov(d)); let l: vec2f = q - c0; let kd: f32 = sdR(l, vec2f(kr + squash * (1.0 - z), kr), kr);
  c = dim(c, 1.0 - 0.4 * shadow(sdR(l - vec2f(0.0, 0.016), vec2f(kr + squash, kr), kr), 0.03) * (1.0 - z)); let s: f32 = mix(kr0 / min(u.ext.x, u.ext.y) * 1.02, 1.0, z);
  let pic: vec4f = select(A(unc(l / s)), B(unc(l / s)), on > 0.5); c = mix(c, vec4f(1.0), cov(kd)); return mix(c, pic, cov(kd + 0.011 * (1.0 - z)));
}` },
];
