/* Particles: thousands of small pieces of the picture. How they are written: ../kit.js */
const fine = (n) => (q, asp) => { const k = Math.sqrt((n * q) / asp); return [Math.round(k * asp), Math.round(k)]; };
export const particles = [
  { id: 'particleFlow', grid: fine(60000), src: `
fn back(uv: vec2f) -> vec4f { let m: f32 = ss(0.3, 0.7, u.p); let c: vec4f = mix(tA(uv, 5.5), tB(uv, 5.5), m); return dim(vec4f(c.rgb, 1.0), mix(1.0, 0.3, sat(bell(u.p) * 2.5))); }
fn vert(i: i32, c: vec2f) -> V {
  let g: vec2f = cellOf(i); let h: vec2f = h22(g); let at: vec2f = (g + vec2f(0.5)) / u.grid; let q0: vec2f = cen(at); let wait: f32 = 0.24 * vn(q0 * 2.5 + vec2f(3.0)) + 0.1 * h.x; let t: f32 = sat((u.p - wait) / 0.68); let k: f32 = bell(t) ; var q: vec2f = q0;
  let way: f32 = k * k * u.amt; for (var s: i32 = 0; s < 4; s++) { q = q + curl(q * 1.7 + vec2f(f32(s) * 0.15, u.p * 0.8)) * way * (0.055 + 0.04 * h.y); } q = q + vec2f(way * (h.x - 0.35) * 0.4, -way * h.y * 0.16);
  let size: f32 = mix(1.0, 0.75 + 0.85 * h.y, sat(k * 2.5)); let corner: vec2f = (c - vec2f(0.5)) * 2.0 * u.ext / u.grid * (size * (1.0 + 0.03)); let z: f32 = way * (h.y - 0.4) * 0.75; return V(proj(vec3f(q + corner, z)), vec4f(at + (c - vec2f(0.5)) / u.grid, k, ss(0.42, 0.58, t)), vec4f(c, h));
}
fn frag(a: vec4f, b: vec4f) -> vec4f { let m: vec4f = mix(A(a.xy), B(a.xy), a.w); let r: f32 = length(b.xy - vec2f(0.5)) * 2.0; let round1: f32 = mix(1.0, ss(1.0, 0.7, r), sat(a.z * 3.0)); if (round1 < 0.4) { return vec4f(0.0); } return lit(m, m.rgb * 0.75 * a.z + vec3f(0.35 * a.z * step(0.94, b.z))); }` },
  { id: 'sandBlow', grid: fine(60000), src: `
fn back(uv: vec2f) -> vec4f { return B(uv); }
fn vert(i: i32, c: vec2f) -> V {
  let g: vec2f = cellOf(i); let h: vec2f = h22(g + vec2f(5.0)); let at: vec2f = (g + vec2f(0.5)) / u.grid; let q0: vec2f = cen(at); let front: f32 = (at.x * 0.62 + 0.14 * fbm(q0 * 4.0) + 0.05 * h.x) * 0.8; let t: f32 = sat((u.p - front) / 0.4); let k: f32 = t * t;
  let wind: vec2f = curl(q0 * 2.2 + vec2f(-t * 1.4, u.p)) * 0.13; var q: vec2f = q0 + vec2f(k * (0.75 + 0.95 * h.x), -k * (0.12 + 0.3 * h.y) + 0.12 * t * sin(t * 6.0 + h.x * 6.0) * 0.4) * u.amt + wind * t; let size: f32 = mix(1.03, 0.3 + 0.6 * h.y, sat(t * 5.0)) * (1.0 - ss(0.7, 1.0, t));
  let corner: vec2f = (c - vec2f(0.5)) * 2.0 * u.ext / u.grid * size; return V(proj(vec3f(q + corner, k * (h.y - 0.3) * 0.5)), vec4f(at + (c - vec2f(0.5)) / u.grid, t, h.x), vec4f(c, 0.0, 0.0));
}
fn frag(a: vec4f, b: vec4f) -> vec4f { let m: vec4f = A(a.xy); let d: f32 = sat(a.z * 4.0); return vec4f(mix(m.rgb, m.rgb * (0.7 + 0.7 * a.w) + vec3f(0.08, 0.055, 0.02), d), m.a) * step(length(b.xy - vec2f(0.5)) * d, 0.5); }` },
  { id: 'galaxySpin', grid: fine(60000), src: `
fn back(uv: vec2f) -> vec4f { let q: vec2f = cen(uv); let k: f32 = bell(u.p); let g: f32 = exp(-length(q * vec2f(1.0, 1.6)) * 4.5) * k; let s: f32 = step(0.9965, h21(floor(uv * u.res / 2.0))) * 0.6 * k; return vec4f(vec3f(0.012, 0.012, 0.03) + mix(tA(vec2f(0.5), 6.0).rgb, tB(vec2f(0.5), 6.0).rgb, u.p) * g * 0.7 + vec3f(s), 1.0); }
fn vert(i: i32, c: vec2f) -> V {
  let g: vec2f = cellOf(i); let h: vec2f = h22(g + vec2f(9.0)); let at: vec2f = (g + vec2f(0.5)) / u.grid; let q0: vec2f = cen(at); let r0: f32 = length(q0); let a0: f32 = atan2(q0.y, q0.x); let k: f32 = eio(sat((u.p - 0.12 * h.x) / 0.36)) - eio(sat((u.p - 0.54 - 0.12 * h.x) / 0.34));
  let arm: f32 = floor(h.x * 3.0) / 3.0 * 6.2832; let R: f32 = 0.05 + pow(h.y, 0.75) * 0.72; let spread: vec2f = (h22(g + vec2f(31.0)) - vec2f(0.5)) * 0.16; let a1: f32 = arm + log(R * 14.0) * 2.1 - u.p * 5.0; let to: vec3f = rx(vec3f(cos(a1) * R + spread.x, sin(a1) * R + spread.y, (h22(g + vec2f(77.0)).x - 0.5) * 0.09), 0.95);
  let turn: f32 = k * 2.6 * (1.0 - sat(r0)); let q1: vec2f = rot(q0, turn); let p: vec3f = mix(vec3f(q1, 0.0), to, k); let size: f32 = mix(1.03, 0.45 + 0.6 * h.y, sat(k * 2.0)); let corner: vec2f = (c - vec2f(0.5)) * 2.0 * u.ext / u.grid * size; return V(proj(p + vec3f(corner, 0.0)), vec4f(at + (c - vec2f(0.5)) / u.grid, k, ss(0.46, 0.54, u.p + (h.x - 0.5) * 0.2)), vec4f(c, R, h.x));
}
fn frag(a: vec4f, b: vec4f) -> vec4f { let m: vec4f = mix(A(a.xy), B(a.xy), a.w); let w: f32 = step(length(b.xy - vec2f(0.5)) * sat(a.z * 3.0), 0.5); return lit(m, (m.rgb * 0.7 + vec3f(0.55, 0.6, 0.8) * exp(-b.z * 6.0)) * a.z) * w; }` },
  { id: 'voxelRise', per: 6, grid: fine(5200), src: `
fn back(uv: vec2f) -> vec4f { let c: vec4f = mix(tA(uv, 6.0), tB(uv, 6.0), u.p); return vec4f(c.rgb * 0.16, 1.0); }
fn vert(i: i32, c: vec2f) -> V {
  let f: i32 = i % 6; let g: vec2f = cellOf(i / 6); let h: vec2f = h22(g); let at: vec2f = (g + vec2f(0.5)) / u.grid; let k: f32 = eio(part(0.0, 0.34)) - eio(part(0.66, 1.0)); let m: f32 = ss(0.0, 1.0, (u.p - 0.36 - 0.16 * at.x) / 0.14);
  let v: f32 = mix(lum(tA(at, 3.0)), lum(tB(at, 3.0)), m); let s: vec2f = 2.0 * u.ext / u.grid; let up: f32 = k * (0.03 + 0.34 * v + 0.05 * h.x) * u.amt * (1.0 + 0.5 * bell(m)); let o: vec3f = cubeAt(f, c); let shrink: f32 = mix(1.02, 0.86, k); var p: vec3f = vec3f(cen(at) + o.xy * s * shrink, (o.z - 0.5) * (s.x + up) + up);
  p = rz(p, -0.32 * k); p = rx(p, 0.72 * k); p.y = p.y - 0.04 * k; p.z = p.z - 0.18 * k; let n: vec3f = cubeN(f); let light: f32 = 1.0 - k * (0.52 - 0.52 * max(dot(n, normalize(vec3f(-0.5, -0.45, 0.85))), 0.0)); let ff: vec2f = select(vec2f(0.0), o.xy, f == 0); return V(proj(p), vec4f(at + ff / u.grid, m, light), vec4f(c, k, v));
}
fn frag(a: vec4f, b: vec4f) -> vec4f { let m: vec4f = mix(A(a.xy), B(a.xy), a.z); let e: vec2f = min(b.xy, vec2f(1.0) - b.xy); let rim: f32 = ss(0.1, 0.0, min(e.x, e.y)) * 0.22 * b.z; return lit(dim(m, a.w + 0.12 * b.z), m.rgb * rim); }` },
  { id: 'pointCloud', grid: fine(56000), src: `
fn back(uv: vec2f) -> vec4f { let q: vec2f = cen(uv); let c: vec4f = mix(tA(vec2f(0.5), 7.0), tB(vec2f(0.5), 7.0), u.p); return vec4f(c.rgb * 0.34 * exp(-length(q) * 1.6), 1.0); }
fn vert(i: i32, c: vec2f) -> V {
  let g: vec2f = cellOf(i); let h: vec2f = h22(g + vec2f(2.0)); let at: vec2f = (g + vec2f(0.5)) / u.grid; let k: f32 = eio(part(0.0, 0.32)) - eio(part(0.68, 1.0)); let m: f32 = ss(0.42 + 0.1 * h.x, 0.5 + 0.1 * h.x, u.p); let v: f32 = mix(lum(tA(at, 2.5)), lum(tB(at, 2.5)), m); let q: vec2f = cen(at); let flip: f32 = bell(part(0.36, 0.64));
  var p: vec3f = vec3f(q, k * ((v - 0.5) * 0.75 + (h.y - 0.5) * 0.06) * u.amt); p = p + vec3f(curl(q * 2.0 + vec2f(u.p)) * 0.07, h.x - 0.5) * flip * 0.7; let swing: f32 = k * mix(-0.75, 0.75, eio(part(0.2, 0.8))); p = ry(p, swing); p = rx(p, 0.18 * k); p.z = p.z - 0.32 * k; let size: f32 = mix(1.03, 0.98, k); let corner: vec2f = (c - vec2f(0.5)) * 2.0 * u.ext / u.grid * size;
  return V(proj(p + vec3f(corner, 0.0)), vec4f(at + (c - vec2f(0.5)) / u.grid, k, m), vec4f(c, v, h.x));
}
fn frag(a: vec4f, b: vec4f) -> vec4f { let m: vec4f = mix(A(a.xy), B(a.xy), a.w); return lit(m, m.rgb * 0.8 * a.z + vec3f(0.04, 0.08, 0.12) * a.z) * step(length(b.xy - vec2f(0.5)) * sat(a.z * 3.0), 0.5); }` },
  { id: 'confettiBurst', grid: fine(2600), src: `
fn back(uv: vec2f) -> vec4f { let q: vec2f = cen(uv); let pop: f32 = exp(-pow((u.p - 0.12) * 14.0, 2.0)) * exp(-length(q) * 2.2); return lit(B(unc(q * mix(0.92, 1.0, eo(u.p)))), vec3f(pop * 0.6)); }
fn vert(i: i32, c: vec2f) -> V {
  let g: vec2f = cellOf(i); let h: vec2f = h22(g + vec2f(1.0)); let h2: vec2f = h22(g + vec2f(61.0)); let at: vec2f = (g + vec2f(0.5)) / u.grid; let q0: vec2f = cen(at); let t: f32 = sat((u.p - 0.05 - 0.16 * length(q0)) / 0.8); let go: f32 = eo(t * 1.25); let n: vec2f = q0 / max(length(q0), 0.05); let away: vec2f = (n * (0.25 + 0.55 * h.x) + (h2 - vec2f(0.5)) * 0.5) * go * u.amt;
  let fall: f32 = 2.1 * t * t * (0.7 + 0.6 * h.y) * max(1.0, u.ext.y * 2.0); let sway: f32 = 0.05 * sin(t * 16.0 + h.x * 6.0) * t; var o: vec3f = vec3f((c - vec2f(0.5)) * 2.0 * u.ext / u.grid * mix(1.02, 0.62 + 0.5 * h.x, sat(t * 5.0)), 0.0); let spin: f32 = t * (9.0 + 13.0 * h.y); o = rz(ry(rx(o, spin * (h2.x + 0.3)), spin * h2.y), spin * (h.x - 0.5)); let nrm: vec3f = ry(rx(vec3f(0.0, 0.0, 1.0), spin * (h2.x + 0.3)), spin * h2.y);
  let p: vec3f = vec3f(q0 + away + vec2f(sway, fall), go * (h2.x - 0.25) * 0.85) + o; return V(proj(p), vec4f(at + (c - vec2f(0.5)) / u.grid, t, nrm.z), vec4f(at, h.x, h.y));
}
fn frag(a: vec4f, b: vec4f) -> vec4f { let flat1: vec4f = tA(b.xy, 5.0); let v: f32 = lum(flat1); let party: vec3f = clamp(mix(vec3f(v), flat1.rgb, 1.7) * 1.15 + vec3f(0.08), vec3f(0.0), vec3f(1.0)); let m: vec4f = mix(A(a.xy), vec4f(party * flat1.a, flat1.a), ss(0.02, 0.2, a.z)); return dim(m, mix(1.0, 0.55 + 0.6 * abs(a.w), sat(a.z * 5.0))); }` },
  { id: 'fireflies', add: true, grid: fine(520), src: `
fn back(uv: vec2f) -> vec4f {
  let q: vec2f = cen(uv); var glow: f32 = 0.0; for (var i: i32 = 0; i < 16; i++) { let h: vec2f = h22(vec2f(f32(i), 13.0)); let c: vec2f = vec2f((mod1(f32(i), 4.0) + h.x) / 4.0 - 0.5, (floor(f32(i) / 4.0) + h.y) / 4.0 - 0.5) * 2.0 * u.ext; let R: f32 = ei(sat((u.p - 0.3 - 0.2 * h.x) / 0.5)) * 1.1; glow = max(glow, ss(R, R * 0.35 - 0.06, length(q - c)) * step(0.001, R)); }
  let night: f32 = ss(0.0, 0.32, u.p); let a: vec4f = A(uv); let dark: vec4f = vec4f(a.rgb * mix(vec3f(1.0), vec3f(0.09, 0.1, 0.2), night), a.a); let b: vec4f = B(uv); let warm: vec4f = vec4f(b.rgb * mix(u.col * 0.85, vec3f(1.0), ss(0.6, 0.95, u.p)), b.a); return mix(dark, warm, max(glow, ss(0.86, 1.0, u.p)));
}
fn vert(i: i32, c: vec2f) -> V {
  let g: vec2f = cellOf(i); let h: vec2f = h22(g + vec2f(8.0)); let k: f32 = f32(i); let at: vec2f = (g + h) / u.grid; let q0: vec2f = cen(at); let t: f32 = u.p * 2.0; let q: vec2f = q0 + curl(q0 * 1.6 + vec2f(k * 0.01, t * 0.7)) * 0.16 * u.p + vec2f(sin(t * 2.0 + k), cos(t * 1.7 + k * 1.3)) * 0.035 + vec2f(0.0, -0.12 * u.p); let blink: f32 = pow(0.5 + 0.5 * sin(t * 6.0 + h.x * 60.0), 2.0);
  let life: f32 = ss(h.x * 0.2, h.x * 0.2 + 0.2, u.p) * ss(1.0, 0.72, u.p); let s: f32 = (0.014 + 0.05 * pow(h.y, 4.0)) * (0.5 + 0.7 * blink) * u.amt; return V(proj(vec3f(q + (c - vec2f(0.5)) * 2.0 * s, 0.35 * (h.y - 0.5))), vec4f(c, life * (0.25 + 0.75 * blink), h.y), vec4f(0.0));
}
fn frag(a: vec4f, b: vec4f) -> vec4f { let r: f32 = length(a.xy - vec2f(0.5)) * 2.0; let g: f32 = pow(sat(1.0 - r), 3.0) * 0.75 + ss(0.22, 0.1, r); return vec4f(mix(u.col, vec3f(1.0), ss(0.25, 0.0, r)) * g * a.z, 0.0); }` },
  { id: 'magnetLines', grid: fine(6400), src: `
fn back(uv: vec2f) -> vec4f { let k: f32 = ss(0.0, 0.2, u.p) * ss(1.0, 0.8, u.p); let c: vec4f = mix(tA(uv, 4.0), tB(uv, 4.0), ss(0.4, 0.6, u.p)); return mix(select(A(uv), B(uv), u.p > 0.5), vec4f(c.rgb * 0.2, 1.0), k); }
fn pole(q: vec2f, c: vec2f) -> vec2f { let d: vec2f = q - c; return d / max(dot(d, d), 0.01); }
fn vert(i: i32, c: vec2f) -> V {
  let g: vec2f = cellOf(i); let row: f32 = mod1(g.y, 2.0) * 0.5; let at: vec2f = (g + vec2f(0.25 + row, 0.5)) / u.grid; let q: vec2f = cen(at); let t: f32 = u.p * 5.0; let f: vec2f = pole(q, vec2f(cos(t), sin(t * 0.8)) * 0.42) - pole(q, vec2f(cos(t + 2.6), sin(t * 0.8 + 2.3)) * 0.42); let ang: f32 = atan2(f.y, f.x); let k: f32 = ss(0.0, 0.22, u.p) * ss(1.0, 0.78, u.p);
  let s: f32 = 2.0 * u.ext.x / u.grid.x; let len: f32 = s * (1.0 + 0.45 * sat(length(f) * 0.16)) * k; let o: vec2f = rot((c - vec2f(0.5)) * vec2f(len * 1.7, s * 0.36 * k), ang); return V(proj(vec3f(q + o, 0.0)), vec4f(at, ss(0.42, 0.58, u.p + (h21(g) - 0.5) * 0.14), k), vec4f(c, sat(length(f) * 0.14), cos(ang)));
}
fn frag(a: vec4f, b: vec4f) -> vec4f { let m: vec4f = mix(tA(a.xy, 2.0), tB(a.xy, 2.0), a.z); let d: vec2f = abs(b.xy - vec2f(0.5)) * 2.0; let e: f32 = max(d.x - 0.82, 0.0) / 0.18; if (e * e + d.y * d.y > 1.0) { return vec4f(0.0); } return lit(m * a.w, (m.rgb * 0.35 + vec3f(0.3 * b.z * pow(sat(1.0 - abs(b.y - 0.3) * 4.0), 2.0))) * a.w); }` },
  { id: 'flipDots', grid: fine(5200), src: `
fn back(uv: vec2f) -> vec4f { let k: f32 = ss(0.0, 0.18, u.p) * ss(1.0, 0.82, u.p); return mix(select(A(uv), B(uv), u.p > 0.5), vec4f(0.028, 0.03, 0.036, 1.0), k); }
fn vert(i: i32, c: vec2f) -> V {
  let g: vec2f = cellOf(i); let at: vec2f = (g + vec2f(0.5)) / u.grid; let k: f32 = ss(0.0, 0.18, u.p) * ss(1.0, 0.82, u.p); let t: f32 = eback(sat((u.p - 0.2 - 0.36 * at.x - 0.07 * h21(g)) / 0.17)); let a: f32 = t * PI; let s: f32 = 2.0 * u.ext.x / u.grid.x * mix(1.0, 0.94, k); var o: vec3f = vec3f((c - vec2f(0.5)) * s, 0.0); o = rz(o, 0.785); o = ry(o, a); o = rz(o, -0.785); let n: vec3f = ry(vec3f(0.0, 0.0, 1.0), a);
  return V(proj(vec3f(cen(at), 0.02 * k) + o), vec4f(at, select(0.0, 1.0, t > 0.5), n.z), vec4f(c, k, bell(t)));
}
fn frag(a: vec4f, b: vec4f) -> vec4f { let r: f32 = length(b.xy - vec2f(0.5)) * 2.0; if (r > 1.0) { return vec4f(0.0); } let m: vec4f = mix(tA(a.xy, 2.5), tB(a.xy, 2.5), a.z); let shade1: f32 = 0.62 + 0.45 * abs(a.w) + 0.16 * (0.5 - b.y); return lit(dim(m, shade1), vec3f(0.25 * ss(0.5, 1.0, b.w) * ss(0.6, 1.0, r))) * b.z; }` },
  { id: 'snowStorm', grid: fine(9000), src: `
fn back(uv: vec2f) -> vec4f { let q: vec2f = cen(uv); let k: f32 = bell(u.p); let n: f32 = fbm(q * 2.4 + vec2f(u.p * 7.0, -u.p * 3.0)); let fog: f32 = sat(pow(k, 1.3) * 1.35 - 0.25 + (n - 0.5) * 0.9 * k); let c: vec4f = mix(softA(uv, 0.03 * k), softB(uv, 0.03 * k), ss(0.46, 0.54, u.p)); return mix(c, vec4f(0.9, 0.94, 0.985, 1.0) , fog); }
fn vert(i: i32, c: vec2f) -> V {
  let k: f32 = f32(i); let h: vec2f = h22(vec2f(k, 3.0)); let h2: vec2f = h22(vec2f(k, 47.0)); let z: f32 = h2.x * 1.25 - 0.6; let wide: vec2f = u.ext * (1.6 - z) / 1.6 + vec2f(0.12); let sp: f32 = 2.6 + 2.2 * h2.y; var q: vec2f = vec2f(fract(h.x + u.p * sp * 0.6), fract(h.y + u.p * sp * 0.42)) * 2.0 - vec2f(1.0); q = q * wide + vec2f(0.0, 0.05 * sin(u.p * 14.0 + k));
  let on: f32 = step(h11(k + 0.5), pow(bell(u.p), 0.9) * 1.15); let s: f32 = (0.0035 + 0.0075 * h2.y * h2.y) * on * ss(0.0, 0.1, u.p) * ss(1.0, 0.9, u.p); let dir: vec2f = normalize(vec2f(0.6, 0.42)); let l: vec2f = (c - vec2f(0.5)) * 2.0; let o: vec2f = dir * l.x * s * 2.1 + vec2f(-dir.y, dir.x) * l.y * s; return V(proj(vec3f(q + o, z)), vec4f(l, 0.6 + 0.4 * h2.y, 0.0), vec4f(0.0));
}
fn frag(a: vec4f, b: vec4f) -> vec4f { let r: f32 = ss(1.0, 0.35, length(a.xy)); if (r < 0.3) { return vec4f(0.0); } return vec4f(0.96, 0.98, 1.0, 1.0) * r * a.z; }` },
];
