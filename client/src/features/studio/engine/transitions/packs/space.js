/* 3D space: cloth, paper, cubes and rooms. How they are written: ../kit.js */
const sheet = (n) => (q, asp) => { const k = Math.sqrt((n * Math.max(q, 0.5)) / asp); return [2 * Math.round((k * asp) / 2), Math.round(k)]; }; // even: the curtain parts between two columns
export const space = [
  { id: 'silkCloth', grid: sheet(9000), src: `
fn back(uv: vec2f) -> vec4f { let k: f32 = ss(0.15, 1.0, u.p); return dim(B(uv), 0.62 + 0.38 * k); }
fn at3(e: vec2f) -> vec3f {
  let q: vec2f = cen(e); let k: f32 = eio(part(0.0, 0.8)); let far: f32 = length(q - vec2f(u.ext.x, -u.ext.y)) / (2.0 * length(u.ext)); let pull: f32 = ei(sat(u.p * 1.45 - far * 0.42)); let w: f32 = ss(0.0, 0.3, u.p); let gather: f32 = 1.0 - 0.45 * pull;
  let fold: f32 = sin(q.x * 9.0 + q.y * 5.0 + u.p * 7.0) * 0.045 + sin(q.x * 4.0 - q.y * 8.0 - u.p * 6.0) * 0.05 + sin((q.x * 0.7 + q.y) * 19.0 + u.p * 10.0) * 0.016; return vec3f((q.x - u.ext.x) * gather + u.ext.x + pull * (u.ext.x * 2.6 + 0.5), (q.y + u.ext.y) * gather - u.ext.y - pull * 0.75 + fold * w * 0.5, fold * w * 1.6 * u.amt + 0.3 * pull + 0.05 * k);
}
fn vert(i: i32, c: vec2f) -> V { let e: vec2f = (cellOf(i) + c) / u.grid; let p: vec3f = at3(e); let d: f32 = 0.012; let n: vec3f = normalize(cross(at3(e + vec2f(d, 0.0)) - p, at3(e + vec2f(0.0, d)) - p)); return V(proj(p), vec4f(e, ss(0.0, 0.25, u.p), 0.0), vec4f(n, 0.0)); }
fn frag(a: vec4f, b: vec4f) -> vec4f { var n: vec3f = normalize(b.xyz); if (n.z < 0.0) { n = -n; } let l: f32 = max(dot(n, normalize(vec3f(-0.45, -0.55, 0.75))), 0.0); let s: f32 = pow(max(dot(n, normalize(vec3f(-0.2, -0.45, 0.9))), 0.0), 22.0); let c: vec4f = A(a.xy); return lit(dim(c, mix(1.0, 0.3 + 0.85 * l, a.z)), vec3f(0.32 * pow(s, 2.0)) * a.z); }` },
  { id: 'theatreCurtain', grid: sheet(9000), src: `
fn back(uv: vec2f) -> vec4f { let k: f32 = part(0.1, 1.0); let q: vec2f = cen(uv); let spot: f32 = ss(1.0, 0.1, length(q * vec2f(0.8, 1.0))); return dim(B(unc(q * mix(0.92, 1.0, eo(k)))), mix(0.35 + 0.5 * spot, 1.0, ss(0.3, 0.95, u.p))); }
fn at3(e: vec2f, s: f32) -> vec3f {
  let w: f32 = ss(0.0, 0.22, u.p); let o: f32 = eio(part(0.14, 1.0)); let lag: f32 = 0.16 * bell(o) * e.y * e.y; let x01: f32 = e.x; let squeeze: f32 = mix(1.0, 0.16, sat(o - lag * 0.6)); let edge: f32 = u.ext.x * (1.0 + 0.25 * o); let x: f32 = edge - (1.0 - x01) * u.ext.x * squeeze * 1.0 - (edge - u.ext.x) * (1.0 - o) ; let fold: f32 = cos(x01 * 6.2832 * 6.0 + e.y * 0.8) * 0.5 + 0.25 * cos(x01 * 6.2832 * 13.0 + 1.0);
  return vec3f(s * (x + o * 0.35 + 0.01 * fold * w), (e.y - 0.5) * 2.0 * u.ext.y * (1.0 + 0.04 * w) + 0.012 * fold * w, (fold * 0.075 * w + 0.03 * w) * u.amt);
}
fn vert(i: i32, c: vec2f) -> V { let e: vec2f = (cellOf(i) + c) / u.grid; let s: f32 = select(-1.0, 1.0, e.x > 0.5 || (e.x == 0.5 && c.x < 0.5)); let l: vec2f = vec2f(abs(e.x - 0.5) * 2.0, e.y); let p: vec3f = at3(l, s); let d: f32 = 0.006; let n: vec3f = normalize(cross(at3(l + vec2f(d, 0.0), s) - p, at3(l + vec2f(0.0, d), s) - p) * s); return V(proj(p), vec4f(e, ss(0.0, 0.22, u.p), l.x), vec4f(n, p.z)); }
fn frag(a: vec4f, b: vec4f) -> vec4f { var n: vec3f = normalize(b.xyz); if (n.z < 0.0) { n = -n; } let l: f32 = max(dot(n, normalize(vec3f(-0.4, -0.35, 0.85))), 0.0); let sheen: f32 = pow(1.0 - n.z, 1.5) * 0.18; let c: vec4f = A(a.xy); return lit(dim(c, mix(1.0, 0.22 + 0.9 * l + b.w * 2.2, a.z)), c.rgb * sheen * a.z); }` },
  { id: 'ribbonTwist', grid: (q, asp) => [Math.round(100 * Math.max(q, 0.5)), asp > 1 ? 9 : 14], src: `
fn back(uv: vec2f) -> vec4f { let c: vec4f = mix(tA(uv, 6.0), tB(uv, 6.0), u.p); return vec4f(c.rgb * 0.18, 1.0); }
fn vert(i: i32, c: vec2f) -> V {
  let g: vec2f = cellOf(i); let x: f32 = (g.x + c.x) / u.grid.x; let mid: f32 = (g.y + 0.5) / u.grid.y; let t: f32 = eio(sat((u.p - 0.12 - 0.26 * x - 0.14 * mid) / 0.42)); let a: f32 = t * PI; let h: f32 = u.ext.y / u.grid.y; let q: vec2f = cen(vec2f(x, mid)); let o: vec3f = rx(vec3f(0.0, (c.y - 0.5) * 2.0 * h, 0.0), a); let lift: f32 = 0.1 * bell(t) * u.amt * sin(x * 9.0 + mid * 5.0); let n: vec3f = rx(vec3f(0.0, 0.0, 1.0), a); let up: f32 = select(c.y, 1.0 - c.y, true);
  return V(proj(vec3f(q, 0.0) + o * (1.0 + 0.004) + vec3f(0.0, 0.0, lift)), vec4f(x, (g.y + c.y) / u.grid.y, (g.y + up) / u.grid.y, n.z), vec4f(n.y, bell(t), 0.0, 0.0));
}
fn frag(a: vec4f, b: vec4f) -> vec4f { let c: vec4f = select(B(vec2f(a.x, a.z)), A(a.xy), a.w > 0.0); let l: f32 = 0.45 + 0.6 * abs(a.w) - 0.2 * b.x * sign(a.w); return lit(dim(c, mix(1.0, l, b.y)), vec3f(0.4 * exp(-pow((abs(a.w) - 0.72) * 9.0, 2.0)) * b.y)); }` },
  { id: 'paperRoll', src: `
fn tr(uv: vec2f) -> vec4f {
  let q: vec2f = rot(cen(uv), -0.14); let W: f32 = u.ext.x + u.ext.y * 0.3; let R0: f32 = 0.05; let done: f32 = eio(u.p) ; let R: f32 = R0 + 0.075 * done; let e: f32 = -W - R * 1.2 + done * (2.0 * W + R * 3.2); let d: f32 = q.x - e; let bbox: vec2f = vec2f(0.0);
  let base: vec4f = B(uv); if (d < -R) { return dim(base, 1.0 - 0.45 * exp((d + R) * 14.0)); } if (d > R) { return dim(A(uv), 1.0 - 0.5 * exp(-(d - R) * 16.0)); }
  let s: f32 = d / R; let th: f32 = asin(clamp(s, -1.0, 1.0)); let x: f32 = e + R * (PI - th) * 1.0; let p: vec2f = unc(rot(vec2f(x, q.y), 0.14)); let front: vec4f = A(mir(p)); let shade1: f32 = 0.45 + 0.62 * cos(th + 0.5); let paper: vec3f = mix(vec3f(0.95, 0.94, 0.91), front.rgb, 0.16); let turns: f32 = 0.05 * sin((x + q.y * 0.02) * 90.0) * 0.0; let hi: f32 = exp(-pow((s + 0.38) * 5.0, 2.0)) * 0.16; return vec4f(paper * (shade1 + turns) + vec3f(hi) + bbox.x, 1.0);
}` },
  { id: 'globeWrap', src: `
fn tr(uv: vec2f) -> vec4f {
  let q: vec2f = cen(uv); let k: f32 = eio(part(0.0, 0.36)) - eio(part(0.64, 1.0)); let R: f32 = mix(length(u.ext) * 1.9, 0.36, pow(k, 0.55)); let r: f32 = length(q) / R; let m: f32 = part(0.3, 0.7); let bg: vec3f = mix(tA(vec2f(0.5), 7.0).rgb, tB(vec2f(0.5), 7.0).rgb, m) * (0.3 - 0.16 * length(q)); let atm: f32 = exp(-max(r - 1.0, 0.0) * R * 16.0) * 0.4 * k; let sky: vec4f = vec4f(bg + vec3f(0.45, 0.65, 1.0) * atm + vec3f(0.6) * step(0.9975, h21(floor(uv * u.res / 2.0))) * k, 1.0);
  if (r > 1.0) { return sky; } let z: f32 = sqrt(max(1.0 - r * r, 0.0)); let n: vec3f = vec3f(q / R, z); let tilt: f32 = 0.35 * k; let v: vec3f = vec3f(n.x, n.y * cos(tilt) + n.z * sin(tilt), n.z * cos(tilt) - n.y * sin(tilt)); let lon: f32 = atan2(v.x, v.z) + eio(part(0.22, 0.78)) * 6.2832; let lat: f32 = asin(clamp(v.y, -1.0, 1.0)); let ball: vec2f = vec2f(lon / PI * 1.0 + 0.5, lat / PI * 1.15 + 0.5); let flat1: vec2f = uv; let half1: f32 = part(0.22, 0.78);
  let ta: vec2f = mix(flat1, ball, k); let tb: vec2f = mix(flat1, ball - vec2f(2.0, 0.0), k); let side: f32 = step(3.14159 * (0.95 + 0.1 * half1), lon); let pic: vec4f = select(mA(ta), mB(tb), (side > 0.5 && k > 0.02) || (k <= 0.02 && u.p > 0.5)); let l: f32 = max(dot(n, normalize(vec3f(-0.45, -0.5, 0.75))), 0.0); let c: vec4f = lit(dim(pic, mix(1.0, 0.18 + 0.95 * l, k)), vec3f(0.45, 0.65, 1.0) * pow(1.0 - z, 3.0) * 0.55 * k + vec3f(pow(l, 30.0) * 0.3 * k)); return mix(sky, c, cov((r - 1.0) * R));
}` },
  { id: 'accordionFold', grid: (q, asp) => [asp > 1 ? 12 : 8, 2], src: `
fn back(uv: vec2f) -> vec4f { let c: vec4f = mix(tA(vec2f(0.5), 6.0), tB(vec2f(0.5), 6.0), u.p); return vec4f(c.rgb * 0.25, 1.0); }
fn vert(i: i32, c: vec2f) -> V {
  let g: vec2f = cellOf(i); let isB: f32 = g.y; let n: f32 = u.grid.x; let k: f32 = eio(part(0.0, 1.0)); let open1: f32 = select(1.0 - k, k, isB > 0.5); let w: f32 = 2.0 * u.ext.x / n; let ww: f32 = w * open1; let dep: f32 = sqrt(max(w * w - ww * ww, 0.0)) * 0.9 * u.amt; let j: f32 = g.x + c.x; let up: f32 = mod1(j, 2.0); let left: f32 = select(-u.ext.x, -u.ext.x + 2.0 * u.ext.x * (1.0 - k), isB > 0.5); let y: f32 = (c.y - 0.5) * 2.0 * u.ext.y; let slope: f32 = select(-1.0, 1.0, mod1(g.x, 2.0) < 0.5);
  let xx: f32 = left + j * ww; return V(proj(vec3f(xx, y, -up * dep)), vec4f(j / n, c.y, isB, slope * (1.0 - open1)), vec4f(open1, up, 0.0, 0.0));
}
fn frag(a: vec4f, b: vec4f) -> vec4f { let m: vec4f = select(A(a.xy), B(a.xy), a.z > 0.5); let f: f32 = 1.0 - b.x; return lit(dim(m, 1.0 - 0.32 * f - 0.3 * a.w * sat(f * 3.0) - 0.28 * b.y * sat(f * 3.0)), vec3f(0.1 * max(-a.w, 0.0))); }` },
  { id: 'dominoFall', per: 6, grid: (q, asp) => [asp > 1 ? 14 : 9, 1], src: `
fn back(uv: vec2f) -> vec4f { return B(uv); }
fn vert(i: i32, c: vec2f) -> V {
  let f: i32 = i % 6; let g: f32 = f32(i / 6); let n: f32 = u.grid.x; let mid: f32 = (g + 0.5) / n; let t: f32 = sat((u.p - 0.05 - 0.55 * mid) / 0.36); let fall: f32 = t * t * (1.0 + 0.0 * n); let hit1: f32 = 0.0; let a: f32 = min(fall * 1.75, 1.62) + hit1; let w: f32 = 2.0 * u.ext.x / n; let o: vec3f = cubeAt(f, c); let hgt: f32 = 2.0 * u.ext.y;
  var p: vec3f = vec3f(o.x * w * 1.002, (o.y - 0.5) * hgt, (o.z - 0.5) * 0.05); p = rz(p, a * 0.92); p = ry(p, -0.5 * sat(fall * 2.0)); let slip: f32 = ei(sat((t - 0.55) / 0.45)); p = p + vec3f(cen(vec2f(mid, 0.5)).x + 0.0, u.ext.y + slip * 1.4, 0.02 * g * sat(t * 6.0) + 0.12 * sat(fall)); let nr: vec3f = rz(cubeN(f), a * 0.92); return V(proj(p), vec4f((g + c.x) / n, c.y, f32(f), sat(t * 6.0)), vec4f(nr, fall));
}
fn frag(a: vec4f, b: vec4f) -> vec4f { let m: vec4f = A(a.xy); let l: f32 = 0.55 + 0.55 * max(dot(normalize(b.xyz), normalize(vec3f(-0.4, -0.6, 0.7))), 0.0); if (a.z > 0.5) { return dim(vec4f(tA(a.xy, 4.0).rgb, 1.0), 0.75 * l); } return dim(m, mix(1.0, l, a.w)); }` },
  { id: 'magicCube', per: 6, grid: () => [9, 3], src: `
fn back(uv: vec2f) -> vec4f { let c: vec4f = mix(tA(vec2f(0.5), 7.0), tB(vec2f(0.5), 7.0), u.p); return vec4f(c.rgb * (0.34 - 0.25 * length(cen(uv))), 1.0); }
fn vert(i: i32, c: vec2f) -> V {
  let f: i32 = i % 6; let j: i32 = i / 6; let g: vec3f = vec3f(f32(j % 3), f32((j / 3) % 3), f32(j / 9)); let k: f32 = eio(part(0.0, 0.26)) - eio(part(0.74, 1.0)); let s: vec3f = vec3f(2.0 * u.ext.x, 2.0 * u.ext.y, 2.0 * u.ext.x) / 3.0; let o: vec3f = cubeAt(f, c); var p: vec3f = (g - vec3f(1.0) + o * mix(1.0, 0.955, k)) * s; let t: f32 = eio(sat((u.p - 0.24 - 0.13 * g.y) / 0.26)); p = ry(p, -t * PI * 0.5); var n: vec3f = ry(cubeN(f), -t * PI * 0.5);
  let z: f32 = mix(1.0, 0.56, k); p = vec3f(p.xy, p.z) ; let t1: f32 = 0.42 * k; let t2: f32 = 0.5 * k; p = rx(ry(p, t2), -t1); n = rx(ry(n, t2), -t1); p = p * z; p.z = p.z - u.ext.x * mix(1.0, 0.7, k); var e: vec2f = vec2f(-1.0); if (f == 0) { e = vec2f(g.x + c.x, g.y + c.y) / 3.0; if (g.z < 1.5) { e = vec2f(-1.0); } } if (f == 3) { e = vec2f((2.0 - g.z) + c.x, g.y + c.y) / 3.0; if (g.x < 1.5) { e = vec2f(-1.0); } }
  return V(proj(p), vec4f(e, f32(f), k), vec4f(n, h21(vec2f(f32(j), f32(f)))));
}
fn frag(a: vec4f, b: vec4f) -> vec4f { let l: f32 = 0.5 + 0.6 * max(dot(normalize(b.xyz), normalize(vec3f(-0.25, -0.5, 0.85))), 0.0); if (a.x < -0.5) { return vec4f(vec3f(0.035 + 0.03 * b.w) * l, 1.0); } if (a.z > 0.5) { return dim(B(a.xy), mix(1.0, l, a.w)); } return dim(A(a.xy), mix(1.0, l, a.w)); }` },
  { id: 'corridorFlight', src: `
fn tr(uv: vec2f) -> vec4f {
  let q: vec2f = cen(uv); let k: f32 = ss(0.0, 0.22, u.p); let len: f32 = 7.0; let fly: f32 = eio(u.p) * (len - 1.6); let roll1: f32 = 0.12 * sin(u.p * 6.2832) ; let rd: vec3f = normalize(vec3f(rot(q, roll1), 1.6)); let hw: vec2f = u.ext; let tx: f32 = hw.x / max(abs(rd.x), 0.0001); let ty: f32 = hw.y / max(abs(rd.y), 0.0001); let t: f32 = min(tx, ty); let z: f32 = t * rd.z + fly; let end1: f32 = (len - fly) / rd.z;
  var c: vec3f = vec3f(0.0); if (end1 < t) { let e: vec2f = rd.xy * end1; c = B(unc(e)).rgb; } else {
    let glow: vec3f = tB(vec2f(0.5), 6.0).rgb; let fog: f32 = exp(-(z - fly) * 0.32); if (tx < ty) { let y: f32 = rd.y * t; let i: f32 = floor(z / 1.5); let f: vec2f = vec2f(fract(z / 1.5), y / (hw.y * 2.0) + 0.5); let inn: vec2f = (f - vec2f(0.5)) / vec2f(0.8, 0.62) + vec2f(0.5); let d: f32 = sdBox(f - vec2f(0.5), vec2f(0.4, 0.31)); let odd: f32 = mod1(i + select(0.0, 1.0, rd.x > 0.0), 2.0); let x: f32 = select(1.0 - inn.x, inn.x, rd.x < 0.0); let pic: vec4f = select(tA(vec2f(x, inn.y), 1.0), tB(vec2f(x, inn.y), 1.0), odd > 0.5); c = mix(vec3f(0.05, 0.052, 0.065) + pic.rgb * 0.25 * exp(-max(d, 0.0) * 22.0), pic.rgb * 1.1, ss(0.006, -0.006, d)); } else { let x: f32 = rd.x * t; let line: f32 = ss(0.03, 0.0, abs(fract(z / 1.5) - 0.5) * 1.5); let strip: f32 = ss(0.02, 0.0, abs(abs(x) - hw.x * 0.9)); c = vec3f(0.035, 0.037, 0.048) + vec3f(0.5, 0.65, 1.0) * strip * 0.9 + vec3f(0.12) * line * step(0.0, rd.y); let rx1: f32 = floor(z / 1.5); let side: vec4f = select(tA(vec2f(0.5), 5.0), tB(vec2f(0.5), 5.0), mod1(rx1 + select(0.0, 1.0, x > 0.0), 2.0) > 0.5); c = c + side.rgb * 0.22 * pow(abs(x) / hw.x, 2.0); }
    c = mix(glow * 0.35, c, fog);
  }
  let out1: vec4f = mix(A(unc(q * (1.0 - 0.5 * u.p))), vec4f(c, 1.0), ss(0.02, 0.24, u.p + 0.12 * (1.0 - length(q) / length(u.ext)) - 0.08)); return mix(out1, B(uv), ss(0.93, 1.0, u.p)) * (k * 0.0 + 1.0);
}` },
  { id: 'screenCarousel', grid: () => [24, 8], src: `
fn back(uv: vec2f) -> vec4f { let q: vec2f = cen(uv); let c: vec4f = mix(tA(vec2f(0.5), 7.0), tB(vec2f(0.5), 7.0), u.p); let f: f32 = exp(-abs(q.y - 0.42) * 5.0) * 0.3; return vec4f(c.rgb * (0.12 + f) + vec3f(0.01), 1.0); }
fn vert(i: i32, c: vec2f) -> V {
  let g: vec2f = cellOf(i); let n: f32 = 8.0; let s: f32 = 6.2832 / n; let e: vec2f = vec2f((g.x + c.x) / u.grid.x, c.y); let k: f32 = eio(part(0.0, 0.3)) - eio(part(0.7, 1.0)); let R: f32 = u.ext.x * 1.12 / tan(s * 0.5) ; let turn: f32 = eio(part(0.18, 0.82)) * s * 3.0; let a: f32 = g.y * s - turn; let o: vec3f = vec3f((e.x - 0.5) * 2.0 * u.ext.x, (e.y - 0.5) * 2.0 * u.ext.y, R); var p: vec3f = ry(o, a); p.z = p.z - R; p = rx(p + vec3f(0.0, 0.0, R * 0.0), 0.1 * k); p.z = p.z - 1.35 * k * max(u.ext.x, 1.0); let isB: f32 = select(0.0, 1.0, g.y == 3.0 || g.y == 1.0 || g.y == 6.0); return V(proj(p), vec4f(e, isB, k), vec4f(cos(a), g.y, 0.0, 0.0));
}
fn frag(a: vec4f, b: vec4f) -> vec4f { if (b.x < 0.05) { return vec4f(0.0); } let d: f32 = sdR(cen(a.xy), u.ext, 0.06 * a.w + 0.0001); let v: f32 = select(1.0, cov(d * 0.6), a.w > 0.02); let m: vec4f = select(A(a.xy), B(a.xy), a.z > 0.5); return lit(dim(m, mix(1.0, 0.35 + 0.65 * b.x, a.w)), vec3f(0.35 * exp(-abs(d) * 90.0) * a.w)) * v; }` },
];
