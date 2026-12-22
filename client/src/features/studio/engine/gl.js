/*
 * One WebGL2 pass per visual clip: colour correction, curves, HSL, colour wheels, LUTs, chroma
 * key, masks, AI cutout, mosaic regions and the shader effects. The result is drawn by the 2D
 * compositor (which handles transforms, blend modes and transitions).
 */
import { DEFAULT_COLOR } from '../model';
import { FILTERS } from './catalog';
import { tracePath } from './draw';
import { glPowerPreference, reportContextLost } from './perf';
import { gpuDevice, gpuStatus, whenGpuReady } from './gpu/device';
import { GpuGrade } from './gpu/grade';

const VERT = `#version 300 es
in vec2 a_pos;
out vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  v_uv.y = 1.0 - v_uv.y;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}`;

const FRAG = `#version 300 es
precision highp float;
precision highp sampler3D;
in vec2 v_uv;
out vec4 o;
uniform sampler2D u_tex, u_curves, u_brush, u_seg, u_hcurves;
uniform sampler3D u_lut;
uniform vec2 u_res;
uniform float u_time;
uniform float u_exposure, u_brightness, u_contrast, u_saturation, u_vibrance, u_temp, u_tint, u_high, u_shadow, u_sharp, u_vignette, u_hue;
uniform vec3 u_hsl[8];
uniform vec3 u_lift, u_gamma, u_gain;
uniform float u_useCurves, u_lutMix, u_lutSize, u_useHsl;
// Lumetri: whites / blacks, faded film, hue & luma curves, HSL secondary, vignette shape
uniform float u_whites, u_blacks, u_fade, u_useHueCurves;
uniform float u_sec, u_secShow, u_secSoft, u_secHueShift;
uniform vec2 u_secHue, u_secSat, u_secLum;
uniform vec4 u_secAdj; // exposure, temperature, tint, saturation
uniform vec3 u_vigShape; // midpoint, roundness, feather
uniform float u_chroma, u_tol, u_soft, u_spill;
uniform vec3 u_key;
uniform int u_maskType;
uniform vec4 u_maskRect;
uniform float u_maskRot, u_feather, u_invert, u_useBrush, u_useSeg;
uniform int u_mosaicCount;
uniform vec4 u_mosaic[4];
uniform float u_mosaicSize[4];
uniform float u_glitch, u_vhs, u_grain, u_mirror, u_rgb, u_old, u_zoomBlur, u_pixel, u_invertFx, u_flash;
// effect pack 2: blur, warp, stylize, colour, retro, light and beat effects
uniform float u_spinBlur, u_motionBlur, u_motionDir, u_tiltShift;
uniform float u_chromatic, u_kaleido, u_kaleidoN, u_fisheye, u_swirl, u_wave, u_ripple, u_jelly;
uniform float u_neon, u_sketch, u_comic, u_halftone, u_posterize, u_emboss;
uniform float u_duotone, u_duoMode, u_colorPop, u_popHue, u_rainbow, u_thermal, u_nightVision;
uniform float u_crt, u_dither, u_bloom, u_shine, u_zoomPulse, u_strobe;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
const float PI = 3.14159265;
vec2 aspectVec() { return vec2(u_res.x / u_res.y, 1.0); }

// Sobel edge strength of the source around uv (0 flat .. ~1 hard edge)
float edges(vec2 uv, float width) {
  vec2 px = width / u_res;
  float tl = luma(texture(u_tex, uv + px * vec2(-1.0, -1.0)).rgb), t = luma(texture(u_tex, uv + px * vec2(0.0, -1.0)).rgb), tr = luma(texture(u_tex, uv + px * vec2(1.0, -1.0)).rgb);
  float l = luma(texture(u_tex, uv + px * vec2(-1.0, 0.0)).rgb), r = luma(texture(u_tex, uv + px * vec2(1.0, 0.0)).rgb);
  float bl = luma(texture(u_tex, uv + px * vec2(-1.0, 1.0)).rgb), b = luma(texture(u_tex, uv + px * vec2(0.0, 1.0)).rgb), br = luma(texture(u_tex, uv + px * vec2(1.0, 1.0)).rgb);
  float gx = -tl - 2.0 * l - bl + tr + 2.0 * r + br;
  float gy = -tl - 2.0 * t - tr + bl + 2.0 * b + br;
  return clamp(length(vec2(gx, gy)), 0.0, 1.5);
}

vec3 duoPalette(float l) {
  vec3 a = vec3(0.0), b = vec3(1.0);
  if (u_duoMode < 0.5) { a = vec3(0.24, 0.05, 0.35); b = vec3(1.0, 0.62, 0.28); }
  else if (u_duoMode < 1.5) { a = vec3(0.02, 0.1, 0.28); b = vec3(0.35, 0.95, 0.92); }
  else if (u_duoMode < 2.5) { a = vec3(0.12, 0.0, 0.32); b = vec3(1.0, 0.25, 0.75); }
  else if (u_duoMode < 3.5) { a = vec3(0.04, 0.16, 0.1); b = vec3(0.86, 0.95, 0.55); }
  else { a = vec3(0.06); b = vec3(0.96, 0.93, 0.86); }
  return mix(a, b, smoothstep(0.02, 0.98, l));
}

vec3 thermalRamp(float l) {
  vec3 c = mix(vec3(0.02, 0.0, 0.25), vec3(0.45, 0.0, 0.7), smoothstep(0.0, 0.25, l));
  c = mix(c, vec3(0.95, 0.1, 0.25), smoothstep(0.2, 0.45, l));
  c = mix(c, vec3(1.0, 0.6, 0.0), smoothstep(0.45, 0.7, l));
  return mix(c, vec3(1.0, 1.0, 0.75), smoothstep(0.7, 1.0, l));
}

float bayer4(vec2 p) {
  int x = int(mod(p.x, 4.0)), y = int(mod(p.y, 4.0));
  int i = x + y * 4;
  float m[16] = float[16](0.0, 8.0, 2.0, 10.0, 12.0, 4.0, 14.0, 6.0, 3.0, 11.0, 1.0, 9.0, 15.0, 7.0, 13.0, 5.0);
  return (m[i] + 0.5) / 16.0;
}

// screen curvature of an old tube: uv bent outwards from the centre
vec2 crtBend(vec2 uv, float k) {
  vec2 p = uv * 2.0 - 1.0;
  p *= 1.0 + k * 0.12 * dot(p.yx, p.yx);
  return p * 0.5 + 0.5;
}

vec3 rgb2hsv(vec3 c) {
  vec4 K = vec4(0.0, -1.0 / 3.0, 2.0 / 3.0, -1.0);
  vec4 p = mix(vec4(c.bg, K.wz), vec4(c.gb, K.xy), step(c.b, c.g));
  vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r));
  float d = q.x - min(q.w, q.y);
  return vec3(abs(q.z + (q.w - q.y) / (6.0 * d + 1e-10)), d / (q.x + 1e-10), q.x);
}
vec3 hsv2rgb(vec3 c) {
  vec4 K = vec4(1.0, 2.0 / 3.0, 1.0 / 3.0, 3.0);
  vec3 p = abs(fract(c.xxx + K.xyz) * 6.0 - K.www);
  return c.z * mix(K.xxx, clamp(p - K.xxx, 0.0, 1.0), c.y);
}

vec2 srcUv(vec2 uv) {
  if (u_mirror > 0.5) {
    if (u_mirror < 1.5 || u_mirror > 2.5) uv.x = uv.x > 0.5 ? 1.0 - uv.x : uv.x;
    if (u_mirror > 1.5) uv.y = uv.y > 0.5 ? 1.0 - uv.y : uv.y;
  }
  vec2 asp = aspectVec();
  if (u_crt > 0.0) uv = crtBend(uv, u_crt);
  if (u_zoomPulse > 0.0) {
    // a punch-in on every beat (120 bpm) that eases back out
    float beat = exp(-fract(u_time * 2.0) * 5.0);
    uv = (uv - 0.5) / (1.0 + u_zoomPulse * 0.14 * beat) + 0.5;
  }
  if (u_kaleido > 0.0) {
    vec2 p = (uv - 0.5) * asp;
    float r = length(p);
    float seg = PI * 2.0 / u_kaleidoN;
    float a = atan(p.y, p.x) + u_time * 0.25 * u_kaleido;
    a = mod(a, seg);
    a = abs(a - seg * 0.5);
    vec2 k = vec2(cos(a), sin(a)) * r / asp + 0.5;
    uv = mix(uv, k, smoothstep(0.0, 0.25, u_kaleido));
  }
  if (u_fisheye > 0.0) {
    vec2 p = uv - 0.5;
    float r = length(p * asp) / length(asp);
    uv = 0.5 + p * (1.0 - u_fisheye * 0.45 + u_fisheye * 1.8 * r * r);
  }
  if (u_swirl > 0.0) {
    vec2 p = (uv - 0.5) * asp;
    float r = length(p);
    float k = max(0.0, 1.0 - r / 0.6);
    float a = u_swirl * 4.0 * k * k * (0.85 + 0.15 * sin(u_time * 1.3));
    float cs = cos(a), sn = sin(a);
    uv = vec2(cs * p.x - sn * p.y, sn * p.x + cs * p.y) / asp + 0.5;
  }
  if (u_wave > 0.0) {
    uv.x += sin(uv.y * 14.0 + u_time * 3.0) * 0.025 * u_wave;
    uv.y += sin(uv.x * 9.0 + u_time * 2.2) * 0.012 * u_wave;
  }
  if (u_ripple > 0.0) {
    vec2 p = (uv - 0.5) * asp;
    float d = length(p);
    uv += (p / max(d, 1e-3)) / asp * sin(d * 46.0 - u_time * 7.0) * 0.009 * u_ripple * smoothstep(0.9, 0.0, d);
  }
  if (u_jelly > 0.0) {
    float j = sin(u_time * 7.0) * 0.5 + sin(u_time * 4.3) * 0.5;
    uv.x += sin(uv.y * 7.0 + u_time * 6.0) * 0.012 * u_jelly * j;
    uv.y += sin(uv.x * 6.0 + u_time * 5.0) * 0.012 * u_jelly;
    uv = (uv - 0.5) * (1.0 - 0.03 * u_jelly * j) + 0.5;
  }
  if (u_glitch > 0.0) {
    float band = floor(uv.y * 24.0);
    float tick = floor(u_time * 12.0);
    float r = hash(vec2(band, tick));
    if (r < u_glitch * 0.35) uv.x += (hash(vec2(tick, band)) - 0.5) * 0.12 * u_glitch;
  }
  if (u_vhs > 0.0) {
    uv.x += sin(uv.y * 180.0 + u_time * 9.0) * 0.0012 * u_vhs;
    float band = fract(u_time * 0.15);
    if (abs(uv.y - band) < 0.02) uv.x += (hash(vec2(uv.y * 100.0, u_time)) - 0.5) * 0.03 * u_vhs;
  }
  for (int i = 0; i < 4; i++) {
    if (i >= u_mosaicCount) break;
    vec4 r = u_mosaic[i];
    if (uv.x > r.x && uv.x < r.x + r.z && uv.y > r.y && uv.y < r.y + r.w) {
      vec2 cell = vec2(u_mosaicSize[i]) / u_res;
      uv = (floor(uv / cell) + 0.5) * cell;
    }
  }
  if (u_pixel > 0.0) {
    vec2 blocks = mix(vec2(320.0), vec2(14.0), u_pixel) * vec2(u_res.x / u_res.y, 1.0);
    uv = (floor(uv * blocks) + 0.5) / blocks;
  }
  return uv;
}

vec4 fetch(vec2 uv) {
  vec4 c = texture(u_tex, uv);
  float split = u_rgb * 0.012 + u_glitch * 0.006 * step(0.7, hash(vec2(floor(u_time * 12.0), 1.0))) + u_vhs * 0.003;
  if (split > 0.0) {
    c.r = texture(u_tex, uv + vec2(split, 0.0)).r;
    c.b = texture(u_tex, uv - vec2(split, 0.0)).b;
  }
  if (u_chromatic > 0.0) {
    // lens fringing: stronger towards the edges, red pushed out and blue pulled in
    vec2 off = (uv - 0.5) * u_chromatic * 0.065;
    c.r = texture(u_tex, uv + off).r;
    c.g = texture(u_tex, uv + off * 0.35).g;
    c.b = texture(u_tex, uv - off * 0.6).b;
  }
  if (u_zoomBlur > 0.0) {
    vec4 acc = c;
    vec2 dir = (vec2(0.5) - uv) * u_zoomBlur * 0.12;
    for (int i = 1; i < 12; i++) acc += texture(u_tex, uv + dir * float(i) / 12.0);
    c = acc / 12.0;
  }
  if (u_spinBlur > 0.0) {
    vec2 asp = aspectVec();
    vec2 p = (uv - 0.5) * asp;
    vec4 acc = c;
    for (int i = 1; i < 12; i++) {
      float a = (float(i) / 11.0 - 0.5) * u_spinBlur * 0.18;
      float cs = cos(a), sn = sin(a);
      acc += texture(u_tex, vec2(cs * p.x - sn * p.y, sn * p.x + cs * p.y) / asp + 0.5);
    }
    c = acc / 12.0;
  }
  if (u_motionBlur > 0.0) {
    vec2 dir = u_motionDir < 0.5 ? vec2(1.0, 0.0) : u_motionDir < 1.5 ? vec2(0.0, 1.0) : vec2(0.7071);
    dir *= u_motionBlur * 0.08 / aspectVec();
    vec4 acc = vec4(0.0);
    for (int i = 0; i < 14; i++) acc += texture(u_tex, uv + dir * (float(i) / 13.0 - 0.5));
    c = acc / 14.0;
  }
  if (u_tiltShift > 0.0) {
    // sharp band through the middle, blur growing above and below it (miniature look)
    float amt = smoothstep(0.05, 0.38, abs(uv.y - 0.5)) * u_tiltShift * 0.05;
    if (amt > 0.0) {
      vec4 acc = c;
      for (int i = 0; i < 12; i++) {
        float a = float(i) * 2.39996;
        float rr = sqrt(float(i + 1) / 12.0);
        acc += texture(u_tex, uv + vec2(cos(a), sin(a)) * rr * amt / aspectVec());
      }
      c = acc / 13.0;
    }
  }
  if (u_sharp != 0.0) {
    vec2 px = 1.0 / u_res;
    vec4 n = texture(u_tex, uv + vec2(px.x, 0.0)) + texture(u_tex, uv - vec2(px.x, 0.0)) + texture(u_tex, uv + vec2(0.0, px.y)) + texture(u_tex, uv - vec2(0.0, px.y));
    c.rgb = c.rgb + (c.rgb * 4.0 - n.rgb) * u_sharp * 0.6;
  }
  return c;
}

float bandWeight(float h, float center) {
  float d = abs(h - center);
  d = min(d, 1.0 - d);
  return clamp(1.0 - d / 0.09, 0.0, 1.0);
}

vec3 grade(vec3 c) {
  c *= pow(2.0, u_exposure * 2.0);
  c += u_brightness * 0.3;
  c = (c - 0.5) * (1.0 + u_contrast) + 0.5;
  float l = luma(c);
  c += u_shadow * 0.35 * (1.0 - smoothstep(0.0, 0.55, l));
  c += u_high * 0.35 * smoothstep(0.45, 1.0, l);
  // whites / blacks: the very top and bottom of the range (Lumetri's white and black points)
  c += u_whites * 0.22 * smoothstep(0.6, 1.0, l);
  c += u_blacks * 0.22 * (1.0 - smoothstep(0.0, 0.4, l));
  c += vec3(u_temp, u_temp * 0.15, -u_temp) * 0.15;
  c += vec3(u_tint * 0.08, -u_tint * 0.15, u_tint * 0.08);
  // wheels: lift (shadows) / gamma (mids) / gain (highlights)
  c = c * (1.0 + u_gain) + u_lift * (1.0 - c);
  c = pow(max(c, vec3(0.0)), 1.0 / max(vec3(0.05), 1.0 + u_gamma));
  l = luma(c);
  float mx = max(c.r, max(c.g, c.b)), mn = min(c.r, min(c.g, c.b));
  float vib = u_vibrance * (1.0 - (mx - mn));
  c = mix(vec3(l), c, 1.0 + u_saturation + vib);
  if (u_hue != 0.0 || u_useHsl > 0.5) {
    vec3 hsv = rgb2hsv(clamp(c, 0.0, 1.0));
    hsv.x = fract(hsv.x + u_hue * 0.5);
    if (u_useHsl > 0.5) {
      float centers[8] = float[8](0.0, 0.083, 0.166, 0.333, 0.5, 0.611, 0.75, 0.86);
      vec3 adj = vec3(0.0);
      for (int i = 0; i < 8; i++) adj += u_hsl[i] * bandWeight(hsv.x, centers[i]) * smoothstep(0.02, 0.2, hsv.y);
      hsv.x = fract(hsv.x + adj.x * 0.08);
      hsv.y = clamp(hsv.y * (1.0 + adj.y), 0.0, 1.0);
      hsv.z = clamp(hsv.z * (1.0 + adj.z * 0.5), 0.0, 1.0);
    }
    c = hsv2rgb(hsv);
  }
  c = clamp(c, 0.0, 1.0);
  // faded film: lifted blacks and softer whites
  if (u_fade > 0.0) c = mix(c, c * 0.8 + 0.12, u_fade);
  if (u_useCurves > 0.5) {
    c = vec3(texture(u_curves, vec2(c.r, 0.5)).r, texture(u_curves, vec2(c.g, 0.5)).g, texture(u_curves, vec2(c.b, 0.5)).b);
  }
  // hue vs hue (r), hue vs saturation (g), luma vs saturation (b); 0.5 = no change
  if (u_useHueCurves > 0.5) {
    vec3 hsv = rgb2hsv(c);
    float hh = texture(u_hcurves, vec2(hsv.x, 0.5)).r - 0.5;
    float hs = texture(u_hcurves, vec2(hsv.x, 0.5)).g * 2.0;
    float ls = texture(u_hcurves, vec2(luma(c), 0.5)).b * 2.0;
    float w = smoothstep(0.0, 0.12, hsv.y); // greys have no hue to steer
    hsv.x = fract(hsv.x + hh * w);
    hsv.y = clamp(hsv.y * mix(1.0, hs, w) * ls, 0.0, 1.0);
    c = hsv2rgb(hsv);
  }
  if (u_lutMix > 0.0) {
    vec3 lc = texture(u_lut, c * ((u_lutSize - 1.0) / u_lutSize) + 0.5 / u_lutSize).rgb;
    c = mix(c, lc, u_lutMix);
  }
  // HSL secondary: a key on hue / saturation / luma, corrected on its own
  if (u_sec > 0.5) {
    vec3 hsv = rgb2hsv(c);
    float dh = abs(hsv.x - u_secHue.x);
    dh = min(dh, 1.0 - dh);
    float sf = max(0.001, u_secSoft);
    float k = 1.0 - smoothstep(u_secHue.y, u_secHue.y + sf, dh);
    k *= smoothstep(u_secSat.x - sf, u_secSat.x, hsv.y) * (1.0 - smoothstep(u_secSat.y, u_secSat.y + sf, hsv.y));
    float lv = luma(c);
    k *= smoothstep(u_secLum.x - sf, u_secLum.x, lv) * (1.0 - smoothstep(u_secLum.y, u_secLum.y + sf, lv));
    if (u_secShow > 0.5) return vec3(k);
    vec3 s = c * pow(2.0, u_secAdj.x);
    s += vec3(u_secAdj.y, u_secAdj.y * 0.15, -u_secAdj.y) * 0.15;
    s += vec3(u_secAdj.z * 0.08, -u_secAdj.z * 0.15, u_secAdj.z * 0.08);
    vec3 sh = rgb2hsv(clamp(s, 0.0, 1.0));
    sh.x = fract(sh.x + u_secHueShift * 0.5);
    sh.y = clamp(sh.y * (1.0 + u_secAdj.w), 0.0, 1.0);
    c = mix(c, hsv2rgb(sh), k);
  }
  return c;
}

float sdHeart(vec2 p) {
  p.x = abs(p.x);
  if (p.y + p.x > 1.0) return sqrt(dot(p - vec2(0.25, 0.75), p - vec2(0.25, 0.75))) - sqrt(2.0) / 4.0;
  return sqrt(min(dot(p - vec2(0.0, 1.0), p - vec2(0.0, 1.0)), dot(p - 0.5 * max(p.x + p.y, 0.0), p - 0.5 * max(p.x + p.y, 0.0)))) * sign(p.x - p.y);
}
float sdStar(vec2 p, float r, float rf) {
  const vec2 k1 = vec2(0.809016994375, -0.587785252292);
  const vec2 k2 = vec2(-k1.x, k1.y);
  p.x = abs(p.x);
  p -= 2.0 * max(dot(k1, p), 0.0) * k1;
  p -= 2.0 * max(dot(k2, p), 0.0) * k2;
  p.x = abs(p.x);
  p.y -= r;
  vec2 ba = rf * vec2(-k1.y, k1.x) - vec2(0, 1);
  float h = clamp(dot(p, ba) / dot(ba, ba), 0.0, r);
  return length(p - ba * h) * sign(p.y * ba.x - p.x * ba.y);
}

float maskAlpha(vec2 uv) {
  float a = 1.0;
  if (u_maskType > 0) {
    vec2 center = vec2(0.5) + u_maskRect.xy;
    vec2 half_ = max(vec2(1.0), u_maskRect.zw * u_res * 0.5);
    vec2 p = (uv - center) * u_res;
    float cs = cos(-u_maskRot), sn = sin(-u_maskRot);
    p = vec2(cs * p.x - sn * p.y, sn * p.x + cs * p.y);
    float f = max(0.5, u_feather * min(u_res.x, u_res.y));
    float d;
    if (u_maskType == 1) { vec2 q = abs(p) - half_; d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0); }
    else if (u_maskType == 2) { d = (length(p / half_) - 1.0) * min(half_.x, half_.y); }
    else if (u_maskType == 3) { float s = min(half_.x, half_.y); d = sdHeart(vec2(p.x, -p.y) / s * 0.9 + vec2(0.0, 0.55)) * s; }
    else if (u_maskType == 4) { float s = min(half_.x, half_.y); d = sdStar(vec2(p.x, -p.y) / s, 1.0, 0.45) * s; }
    else { d = p.y; }
    a = 1.0 - smoothstep(-f, f, d);
  }
  if (u_useBrush > 0.5) a *= texture(u_brush, uv).r;
  if (u_invert > 0.5) a = 1.0 - a;
  if (u_useSeg > 0.5) a *= smoothstep(0.35, 0.65, texture(u_seg, uv).r);
  return a;
}

void main() {
  vec2 uv = srcUv(v_uv);
  vec4 s = fetch(uv);
  vec3 c = s.a > 0.0 ? s.rgb / max(s.a, 1e-4) : s.rgb;
  float alpha = s.a;

  if (u_chroma > 0.5) {
    float y = luma(c);
    vec2 cc = vec2(c.b - y, c.r - y);
    vec2 kc = vec2(u_key.b - luma(u_key), u_key.r - luma(u_key));
    float d = distance(cc, kc);
    float k = smoothstep(u_tol * 0.5, u_tol * 0.5 + u_soft * 0.5 + 0.001, d);
    alpha *= k;
    float spill = u_spill * (1.0 - smoothstep(u_tol * 0.5, u_tol * 0.5 + u_soft + 0.25, d));
    c = mix(c, vec3(y), spill);
  }

  c = grade(c);

  // ---- stylize ----
  if (u_posterize > 0.0 || u_comic > 0.0) {
    float lv = mix(14.0, 3.0, clamp(max(u_posterize, u_comic * 0.8), 0.0, 1.0));
    vec3 pc = floor(c * lv + 0.5) / lv;
    c = mix(c, pc, clamp(max(u_posterize, u_comic), 0.0, 1.0));
  }
  if (u_comic > 0.0) {
    float e = smoothstep(0.25, 0.6, edges(uv, 1.5));
    c = mix(c, mix(vec3(1.0), c, 1.0 + 0.4 * u_comic) * (1.0 - e), u_comic);
  }
  if (u_halftone > 0.0) {
    float cell = mix(4.0, 11.0, u_halftone) * u_res.y / 540.0;
    vec2 p = v_uv * u_res;
    p = vec2(p.x + p.y, p.y - p.x) * 0.7071 / cell;
    float d = length(fract(p) - 0.5);
    float rad = (1.0 - luma(c)) * 0.72;
    float ink = 1.0 - smoothstep(rad - 0.06, rad + 0.06, d);
    vec3 paper = clamp(c * 1.15 + 0.12, 0.0, 1.0);
    c = mix(c, mix(paper, c * 0.18, ink), u_halftone);
  }
  if (u_emboss > 0.0) {
    vec2 px = 1.5 / u_res;
    float e = luma(texture(u_tex, uv - px).rgb) - luma(texture(u_tex, uv + px).rgb);
    vec3 em = vec3(0.5 + e * 2.5) * mix(vec3(1.0), c * 1.3, 0.25);
    c = mix(c, clamp(em, 0.0, 1.0), u_emboss);
  }
  if (u_sketch > 0.0) {
    float e = edges(uv, 1.0);
    float l = luma(c);
    // pencil strokes plus a light cross-hatch in the shadows
    vec2 p = v_uv * u_res;
    float hatch = l < 0.45 ? step(0.5, fract((p.x + p.y) / 5.0)) * 0.18 : 0.0;
    hatch += l < 0.25 ? step(0.5, fract((p.x - p.y) / 5.0)) * 0.18 : 0.0;
    float g = clamp(1.0 - e * 2.2 - hatch, 0.0, 1.0) * mix(0.9, 1.0, l);
    vec3 paperC = vec3(0.97, 0.95, 0.9) * (0.97 + 0.03 * hash(floor(p / 2.0)));
    c = mix(c, paperC * g, u_sketch);
  }
  if (u_neon > 0.0) {
    float e = smoothstep(0.08, 0.5, edges(uv, 1.0)) + smoothstep(0.1, 0.6, edges(uv, 3.0)) * 0.5;
    vec3 hue = hsv2rgb(vec3(fract(v_uv.x * 0.6 + v_uv.y * 0.3 + u_time * 0.12), 0.85, 1.0));
    vec3 neon = c * 0.12 + hue * e * 1.6;
    c = mix(c, neon, u_neon);
  }

  // ---- colour fx ----
  if (u_duotone > 0.0) c = mix(c, duoPalette(luma(c)), u_duotone);
  if (u_colorPop > 0.0) {
    vec3 hsv = rgb2hsv(clamp(c, 0.0, 1.0));
    float d = abs(hsv.x - u_popHue);
    d = min(d, 1.0 - d);
    float keep = (1.0 - smoothstep(0.05, 0.11, d)) * smoothstep(0.12, 0.3, hsv.y);
    vec3 gray = vec3(luma(c));
    c = mix(c, mix(gray, c * 1.1, keep), u_colorPop);
  }
  if (u_rainbow > 0.0) {
    vec3 hsv = rgb2hsv(clamp(c, 0.0, 1.0));
    hsv.x = fract(hsv.x + u_time * 0.25 + v_uv.x * 0.35);
    hsv.y = max(hsv.y, 0.35 * u_rainbow);
    c = mix(c, hsv2rgb(hsv), u_rainbow);
  }
  if (u_thermal > 0.0) c = mix(c, thermalRamp(luma(c)), u_thermal);
  if (u_nightVision > 0.0) {
    float l = luma(c) * 1.6 + (hash(v_uv * u_res + fract(u_time * 13.0) * 50.0) - 0.5) * 0.22;
    vec3 nv = vec3(0.1, 1.0, 0.25) * l;
    nv *= 0.85 + 0.15 * sin(v_uv.y * u_res.y * 2.0);
    nv *= 1.0 - smoothstep(0.3, 0.75, distance(v_uv * aspectVec(), vec2(0.5) * aspectVec()));
    c = mix(c, nv, u_nightVision);
  }

  // ---- light ----
  if (u_bloom > 0.0) {
    vec3 acc = vec3(0.0);
    for (int i = 0; i < 16; i++) {
      float a = float(i) * 2.39996;
      float rr = sqrt(float(i + 1) / 16.0) * 0.035;
      vec3 sm = texture(u_tex, uv + vec2(cos(a), sin(a)) * rr / aspectVec()).rgb;
      acc += max(sm - 0.68, 0.0);
    }
    c += acc / 16.0 * u_bloom * 3.0;
  }
  if (u_shine > 0.0) {
    float x = fract(u_time * 0.35 + 0.35) * 2.2 - 0.6;
    float band = exp(-pow((v_uv.x + v_uv.y * 0.45 - x) * 9.0, 2.0));
    c += band * u_shine * 0.55 * (0.6 + 0.4 * luma(c));
  }
  if (u_strobe > 0.0) {
    float on = step(0.5, fract(u_time * 6.0));
    c = mix(c, on > 0.5 ? c * 1.6 + 0.15 : c * 0.35, u_strobe * 0.8);
  }

  if (u_grain > 0.0) c += (hash(uv * u_res + fract(u_time * 7.3) * 100.0) - 0.5) * u_grain * 0.3;
  if (u_vhs > 0.0) {
    c *= 1.0 - 0.18 * u_vhs * (0.5 + 0.5 * sin(v_uv.y * u_res.y * 1.4));
    c += (hash(v_uv * u_res + u_time) - 0.5) * 0.12 * u_vhs;
    c = mix(c, vec3(luma(c)), 0.2 * u_vhs);
  }
  if (u_old > 0.0) {
    vec3 sep = vec3(luma(c)) * vec3(1.07, 0.92, 0.72);
    c = mix(c, sep, u_old);
    c *= 1.0 + (hash(vec2(floor(u_time * 24.0), 3.0)) - 0.5) * 0.15 * u_old;
    float sx = hash(vec2(floor(u_time * 24.0), 7.0));
    if (abs(v_uv.x - sx) < 0.0015 && hash(vec2(floor(u_time * 24.0), 9.0)) > 0.4) c *= 1.0 - 0.6 * u_old;
    c += (hash(v_uv * u_res + u_time) - 0.5) * 0.15 * u_old;
    c *= 1.0 - u_old * 0.5 * smoothstep(0.35, 0.85, distance(v_uv, vec2(0.5)));
  }
  if (u_crt > 0.0) {
    vec2 bent = crtBend(v_uv, u_crt);
    vec2 p = v_uv * u_res;
    // RGB phosphor stripes, scanlines, a slow rolling band and a dark curved bezel
    float m = mod(p.x, 3.0);
    vec3 mask = vec3(m < 1.0 ? 1.0 : 0.55, m >= 1.0 && m < 2.0 ? 1.0 : 0.55, m >= 2.0 ? 1.0 : 0.55);
    vec3 tube = c * mix(vec3(1.0), mask * 1.35, 0.6);
    tube *= 0.78 + 0.22 * sin(p.y * PI * 0.5);
    tube *= 1.0 + 0.06 * smoothstep(0.1, 0.0, abs(fract(v_uv.y - u_time * 0.12) - 0.5));
    vec2 e2 = smoothstep(vec2(0.0), vec2(0.015), bent) * smoothstep(vec2(0.0), vec2(0.015), 1.0 - bent);
    tube *= e2.x * e2.y * (1.0 - 0.35 * smoothstep(0.3, 0.75, distance(v_uv, vec2(0.5))));
    c = mix(c, tube, u_crt);
  }
  if (u_dither > 0.0) {
    float scale = max(1.0, floor(u_res.y / 270.0));
    float th = bayer4(floor(v_uv * u_res / scale)) - 0.5;
    float lv = mix(8.0, 2.0, u_dither);
    vec3 dc = floor(c * lv + th + 0.5) / lv;
    c = mix(c, dc, smoothstep(0.0, 0.2, u_dither));
  }
  if (u_invertFx > 0.0) c = mix(c, 1.0 - c, u_invertFx);
  if (u_flash > 0.0) c += u_flash * pow(max(0.0, sin(u_time * 6.2831 * 1.5)), 8.0);
  if (u_vignette != 0.0) {
    // midpoint moves the edge in or out, roundness turns the frame-shaped oval into a circle, feather softens it
    vec2 d = v_uv - 0.5;
    d.x *= mix(1.0, u_res.x / max(1.0, u_res.y), clamp(u_vigShape.y, 0.0, 1.0));
    float mid = 0.55 - u_vigShape.x * 0.3;
    float fe = 0.3 + u_vigShape.z * 0.28;
    float v = smoothstep(mid - fe, mid + fe, length(d) * 1.3);
    c = u_vignette > 0.0 ? c * (1.0 - u_vignette * v) : mix(c, vec3(1.0), -u_vignette * v);
  }

  alpha *= maskAlpha(v_uv);
  c = clamp(c, 0.0, 1.0);
  o = vec4(c * alpha, alpha);
}`;

