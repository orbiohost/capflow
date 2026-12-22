/*
 * The WebGPU twin of the clip grade in engine/gl.js (GLFx): colour correction, curves, HSL, colour
 * wheels, LUTs, chroma key, masks, mosaic regions and the Basic effects, in one WGSL pass with the
 * same process(source, w, h, opts) contract. The shader is a line-by-line port of gl.js's FRAG,
 * so both engines give the same picture (Lab > GPU parity checks it); a change to one must be
 * made to the other.
 *
 * gl.js's v_uv already has (0, 0) at the top left, as WebGPU's does: no flips here.
 */
import { layoutStruct, packStruct } from './wgsl';

const F = (names) => names.split(/\s+/).filter(Boolean).map((name) => ({ name, type: 'f32' }));
const LAYOUT = layoutStruct([
  { name: 'res', type: 'vec2f' },
  ...F(`time exposure brightness contrast saturation vibrance temp tint high shadow sharp vignette hue
    useCurves lutMix lutSize useHsl whites blacks fade useHueCurves sec secShow secSoft secHueShift
    chroma tol soft spill maskType maskRot feather invert useBrush useSeg mosaicCount
    glitch vhs grain mirror rgb old zoomBlur pixel invertFx flash spinBlur motionBlur motionDir tiltShift
    chromatic kaleido kaleidoN fisheye swirl wave ripple jelly neon sketch comic halftone posterize emboss
    duotone duoMode colorPop popHue rainbow thermal nightVision crt dither bloom shine zoomPulse strobe`),
  { name: 'secHue', type: 'vec2f' }, { name: 'secSat', type: 'vec2f' }, { name: 'secLum', type: 'vec2f' },
  { name: 'secAdj', type: 'vec4f' }, { name: 'maskRect', type: 'vec4f' }, { name: 'mosaicSize', type: 'vec4f' },
  { name: 'vigShape', type: 'vec3f' }, { name: 'lift', type: 'vec3f' }, { name: 'gamma', type: 'vec3f' }, { name: 'gain', type: 'vec3f' }, { name: 'key', type: 'vec3f' },
  { name: 'mosaic', type: 'vec4f[4]' }, { name: 'hsl', type: 'vec4f[8]' },
]);

