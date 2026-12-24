/*
 * Combines layers on the GPU instead of the 2D canvas: the blend modes the canvas doesn't have, and
 * for projects that ask for it (settings.floatLayers) every layer, in float, so light brighter than
 * white survives until the end. settings.linearBlend mixes in linear light (After Effects' "Blend
 * colours using 1.0 gamma"), settings.view puts a film-like curve on the finished picture.
 *
 * It lives in the WebGL effect engine's context, so an effect's float result goes in without passing
 * through an 8 bit canvas. The 2D canvas stays the place every other tool reads: Mix.sync() brings
 * it up to date, Mix.touched() says it was drawn on.
 */
import { BLEND_MODES } from './catalog';
import { PROFILES, VIEWS } from '@framity/shared/studio/footage';

const MODE = Object.fromEntries([...BLEND_MODES.map(([id]) => id), 'atop'].map((id, i) => [id, i]));
const is = (id) => `u_mode == ${MODE[id]}`;

/** Input profiles: how a camera's log picture turns into light. */
const PROFILE = Object.fromEntries(PROFILES.map(([id], i) => [id, i]));

const HEAD = `#version 300 es
precision highp float;
precision highp int;
in vec2 v_uv; out vec4 o;
vec3 toLinear(vec3 c) { vec3 a = abs(c); return sign(c) * mix(a / 12.92, pow((a + 0.055) / 1.055, vec3(2.4)), step(0.04045, a)); }
vec3 toCoded(vec3 c) { vec3 a = abs(c); return sign(c) * mix(a * 12.92, 1.055 * pow(a, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, a)); }
float lum(vec3 c) { return dot(c, vec3(0.3, 0.59, 0.11)); }
`;