let instance = null;

/** Merge a clip's colour settings with its filter preset. */
export function effectiveColor(color = DEFAULT_COLOR) {
  const c = { ...DEFAULT_COLOR, ...color };
  const preset = c.filter && FILTERS.find((f) => f.id === c.filter);
  if (!preset) return c;
  const k = c.filterIntensity ?? 1;
  const out = { ...c, wheels: structuredClone(c.wheels || DEFAULT_COLOR.wheels) };
  for (const [key, v] of Object.entries(preset.color)) {
    if (key === 'wheels') {
      for (const [w, rgb] of Object.entries(v)) out.wheels[w] = out.wheels[w].map((x, i) => x + rgb[i] * k);
    } else out[key] = (out[key] || 0) + v * k;
  }
  return out;
}

const FLAT = [[0, 0.5], [1, 0.5]];
const isFlatCurve = (pts) => !pts || pts.every((p) => Math.abs(p[1] - 0.5) < 1e-4);
const isIdentityCurve = (pts) => pts.length === 2 && pts[0][0] === 0 && pts[0][1] === 0 && pts[1][0] === 1 && pts[1][1] === 1;

export function colorIsNeutral(c) {
  for (const k of ['exposure', 'brightness', 'contrast', 'saturation', 'vibrance', 'temperature', 'tint', 'highlights', 'shadows', 'whites', 'blacks', 'fade', 'sharpness', 'vignette', 'hue']) {
    if (Math.abs(c[k] || 0) > 1e-3) return false;
  }
  if (c.hueCurves && !Object.values(c.hueCurves).every(isFlatCurve)) return false;
  if (c.secondary?.on) return false;
  if (c.lutId && c.lutIntensity > 0) return false;
  if (c.hsl?.some((b) => b.some((v) => v))) return false;
  if (c.curves && !Object.values(c.curves).every(isIdentityCurve)) return false;
  if (c.wheels && Object.values(c.wheels).some((w) => w.some((v) => Math.abs(v) > 1e-4))) return false;
  return true;
}

