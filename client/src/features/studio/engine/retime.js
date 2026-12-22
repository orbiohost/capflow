/*
 * Retiming, all on the viewer's own device:
 *
 *  Retimer      WebGL2 (GPU) frame interpolation (its WebGPU twin is gpu/retime.js; the
 *               RetimeRouter below uses that one once its shaders are built) between two source frames, like Premiere's
 *               "Time interpolation" / Resolve's "Retime process":
 *                 blend  frame blending (cross-fade of the two frames)
 *                 flow   optical flow: a coarse-to-fine symmetric motion search over a luma
 *                        pyramid finds, for every pixel of the in-between frame, where it came from
 *                        in frame A and where it goes in frame B; both frames are warped there and
 *                        mixed. Where the match is poor (occlusions) it falls back to blending.
 *
 *  FrameStream  decode-ahead WebCodecs frames (mediabunny) for playback of clips a <video>
 *               element can't follow: speed ramps, reverse, very slow / fast clips and
 *               interpolated clips (which need the frame before *and* after the playhead).
 *               Forward clips stream in order; reverse clips decode short windows and play
 *               them backwards, prefetching the next window while the current one plays.
 */
import { ALL_FORMATS, BlobSource, CanvasSink, Input } from 'mediabunny';
import { openVideoTrack } from '../videoTrack';
import { decoderOptionsFor, glPowerPreference, markActivity, perfProfile } from './perf';
import { gpuDevice, gpuStatus, whenGpuReady } from './gpu/device';
import { makeGpuRetimer } from './gpu/retime';

// ---- GPU interpolation ---------------------------------------------------------------------

const VERT = `#version 300 es
in vec2 a_pos;
void main() { gl_Position = vec4(a_pos, 0.0, 1.0); }`;

// every pass works in "image uv": (0,0) = top-left of the picture, as textures are uploaded
const HEAD = `#version 300 es
precision highp float;
out vec4 o;
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
`;

/** Both frames' luma at the flow resolution, into one texture (r = A, g = B), then mipmapped. */
const LUMA = `${HEAD}
uniform sampler2D u_a, u_b;
uniform vec2 u_size;
uniform float u_lod;
void main() {
  vec2 uv = gl_FragCoord.xy / u_size;
  o = vec4(luma(textureLod(u_a, uv, u_lod).rgb), luma(textureLod(u_b, uv, u_lod).rgb), 0.0, 1.0);
}`;

/**
 * Symmetric block matching at one pyramid level. For the in-between frame at time t, motion v
 * means: the pixel at p was at p - t*v in A and is at p + (1-t)*v in B. Candidates: the coarser
 * level's answer here and around here (so good motion spreads, PatchMatch style) and no motion;
 * then a small window search around the best one, refined to sub-pixel.
 * Output: rg = motion (uv units), b = match cost (mean absolute luma difference).
 */