const MIX_FS = `${HEAD}
uniform sampler2D u_tex, u_layer;
uniform int u_mode;
uniform float u_linear, u_alpha, u_seed;
vec3 clipc(vec3 c) {
  float l = lum(c), n = min(c.r, min(c.g, c.b)), x = max(c.r, max(c.g, c.b));
  if (n < 0.0) c = l + (c - l) * l / max(l - n, 1e-6);
  if (x > 1.0) c = l + (c - l) * (1.0 - l) / max(x - l, 1e-6);
  return c;
}
vec3 setLum(vec3 c, float l) { return clipc(c + (l - lum(c))); }
float sat(vec3 c) { return max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b)); }
vec3 setSat(vec3 c, float s) { float n = min(c.r, min(c.g, c.b)), x = max(c.r, max(c.g, c.b)); return x > n ? (c - n) * s / (x - n) : vec3(0.0); }
float dodge(float b, float s) { return b <= 0.0 ? 0.0 : s >= 1.0 ? 1.0 : min(1.0, b / (1.0 - s)); }
float burn(float b, float s) { return b >= 1.0 ? 1.0 : s <= 0.0 ? 0.0 : 1.0 - min(1.0, (1.0 - b) / s); }
float hard(float b, float s) { return s <= 0.5 ? b * 2.0 * s : b + (2.0 * s - 1.0) - b * (2.0 * s - 1.0); }
float soft(float b, float s) {
  if (s <= 0.5) return b - (1.0 - 2.0 * s) * b * (1.0 - b);
  float d = b <= 0.25 ? ((16.0 * b - 12.0) * b + 4.0) * b : sqrt(b);
  return b + (2.0 * s - 1.0) * (d - b);
}
float vivid(float b, float s) { return s <= 0.5 ? burn(b, 2.0 * s) : dodge(b, 2.0 * s - 1.0); }
float pin(float b, float s) { return s <= 0.5 ? min(b, 2.0 * s) : max(b, 2.0 * s - 1.0); }
#define EACH(f) vec3(f(b.r, s.r), f(b.g, s.g), f(b.b, s.b))
#define EACHR(f) vec3(f(s.r, b.r), f(s.g, b.g), f(s.b, b.b))
vec3 blend(vec3 b, vec3 s) {
  // these keep light past white
  if (${is('multiply')}) return b * s;
  if (${is('darken')}) return min(b, s);
  if (${is('lighten')}) return max(b, s);
  if (${is('difference')}) return abs(b - s);
  if (${is('linear-burn')}) return max(b + s - 1.0, 0.0);
  if (${is('linear-light')}) return max(b + 2.0 * s - 1.0, 0.0);
  if (${is('subtract')}) return max(b - s, 0.0);
  if (${is('divide')}) return b / max(s, vec3(1.0 / 255.0));
  if (${is('darker-color')}) return lum(s) < lum(b) ? s : b;
  if (${is('lighter-color')}) return lum(s) > lum(b) ? s : b;
  // the rest are only defined from black to white
  b = clamp(b, 0.0, 1.0);
  s = clamp(s, 0.0, 1.0);
  if (${is('screen')}) return b + s - b * s;
  if (${is('overlay')}) return EACHR(hard);
  if (${is('hard-light')}) return EACH(hard);
  if (${is('soft-light')}) return EACH(soft);
  if (${is('color-dodge')}) return EACH(dodge);
  if (${is('color-burn')}) return EACH(burn);
  if (${is('vivid-light')}) return EACH(vivid);
  if (${is('pin-light')}) return EACH(pin);
  if (${is('hard-mix')}) return step(vec3(1.0), b + s + 1e-4);
  if (${is('exclusion')}) return b + s - 2.0 * b * s;
  if (${is('hue')}) return setLum(setSat(s, sat(b)), lum(b));
  if (${is('saturation')}) return setLum(setSat(b, sat(s)), lum(b));
  if (${is('color')}) return setLum(s, lum(b));
  return setLum(b, lum(s)); // luminosity
}
float rand(vec2 p) {
  uvec3 v = uvec3(uvec2(p), uint(u_seed)) * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; v ^= v >> 16u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return float(v.x >> 8u) / 16777216.0;
}
void main() {
  vec4 B = texture(u_tex, v_uv), S = texture(u_layer, v_uv);
  vec3 s = S.a > 0.0 ? S.rgb / S.a : vec3(0.0);
  if (u_linear > 0.5) s = toLinear(s);
  float as = S.a * u_alpha, ab = B.a;
  if (${is('stencilAlpha')}) { o = B * as; return; }
  if (${is('silhouetteAlpha')}) { o = B * (1.0 - as); return; }
  float l = clamp(dot(u_linear > 0.5 ? toCoded(s) : s, vec3(0.2126, 0.7152, 0.0722)), 0.0, 1.0) * as;
  if (${is('stencilLuma')}) { o = B * l; return; }
  if (${is('silhouetteLuma')}) { o = B * (1.0 - l); return; }
  if (${is('add')} || ${is('alphaAdd')}) { o = vec4(${is('add')} ? s * as + B.rgb : (s * as + B.rgb) / max(1.0, as + ab), min(1.0, as + ab)); return; }
  if (${is('luminescentPremul')}) { o = vec4((as > 0.0 ? s * u_alpha : vec3(0.0)) + B.rgb * (1.0 - as), as + ab * (1.0 - as)); return; }
  if (${is('dissolve')} || ${is('dancingDissolve')}) { as = rand(gl_FragCoord.xy) < as ? 1.0 : 0.0; o = vec4(mix(B.rgb, s, as), mix(ab, 1.0, as)); return; }
  if (${is('atop')}) { o = vec4(s * as * ab + B.rgb * (1.0 - as), ab); return; }
  if (${is('normal')}) { o = vec4(s * as + B.rgb * (1.0 - as), as + ab * (1.0 - as)); return; }
  vec3 b = ab > 0.0 ? B.rgb / ab : vec3(0.0);
  o = vec4(as * (1.0 - ab) * s + as * ab * blend(b, s) + (1.0 - as) * B.rgb, as + ab * (1.0 - as));
}`;