/** Monotone cubic interpolation through curve control points -> 256 samples. */
export function sampleCurve(points) {
  const pts = [...points].sort((a, b) => a[0] - b[0]);
  const n = pts.length;
  const out = new Float32Array(256);
  if (n < 2) {
    for (let i = 0; i < 256; i++) out[i] = i / 255;
    return out;
  }
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const d = [];
  const m = [];
  for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / Math.max(1e-6, xs[i + 1] - xs[i]));
  m[0] = d[0];
  m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < 256; i++) {
    const x = i / 255;
    let k = 0;
    while (k < n - 2 && x > xs[k + 1]) k++;
    if (x <= xs[0]) out[i] = ys[0];
    else if (x >= xs[n - 1]) out[i] = ys[n - 1];
    else {
      const h = xs[k + 1] - xs[k];
      const t = (x - xs[k]) / h;
      const t2 = t * t, t3 = t2 * t;
      out[i] = (2 * t3 - 3 * t2 + 1) * ys[k] + (t3 - 2 * t2 + t) * h * m[k] + (-2 * t3 + 3 * t2) * ys[k + 1] + (t3 - t2) * h * m[k + 1];
    }
    out[i] = Math.max(0, Math.min(1, out[i]));
  }
  return out;
}

/** Parse an Adobe / Resolve .cube file. */
export function parseCube(text) {
  let size = 0;
  const data = [];
  let domainMin = [0, 0, 0];
  let domainMax = [1, 1, 1];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    if (line.startsWith('LUT_3D_SIZE')) size = parseInt(line.split(/\s+/)[1], 10);
    else if (line.startsWith('DOMAIN_MIN')) domainMin = line.split(/\s+/).slice(1).map(Number);
    else if (line.startsWith('DOMAIN_MAX')) domainMax = line.split(/\s+/).slice(1).map(Number);
    else if (/^[-\d.]/.test(line)) {
      const v = line.split(/\s+/).map(Number);
      if (v.length >= 3) data.push(...v.slice(0, 3).map((x, i) => (x - domainMin[i]) / (domainMax[i] - domainMin[i] || 1)));
    }
  }
  if (!size || data.length < size * size * size * 3) throw new Error('Not a valid 3D .cube LUT');
  return { size, data: data.slice(0, size * size * size * 3).map((x) => Math.round(Math.max(0, Math.min(1, x)) * 255)) };
}