const SEARCH = `${HEAD}
uniform sampler2D u_pyr, u_prev;
uniform vec2 u_size;
uniform float u_lod, u_t, u_hasPrev, u_lambda;
uniform int u_radius;
float cost(vec2 uv, vec2 v, vec2 px) {
  vec2 pa = uv - u_t * v;
  vec2 pb = uv + (1.0 - u_t) * v;
  float c = 0.0;
  for (int j = -2; j <= 2; j++) {
    for (int i = -2; i <= 2; i++) {
      vec2 d = vec2(float(i), float(j)) * px * 1.25;
      c += abs(textureLod(u_pyr, pa + d, u_lod).r - textureLod(u_pyr, pb + d, u_lod).g);
    }
  }
  // looking outside the picture is never a good match
  vec2 oa = max(vec2(0.0), abs(pa - 0.5) - 0.5), ob = max(vec2(0.0), abs(pb - 0.5) - 0.5);
  return c / 25.0 + (oa.x + oa.y + ob.x + ob.y) * 2.0;
}
// gently prefer less motion, so flat areas stay still
float prior(vec2 v, vec2 px) { return u_lambda * 0.08 * length(v / px); }
void main() {
  vec2 uv = gl_FragCoord.xy / u_size;
  vec2 px = 1.0 / u_size;
  vec2 v0 = u_hasPrev > 0.5 ? texture(u_prev, uv).rg : vec2(0.0);
  vec2 bv = v0;
  float best = cost(uv, v0, px) + prior(v0, px);
  if (u_hasPrev > 0.5) {
    for (int k = 0; k < 8; k++) {
      float a = float(k) * 0.785398;
      vec2 vc = texture(u_prev, uv + vec2(cos(a), sin(a)) * px * 3.0).rg;
      float c = cost(uv, vc, px) + prior(vc, px) + u_lambda * 0.5 * length((vc - v0) / px);
      if (c < best) { best = c; bv = vc; }
    }
  }
  float cz = cost(uv, vec2(0.0), px) + u_lambda * 0.5 * length(v0 / px);
  if (cz < best) { best = cz; bv = vec2(0.0); }
  vec2 centre = bv;
  for (int j = -6; j <= 6; j++) {
    for (int i = -6; i <= 6; i++) {
      if (abs(i) > u_radius || abs(j) > u_radius || (i == 0 && j == 0)) continue;
      vec2 step = vec2(float(i), float(j));
      vec2 v = centre + step * px;
      float c = cost(uv, v, px) + prior(v, px) + u_lambda * length(step);
      if (c < best) { best = c; bv = v; }
    }
  }
  float c0 = cost(uv, bv, px);
  float cx0 = cost(uv, bv - vec2(px.x, 0.0), px), cx1 = cost(uv, bv + vec2(px.x, 0.0), px);
  float cy0 = cost(uv, bv - vec2(0.0, px.y), px), cy1 = cost(uv, bv + vec2(0.0, px.y), px);
  float dx = clamp((cx0 - cx1) / max(1e-5, 2.0 * (cx0 + cx1 - 2.0 * c0)), -0.5, 0.5);
  float dy = clamp((cy0 - cy1) / max(1e-5, 2.0 * (cy0 + cy1 - 2.0 * c0)), -0.5, 0.5);
  o = vec4(bv + vec2(dx, dy) * px, c0, 1.0);
}`;

/** Edge-aware, confidence-weighted 5x5 smoothing of the motion field. */
const SMOOTH = `${HEAD}
uniform sampler2D u_flow, u_pyr;
uniform vec2 u_size;
uniform float u_lod;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  ivec2 hi = ivec2(u_size) - 1;
  vec2 uv = gl_FragCoord.xy / u_size;
  float lc = textureLod(u_pyr, uv, u_lod).r;
  vec2 acc = vec2(0.0);
  float wsum = 0.0;
  for (int j = -2; j <= 2; j++) {
    for (int i = -2; i <= 2; i++) {
      ivec2 q = clamp(p + ivec2(i, j), ivec2(0), hi);
      vec4 f = texelFetch(u_flow, q, 0);
      float l = textureLod(u_pyr, (vec2(q) + 0.5) / u_size, u_lod).r;
      float w = exp(-abs(l - lc) * 16.0 - float(i * i + j * j) * 0.15) / (0.008 + f.b);
      acc += f.rg * w;
      wsum += w;
    }
  }
  vec4 c = texelFetch(u_flow, p, 0);
  o = vec4(acc / max(1e-6, wsum), c.b, 1.0);
}`;