const LOAD_FS = `${HEAD}
uniform sampler2D u_tex;
uniform float u_linear;
void main() {
  o = texture(u_tex, v_uv);
  if (u_linear > 0.5 && o.a > 0.0) o.rgb = toLinear(o.rgb / o.a) * o.a;
}`;

const SHOW_FS = `${HEAD}
uniform sampler2D u_tex;
uniform float u_linear;
uniform int u_view;
// Stephen Hill's fit of the ACES reference and output transforms (Rec.709 in and out)
vec3 aces(vec3 c) {
  c = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777) * c;
  c = (c * (c + 0.0245786) - 0.000090537) / (c * (0.983729 * c + 0.4329510) + 0.238081);
  return mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602) * c;
}
// the same up to 0.7, then everything brighter eased in under white
vec3 softTop(vec3 c) { return mix(c, 0.7 + 0.3 * (1.0 - exp((0.7 - c) / 0.3)), step(0.7, c)); }
void main() {
  vec4 c = texture(u_tex, v_uv);
  vec3 p = c.a > 0.0 ? c.rgb / c.a : vec3(0.0);
  if (u_view > 0) {
    if (u_linear < 0.5) p = toLinear(p);
    p = toCoded(clamp(u_view == 1 ? aces(max(p, 0.0)) : softTop(max(p, 0.0)), 0.0, 1.0));
  } else if (u_linear > 0.5) p = toCoded(p);
  o = vec4(clamp(p, 0.0, 1.0) * c.a, c.a);
}`;

const PROFILE_FS = `${HEAD}
uniform sampler2D u_tex;
uniform int u_profile;
vec3 slog3(vec3 x) { return mix((x * 1023.0 - 95.0) * 0.01125 / (171.2102946929 - 95.0), pow(vec3(10.0), (x * 1023.0 - 420.0) / 261.5) * 0.19 - 0.01, step(171.2102946929 / 1023.0, x)); }
vec3 logc3(vec3 x) { return mix((x - 0.092809) / 5.367655, (pow(vec3(10.0), (x - 0.385537) / 0.247190) - 0.052272) / 5.555556, step(0.1496582, x)); }
vec3 vlog(vec3 x) { return mix((x - 0.125) / 5.6, pow(vec3(10.0), (x - 0.598206) / 0.241514) - 0.00873, step(0.181, x)); }
vec3 clog3(vec3 x) {
  vec3 lo = -(pow(vec3(10.0), (0.12783901 - x) / 0.36726845) - 1.0) / 14.98325, mid = (x - 0.12512219) / 1.9754798, hi = (pow(vec3(10.0), (x - 0.12240537) / 0.36726845) - 1.0) / 14.98325;
  return 0.9 * mix(mix(lo, mid, step(0.097465473, x)), hi, step(0.15277891, x));
}
vec3 flog(vec3 x) { return mix((x - 0.092864) / 8.735631, (pow(vec3(10.0), (x - 0.790453) / 0.344676) - 0.009468) / 0.555556, step(0.100537775, x)); }
vec3 pq(vec3 x) { vec3 p = pow(max(x, 0.0), vec3(1.0 / 78.84375)); return pow(max(p - 0.8359375, 0.0) / (18.8515625 - 18.6875 * p), vec3(1.0 / 0.1593017578125)) * 10000.0 / 203.0; }
vec3 hlg(vec3 x) {
  vec3 s = mix(x * x / 3.0, (exp((x - 0.55991073) / 0.17883277) + 0.28466892) / 12.0, step(0.5, x));
  return s * pow(max(dot(s, vec3(0.2627, 0.6780, 0.0593)), 1e-6), 0.2) * 1000.0 / 203.0;
}
const mat3 R2020 = mat3(1.660491, -0.124550, -0.018151, -0.587641, 1.132900, -0.100579, -0.072850, -0.008349, 1.118730);
void main() {
  vec4 c = texture(u_tex, v_uv);
  vec3 x = c.a > 0.0 ? c.rgb / c.a : vec3(0.0), l;
  if (u_profile == 0) l = mat3(1.627, -0.179, -0.024, -0.541, 1.417, -0.123, -0.086, -0.238, 1.147) * slog3(x);
  else if (u_profile == 1) l = mat3(1.617523, -0.070573, -0.021102, -0.537287, 1.334613, -0.226954, -0.080237, -0.264040, 1.248056) * logc3(x);
  else if (u_profile == 2) l = mat3(1.806576, -0.170090, -0.025206, -0.695697, 1.305955, -0.154468, -0.110879, -0.135865, 1.179674) * vlog(x);
  else if (u_profile == 3) l = mat3(1.918, -0.206, -0.024, -0.773, 1.427, -0.166, -0.145, -0.221, 1.190) * clog3(x);
  else if (u_profile == 4) l = R2020 * flog(x);
  else l = R2020 * (u_profile == 5 ? pq(x) : hlg(x));
  l = max(l, 0.0);
  // what is brighter than paper white is eased in, not cut off
  l = mix(l, 0.75 + 0.25 * (1.0 - exp((0.75 - l) / 0.75)), step(0.75, l));
  o = vec4(clamp(toCoded(l), 0.0, 1.0) * c.a, c.a);
}`;