/* ---- the grade's lookup textures, built the same for the WebGL and the WebGPU engine ---- */

/** Curves as 256x1 RGBA: the master curve first, then each channel's. */
export function curvesPixels(curves) {
  const m = sampleCurve(curves.m);
  const ch = [sampleCurve(curves.r), sampleCurve(curves.g), sampleCurve(curves.b)];
  const px = new Uint8Array(256 * 4);
  for (let i = 0; i < 256; i++) {
    for (let c = 0; c < 3; c++) {
      // master first, then the channel curve
      const v = m[i];
      const idx = Math.round(v * 255);
      px[i * 4 + c] = Math.round(ch[c][idx] * 255);
    }
    px[i * 4 + 3] = 255;
  }
  return px;
}

/** Hue vs hue / hue vs saturation / luma vs saturation as one 256x1 texture (r, g, b). */
export function hueCurvesPixels(hc) {
  const ch = ['hh', 'hs', 'ls'].map((k) => sampleCurve(hc[k] || FLAT));
  const px = new Uint8Array(256 * 4);
  for (let i = 0; i < 256; i++) {
    for (let c = 0; c < 3; c++) px[i * 4 + c] = Math.round(ch[c][i] * 255);
    px[i * 4 + 3] = 255;
  }
  return px;
}