/** Final picture: blend, or warp both frames along the motion and mix them. */
const WARP = `${HEAD}
uniform sampler2D u_a, u_b, u_flow;
uniform vec2 u_size;
uniform float u_t, u_mode;
float inside(vec2 p) { return step(0.0, p.x) * step(p.x, 1.0) * step(0.0, p.y) * step(p.y, 1.0); }
void main() {
  vec2 uv = gl_FragCoord.xy / u_size;
  uv.y = 1.0 - uv.y; // drawing into the canvas: its first row is the bottom
  vec4 fa = texture(u_a, uv), fb = texture(u_b, uv);
  vec4 blended = mix(fa, fb, u_t);
  if (u_mode < 0.5) { o = vec4(blended.rgb, 1.0); return; }
  vec2 v = texture(u_flow, uv).rg;
  vec2 pa = uv - u_t * v, pb = uv + (1.0 - u_t) * v;
  vec4 ca = texture(u_a, clamp(pa, 0.0, 1.0)), cb = texture(u_b, clamp(pb, 0.0, 1.0));
  float ia = inside(pa), ib = inside(pb);
  // a pixel that comes from outside one frame is taken from the other one only
  float wb = ia * ib > 0.5 ? u_t : (ib > 0.5 ? 1.0 : (ia > 0.5 ? 0.0 : u_t));
  vec4 warped = mix(ca, cb, wb);
  // poor match (occlusion, motion too big): blend instead of tearing the picture
  float err = abs(luma(ca.rgb) - luma(cb.rgb));
  float conf = 1.0 - smoothstep(0.1, 0.32, err);
  o = vec4(mix(blended.rgb, warped.rgb, conf), 1.0);
}`;