const FALLBACK = 'normal';
/** Does this layer need the mixer (a blend mode the 2D canvas doesn't have)? */
const CANVAS_MODES = new Set(['normal', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'color-dodge', 'color-burn', 'hard-light', 'soft-light', 'difference', 'exclusion', 'hue', 'saturation', 'color', 'luminosity', 'add', 'stencilAlpha', 'silhouetteAlpha']);
export const needsMixer = (blend) => !!blend && !CANVAS_MODES.has(blend) && MODE[blend] !== undefined;
/** Does this project combine every layer on the GPU? */
export const mixesAll = (settings) => !!(settings?.floatLayers || settings?.linearBlend || settings?.view);

/** The GPU side, one per effect engine context. */
class Mixer {
  constructor(engine) {
    this.engine = engine;
    this.gl = engine.gl;
    this.layerTex = engine.texture();
  }

  /** Two float pictures to swap between. */
  pair(old, w, h, bits) {
    if (old && old.mixer === this && old.w === w && old.h === h && old.bits === bits) return old;
    this.free(old);
    const { gl, engine } = this;
    const fmt = !engine.float ? [gl.RGBA8, gl.UNSIGNED_BYTE] : bits >= 32 ? [gl.RGBA32F, gl.FLOAT] : [gl.RGBA16F, gl.HALF_FLOAT];
    const sides = [0, 1].map(() => {
      const tex = engine.texture();
      gl.texImage2D(gl.TEXTURE_2D, 0, fmt[0], w, h, 0, gl.RGBA, fmt[1], null);
      const fb = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      return { tex, fb };
    });
    return { mixer: this, w, h, bits, sides, cur: 0 };
  }

  free(pair) {
    if (!pair || pair.mixer !== this || this.engine.lost) return;
    for (const s of pair.sides) {
      this.gl.deleteTexture(s.tex);
      this.gl.deleteFramebuffer(s.fb);
    }
  }