/** A 3D LUT as RGBA bytes, red fastest (the .cube order). */
export function lutPixels(lut) {
  const n = lut.size;
  const px = new Uint8Array(n * n * n * 4);
  for (let i = 0; i < n * n * n; i++) {
    px[i * 4] = lut.data[i * 3];
    px[i * 4 + 1] = lut.data[i * 3 + 1];
    px[i * 4 + 2] = lut.data[i * 3 + 2];
    px[i * 4 + 3] = 255;
  }
  return px;
}

/** Brush strokes painted white on black, 512x512, in the clip's uv space. */
export function brushCanvas(strokes) {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, 512, 512);
  ctx.lineCap = ctx.lineJoin = 'round';
  for (const s of strokes) {
    ctx.globalCompositeOperation = s.erase ? 'destination-out' : 'source-over';
    ctx.strokeStyle = s.erase ? '#000' : '#fff';
    ctx.lineWidth = s.size * 512;
    ctx.filter = s.soft ? `blur(${s.soft * 512}px)` : 'none';
    ctx.beginPath();
    s.points.forEach(([x, y], i) => (i ? ctx.lineTo(x * 512, y * 512) : ctx.moveTo(x * 512, y * 512)));
    if (s.points.length === 1) ctx.lineTo(s.points[0][0] * 512 + 0.1, s.points[0][1] * 512);
    ctx.stroke();
  }
  return c;
}