const SHADER = /* wgsl */ `${LAYOUT.struct}
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var samp: sampler;
@group(0) @binding(2) var t_tex: texture_2d<f32>;
@group(0) @binding(3) var t_curves: texture_2d<f32>;
@group(0) @binding(4) var t_lut: texture_3d<f32>;
@group(0) @binding(5) var t_brush: texture_2d<f32>;
@group(0) @binding(6) var t_seg: texture_2d<f32>;
@group(0) @binding(7) var t_hcurves: texture_2d<f32>;
struct VOut { @builtin(position) pos: vec4f, @location(0) uv: vec2f };
@vertex fn vs(@builtin(vertex_index) i: u32) -> VOut {
  let xy = vec2f(f32((i << 1u) & 2u), f32(i & 2u)) * 2.0 - 1.0;
  var o: VOut;
  o.pos = vec4f(xy, 0.0, 1.0);
  o.uv = vec2f(xy.x * 0.5 + 0.5, 0.5 - xy.y * 0.5);
  return o;
}

const PI = 3.14159265;
fn tx(t: texture_2d<f32>, uv: vec2f) -> vec4f { return textureSampleLevel(t, samp, uv, 0.0); }
fn hash(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453); }
fn luma(c: vec3f) -> f32 { return dot(c, vec3f(0.2126, 0.7152, 0.0722)); }
fn gmod(x: f32, y: f32) -> f32 { return x - y * floor(x / y); }
fn aspectVec() -> vec2f { return vec2f(u.res.x / u.res.y, 1.0); }

fn edges(uv: vec2f, width: f32) -> f32 {
  let px = width / u.res;
  let tl = luma(tx(t_tex, uv + px * vec2f(-1.0, -1.0)).rgb);
  let t = luma(tx(t_tex, uv + px * vec2f(0.0, -1.0)).rgb);
  let tr = luma(tx(t_tex, uv + px * vec2f(1.0, -1.0)).rgb);
  let l = luma(tx(t_tex, uv + px * vec2f(-1.0, 0.0)).rgb);
  let r = luma(tx(t_tex, uv + px * vec2f(1.0, 0.0)).rgb);
  let bl = luma(tx(t_tex, uv + px * vec2f(-1.0, 1.0)).rgb);
  let b = luma(tx(t_tex, uv + px * vec2f(0.0, 1.0)).rgb);
  let br = luma(tx(t_tex, uv + px * vec2f(1.0, 1.0)).rgb);
  let gx = -tl - 2.0 * l - bl + tr + 2.0 * r + br;
  let gy = -tl - 2.0 * t - tr + bl + 2.0 * b + br;
  return clamp(length(vec2f(gx, gy)), 0.0, 1.5);
}

fn duoPalette(l: f32) -> vec3f {
  var a = vec3f(0.0);
  var b = vec3f(1.0);
  if (u.duoMode < 0.5) { a = vec3f(0.24, 0.05, 0.35); b = vec3f(1.0, 0.62, 0.28); }
  else if (u.duoMode < 1.5) { a = vec3f(0.02, 0.1, 0.28); b = vec3f(0.35, 0.95, 0.92); }
  else if (u.duoMode < 2.5) { a = vec3f(0.12, 0.0, 0.32); b = vec3f(1.0, 0.25, 0.75); }
  else if (u.duoMode < 3.5) { a = vec3f(0.04, 0.16, 0.1); b = vec3f(0.86, 0.95, 0.55); }
  else { a = vec3f(0.06); b = vec3f(0.96, 0.93, 0.86); }
  return mix(a, b, smoothstep(0.02, 0.98, l));
}

fn thermalRamp(l: f32) -> vec3f {
  var c = mix(vec3f(0.02, 0.0, 0.25), vec3f(0.45, 0.0, 0.7), smoothstep(0.0, 0.25, l));
  c = mix(c, vec3f(0.95, 0.1, 0.25), smoothstep(0.2, 0.45, l));
  c = mix(c, vec3f(1.0, 0.6, 0.0), smoothstep(0.45, 0.7, l));
  return mix(c, vec3f(1.0, 1.0, 0.75), smoothstep(0.7, 1.0, l));
}

fn bayer4(p: vec2f) -> f32 {
  let x = i32(gmod(p.x, 4.0));
  let y = i32(gmod(p.y, 4.0));
  let i = clamp(x + y * 4, 0, 15);
  var m = array<f32, 16>(0.0, 8.0, 2.0, 10.0, 12.0, 4.0, 14.0, 6.0, 3.0, 11.0, 1.0, 9.0, 15.0, 7.0, 13.0, 5.0);
  return (m[i] + 0.5) / 16.0;
}

fn crtBend(uv: vec2f, k: f32) -> vec2f {
  var p = uv * 2.0 - 1.0;
  p *= 1.0 + k * 0.12 * dot(p.yx, p.yx);
  return p * 0.5 + 0.5;
}

fn rgb2hsv(c: vec3f) -> vec3f {
  let K = vec4f(0.0, -1.0 / 3.0, 2.0 / 3.0, -1.0);
  let p = mix(vec4f(c.bg, K.wz), vec4f(c.gb, K.xy), step(c.b, c.g));
  let q = mix(vec4f(p.xyw, c.r), vec4f(c.r, p.yzx), step(p.x, c.r));
  let d = q.x - min(q.w, q.y);
  return vec3f(abs(q.z + (q.w - q.y) / (6.0 * d + 1e-10)), d / (q.x + 1e-10), q.x);
}
fn hsv2rgb(c: vec3f) -> vec3f {
  let K = vec4f(1.0, 2.0 / 3.0, 1.0 / 3.0, 3.0);
  let p = abs(fract(c.xxx + K.xyz) * 6.0 - K.www);
  return c.z * mix(K.xxx, clamp(p - K.xxx, vec3f(0.0), vec3f(1.0)), c.y);
}

fn srcUv(uv0: vec2f) -> vec2f {
  var uv = uv0;
  if (u.mirror > 0.5) {
    if (u.mirror < 1.5 || u.mirror > 2.5) { uv.x = select(uv.x, 1.0 - uv.x, uv.x > 0.5); }
    if (u.mirror > 1.5) { uv.y = select(uv.y, 1.0 - uv.y, uv.y > 0.5); }
  }
  let asp = aspectVec();
  if (u.crt > 0.0) { uv = crtBend(uv, u.crt); }
  if (u.zoomPulse > 0.0) {
    let beat = exp(-fract(u.time * 2.0) * 5.0);
    uv = (uv - 0.5) / (1.0 + u.zoomPulse * 0.14 * beat) + 0.5;
  }
  if (u.kaleido > 0.0) {
    let p = (uv - 0.5) * asp;
    let r = length(p);
    let seg = PI * 2.0 / u.kaleidoN;
    var a = atan2(p.y, p.x) + u.time * 0.25 * u.kaleido;
    a = gmod(a, seg);
    a = abs(a - seg * 0.5);
    let k = vec2f(cos(a), sin(a)) * r / asp + 0.5;
    uv = mix(uv, k, smoothstep(0.0, 0.25, u.kaleido));
  }
  if (u.fisheye > 0.0) {
    let p = uv - 0.5;
    let r = length(p * asp) / length(asp);
    uv = 0.5 + p * (1.0 - u.fisheye * 0.45 + u.fisheye * 1.8 * r * r);
  }
  if (u.swirl > 0.0) {
    let p = (uv - 0.5) * asp;
    let r = length(p);
    let k = max(0.0, 1.0 - r / 0.6);
    let a = u.swirl * 4.0 * k * k * (0.85 + 0.15 * sin(u.time * 1.3));
    let cs = cos(a);
    let sn = sin(a);
    uv = vec2f(cs * p.x - sn * p.y, sn * p.x + cs * p.y) / asp + 0.5;
  }
  if (u.wave > 0.0) {
    uv.x += sin(uv.y * 14.0 + u.time * 3.0) * 0.025 * u.wave;
    uv.y += sin(uv.x * 9.0 + u.time * 2.2) * 0.012 * u.wave;
  }
  if (u.ripple > 0.0) {
    let p = (uv - 0.5) * asp;
    let d = length(p);
    uv += (p / max(d, 1e-3)) / asp * sin(d * 46.0 - u.time * 7.0) * 0.009 * u.ripple * smoothstep(0.9, 0.0, d);
  }
  if (u.jelly > 0.0) {
    let j = sin(u.time * 7.0) * 0.5 + sin(u.time * 4.3) * 0.5;
    uv.x += sin(uv.y * 7.0 + u.time * 6.0) * 0.012 * u.jelly * j;
    uv.y += sin(uv.x * 6.0 + u.time * 5.0) * 0.012 * u.jelly;
    uv = (uv - 0.5) * (1.0 - 0.03 * u.jelly * j) + 0.5;
  }
  if (u.glitch > 0.0) {
    let band = floor(uv.y * 24.0);
    let tick = floor(u.time * 12.0);
    let r = hash(vec2f(band, tick));
    if (r < u.glitch * 0.35) { uv.x += (hash(vec2f(tick, band)) - 0.5) * 0.12 * u.glitch; }
  }
  if (u.vhs > 0.0) {
    uv.x += sin(uv.y * 180.0 + u.time * 9.0) * 0.0012 * u.vhs;
    let band = fract(u.time * 0.15);
    if (abs(uv.y - band) < 0.02) { uv.x += (hash(vec2f(uv.y * 100.0, u.time)) - 0.5) * 0.03 * u.vhs; }
  }
  for (var i = 0; i < 4; i++) {
    if (f32(i) >= u.mosaicCount) { break; }
    let r = u.mosaic[i];
    if (uv.x > r.x && uv.x < r.x + r.z && uv.y > r.y && uv.y < r.y + r.w) {
      let cell = vec2f(u.mosaicSize[i]) / u.res;
      uv = (floor(uv / cell) + 0.5) * cell;
    }
  }
  if (u.pixel > 0.0) {
    let blocks = mix(vec2f(320.0), vec2f(14.0), u.pixel) * vec2f(u.res.x / u.res.y, 1.0);
    uv = (floor(uv * blocks) + 0.5) / blocks;
  }
  return uv;
}

fn fetch(uv: vec2f) -> vec4f {
  var c = tx(t_tex, uv);
  let split = u.rgb * 0.012 + u.glitch * 0.006 * step(0.7, hash(vec2f(floor(u.time * 12.0), 1.0))) + u.vhs * 0.003;
  if (split > 0.0) {
    c.r = tx(t_tex, uv + vec2f(split, 0.0)).r;
    c.b = tx(t_tex, uv - vec2f(split, 0.0)).b;
  }
  if (u.chromatic > 0.0) {
    let off = (uv - 0.5) * u.chromatic * 0.065;
    c.r = tx(t_tex, uv + off).r;
    c.g = tx(t_tex, uv + off * 0.35).g;
    c.b = tx(t_tex, uv - off * 0.6).b;
  }
  if (u.zoomBlur > 0.0) {
    var acc = c;
    let dir = (vec2f(0.5) - uv) * u.zoomBlur * 0.12;
    for (var i = 1; i < 12; i++) { acc += tx(t_tex, uv + dir * f32(i) / 12.0); }
    c = acc / 12.0;
  }
  if (u.spinBlur > 0.0) {
    let asp = aspectVec();
    let p = (uv - 0.5) * asp;
    var acc = c;
    for (var i = 1; i < 12; i++) {
      let a = (f32(i) / 11.0 - 0.5) * u.spinBlur * 0.18;
      let cs = cos(a);
      let sn = sin(a);
      acc += tx(t_tex, vec2f(cs * p.x - sn * p.y, sn * p.x + cs * p.y) / asp + 0.5);
    }
    c = acc / 12.0;
  }
  if (u.motionBlur > 0.0) {
    var dir = vec2f(0.7071);
    if (u.motionDir < 0.5) { dir = vec2f(1.0, 0.0); } else if (u.motionDir < 1.5) { dir = vec2f(0.0, 1.0); }
    dir *= u.motionBlur * 0.08 / aspectVec();
    var acc = vec4f(0.0);
    for (var i = 0; i < 14; i++) { acc += tx(t_tex, uv + dir * (f32(i) / 13.0 - 0.5)); }
    c = acc / 14.0;
  }
  if (u.tiltShift > 0.0) {
    let amt = smoothstep(0.05, 0.38, abs(uv.y - 0.5)) * u.tiltShift * 0.05;
    if (amt > 0.0) {
      var acc = c;
      for (var i = 0; i < 12; i++) {
        let a = f32(i) * 2.39996;
        let rr = sqrt(f32(i + 1) / 12.0);
        acc += tx(t_tex, uv + vec2f(cos(a), sin(a)) * rr * amt / aspectVec());
      }
      c = acc / 13.0;
    }
  }
  if (u.sharp != 0.0) {
    let px = 1.0 / u.res;
    let n = tx(t_tex, uv + vec2f(px.x, 0.0)) + tx(t_tex, uv - vec2f(px.x, 0.0)) + tx(t_tex, uv + vec2f(0.0, px.y)) + tx(t_tex, uv - vec2f(0.0, px.y));
    c = vec4f(c.rgb + (c.rgb * 4.0 - n.rgb) * u.sharp * 0.6, c.a);
  }
  return c;
}

fn bandWeight(h: f32, center: f32) -> f32 {
  var d = abs(h - center);
  d = min(d, 1.0 - d);
  return clamp(1.0 - d / 0.09, 0.0, 1.0);
}

fn grade(c0: vec3f) -> vec3f {
  var c = c0;
  c *= pow(2.0, u.exposure * 2.0);
  c += u.brightness * 0.3;
  c = (c - 0.5) * (1.0 + u.contrast) + 0.5;
  var l = luma(c);
  c += u.shadow * 0.35 * (1.0 - smoothstep(0.0, 0.55, l));
  c += u.high * 0.35 * smoothstep(0.45, 1.0, l);
  c += u.whites * 0.22 * smoothstep(0.6, 1.0, l);
  c += u.blacks * 0.22 * (1.0 - smoothstep(0.0, 0.4, l));
  c += vec3f(u.temp, u.temp * 0.15, -u.temp) * 0.15;
  c += vec3f(u.tint * 0.08, -u.tint * 0.15, u.tint * 0.08);
  c = c * (1.0 + u.gain) + u.lift * (1.0 - c);
  c = pow(max(c, vec3f(0.0)), 1.0 / max(vec3f(0.05), 1.0 + u.gamma));
  l = luma(c);
  let mx = max(c.r, max(c.g, c.b));
  let mn = min(c.r, min(c.g, c.b));
  let vib = u.vibrance * (1.0 - (mx - mn));
  c = mix(vec3f(l), c, 1.0 + u.saturation + vib);
  if (u.hue != 0.0 || u.useHsl > 0.5) {
    var hsv = rgb2hsv(clamp(c, vec3f(0.0), vec3f(1.0)));
    hsv.x = fract(hsv.x + u.hue * 0.5);
    if (u.useHsl > 0.5) {
      var centers = array<f32, 8>(0.0, 0.083, 0.166, 0.333, 0.5, 0.611, 0.75, 0.86);
      var adj = vec3f(0.0);
      for (var i = 0; i < 8; i++) { adj += u.hsl[i].xyz * bandWeight(hsv.x, centers[i]) * smoothstep(0.02, 0.2, hsv.y); }
      hsv.x = fract(hsv.x + adj.x * 0.08);
      hsv.y = clamp(hsv.y * (1.0 + adj.y), 0.0, 1.0);
      hsv.z = clamp(hsv.z * (1.0 + adj.z * 0.5), 0.0, 1.0);
    }
    c = hsv2rgb(hsv);
  }
  c = clamp(c, vec3f(0.0), vec3f(1.0));
  if (u.fade > 0.0) { c = mix(c, c * 0.8 + 0.12, u.fade); }
  if (u.useCurves > 0.5) {
    c = vec3f(tx(t_curves, vec2f(c.r, 0.5)).r, tx(t_curves, vec2f(c.g, 0.5)).g, tx(t_curves, vec2f(c.b, 0.5)).b);
  }
  if (u.useHueCurves > 0.5) {
    var hsv = rgb2hsv(c);
    let hh = tx(t_hcurves, vec2f(hsv.x, 0.5)).r - 0.5;
    let hs = tx(t_hcurves, vec2f(hsv.x, 0.5)).g * 2.0;
    let ls = tx(t_hcurves, vec2f(luma(c), 0.5)).b * 2.0;
    let w = smoothstep(0.0, 0.12, hsv.y);
    hsv.x = fract(hsv.x + hh * w);
    hsv.y = clamp(hsv.y * mix(1.0, hs, w) * ls, 0.0, 1.0);
    c = hsv2rgb(hsv);
  }
  if (u.lutMix > 0.0) {
    let lc = textureSampleLevel(t_lut, samp, c * ((u.lutSize - 1.0) / u.lutSize) + 0.5 / u.lutSize, 0.0).rgb;
    c = mix(c, lc, u.lutMix);
  }
  if (u.sec > 0.5) {
    let hsv = rgb2hsv(c);
    var dh = abs(hsv.x - u.secHue.x);
    dh = min(dh, 1.0 - dh);
    let sf = max(0.001, u.secSoft);
    var k = 1.0 - smoothstep(u.secHue.y, u.secHue.y + sf, dh);
    k *= smoothstep(u.secSat.x - sf, u.secSat.x, hsv.y) * (1.0 - smoothstep(u.secSat.y, u.secSat.y + sf, hsv.y));
    let lv = luma(c);
    k *= smoothstep(u.secLum.x - sf, u.secLum.x, lv) * (1.0 - smoothstep(u.secLum.y, u.secLum.y + sf, lv));
    if (u.secShow > 0.5) { return vec3f(k); }
    var s = c * pow(2.0, u.secAdj.x);
    s += vec3f(u.secAdj.y, u.secAdj.y * 0.15, -u.secAdj.y) * 0.15;
    s += vec3f(u.secAdj.z * 0.08, -u.secAdj.z * 0.15, u.secAdj.z * 0.08);
    var sh = rgb2hsv(clamp(s, vec3f(0.0), vec3f(1.0)));
    sh.x = fract(sh.x + u.secHueShift * 0.5);
    sh.y = clamp(sh.y * (1.0 + u.secAdj.w), 0.0, 1.0);
    c = mix(c, hsv2rgb(sh), k);
  }
  return c;
}

fn sdHeart(p0: vec2f) -> f32 {
  var p = p0;
  p.x = abs(p.x);
  if (p.y + p.x > 1.0) { return sqrt(dot(p - vec2f(0.25, 0.75), p - vec2f(0.25, 0.75))) - sqrt(2.0) / 4.0; }
  let m = p - 0.5 * max(p.x + p.y, 0.0);
  return sqrt(min(dot(p - vec2f(0.0, 1.0), p - vec2f(0.0, 1.0)), dot(m, m))) * sign(p.x - p.y);
}
fn sdStar(p0: vec2f, r: f32, rf: f32) -> f32 {
  let k1 = vec2f(0.809016994375, -0.587785252292);
  let k2 = vec2f(-k1.x, k1.y);
  var p = p0;
  p.x = abs(p.x);
  p -= 2.0 * max(dot(k1, p), 0.0) * k1;
  p -= 2.0 * max(dot(k2, p), 0.0) * k2;
  p.x = abs(p.x);
  p.y -= r;
  let ba = rf * vec2f(-k1.y, k1.x) - vec2f(0.0, 1.0);
  let h = clamp(dot(p, ba) / dot(ba, ba), 0.0, r);
  return length(p - ba * h) * sign(p.y * ba.x - p.x * ba.y);
}

fn maskAlpha(uv: vec2f) -> f32 {
  var a = 1.0;
  let mt = i32(u.maskType + 0.5);
  if (mt > 0) {
    let center = vec2f(0.5) + u.maskRect.xy;
    let half_ = max(vec2f(1.0), u.maskRect.zw * u.res * 0.5);
    var p = (uv - center) * u.res;
    let cs = cos(-u.maskRot);
    let sn = sin(-u.maskRot);
    p = vec2f(cs * p.x - sn * p.y, sn * p.x + cs * p.y);
    let f = max(0.5, u.feather * min(u.res.x, u.res.y));
    var d: f32;
    if (mt == 1) { let q = abs(p) - half_; d = length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0); }
    else if (mt == 2) { d = (length(p / half_) - 1.0) * min(half_.x, half_.y); }
    else if (mt == 3) { let s = min(half_.x, half_.y); d = sdHeart(vec2f(p.x, -p.y) / s * 0.9 + vec2f(0.0, 0.55)) * s; }
    else if (mt == 4) { let s = min(half_.x, half_.y); d = sdStar(vec2f(p.x, -p.y) / s, 1.0, 0.45) * s; }
    else { d = p.y; }
    a = 1.0 - smoothstep(-f, f, d);
  }
  if (u.useBrush > 0.5) { a *= tx(t_brush, uv).r; }
  if (u.invert > 0.5) { a = 1.0 - a; }
  if (u.useSeg > 0.5) { a *= smoothstep(0.35, 0.65, tx(t_seg, uv).r); }
  return a;
}

@fragment fn fs(v: VOut) -> @location(0) vec4f {
  let v_uv = v.uv;
  let uv = srcUv(v_uv);
  let s = fetch(uv);
  var c = select(s.rgb, s.rgb / max(s.a, 1e-4), s.a > 0.0);
  var alpha = s.a;

  if (u.chroma > 0.5) {
    let y = luma(c);
    let cc = vec2f(c.b - y, c.r - y);
    let kc = vec2f(u.key.b - luma(u.key), u.key.r - luma(u.key));
    let d = distance(cc, kc);
    let k = smoothstep(u.tol * 0.5, u.tol * 0.5 + u.soft * 0.5 + 0.001, d);
    alpha *= k;
    let spill = u.spill * (1.0 - smoothstep(u.tol * 0.5, u.tol * 0.5 + u.soft + 0.25, d));
    c = mix(c, vec3f(y), spill);
  }

  c = grade(c);

  if (u.posterize > 0.0 || u.comic > 0.0) {
    let lv = mix(14.0, 3.0, clamp(max(u.posterize, u.comic * 0.8), 0.0, 1.0));
    let pc = floor(c * lv + 0.5) / lv;
    c = mix(c, pc, clamp(max(u.posterize, u.comic), 0.0, 1.0));
  }
  if (u.comic > 0.0) {
    let e = smoothstep(0.25, 0.6, edges(uv, 1.5));
    c = mix(c, mix(vec3f(1.0), c, 1.0 + 0.4 * u.comic) * (1.0 - e), u.comic);
  }
  if (u.halftone > 0.0) {
    let cell = mix(4.0, 11.0, u.halftone) * u.res.y / 540.0;
    var p = v_uv * u.res;
    p = vec2f(p.x + p.y, p.y - p.x) * 0.7071 / cell;
    let d = length(fract(p) - 0.5);
    let rad = (1.0 - luma(c)) * 0.72;
    let ink = 1.0 - smoothstep(rad - 0.06, rad + 0.06, d);
    let paper = clamp(c * 1.15 + 0.12, vec3f(0.0), vec3f(1.0));
    c = mix(c, mix(paper, c * 0.18, ink), u.halftone);
  }
  if (u.emboss > 0.0) {
    let px = 1.5 / u.res;
    let e = luma(tx(t_tex, uv - px).rgb) - luma(tx(t_tex, uv + px).rgb);
    let em = vec3f(0.5 + e * 2.5) * mix(vec3f(1.0), c * 1.3, 0.25);
    c = mix(c, clamp(em, vec3f(0.0), vec3f(1.0)), u.emboss);
  }
  if (u.sketch > 0.0) {
    let e = edges(uv, 1.0);
    let l = luma(c);
    let p = v_uv * u.res;
    var hatch = select(0.0, step(0.5, fract((p.x + p.y) / 5.0)) * 0.18, l < 0.45);
    hatch += select(0.0, step(0.5, fract((p.x - p.y) / 5.0)) * 0.18, l < 0.25);
    let g = clamp(1.0 - e * 2.2 - hatch, 0.0, 1.0) * mix(0.9, 1.0, l);
    let paperC = vec3f(0.97, 0.95, 0.9) * (0.97 + 0.03 * hash(floor(p / 2.0)));
    c = mix(c, paperC * g, u.sketch);
  }
  if (u.neon > 0.0) {
    let e = smoothstep(0.08, 0.5, edges(uv, 1.0)) + smoothstep(0.1, 0.6, edges(uv, 3.0)) * 0.5;
    let hue = hsv2rgb(vec3f(fract(v_uv.x * 0.6 + v_uv.y * 0.3 + u.time * 0.12), 0.85, 1.0));
    let neon = c * 0.12 + hue * e * 1.6;
    c = mix(c, neon, u.neon);
  }

  if (u.duotone > 0.0) { c = mix(c, duoPalette(luma(c)), u.duotone); }
  if (u.colorPop > 0.0) {
    let hsv = rgb2hsv(clamp(c, vec3f(0.0), vec3f(1.0)));
    var d = abs(hsv.x - u.popHue);
    d = min(d, 1.0 - d);
    let keep = (1.0 - smoothstep(0.05, 0.11, d)) * smoothstep(0.12, 0.3, hsv.y);
    let gray = vec3f(luma(c));
    c = mix(c, mix(gray, c * 1.1, keep), u.colorPop);
  }
  if (u.rainbow > 0.0) {
    var hsv = rgb2hsv(clamp(c, vec3f(0.0), vec3f(1.0)));
    hsv.x = fract(hsv.x + u.time * 0.25 + v_uv.x * 0.35);
    hsv.y = max(hsv.y, 0.35 * u.rainbow);
    c = mix(c, hsv2rgb(hsv), u.rainbow);
  }
  if (u.thermal > 0.0) { c = mix(c, thermalRamp(luma(c)), u.thermal); }
  if (u.nightVision > 0.0) {
    let l = luma(c) * 1.6 + (hash(v_uv * u.res + fract(u.time * 13.0) * 50.0) - 0.5) * 0.22;
    var nv = vec3f(0.1, 1.0, 0.25) * l;
    nv *= 0.85 + 0.15 * sin(v_uv.y * u.res.y * 2.0);
    nv *= 1.0 - smoothstep(0.3, 0.75, distance(v_uv * aspectVec(), vec2f(0.5) * aspectVec()));
    c = mix(c, nv, u.nightVision);
  }

  if (u.bloom > 0.0) {
    var acc = vec3f(0.0);
    for (var i = 0; i < 16; i++) {
      let a = f32(i) * 2.39996;
      let rr = sqrt(f32(i + 1) / 16.0) * 0.035;
      let sm = tx(t_tex, uv + vec2f(cos(a), sin(a)) * rr / aspectVec()).rgb;
      acc += max(sm - 0.68, vec3f(0.0));
    }
    c += acc / 16.0 * u.bloom * 3.0;
  }
  if (u.shine > 0.0) {
    let x = fract(u.time * 0.35 + 0.35) * 2.2 - 0.6;
    let z = (v_uv.x + v_uv.y * 0.45 - x) * 9.0;
    let band = exp(-(z * z));
    c += band * u.shine * 0.55 * (0.6 + 0.4 * luma(c));
  }
  if (u.strobe > 0.0) {
    let on = step(0.5, fract(u.time * 6.0));
    c = mix(c, select(c * 0.35, c * 1.6 + 0.15, on > 0.5), u.strobe * 0.8);
  }

  if (u.grain > 0.0) { c += (hash(uv * u.res + fract(u.time * 7.3) * 100.0) - 0.5) * u.grain * 0.3; }
  if (u.vhs > 0.0) {
    c *= 1.0 - 0.18 * u.vhs * (0.5 + 0.5 * sin(v_uv.y * u.res.y * 1.4));
    c += (hash(v_uv * u.res + u.time) - 0.5) * 0.12 * u.vhs;
    c = mix(c, vec3f(luma(c)), 0.2 * u.vhs);
  }
  if (u.old > 0.0) {
    let sep = vec3f(luma(c)) * vec3f(1.07, 0.92, 0.72);
    c = mix(c, sep, u.old);
    c *= 1.0 + (hash(vec2f(floor(u.time * 24.0), 3.0)) - 0.5) * 0.15 * u.old;
    let sx = hash(vec2f(floor(u.time * 24.0), 7.0));
    if (abs(v_uv.x - sx) < 0.0015 && hash(vec2f(floor(u.time * 24.0), 9.0)) > 0.4) { c *= 1.0 - 0.6 * u.old; }
    c += (hash(v_uv * u.res + u.time) - 0.5) * 0.15 * u.old;
    c *= 1.0 - u.old * 0.5 * smoothstep(0.35, 0.85, distance(v_uv, vec2f(0.5)));
  }
  if (u.crt > 0.0) {
    let bent = crtBend(v_uv, u.crt);
    let p = v_uv * u.res;
    let m = gmod(p.x, 3.0);
    let mask = vec3f(select(0.55, 1.0, m < 1.0), select(0.55, 1.0, m >= 1.0 && m < 2.0), select(0.55, 1.0, m >= 2.0));
    var tube = c * mix(vec3f(1.0), mask * 1.35, 0.6);
    tube *= 0.78 + 0.22 * sin(p.y * PI * 0.5);
    tube *= 1.0 + 0.06 * smoothstep(0.1, 0.0, abs(fract(v_uv.y - u.time * 0.12) - 0.5));
    let e2 = smoothstep(vec2f(0.0), vec2f(0.015), bent) * smoothstep(vec2f(0.0), vec2f(0.015), 1.0 - bent);
    tube *= e2.x * e2.y * (1.0 - 0.35 * smoothstep(0.3, 0.75, distance(v_uv, vec2f(0.5))));
    c = mix(c, tube, u.crt);
  }
  if (u.dither > 0.0) {
    let scale = max(1.0, floor(u.res.y / 270.0));
    let th = bayer4(floor(v_uv * u.res / scale)) - 0.5;
    let lv = mix(8.0, 2.0, u.dither);
    let dc = floor(c * lv + th + 0.5) / lv;
    c = mix(c, dc, smoothstep(0.0, 0.2, u.dither));
  }
  if (u.invertFx > 0.0) { c = mix(c, 1.0 - c, u.invertFx); }
  if (u.flash > 0.0) { c += u.flash * pow(max(0.0, sin(u.time * 6.2831 * 1.5)), 8.0); }
  if (u.vignette != 0.0) {
    var d = v_uv - 0.5;
    d.x *= mix(1.0, u.res.x / max(1.0, u.res.y), clamp(u.vigShape.y, 0.0, 1.0));
    let mid = 0.55 - u.vigShape.x * 0.3;
    let fe = 0.3 + u.vigShape.z * 0.28;
    let vv = smoothstep(mid - fe, mid + fe, length(d) * 1.3);
    if (u.vignette > 0.0) { c = c * (1.0 - u.vignette * vv); } else { c = mix(c, vec3f(1.0), -u.vignette * vv); }
  }

  alpha *= maskAlpha(v_uv);
  c = clamp(c, vec3f(0.0), vec3f(1.0));
  return vec4f(c * alpha, alpha);
}
`;