  pass(fs, fb, w, h, textures, ints = {}, floats = {}) {
    const { gl, engine } = this;
    const { prog, uniforms } = engine.program(fs);
    gl.useProgram(prog);
    gl.bindVertexArray(engine.vao);
    gl.disable(gl.BLEND);
    gl.viewport(0, 0, w, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    Object.entries(textures).forEach(([name, tex], i) => engine.bind(uniforms, name, i, tex));
    for (const [k, v] of Object.entries(ints)) gl.uniform1i(uniforms.get(k) ?? null, v);
    for (const [k, v] of Object.entries(floats)) gl.uniform1f(uniforms.get(k) ?? null, v);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /** Draw to the engine's canvas, for the 2D canvas to pick up. */
  toCanvas(fs, w, h, textures, ints, floats) {
    const { engine } = this;
    if (engine.canvas.width !== w || engine.canvas.height !== h) engine.resize(w, h, engine.size.depth);
    this.pass(fs, null, w, h, textures, ints, floats);
    return engine.canvas;
  }
}

const mixerOf = (router) => {
  const engine = router?.glEngine?.();
  if (!engine || engine.lost) return null;
  return (engine.mixer ||= new Mixer(engine));
};

/**
 * One composition being put together on `ctx`. always: every layer goes through the GPU; else only
 * the ones that need it. pool / key: where its float pictures are kept from frame to frame.
 */
export class Mix {
  constructor(mixer, ctx, W, H, { pool, key, settings, view, seed }) {
    Object.assign(this, { mixer, ctx, W, H, view, seed });
    this.always = mixesAll(settings);
    this.linear = settings?.linearBlend ? 1 : 0;
    this.live = false; // the GPU has the picture
    this.ahead = false; // and it is newer than the canvas
    this.pool = pool;
    this.key = key;
    this.bits = Math.max(16, settings?.bitDepth || 8);
  }

  static open(router, ctx, W, H, opts) {
    const mixer = mixerOf(router);
    return mixer ? new Mix(mixer, ctx, W, H, opts) : null;
  }

  takes(clip, blend) {
    return this.always || needsMixer(blend);
  }

  load() {
    if (this.live) return;
    const { mixer } = this;
    this.pair = this.pool[this.key] = mixer.pair(this.pool[this.key], this.W, this.H, this.bits);
    mixer.engine.upload(mixer.layerTex, this.ctx.canvas);
    mixer.pass(LOAD_FS, this.pair.sides[this.pair.cur].fb, this.W, this.H, { u_tex: mixer.layerTex }, {}, { u_linear: this.linear });
    this.live = true;
  }

  /** Put a layer (a canvas the size of the frame, or an effect's float texture) on the picture. */
  blend(source, mode = 'normal') {
    const { mixer } = this;
    // an effect's texture has to be used before anything else runs on the engine
    let tex = source.tex;
    this.load();
    if (!tex) {
      mixer.engine.upload(mixer.layerTex, source);
      tex = mixer.layerTex;
    }
    const p = this.pair, next = 1 - p.cur;
    const id = MODE[mode] ?? MODE[FALLBACK];
    mixer.pass(MIX_FS, p.sides[next].fb, this.W, this.H, { u_tex: p.sides[p.cur].tex, u_layer: tex }, { u_mode: id }, { u_linear: this.linear, u_alpha: 1, u_seed: mode === 'dancingDissolve' ? this.seed : 0 });
    p.cur = next;
    this.ahead = true;
  }

  /** Bring the canvas up to date. last: the finished picture, with the project's view on it. */
  sync(last = false) {
    const view = last && this.view ? VIEWS.findIndex(([id]) => id === this.view) : 0;
    if (view > 0) this.load();
    else if (!this.ahead) return;
    const out = this.mixer.toCanvas(SHOW_FS, this.W, this.H, { u_tex: this.pair.sides[this.pair.cur].tex }, { u_view: Math.max(0, view) }, { u_linear: this.linear });
    const { ctx } = this;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.filter = 'none';
    ctx.globalCompositeOperation = 'copy';
    ctx.drawImage(out, 0, 0);
    ctx.restore();
    this.ahead = false;
  }

  /** Something was drawn straight on the canvas: that is the picture now. */
  touched() {
    this.live = this.ahead = false;
  }
}

export function freeMixes(pool) {
  for (const p of Object.values(pool || {})) p?.mixer.free(p);
}

/** A log or HDR picture as an ordinary Rec.709 one, drawn on `ctx` (w x h). False without a GPU. */
export function drawProfile(router, ctx, source, w, h, profile) {
  const mixer = PROFILE[profile] === undefined ? null : mixerOf(router);
  if (!mixer) return false;
  mixer.engine.upload(mixer.layerTex, source);
  ctx.drawImage(mixer.toCanvas(PROFILE_FS, w, h, { u_tex: mixer.layerTex }, { u_profile: PROFILE[profile] }), 0, 0);
  return true;
}