/** A pen mask: the path filled white in the clip's uv space, softened by its feather. */
export function pathCanvas(mask) {
  const N = 1024;
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, N, N);
  const blur = (mask.feather || 0) * N * 0.5;
  if (blur > 0.3) ctx.filter = `blur(${blur}px)`;
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  tracePath(ctx, mask.points, true, N, N);
  ctx.fill();
  return c;
}

class GLFx {
  constructor() {
    this.canvas = document.createElement('canvas');
    // the fast GPU on dual-GPU laptops (discrete NVIDIA / AMD rather than the integrated one)
    const gl = this.canvas.getContext('webgl2', { premultipliedAlpha: true, preserveDrawingBuffer: true, antialias: false, powerPreference: glPowerPreference() });
    if (!gl) throw new Error('WebGL2 is not available');
    this.gl = gl;
    // the browser can take the GPU context away (driver reset, too many contexts, a phone
    // backgrounding the tab): this one is then dead and the getter builds a new one
    this.lost = false;
    this.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.lost = true;
      reportContextLost(this.owner || this);
    });
    this.canvas.addEventListener('webglcontextrestored', () => {
      this.lost = true; // its programs and textures are gone; a fresh instance replaces it
    });
    const sh = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    };
    const prog = gl.createProgram();
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
    this.prog = prog;
    gl.useProgram(prog);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'a_pos');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    this.u = {};
    const count = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < count; i++) {
      const info = gl.getActiveUniform(prog, i);
      const name = info.name.replace(/\[0\]$/, '');
      this.u[name] = gl.getUniformLocation(prog, info.name);
    }
    this.tex = this.makeTex();
    this.curvesTex = this.makeTex();
    this.brushTex = this.makeTex();
    this.segTex = this.makeTex();
    this.hcurvesTex = this.makeTex();
    this.hcurvesKey = null;
    this.lutTex = gl.createTexture();
    this.lutKey = null;
    this.curvesKey = null;
    this.brushKey = null;
    gl.uniform1i(this.u.u_tex, 0);
    gl.uniform1i(this.u.u_curves, 1);
    gl.uniform1i(this.u.u_lut, 2);
    gl.uniform1i(this.u.u_brush, 3);
    gl.uniform1i(this.u.u_seg, 4);
    gl.uniform1i(this.u.u_hcurves, 5);
    // 1x1 defaults
    const white = new Uint8Array([255, 255, 255, 255]);
    for (const [unit, t] of [[1, this.curvesTex], [3, this.brushTex], [4, this.segTex], [5, this.hcurvesTex]]) {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, white);
    }
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_3D, this.lutTex);
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA, 1, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, white);
    for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_3D, p, gl.LINEAR);
    for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, p, gl.CLAMP_TO_EDGE);
  }

  makeTex() {
    const gl = this.gl;
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }

  setCurves(curves) {
    const key = JSON.stringify(curves);
    if (key === this.curvesKey) return;
    this.curvesKey = key;
    const px = curvesPixels(curves);
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.curvesTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, px);
  }

  /** Hue vs hue / hue vs saturation / luma vs saturation as one 256x1 texture (r, g, b). */
  setHueCurves(hc) {
    const key = JSON.stringify(hc);
    if (key === this.hcurvesKey) return;
    this.hcurvesKey = key;
    const px = hueCurvesPixels(hc);
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE5);
    gl.bindTexture(gl.TEXTURE_2D, this.hcurvesTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, px);
  }

  setLut(lut) {
    if (!lut || lut.id === this.lutKey) return;
    this.lutKey = lut.id;
    const n = lut.size;
    const px = lutPixels(lut);
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_3D, this.lutTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA, n, n, n, 0, gl.RGBA, gl.UNSIGNED_BYTE, px);
  }

  setBrush(strokes) {
    const key = JSON.stringify(strokes);
    if (key === this.brushKey) return;
    this.brushKey = key;
    const c = brushCanvas(strokes);
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, this.brushTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
  }

  /** A pen mask: the path filled white in the clip's uv space, softened by its feather. */
  setPath(mask) {
    const key = `path:${JSON.stringify(mask.points)}:${mask.feather}`;
    if (key === this.brushKey) return;
    this.brushKey = key;
    const c = pathCanvas(mask);
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, this.brushTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
  }

  setSeg(mask) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D, this.segTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, mask.width, mask.height, 0, gl.RED, gl.UNSIGNED_BYTE, mask.data);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
  }

  /**
   * A playing <video> (or a VideoFrame) uploaded straight to WebGL skips the colour conversion
   * the 2D canvas does: HDR (HLG / PQ) phone footage and full-range video come out brighter
   * than the paused frame, which is decoded into a 2D canvas. Copy it through a 2D canvas
   * first so playback, paused frames and the export all grade the same pixels. Copying at the
   * processing size also makes the upload smaller.
   */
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

  /** Read a small copy of `canvas`: a fence after this also waits for what was drawn on it. */
  probe(canvas) {
    const gl = this.gl;
    // (Chrome keeps canvases smaller than this off the GPU, and copying there would stall)
    const c = (this.probeCanvas ||= Object.assign(document.createElement('canvas'), { width: 256, height: 256 }));
    c.getContext('2d').drawImage(canvas, 0, 0, 256, 256);
    this.probeTex ||= this.makeTex();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.probeTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
  }

  /**
   * Run the pass. `source` is any drawable, (w, h) the processing size.
   * opts: { color, effects (type -> intensity / params), chroma, mask, mosaic, lut, seg, time, smoothing }
   */
  process(source, w, h, opts) {
    const gl = this.gl;
    this.ran = true;
    const u = this.u;
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    gl.viewport(0, 0, w, h);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.stage(source, w, h, opts.smoothing));
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);

    const c = opts.color;
    const f = (k) => (c[k] || 0) / 100;
    gl.uniform2f(u.u_res, w, h);
    gl.uniform1f(u.u_time, opts.time || 0);
    gl.uniform1f(u.u_exposure, f('exposure'));
    gl.uniform1f(u.u_brightness, f('brightness'));
    gl.uniform1f(u.u_contrast, f('contrast'));
    gl.uniform1f(u.u_saturation, f('saturation'));
    gl.uniform1f(u.u_vibrance, f('vibrance'));
    gl.uniform1f(u.u_temp, f('temperature'));
    gl.uniform1f(u.u_tint, f('tint'));
    gl.uniform1f(u.u_high, f('highlights'));
    gl.uniform1f(u.u_shadow, f('shadows'));
    gl.uniform1f(u.u_sharp, f('sharpness'));
    // the colour tab's vignette plus the Vignette effect (which only darkens)
    gl.uniform1f(u.u_vignette, Math.max(-1, Math.min(1.2, f('vignette') + (opts.effects?.vignette?.intensity || 0))));
    gl.uniform1f(u.u_hue, f('hue'));
    const hsl = c.hsl || DEFAULT_COLOR.hsl;
    const useHsl = hsl.some((b) => b.some((v) => v));
    gl.uniform1f(u.u_useHsl, useHsl ? 1 : 0);
    gl.uniform3fv(u.u_hsl, new Float32Array(hsl.flat().map((v) => v / 100)));
    const wh = c.wheels || DEFAULT_COLOR.wheels;
    gl.uniform3fv(u.u_lift, wh.lift.map((v) => v * 0.5));
    gl.uniform3fv(u.u_gamma, wh.gamma.map((v) => v));
    gl.uniform3fv(u.u_gain, wh.gain.map((v) => v));
    const curves = c.curves || DEFAULT_COLOR.curves;
    const useCurves = !Object.values(curves).every(isIdentityCurve);
    if (useCurves) this.setCurves(curves);
    gl.uniform1f(u.u_useCurves, useCurves ? 1 : 0);
    gl.uniform1f(u.u_whites, f('whites'));
    gl.uniform1f(u.u_blacks, f('blacks'));
    gl.uniform1f(u.u_fade, Math.max(0, f('fade')));
    const hc = c.hueCurves;
    const useHc = !!hc && !Object.values(hc).every(isFlatCurve);
    if (useHc) this.setHueCurves(hc);
    gl.uniform1f(u.u_useHueCurves, useHc ? 1 : 0);
    const sec = c.secondary;
    gl.uniform1f(u.u_sec, sec?.on ? 1 : 0);
    if (sec?.on) {
      gl.uniform1f(u.u_secShow, sec.show ? 1 : 0);
      gl.uniform1f(u.u_secSoft, (sec.soft ?? 10) / 100);
      gl.uniform2f(u.u_secHue, ((sec.hue ?? 0) % 360) / 360, (sec.hueRange ?? 30) / 360);
      gl.uniform2f(u.u_secSat, (sec.satMin ?? 10) / 100, (sec.satMax ?? 100) / 100);
      gl.uniform2f(u.u_secLum, (sec.lumMin ?? 0) / 100, (sec.lumMax ?? 100) / 100);
      gl.uniform4f(u.u_secAdj, (sec.exposure || 0) / 100, (sec.temperature || 0) / 100, (sec.tint || 0) / 100, (sec.saturation || 0) / 100);
      gl.uniform1f(u.u_secHueShift, (sec.hueShift || 0) / 100);
    }
    gl.uniform3f(u.u_vigShape, f('vignetteMid'), f('vignetteRound'), f('vignetteFeather'));
    if (opts.lut && c.lutIntensity > 0) {
      this.setLut(opts.lut);
      gl.uniform1f(u.u_lutMix, c.lutIntensity ?? 1);
      gl.uniform1f(u.u_lutSize, opts.lut.size);
    } else gl.uniform1f(u.u_lutMix, 0);

    const ch = opts.chroma;
    gl.uniform1f(u.u_chroma, ch?.enabled ? 1 : 0);
    if (ch?.enabled) {
      const hex = ch.color.replace('#', '');
      gl.uniform3f(u.u_key, parseInt(hex.slice(0, 2), 16) / 255, parseInt(hex.slice(2, 4), 16) / 255, parseInt(hex.slice(4, 6), 16) / 255);
      gl.uniform1f(u.u_tol, ch.tolerance);
      gl.uniform1f(u.u_soft, ch.softness);
      gl.uniform1f(u.u_spill, ch.spill ?? 0.5);
    }

    const m = opts.mask;
    const maskTypes = { none: 0, rect: 1, ellipse: 2, circle: 2, heart: 3, star: 4, linear: 5, brush: 0, path: 0 };
    gl.uniform1i(u.u_maskType, m ? maskTypes[m.type] || 0 : 0);
    if (m && m.type !== 'none') {
      gl.uniform4f(u.u_maskRect, m.x, m.y, m.w, m.h);
      gl.uniform1f(u.u_maskRot, ((m.rotation || 0) * Math.PI) / 180);
      gl.uniform1f(u.u_feather, m.feather || 0);
    }
    const useBrush = m?.type === 'brush' && m.strokes?.length;
    const usePath = m?.type === 'path' && m.points?.length > 2;
    if (useBrush) this.setBrush(m.strokes);
    else if (usePath) this.setPath(m);
    gl.uniform1f(u.u_useBrush, useBrush || usePath ? 1 : 0);
    gl.uniform1f(u.u_invert, m && m.type !== 'none' && m.invert ? 1 : 0);
    if (opts.seg) this.setSeg(opts.seg);
    gl.uniform1f(u.u_useSeg, opts.seg ? 1 : 0);

    const mosaic = (opts.mosaic || []).slice(0, 4);
    gl.uniform1i(u.u_mosaicCount, mosaic.length);
    if (mosaic.length) {
      const rects = new Float32Array(16);
      const sizes = new Float32Array(4);
      mosaic.forEach((r, i) => {
        rects.set([r.x, r.y, r.w, r.h], i * 4);
        sizes[i] = Math.max(2, (r.size || 0.04) * Math.min(w, h));
      });
      gl.uniform4fv(u.u_mosaic, rects);
      gl.uniform1fv(u.u_mosaicSize, sizes);
    }

    const fx = opts.effects || {};
    const val = (t) => fx[t]?.intensity || 0;
    gl.uniform1f(u.u_glitch, val('glitch'));
    gl.uniform1f(u.u_vhs, val('vhs'));
    gl.uniform1f(u.u_grain, val('grain'));
    gl.uniform1f(u.u_rgb, val('rgbSplit'));
    gl.uniform1f(u.u_old, val('oldFilm'));
    gl.uniform1f(u.u_zoomBlur, val('zoomBlur'));
    gl.uniform1f(u.u_pixel, val('pixelate'));
    gl.uniform1f(u.u_invertFx, val('invert'));
    gl.uniform1f(u.u_flash, val('flash'));
    const mirrorMode = { horizontal: 1, vertical: 2, quad: 3 }[fx.mirror?.params?.mode || 'horizontal'];
    gl.uniform1f(u.u_mirror, fx.mirror && val('mirror') > 0 ? mirrorMode : 0);
    // effect pack 2 (intensities up to 1.5 when the same effect is stacked)
    const set = (name, type) => u[name] && gl.uniform1f(u[name], Math.min(1.5, val(type)));
    for (const [name, type] of [
      ['u_spinBlur', 'spinBlur'], ['u_motionBlur', 'motionBlur'], ['u_tiltShift', 'tiltShift'],
      ['u_chromatic', 'chromatic'], ['u_kaleido', 'kaleidoscope'], ['u_fisheye', 'fisheye'], ['u_swirl', 'swirl'],
      ['u_wave', 'wave'], ['u_ripple', 'ripple'], ['u_jelly', 'jelly'],
      ['u_neon', 'neonEdges'], ['u_sketch', 'sketch'], ['u_comic', 'comic'], ['u_halftone', 'halftone'], ['u_posterize', 'posterize'], ['u_emboss', 'emboss'],
      ['u_duotone', 'duotone'], ['u_colorPop', 'colorPop'], ['u_rainbow', 'rainbow'], ['u_thermal', 'thermal'], ['u_nightVision', 'nightVision'],
      ['u_crt', 'crt'], ['u_dither', 'dither'], ['u_bloom', 'bloom'], ['u_shine', 'shine'], ['u_zoomPulse', 'zoomPulse'], ['u_strobe', 'strobe'],
    ]) set(name, type);
    const mode = (type, list, dflt) => Math.max(0, list.indexOf(fx[type]?.params?.mode ?? dflt));
    if (u.u_motionDir) gl.uniform1f(u.u_motionDir, mode('motionBlur', ['horizontal', 'vertical', 'diagonal'], 'horizontal'));
    if (u.u_kaleidoN) gl.uniform1f(u.u_kaleidoN, parseInt(fx.kaleidoscope?.params?.mode, 10) || 6);
    if (u.u_duoMode) gl.uniform1f(u.u_duoMode, mode('duotone', ['sunset', 'ocean', 'neon', 'forest', 'mono'], 'sunset'));
    if (u.u_popHue) gl.uniform1f(u.u_popHue, [0.0, 0.14, 0.33, 0.6][mode('colorPop', ['red', 'yellow', 'green', 'blue'], 'red')]);

    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    return this.canvas;
  }
}