const MASK_TYPES = { none: 0, rect: 1, ellipse: 2, circle: 2, heart: 3, star: 4, linear: 5, brush: 0, path: 0 };
const EFFECT_FIELDS = [
  ['spinBlur', 'spinBlur'], ['motionBlur', 'motionBlur'], ['tiltShift', 'tiltShift'],
  ['chromatic', 'chromatic'], ['kaleido', 'kaleidoscope'], ['fisheye', 'fisheye'], ['swirl', 'swirl'],
  ['wave', 'wave'], ['ripple', 'ripple'], ['jelly', 'jelly'],
  ['neon', 'neonEdges'], ['sketch', 'sketch'], ['comic', 'comic'], ['halftone', 'halftone'], ['posterize', 'posterize'], ['emboss', 'emboss'],
  ['duotone', 'duotone'], ['colorPop', 'colorPop'], ['rainbow', 'rainbow'], ['thermal', 'thermal'], ['nightVision', 'nightVision'],
  ['crt', 'crt'], ['dither', 'dither'], ['bloom', 'bloom'], ['shine', 'shine'], ['zoomPulse', 'zoomPulse'], ['strobe', 'strobe'],
];

export class GpuGrade {
  /** gpu: the state from gpuDevice(); h: the shared helpers from gl.js (texture builders, curve tests, DEFAULT_COLOR). */
  constructor(gpu, h) {
    this.gpu = gpu;
    this.h = h;
    const device = (this.device = gpu.device);
    this.canvas = document.createElement('canvas');
    this.ctx = this.canvas.getContext('webgpu');
    if (!this.ctx) throw new Error('no WebGPU canvas context');
    this.ctx.configure({ device, format: gpu.format, alphaMode: 'premultiplied', usage: GPUTextureUsage.RENDER_ATTACHMENT });
    this.lost = false;
    this.ran = false;
    this.backend = 'webgpu';
    const t2 = (b) => ({ binding: b, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } });
    this.bgl = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
        t2(2), t2(3),
        { binding: 4, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float', viewDimension: '3d' } },
        t2(5), t2(6), t2(7),
      ],
    });
    this.sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge', addressModeW: 'clamp-to-edge' });
    this.ubuf = device.createBuffer({ size: LAYOUT.bytes, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    const white = new Uint8Array([255, 255, 255, 255]);
    const tex = (w, h, format = 'rgba8unorm', extra = 0) => device.createTexture({ size: [w, h], format, usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | extra });
    this.tex2 = tex;
    this.curves = tex(1, 1);
    this.hcurves = tex(1, 1);
    this.brush = tex(1, 1);
    this.seg = tex(1, 1);
    for (const t of [this.curves, this.hcurves, this.brush, this.seg]) device.queue.writeTexture({ texture: t }, white, { bytesPerRow: 4 }, [1, 1]);
    this.lut = device.createTexture({ size: [1, 1, 1], dimension: '3d', format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
    device.queue.writeTexture({ texture: this.lut }, white, { bytesPerRow: 4, rowsPerImage: 1 }, [1, 1, 1]);
    this.keys = {};
    this.input = null;
    this.inSize = [0, 0];
    const module = device.createShaderModule({ code: SHADER, label: 'grade' });
    this.ready = false;
    this.failed = null;
    this.whenReady = (async () => {
      const info = await module.getCompilationInfo?.();
      const errors = info?.messages?.filter((m) => m.type === 'error') || [];
      if (errors.length) throw new Error(errors.map((m) => `${m.lineNum}:${m.linePos} ${m.message}`).join('\n'));
      this.pipeline = await device.createRenderPipelineAsync({
        label: 'grade',
        layout: device.createPipelineLayout({ bindGroupLayouts: [this.bgl] }),
        vertex: { module, entryPoint: 'vs' },
        fragment: { module, entryPoint: 'fs', targets: [{ format: gpu.format }] },
        primitive: { topology: 'triangle-list' },
      });
      this.ready = true;
    })().catch((e) => {
      this.failed = e.message || String(e);
      console.error('[webgpu] the clip grade did not compile:', this.failed);
    });
  }

  /** The same 2D-canvas staging as GLFx.stage: video frames go through a canvas first, for the same colours. */
  stage(source, w, h, smoothing = 'high') {
    const isVideo = (typeof HTMLVideoElement !== 'undefined' && source instanceof HTMLVideoElement) || (typeof VideoFrame !== 'undefined' && source instanceof VideoFrame);
    if (!isVideo) return source;
    let c = this.staging;
    if (!c) c = this.staging = document.createElement('canvas');
    if (c.width !== w || c.height !== h) {
      c.width = w;
      c.height = h;
    }
    const ctx = c.getContext('2d');
    ctx.imageSmoothingQuality = smoothing;
    ctx.drawImage(source, 0, 0, w, h);
    return c;
  }

  /** A lookup texture from bytes, kept until its key changes. */
  bytes(name, key, w, h, data) {
    if (this.keys[name] === key) return;
    this.keys[name] = key;
    if (this[name].width !== w || this[name].height !== h) {
      this[name].destroy();
      this[name] = this.tex2(w, h);
    }
    this.device.queue.writeTexture({ texture: this[name] }, data, { bytesPerRow: w * 4 }, [w, h]);
  }

  image(name, key, source) {
    if (this.keys[name] === key) return;
    this.keys[name] = key;
    const w = source.width, h = source.height;
    if (this[name].width !== w || this[name].height !== h) {
      this[name].destroy();
      this[name] = this.tex2(w, h, 'rgba8unorm', GPUTextureUsage.RENDER_ATTACHMENT);
    }
    this.device.queue.copyExternalImageToTexture({ source }, { texture: this[name] }, [w, h]);
  }

  setSeg(mask) {
    // a fresh mask every frame (the AI cutout): r8 bytes, one per pixel
    if (this.segFmt !== 'r8unorm' || this.seg.width !== mask.width || this.seg.height !== mask.height) {
      this.seg.destroy();
      this.seg = this.device.createTexture({ size: [mask.width, mask.height], format: 'r8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
      this.segFmt = 'r8unorm';
    }
    this.device.queue.writeTexture({ texture: this.seg }, mask.data, { bytesPerRow: mask.width }, [mask.width, mask.height]);
  }

  setLut(lut) {
    if (this.keys.lut === lut.id) return;
    this.keys.lut = lut.id;
    const n = lut.size;
    this.lut.destroy();
    this.lut = this.device.createTexture({ size: [n, n, n], dimension: '3d', format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
    this.device.queue.writeTexture({ texture: this.lut }, this.h.lutPixels(lut), { bytesPerRow: n * 4, rowsPerImage: n }, [n, n, n]);
  }

  /** The uniform values for these options: the same numbers GLFx.process sends. */
  values(w, h, opts) {
    const { DEFAULT_COLOR, isIdentityCurve, isFlatCurve, curvesPixels, hueCurvesPixels, brushCanvas, pathCanvas } = this.h;
    const c = opts.color;
    const f = (k) => (c[k] || 0) / 100;
    const v = {
      res: [w, h], time: opts.time || 0,
      exposure: f('exposure'), brightness: f('brightness'), contrast: f('contrast'), saturation: f('saturation'), vibrance: f('vibrance'),
      temp: f('temperature'), tint: f('tint'), high: f('highlights'), shadow: f('shadows'), sharp: f('sharpness'),
      vignette: Math.max(-1, Math.min(1.2, f('vignette') + (opts.effects?.vignette?.intensity || 0))),
      hue: f('hue'), whites: f('whites'), blacks: f('blacks'), fade: Math.max(0, f('fade')),
      vigShape: [f('vignetteMid'), f('vignetteRound'), f('vignetteFeather')],
    };
    const hsl = c.hsl || DEFAULT_COLOR.hsl;
    v.useHsl = hsl.some((b) => b.some((x) => x)) ? 1 : 0;
    v.hsl = hsl.flatMap((b) => [b[0] / 100, b[1] / 100, b[2] / 100, 0]);
    const wh = c.wheels || DEFAULT_COLOR.wheels;
    v.lift = wh.lift.map((x) => x * 0.5);
    v.gamma = wh.gamma.map((x) => x);
    v.gain = wh.gain.map((x) => x);
    const curves = c.curves || DEFAULT_COLOR.curves;
    const useCurves = !Object.values(curves).every(isIdentityCurve);
    if (useCurves) this.bytes('curves', JSON.stringify(curves), 256, 1, curvesPixels(curves));
    v.useCurves = useCurves ? 1 : 0;
    const hc = c.hueCurves;
    const useHc = !!hc && !Object.values(hc).every(isFlatCurve);
    if (useHc) this.bytes('hcurves', JSON.stringify(hc), 256, 1, hueCurvesPixels(hc));
    v.useHueCurves = useHc ? 1 : 0;
    const sec = c.secondary;
    v.sec = sec?.on ? 1 : 0;
    if (sec?.on) {
      v.secShow = sec.show ? 1 : 0;
      v.secSoft = (sec.soft ?? 10) / 100;
      v.secHue = [((sec.hue ?? 0) % 360) / 360, (sec.hueRange ?? 30) / 360];
      v.secSat = [(sec.satMin ?? 10) / 100, (sec.satMax ?? 100) / 100];
      v.secLum = [(sec.lumMin ?? 0) / 100, (sec.lumMax ?? 100) / 100];
      v.secAdj = [(sec.exposure || 0) / 100, (sec.temperature || 0) / 100, (sec.tint || 0) / 100, (sec.saturation || 0) / 100];
      v.secHueShift = (sec.hueShift || 0) / 100;
    }
    if (opts.lut && c.lutIntensity > 0) {
      this.setLut(opts.lut);
      v.lutMix = c.lutIntensity ?? 1;
      v.lutSize = opts.lut.size;
    } else v.lutMix = 0;

    const ch = opts.chroma;
    v.chroma = ch?.enabled ? 1 : 0;
    if (ch?.enabled) {
      const hex = ch.color.replace('#', '');
      v.key = [parseInt(hex.slice(0, 2), 16) / 255, parseInt(hex.slice(2, 4), 16) / 255, parseInt(hex.slice(4, 6), 16) / 255];
      v.tol = ch.tolerance;
      v.soft = ch.softness;
      v.spill = ch.spill ?? 0.5;
    }

    const m = opts.mask;
    v.maskType = m ? MASK_TYPES[m.type] || 0 : 0;
    if (m && m.type !== 'none') {
      v.maskRect = [m.x, m.y, m.w, m.h];
      v.maskRot = ((m.rotation || 0) * Math.PI) / 180;
      v.feather = m.feather || 0;
    }
    const useBrush = m?.type === 'brush' && m.strokes?.length;
    const usePath = m?.type === 'path' && m.points?.length > 2;
    if (useBrush) {
      const key = JSON.stringify(m.strokes);
      if (this.keys.brush !== key) this.image('brush', key, brushCanvas(m.strokes));
    } else if (usePath) {
      const key = `path:${JSON.stringify(m.points)}:${m.feather}`;
      if (this.keys.brush !== key) this.image('brush', key, pathCanvas(m));
    }
    v.useBrush = useBrush || usePath ? 1 : 0;
    v.invert = m && m.type !== 'none' && m.invert ? 1 : 0;
    if (opts.seg) this.setSeg(opts.seg);
    v.useSeg = opts.seg ? 1 : 0;

    const mosaic = (opts.mosaic || []).slice(0, 4);
    v.mosaicCount = mosaic.length;
    if (mosaic.length) {
      v.mosaic = mosaic.flatMap((r) => [r.x, r.y, r.w, r.h]);
      v.mosaicSize = mosaic.map((r) => Math.max(2, (r.size || 0.04) * Math.min(w, h)));
    }

    const fx = opts.effects || {};
    const val = (t) => fx[t]?.intensity || 0;
    Object.assign(v, {
      glitch: val('glitch'), vhs: val('vhs'), grain: val('grain'), rgb: val('rgbSplit'), old: val('oldFilm'), zoomBlur: val('zoomBlur'),
      pixel: val('pixelate'), invertFx: val('invert'), flash: val('flash'),
    });
    const mirrorMode = { horizontal: 1, vertical: 2, quad: 3 }[fx.mirror?.params?.mode || 'horizontal'];
    v.mirror = fx.mirror && val('mirror') > 0 ? mirrorMode : 0;
    for (const [name, type] of EFFECT_FIELDS) v[name] = Math.min(1.5, val(type));
    const mode = (type, list, dflt) => Math.max(0, list.indexOf(fx[type]?.params?.mode ?? dflt));
    v.motionDir = mode('motionBlur', ['horizontal', 'vertical', 'diagonal'], 'horizontal');
    v.kaleidoN = parseInt(fx.kaleidoscope?.params?.mode, 10) || 6;
    v.duoMode = mode('duotone', ['sunset', 'ocean', 'neon', 'forest', 'mono'], 'sunset');
    v.popHue = [0.0, 0.14, 0.33, 0.6][mode('colorPop', ['red', 'yellow', 'green', 'blue'], 'red')];
    return v;
  }

  /** Run the grade. Same arguments and result as GLFx.process. */
  process(source, w, h, opts) {
    const device = this.device;
    this.ran = true;
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    // the picture, scaled to the processing size as WebGL's texImage2D + viewport do: through a canvas
    let src = this.stage(source, w, h, opts.smoothing);
    const sw = src.naturalWidth || src.videoWidth || src.displayWidth || src.width || w, sh = src.naturalHeight || src.videoHeight || src.displayHeight || src.height || h;
    if (!this.input || this.inSize[0] !== sw || this.inSize[1] !== sh) {
      this.input?.destroy();
      this.input = device.createTexture({ size: [sw, sh], format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT });
      this.inSize = [sw, sh];
    }
    device.queue.copyExternalImageToTexture({ source: src }, { texture: this.input, premultipliedAlpha: true }, [sw, sh]);
    device.queue.writeBuffer(this.ubuf, 0, packStruct(LAYOUT, this.values(w, h, opts)));
    const bind = device.createBindGroup({
      layout: this.bgl,
      entries: [
        { binding: 0, resource: { buffer: this.ubuf } },
        { binding: 1, resource: this.sampler },
        { binding: 2, resource: this.input.createView() },
        { binding: 3, resource: this.curves.createView() },
        { binding: 4, resource: this.lut.createView({ dimension: '3d' }) },
        { binding: 5, resource: this.brush.createView() },
        { binding: 6, resource: this.seg.createView() },
        { binding: 7, resource: this.hcurves.createView() },
      ],
    });
    const enc = device.createCommandEncoder();
    const pass = enc.beginRenderPass({ colorAttachments: [{ view: this.ctx.getCurrentTexture().createView(), loadOp: 'clear', clearValue: [0, 0, 0, 0], storeOp: 'store' }] });
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, bind);
    pass.draw(3);
    pass.end();
    device.queue.submit([enc.finish()]);
    return this.canvas;
  }

  dispose() {
    for (const t of [this.input, this.curves, this.hcurves, this.brush, this.seg, this.lut]) t?.destroy();
    this.ubuf.destroy();
    this.ctx.unconfigure?.();
    this.lost = true;
  }
}