export class Retimer {
  constructor() {
    this.canvas = document.createElement('canvas');
    // the fast GPU on dual-GPU laptops (NVIDIA / AMD next to Intel / AMD integrated graphics)
    const gl = this.canvas.getContext('webgl2', { premultipliedAlpha: true, preserveDrawingBuffer: true, antialias: false, alpha: false, powerPreference: glPowerPreference() });
    if (!gl) throw new Error('WebGL2 is not available');
    this.gl = gl;
    // the browser can take the GPU context away (driver reset, too many contexts, a phone
    // backgrounding the tab): this one is then dead and the getter builds a new one
    this.lost = false;
    this.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.lost = true;
    });
    this.canvas.addEventListener('webglcontextrestored', () => {
      this.lost = true; // its programs and textures are gone; a fresh instance replaces it
    });
    // float targets for the motion field; without them only frame blending is offered
    this.flowOk = !!gl.getExtension('EXT_color_buffer_float');
    const sh = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    };
    const vs = sh(gl.VERTEX_SHADER, VERT);
    const program = (src) => {
      const p = gl.createProgram();
      gl.attachShader(p, vs);
      gl.attachShader(p, sh(gl.FRAGMENT_SHADER, src));
      gl.bindAttribLocation(p, 0, 'a_pos');
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
      const u = {};
      const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
      for (let i = 0; i < n; i++) {
        const info = gl.getActiveUniform(p, i);
        u[info.name] = gl.getUniformLocation(p, info.name);
      }
      return { p, u };
    };
    this.pLuma = program(LUMA);
    this.pSearch = program(SEARCH);
    this.pSmooth = program(SMOOTH);
    this.pWarp = program(WARP);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.texA = this.tex(true);
    this.texB = this.tex(true);
    this.keyA = null;
    this.keyB = null;
    this.srcW = 0;
    this.srcH = 0;
    this.pyr = null; // { tex, fbo, w, h, levels }
    this.flows = []; // per level: [{ tex, fbo }, { tex, fbo }] (ping-pong), w, h
    this.lastKey = null;
    this.fbo = gl.createFramebuffer();
    this.flowBase = perfProfile().flowBase; // motion is estimated at this size, then upsampled
    this.base = 0;
    // reach of the motion search: neighbouring video frames move little, so the pyramid stops at
    // ~40 px and searches ±5 px there. Morphs between two different shots (engine/morph.js) need far
    // more: they set a deeper pyramid and a wider coarse search on their own instances.
    this.coarsest = 40;
    this.maxLevels = 6;
    this.coarseRadius = 5;
  }

  tex(mips) {
    const gl = this.gl;
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }

  upload(tex, img) {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    gl.generateMipmap(gl.TEXTURE_2D);
  }

  /** Pyramid and motion-field targets for a source size. */
  ensureTargets(w, h, base) {
    if (this.pyr && this.srcW === w && this.srcH === h && this.base === base) return;
    const gl = this.gl;
    this.srcW = w;
    this.srcH = h;
    this.base = base;
    const k = Math.min(1, base / Math.max(w, h));
    const fw = Math.max(8, Math.round(w * k)), fh = Math.max(8, Math.round(h * k));
    if (this.pyr) gl.deleteTexture(this.pyr.tex);
    for (const lv of this.flows) for (const f of lv.pair) gl.deleteTexture(f.tex);
    const tex = this.tex(true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, fw, fh, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    // coarsest level about 40 px on its long side (smaller ones are too blurry to match)
    const levels = Math.max(1, Math.min(this.maxLevels, Math.floor(Math.log2(Math.max(fw, fh) / this.coarsest)) + 1));
    this.pyr = { tex, w: fw, h: fh, levels };
    this.flows = [];
    if (!this.flowOk) return;
    for (let l = 0; l < levels; l++) {
      const lw = Math.max(1, fw >> l), lh = Math.max(1, fh >> l);
      const pair = [0, 1].map(() => {
        const t = this.tex(false);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, lw, lh, 0, gl.RGBA, gl.HALF_FLOAT, null);
        return { tex: t };
      });
      this.flows.push({ pair, w: lw, h: lh });
    }
  }

  target(tex, w, h) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, tex ? this.fbo : null);
    if (tex) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.viewport(0, 0, w, h);
  }

  bind(unit, tex) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
  }

  /** Motion field for time t between the uploaded frames; returns the finest level's texture. */
  estimate(t) {
    const gl = this.gl;
    const { pyr, flows } = this;
    // luma pyramid
    gl.useProgram(this.pLuma.p);
    this.target(pyr.tex, pyr.w, pyr.h);
    this.bind(0, this.texA);
    this.bind(1, this.texB);
    gl.uniform1i(this.pLuma.u.u_a, 0);
    gl.uniform1i(this.pLuma.u.u_b, 1);
    gl.uniform2f(this.pLuma.u.u_size, pyr.w, pyr.h);
    gl.uniform1f(this.pLuma.u.u_lod, Math.max(0, Math.log2(this.srcW / pyr.w)));
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.bind(2, pyr.tex);
    gl.generateMipmap(gl.TEXTURE_2D);

    let prev = null;
    for (let l = flows.length - 1; l >= 0; l--) {
      const lv = flows[l];
      const [a, b] = lv.pair;
      // search
      gl.useProgram(this.pSearch.p);
      this.target(a.tex, lv.w, lv.h);
      this.bind(2, pyr.tex);
      // (with no coarser level yet u_prev is unused, but must not be the texture drawn into)
      this.bind(3, prev ? prev.tex : b.tex);
      const u = this.pSearch.u;
      gl.uniform1i(u.u_pyr, 2);
      gl.uniform1i(u.u_prev, 3);
      gl.uniform2f(u.u_size, lv.w, lv.h);
      gl.uniform1f(u.u_lod, l);
      gl.uniform1f(u.u_t, t);
      gl.uniform1f(u.u_hasPrev, prev ? 1 : 0);
      gl.uniform1f(u.u_lambda, 0.004);
      gl.uniform1i(u.u_radius, l === flows.length - 1 ? Math.min(6, this.coarseRadius) : 2);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      // smooth into the other texture of the pair
      gl.useProgram(this.pSmooth.p);
      this.target(b.tex, lv.w, lv.h);
      this.bind(3, a.tex);
      gl.uniform1i(this.pSmooth.u.u_flow, 3);
      gl.uniform1i(this.pSmooth.u.u_pyr, 2);
      gl.uniform2f(this.pSmooth.u.u_size, lv.w, lv.h);
      gl.uniform1f(this.pSmooth.u.u_lod, l);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      prev = b;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return prev.tex;
  }

  /**
   * The frame at fraction t (0..1) between frames a and b. keyA / keyB identify the frames'
   * content (uploads are skipped when they repeat). Returns this.canvas, drawn right away by the
   * caller (it is reused for the next clip). `scale` shrinks the motion-estimation size (weaker
   * GPUs while playing); paused frames and the export use the full size.
   */
  render(a, b, t, mode, keyA, keyB, scale = 1) {
    const gl = this.gl;
    if (gl.isContextLost()) return null;
    const w = a.videoWidth || a.width, h = a.videoHeight || a.height;
    if (!w || !h) return null;
    const flow = mode === 'flow' && this.flowOk;
    const base = Math.max(128, Math.round(this.flowBase * scale));
    const key = `${keyA}|${keyB}|${Math.round(t * 1000)}|${flow ? base : 0}|${w}x${h}`;
    if (key === this.lastKey) return this.canvas;
    // the next pair of a sequence usually starts with the last one's second frame
    if (keyA != null && keyA === this.keyB && keyB !== this.keyA) {
      [this.texA, this.texB] = [this.texB, this.texA];
      [this.keyA, this.keyB] = [this.keyB, this.keyA];
    }
    if (keyA == null || keyA !== this.keyA || this.srcW !== w || this.srcH !== h) {
      this.upload(this.texA, a);
      this.keyA = keyA;
    }
    if (keyB == null || keyB !== this.keyB || this.srcW !== w || this.srcH !== h) {
      this.upload(this.texB, b);
      this.keyB = keyB;
    }
    this.ensureTargets(w, h, base);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    const field = flow ? this.estimate(t) : null;
    markActivity('retime', flow ? 'Optical flow' : 'Frame blending');
    gl.useProgram(this.pWarp.p);
    this.target(null, w, h);
    this.bind(0, this.texA);
    this.bind(1, this.texB);
    this.bind(2, field || this.texA);
    const u = this.pWarp.u;
    gl.uniform1i(u.u_a, 0);
    gl.uniform1i(u.u_b, 1);
    gl.uniform1i(u.u_flow, 2);
    gl.uniform2f(u.u_size, w, h);
    gl.uniform1f(u.u_t, t);
    gl.uniform1f(u.u_mode, field ? 1 : 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    this.lastKey = key;
    return this.canvas;
  }
}

/**
 * One interpolator on whichever engine can run it: WebGPU once its shaders are built (no WebGL
 * context needed then), WebGL meanwhile and where WebGPU is off. Same interface as Retimer;
 * the search settings (coarsest, maxLevels, coarseRadius) set on it reach both engines.
 */
class RetimeRouter {
  constructor() {
    this.webgl = null; // made only when needed
    this.webgpu = null;
    this.glMissing = false;
    this.coarsest = 40;
    this.maxLevels = 6;
    this.coarseRadius = 5;
    this.backend = null;
  }

  gpuEngine() {
    if (!gpuStatus().on) {
      if (this.webgpu) {
        this.webgpu.dispose();
        this.webgpu = null;
      }
      gpuDevice(); // asks for the device the first time
      return null;
    }
    if (this.webgpu && this.webgpu.device !== gpuDevice()?.device) {
      this.webgpu.dispose();
      this.webgpu = null;
    }
    this.webgpu ||= makeGpuRetimer();
    return this.webgpu && !this.webgpu.failed ? this.webgpu : null;
  }

  glEngine() {
    if (this.webgl?.lost) this.webgl = null;
    if (!this.webgl && !this.glMissing) {
      try {
        this.webgl = new Retimer();
      } catch (e) {
        console.warn('[studio] WebGL frame interpolation unavailable:', e.message || e);
        this.glMissing = true;
      }
    }
    return this.webgl;
  }

  /** Optical flow (not just blending) is possible: always on WebGPU, with float targets on WebGL. */
  get flowOk() {
    if (this.gpuEngine()) return true;
    return !!this.glEngine()?.flowOk;
  }

  get lost() {
    return false; // each engine is replaced inside when it is lost
  }

  get gl() {
    return this.webgl?.gl;
  }

  setup(r) {
    r.coarsest = this.coarsest;
    r.maxLevels = this.maxLevels;
    r.coarseRadius = this.coarseRadius;
    return r;
  }

  render(a, b, t, mode, keyA, keyB, scale = 1) {
    const g = this.gpuEngine();
    if (g?.ready) {
      try {
        const out = this.setup(g).render(a, b, t, mode, keyA, keyB, scale);
        if (out) {
          this.backend = 'webgpu';
          return out;
        }
      } catch (e) {
        console.warn('[webgpu] retime failed, using WebGL:', e.message || e);
        g.dispose();
        this.webgpu = null;
      }
    }
    const w = this.glEngine();
    if (!w) return null;
    this.backend = 'webgl';
    return this.setup(w).render(a, b, t, mode, keyA, keyB, scale);
  }

  /** Wait for the WebGPU shaders (export, Lab); never throws. */
  async prepare() {
    try {
      if (!(await whenGpuReady())) return;
      await this.gpuEngine()?.s.ready;
    } catch {}
  }

  dispose() {
    this.webgl?.gl.getExtension('WEBGL_lose_context')?.loseContext();
    this.webgpu?.dispose();
    this.webgl = this.webgpu = null;
  }
}

let shared;
/** The preview's interpolator. */
export function getRetimer() {
  if (typeof document === 'undefined') return null;
  shared ||= new RetimeRouter();
  return shared;
}

/** A separate interpolator (the export runs alongside the preview). */
export function createRetimer() {
  if (typeof document === 'undefined') return null;
  return new RetimeRouter();
}

/** Whether a clip draws in-between frames (and with what). */
export const retimeMode = (clip) => (!clip.freeze && (clip.interp === 'blend' || clip.interp === 'flow') ? clip.interp : null);

/** Clips the <video> element can't play smoothly by itself: they stream decoded frames instead. */
export function needsStream(clip) {
  if (clip.freeze) return false;
  return !!(clip.reverse || clip.ramp || retimeMode(clip) || clip.speed > 4 || clip.speed < 0.0625);
}

/**
 * The drawable for a frame pair: frame a, b, or the in-between frame at k.
 * pair: { a, b, k, ka, kb } (a / b drawables, ka / kb content keys).
 */
export function composePair(retimer, pair, mode, playing = false) {
  if (!pair) return null;
  if (!mode || !pair.b || pair.k <= 0.004) return pair.a;
  if (pair.k >= 0.996) return pair.b;
  // while playing, weaker GPUs estimate motion smaller (or just blend); paused is always full
  let scale = 1;
  if (playing && mode === 'flow') {
    const q = perfProfile().flowPlaying;
    if (q === 'blend') mode = 'blend';
    else if (q === 'half') scale = 0.6;
  }
  const out = retimer?.render(pair.a, pair.b, pair.k, mode, pair.ka, pair.kb, scale);
  return out || (pair.k < 0.5 ? pair.a : pair.b);
}

// ---- decode-ahead playback -----------------------------------------------------------------

// Forward streams hold `buffer` frames ahead (from the device profile) and the sink cycles
// through buffer + 4 canvases, so a held canvas is never overwritten.
let frameIds = 0;

export class FrameStream {
  /** opts: { maxSide, reverse, onFrame, key } */
  constructor(blob, opts) {
    this.reverse = !!opts.reverse;
    this.onFrame = opts.onFrame;
    this.key = opts.key || 'm';
    this.frames = []; // forward: { ts, dur, img, id } in time order
    this.wins = []; // reverse: { s0, s1, frames, done, dropped }
    this.target = null;
    this.rate = 1;
    this.failed = false;
    this.closed = false;
    this.wake = null;
    this.ready = this.init(blob, opts.maxSide || 1280).catch((e) => {
      console.warn('[studio] frame stream unavailable:', e);
      this.failed = true;
      this.onFrame?.();
    });
  }

  async init(blob, maxSide) {
    if (typeof VideoDecoder === 'undefined' || !blob) throw new Error('no decoder');
    this.input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
    const track = await openVideoTrack(this.input);
    if (!track || !(await track.canDecode())) throw new Error('cannot decode');
    // reverse keeps whole windows of frames in memory: smaller frames
    const prof = perfProfile();
    const side = Math.min(maxSide, this.reverse ? prof.reverseSide : prof.streamSide);
    this.buffer = prof.forwardBuffer;
    const k = Math.min(1, side / Math.max(track.displayWidth, track.displayHeight));
    const even = (v) => Math.max(2, Math.round((v * k) / 2) * 2);
    this.size = `${even(track.displayWidth)}x${even(track.displayHeight)}`;
    // the GPU's video decoder when it takes this file (NVDEC, VCN, Quick Sync, VideoToolbox, MediaCodec)
    const decoderOptions = await decoderOptionsFor(track);
    this.sink = new CanvasSink(track, { width: even(track.displayWidth), height: even(track.displayHeight), fit: 'fill', poolSize: this.reverse ? 2 : this.buffer + 4, decoderOptions });
    this.first = Math.max(0, (await track.getFirstTimestamp().catch(() => 0)) || 0);
  }

  /** Where playback is (source seconds) and how fast it moves. */
  update(target, rate) {
    clearTimeout(this.primeTimer);
    this.target = target;
    this.rate = Math.max(0.05, Math.abs(rate || 1));
    this.kick();
  }

  /** Paused near this clip: get the first frames ready once the playhead has settled. */
  prime(target) {
    if (this.target != null && Math.abs(this.target - target) < 1e-4) return;
    clearTimeout(this.primeTimer);
    this.primeTimer = setTimeout(() => this.update(target, 1), 250);
  }

  kick() {
    const w = this.wake;
    this.wake = null;
    w?.();
    if (!this.running) this.run();
  }

  sleep() {
    return new Promise((r) => (this.wake = r));
  }

  async run() {
    this.running = true;
    await this.ready;
    try {
      while (!this.closed && !this.failed) {
        if (this.target == null) await this.sleep();
        else if (this.reverse) await this.stepReverse();
        else await this.stepForward();
      }
    } catch (e) {
      if (!this.closed) {
        console.warn('[studio] frame stream failed:', e);
        this.failed = true;
        this.onFrame?.();
      }
    }
    this.running = false;
  }

  restartForward(t) {
    this.iter?.return?.().catch?.(() => {});
    this.frames = [];
    this.iterStart = Math.max(this.first, t - 0.02);
    this.iterPos = this.iterStart;
    this.ended = false;
    this.iter = this.sink.canvases(this.iterStart)[Symbol.asyncIterator]();
  }

  async stepForward() {
    const t = this.target;
    const fr = this.frames;
    const low = fr.length ? fr[0].ts : this.iterStart;
    // decoding on from here would take longer than jumping: seek
    const gap = Math.max(0.75, this.rate * 0.6);
    if (!this.iter || t < low - 1e-3 || t > this.iterPos + gap) this.restartForward(t);
    // drop frames the playhead has passed (keeping the one it is on)
    let ai = 0;
    while (ai + 1 < fr.length && fr[ai + 1].ts <= t + 1e-4) ai++;
    if (ai > 0) fr.splice(0, ai);
    const last = fr[fr.length - 1];
    const ahead = Math.max(0.25, this.rate * 0.35);
    if (this.ended || fr.length >= this.buffer || (last && last.ts > t + ahead)) {
      await this.sleep();
      return;
    }
    const iter = this.iter;
    const { value, done } = await iter.next();
    if (this.closed || iter !== this.iter) return;
    if (done) {
      this.ended = true;
      return;
    }
    if (!value) return;
    this.iterPos = value.timestamp + value.duration;
    fr.push({ ts: value.timestamp, dur: value.duration, img: value.canvas, id: `${this.key}:${this.size}:${value.timestamp.toFixed(5)}`, n: ++frameIds });
    this.onFrame?.();
  }

  windowLength() {
    return Math.max(0.4, Math.min(1.5, this.rate * 0.5));
  }

  dropWindow(w) {
    w.dropped = true;
    for (const f of w.frames) f.img.close?.();
    w.frames = [];
  }

  async loadWindow(w) {
    w.loading = true;
    const it = this.sink.canvases(w.s0, w.s1)[Symbol.asyncIterator]();
    try {
      while (!w.dropped && !this.closed) {
        const { value, done } = await it.next();
        if (done || !value) break;
        // the sink reuses its canvases: keep a copy
        const img = await createImageBitmap(value.canvas);
        if (w.dropped || this.closed) {
          img.close();
          break;
        }
        w.frames.push({ ts: value.timestamp, dur: value.duration, img, id: `${this.key}:${this.size}:${value.timestamp.toFixed(5)}` });
      }
    } finally {
      it.return?.().catch?.(() => {});
    }
    w.loading = false;
    w.done = true;
    this.onFrame?.();
  }

  async stepReverse() {
    const t = this.target;
    const W = this.windowLength();
    let cur = this.wins.find((w) => t >= w.s0 - 1e-4 && t < w.s1 + 1e-4);
    if (!cur) {
      for (const w of this.wins) this.dropWindow(w);
      // include the frame the playhead is on
      cur = { s0: Math.max(this.first, t - W), s1: t + 0.05, frames: [] };
      this.wins = [cur];
    }
    // windows the playhead has already played through
    for (const w of this.wins) if (w !== cur && w.s0 > t + 0.1) this.dropWindow(w);
    this.wins = this.wins.filter((w) => !w.dropped);
    if (!cur.done) {
      await this.loadWindow(cur);
      return;
    }
    if (cur.s0 > this.first + 1e-3) {
      let prev = this.wins.find((w) => Math.abs(w.s1 - cur.s0) < 1e-6);
      if (!prev) {
        prev = { s0: Math.max(this.first, cur.s0 - W), s1: cur.s0, frames: [] };
        this.wins.push(prev);
      }
      if (!prev.done) {
        await this.loadWindow(prev);
        return;
      }
    }
    await this.sleep();
  }

  /** The frames around source time t: { a, b, k, ka, kb, at (a's source time) } or null. */
  pairAt(t) {
    let list = this.frames;
    if (this.reverse) {
      list = [];
      for (const w of this.wins) if (!w.dropped) list.push(...w.frames);
      list.sort((x, y) => x.ts - y.ts);
    }
    if (!list.length) return null;
    let ai = -1;
    for (let i = 0; i < list.length; i++) {
      if (list[i].ts <= t + 1e-4) ai = i;
      else break;
    }
    if (ai < 0) {
      // just before the first decoded frame (start of the media)
      return list[0].ts - t < 0.1 ? { a: list[0].img, b: null, k: 0, ka: list[0].id, at: list[0].ts } : null;
    }
    const A = list[ai], B = list[ai + 1];
    // the stream is still catching up with a jump: no frame for here yet
    if (t > A.ts + A.dur + Math.max(0.3, this.rate * 0.3)) return null;
    const k = B ? Math.max(0, Math.min(1, (t - A.ts) / Math.max(1e-6, B.ts - A.ts))) : 0;
    return { a: A.img, b: B?.img || null, k, ka: A.id, kb: B?.id, at: A.ts };
  }

  close() {
    this.closed = true;
    clearTimeout(this.primeTimer);
    this.wake?.();
    this.iter?.return?.().catch?.(() => {});
    for (const w of this.wins) this.dropWindow(w);
    this.frames = [];
    this.input?.dispose?.();
  }
}