/**
 * The clip grade behind one process(): the WebGPU grade (gpu/grade.js) once its pipeline is
 * built, the WebGL one (GLFx) before that, after a lost device and where WebGPU is off. What the
 * GPU guard reads (ran, fresh, gl, probe, lost) is the WebGL engine's, as for the effect router.
 */
class GradeRouter {
  constructor() {
    this.webgl = null;
    this.webgpu = null;
    this.glMissing = false;
    this.backend = null;
  }

  glEngine() {
    if (this.webgl?.lost) this.webgl = null;
    if (this.webgl || this.glMissing) return this.webgl;
    try {
      this.webgl = new GLFx();
      this.webgl.owner = this;
    } catch (e) {
      console.warn('[studio] WebGL2 grade unavailable:', e.message);
      this.glMissing = true;
    }
    return this.webgl;
  }

  gpuEngine() {
    const gpu = gpuDevice();
    if (this.webgpu && this.webgpu.device !== gpu?.device) {
      this.webgpu.dispose();
      this.webgpu = null;
    }
    if (!gpu || !gpuStatus().on || this.webgpu?.failed) {
      if (this.webgpu && !gpuStatus().on) {
        this.webgpu.dispose();
        this.webgpu = null;
      }
      return null;
    }
    if (!this.webgpu) {
      try {
        this.webgpu = new GpuGrade(gpu, { DEFAULT_COLOR, isIdentityCurve, isFlatCurve, curvesPixels, hueCurvesPixels, lutPixels, brushCanvas, pathCanvas });
      } catch (e) {
        console.warn('[webgpu] grade unavailable:', e.message);
        return null;
      }
    }
    return this.webgpu.ready ? this.webgpu : null;
  }

  usable() {
    return !!(this.glEngine() || this.gpuEngine());
  }

  get lost() {
    return !this.webgl && this.glMissing ? !gpuStatus().on : !!this.webgl?.lost;
  }
  get gl() {
    return this.webgl?.gl;
  }
  get ran() {
    return !!this.webgl?.ran;
  }
  set ran(v) {
    if (this.webgl) this.webgl.ran = v;
  }
  get fresh() {
    return !!this.webgl?.fresh;
  }
  set fresh(v) {
    if (this.webgl) this.webgl.fresh = v;
  }
  get probe() {
    const w = this.webgl;
    return w ? (canvas) => w.probe(canvas) : undefined;
  }

  /** Same contract as GLFx.process. opts.force: 'webgl' | 'webgpu' (the Lab's comparison). */
  process(source, w, h, opts) {
    const g = opts.force === 'webgl' ? null : this.gpuEngine();
    if (g && opts.force !== 'webgl') {
      this.backend = 'webgpu';
      return g.process(source, w, h, opts);
    }
    const gl = this.glEngine();
    if (!gl) throw new Error('no GPU grade engine');
    this.backend = 'webgl';
    return gl.process(source, w, h, opts);
  }

  /** Resolves once the WebGPU grade is built (or can't be): export waits for it, so it draws on one engine. */
  async prepare() {
    try {
      if (!(await whenGpuReady())) return;
      this.gpuEngine();
      await this.webgpu?.whenReady;
    } catch {}
  }

  dispose() {
    this.webgl?.gl.getExtension('WEBGL_lose_context')?.loseContext();
    this.webgpu?.dispose();
    this.webgl = this.webgpu = null;
  }
}

/** Shared processor (null if neither WebGL2 nor WebGPU is there: clips then draw without grading). */
export function getFx() {
  if (instance === undefined) return null;
  if (instance?.lost) instance = null;
  if (!instance) instance = new GradeRouter();
  if (!instance.usable()) {
    instance = undefined;
    return null;
  }
  return instance;
}

/** A separate processor, so the export can run while the preview keeps rendering. */
export function createFx() {
  const r = new GradeRouter();
  return r.usable() ? r : null;
}
