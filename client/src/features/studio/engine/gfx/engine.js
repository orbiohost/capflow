/*
 * The Advanced mode effect engine: one WebGL2 context that runs a layer's effect stack.
 *
 * Every effect is a list of passes (see effects.js). Each pass is a fragment shader that reads
 *   u_tex  the previous pass's result (for the first pass: the effect's input)
 *   u_in   the effect's input (the layer as it was before this effect)
 *   u_map  another layer, for effects with a layer parameter (Displacement Map)
 * and the effect's parameters as uniforms u_<param>. Passes ping-pong between two framebuffers.
 * Pixels stay premultiplied the whole way, which is what makes blurs keep clean edges. With a
 * 16 / 32 bit project the framebuffers are float, so glows can go past white before the end.
 *
 * u_lite is 1 in a phone's preview while something moves or the phone struggles: effects that read
 * the picture many times then read it less often. Everywhere else (export, computers) it is 0.
 *
 * Coordinates in shaders: `px` is the pixel position with (0, 0) at the top left, like the comp;
 * at(tex, px) samples there. Pixel-sized parameters are in project pixels: multiply by u_unit.
 */

import { glPowerPreference, reportContextLost } from '../perf';
import { gpuDevice, gpuStatus, whenGpuReady } from '../gpu/device';
import { makeGpuFxEngine } from '../gpu/fxEngine';

const VS = `#version 300 es
in vec2 a_pos;
out vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}`;

export const COMMON = `#version 300 es
precision highp float;
uniform sampler2D u_tex, u_in, u_map, u_lut;
uniform vec2 u_res;
uniform float u_time, u_unit, u_lite;
in vec2 v_uv;
out vec4 o;
#define PI 3.14159265359
vec2 pxOf() { return vec2(v_uv.x, 1.0 - v_uv.y) * u_res; }
vec4 at(sampler2D s, vec2 p) { return texture(s, vec2(p.x / u_res.x, 1.0 - p.y / u_res.y)); }
vec4 unp(vec4 c) { return c.a > 1e-5 ? vec4(c.rgb / c.a, c.a) : vec4(0.0); }
vec4 pre(vec4 c) { return vec4(c.rgb * c.a, c.a); }
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}
// fractal noise in 0..1; evolution moves through the noise without sliding it
float fbm(vec2 p, float octaves, float evo) {
  float sum = 0.0, amp = 0.5, norm = 0.0;
  for (int i = 0; i < 10; i++) {
    if (float(i) >= octaves || (u_lite > 0.5 && i >= 5)) break;
    float e = evo + float(i) * 13.7;
    sum += amp * mix(vnoise(p + floor(e) * 17.13), vnoise(p + (floor(e) + 1.0) * 17.13), smoothstep(0.0, 1.0, fract(e)));
    norm += amp;
    amp *= 0.5;
    p = p * 2.03 + vec2(5.2, 1.3);
  }
  return sum / norm;
}
vec3 rgb2hsv(vec3 c) {
  vec4 K = vec4(0.0, -1.0 / 3.0, 2.0 / 3.0, -1.0);
  vec4 p = mix(vec4(c.bg, K.wz), vec4(c.gb, K.xy), step(c.b, c.g));
  vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r));
  float d = q.x - min(q.w, q.y);
  return vec3(abs(q.z + (q.w - q.y) / (6.0 * d + 1e-10)), d / (q.x + 1e-10), q.x);
}
vec3 hsv2rgb(vec3 c) {
  vec3 p = abs(fract(c.xxx + vec3(1.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0);
  return c.z * mix(vec3(1.0), clamp(p - 1.0, 0.0, 1.0), c.y);
}
`;

const COPY = `${COMMON}
void main() { o = texture(u_tex, v_uv); }`;

// meshes (Puppet): vertices in canvas pixels with a depth, sampling the effect's input
export const MESH_VS = `#version 300 es
in vec3 a_p;
in vec2 a_uv;
in vec2 a_more; // how far away (1 = in the frame), light
uniform vec2 u_res;
out vec2 v_uv;
out float v_light;
void main() {
  v_uv = a_uv;
  v_light = a_more.y;
  gl_Position = vec4(a_p.x / u_res.x * 2.0 - 1.0, 1.0 - a_p.y / u_res.y * 2.0, a_p.z, 1.0) * a_more.x;
}`;
export const MESH_FS = `#version 300 es
precision highp float;
uniform sampler2D u_tex;
in vec2 v_uv;
in float v_light;
out vec4 o;
void main() {
  vec4 c = texture(u_tex, v_uv);
  o = v_light == 1.0 ? c : vec4(min(c.rgb * v_light, vec3(c.a)), c.a);
}`;

const hexToRgb = (hex) => {
  const h = String(hex || '#000000').replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h.slice(0, 6), 16) || 0;
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};

class GfxEngine {
  /** owner: the engine reported as lost when this context goes (the router that holds it). */
  constructor(owner = null) {
    this.canvas = document.createElement('canvas');
    // the same GPU the rest of the studio renders on (the fast one on dual-GPU laptops)
    const gl = this.canvas.getContext('webgl2', { premultipliedAlpha: true, alpha: true, antialias: false, preserveDrawingBuffer: true, powerPreference: glPowerPreference() });
    if (!gl) throw new Error('WebGL2 is not available');
    // the browser can take the GPU context away (driver reset, too many contexts, a phone
    // backgrounding the tab): this engine is then dead and the next frame builds a new one
    this.lost = false;
    this.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.lost = true;
      reportContextLost(owner || this);
    });
    this.gl = gl;
    this.float = !!gl.getExtension('EXT_color_buffer_float');
    gl.getExtension('OES_texture_float_linear');
    this.programs = new Map();
    this.failed = new Set();
    // shaders compiling in the background (phones), and whether the last run had to skip one
    this.parallel = gl.getExtension('KHR_parallel_shader_compile');
    this.compiling = new Map();
    this.waiting = false;
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.input = this.texture();
    this.map = this.texture();
    this.lut = this.texture();
    this.targets = [];
    this.size = { w: 0, h: 0, depth: 8 };
  }

  texture() {
    const gl = this.gl;
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }

  /** Framebuffers at this size: two to ping-pong plus one to keep an effect's input. */
  resize(w, h, depth) {
    if (this.size.w === w && this.size.h === h && this.size.depth === depth) return;
    const gl = this.gl;
    for (const t of this.targets) {
      gl.deleteTexture(t.tex);
      gl.deleteFramebuffer(t.fb);
    }
    const float = this.float && depth > 8;
    const fmt = float ? (depth >= 32 ? gl.RGBA32F : gl.RGBA16F) : gl.RGBA8;
    const type = float ? (depth >= 32 ? gl.FLOAT : gl.HALF_FLOAT) : gl.UNSIGNED_BYTE;
    // one depth buffer, shared by the ping-pong targets (meshes that fold over themselves)
    if (this.depthRb) gl.deleteRenderbuffer(this.depthRb);
    this.depthRb = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, this.depthRb);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, w, h);
    this.targets = [0, 1, 2].map((n) => {
      const tex = this.texture();
      gl.texImage2D(gl.TEXTURE_2D, 0, fmt, w, h, 0, gl.RGBA, type, null);
      const fb = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      if (n < 2) gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this.depthRb);
      return { tex, fb };
    });
    this.canvas.width = w;
    this.canvas.height = h;
    this.size = { w, h, depth };
  }

  /** Start compiling. Asking for the result (program()) is what waits for it. */
  compile(fs) {
    const gl = this.gl;
    const sh = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      return s;
    };
    const job = { prog: gl.createProgram(), vs: sh(gl.VERTEX_SHADER, VS), fs: sh(gl.FRAGMENT_SHADER, fs), at: performance.now() };
    gl.attachShader(job.prog, job.vs);
    gl.attachShader(job.prog, job.fs);
    gl.bindAttribLocation(job.prog, 0, 'a_pos');
    gl.linkProgram(job.prog);
    return job;
  }

  /** Can this effect run without waiting for its shaders? Starts compiling them if not. */
  ready(def) {
    if (!this.parallel || !def.passes) return true;
    let ok = true;
    for (const { fs } of def.passes) {
      if (this.programs.has(fs)) continue;
      let job = this.compiling.get(fs);
      if (!job) this.compiling.set(fs, (job = this.compile(fs)));
      // (a driver that never answers: wait for it the old way after a while)
      if (!this.gl.getProgramParameter(job.prog, this.parallel.COMPLETION_STATUS_KHR) && performance.now() - job.at < 15000) ok = false;
    }
    return ok;
  }

  program(fs) {
    let p = this.programs.get(fs);
    if (p) return p;
    const gl = this.gl;
    const job = this.compiling.get(fs) || this.compile(fs);
    this.compiling.delete(fs);
    const { prog } = job;
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getShaderInfoLog(job.fs) || gl.getProgramInfoLog(prog) || 'the shader did not compile');
    gl.deleteShader(job.vs);
    gl.deleteShader(job.fs);
    this.fresh = true;
    const uniforms = new Map();
    const n = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) {
      const info = gl.getActiveUniform(prog, i);
      uniforms.set(info.name, gl.getUniformLocation(prog, info.name));
    }
    p = { prog, uniforms };
    this.programs.set(fs, p);
    return p;
  }

  upload(tex, source) {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
  }

  /**
   * Run effects on `source` (a canvas) and return the engine canvas with the result.
   * items: [{ def, values: { param: number | string }, map?: canvas, frame?: what def.frame() worked out
 * for this frame ({ lut?, ...uniforms }) }]
   * lite: fewer reads of the picture. lazy: leave out effects whose shaders are still compiling
   * (`waiting` is then true: draw again in a moment) instead of stopping the page for them.
   */
  run(source, items, { time = 0, unit = 1, depth = 8, lite = false, lazy = false } = {}) {
    const gl = this.gl;
    this.ran = true;
    this.runs = (this.runs || 0) + 1; // `result` is this run's picture, in float when the depth is
    const w = source.width, h = source.height;
    // some effects keep values outside 0..1 between passes (Refine Edge): they need float buffers
    if (items.some((i) => i.def.float)) depth = Math.max(depth, 16);
    this.resize(w, h, depth);
    this.upload(this.input, source);
    gl.viewport(0, 0, w, h);
    gl.bindVertexArray(this.vao);
    gl.disable(gl.BLEND);
    let cur = this.input; // texture holding the image so far
    let flip = 0;
    for (const item of items) {
      const { def } = item;
      if (this.failed.has(def.type)) continue;
      if (lazy && !this.ready(def)) {
        this.waiting = true;
        continue;
      }
      if (item.map) this.upload(this.map, item.map);
      // lookup tables an effect computes from its settings (Curves), or this frame (item.frame: Audio Spectrum)
      const textures = item.frame?.lut ? { u_lut: item.frame.lut } : def.textures?.(item.values);
      if (textures?.u_lut) {
        const { width, height, data } = textures.u_lut;
        gl.bindTexture(gl.TEXTURE_2D, this.lut);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
      }
      // the effect's input is kept in target 2 while its passes ping-pong between 0 and 1
      const keep = this.targets[2];
      this.blit(cur, keep.fb);
      let src = keep.tex;
      try {
        if (def.mesh) {
          // a bent mesh drawn with the effect's input as its texture
          const target = this.targets[flip];
          flip = 1 - flip;
          this.drawMesh(def.mesh(item.values, { w, h, unit, time, map: item.map, entry: item.entry, k: item.k ?? 1 }), keep.tex, target.fb, w, h, def.smooth);
          gl.bindVertexArray(this.vao);
          src = target.tex;
        } else def.passes.forEach((pass, i) => {
          const target = this.targets[flip];
          flip = 1 - flip;
          const { prog, uniforms } = this.program(pass.fs);
          gl.useProgram(prog);
          gl.bindFramebuffer(gl.FRAMEBUFFER, target.fb);
          this.bind(uniforms, 'u_tex', 0, i === 0 ? keep.tex : src);
          this.bind(uniforms, 'u_in', 1, keep.tex);
          this.bind(uniforms, 'u_map', 2, item.map ? this.map : keep.tex);
          this.bind(uniforms, 'u_lut', 3, this.lut);
          set(gl, uniforms, 'u_res', [w, h]);
          set(gl, uniforms, 'u_time', time);
          set(gl, uniforms, 'u_unit', unit);
          set(gl, uniforms, 'u_lite', lite ? 1 : 0);
          for (const p of def.params) {
            if (p.type === 'point') {
              set(gl, uniforms, `u_${p.key}X`, Number(item.values[`${p.key}X`]) || 0);
              set(gl, uniforms, `u_${p.key}Y`, Number(item.values[`${p.key}Y`]) || 0);
              continue;
            }
            if (p.type === 'curve' || p.type === 'gradient') continue;
            const v = item.values[p.key];
            set(gl, uniforms, `u_${p.key}`, p.type === 'color' ? hexToRgb(v) : p.type === 'layer' ? (item.map ? 1 : 0) : Number(v) || 0);
          }
          if (pass.uniforms) for (const [k, v] of Object.entries(pass.uniforms(item.values, { w, h, unit, frame: item.frame }))) set(gl, uniforms, k, v);
          gl.drawArrays(gl.TRIANGLES, 0, 3);
          src = target.tex;
        });
      } catch (e) {
        // a shader that doesn't compile on this GPU: skip that effect from now on
        console.error(`[effects] ${def.name} failed`, e);
        this.failed.add(def.type);
        src = keep.tex;
      }
      cur = src;
    }
    this.result = cur;
    // to the canvas (the default framebuffer), 8 bit
    const { prog, uniforms } = this.program(COPY);
    gl.useProgram(prog);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.bind(uniforms, 'u_tex', 0, cur);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return this.canvas;
  }

  /** smooth: edges softened (4 samples a pixel), for pieces with edges inside the frame. */
  drawMesh({ pos, uv, more, idx }, tex, fb, w, h, smooth = false) {
    const gl = this.gl;
    if (!this.mesh) {
      const sh = (type, src) => {
        const x = gl.createShader(type);
        gl.shaderSource(x, src);
        gl.compileShader(x);
        if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(x));
        return x;
      };
      const prog = gl.createProgram();
      gl.attachShader(prog, sh(gl.VERTEX_SHADER, MESH_VS));
      gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, MESH_FS));
      gl.bindAttribLocation(prog, 0, 'a_p');
      gl.bindAttribLocation(prog, 1, 'a_uv');
      gl.bindAttribLocation(prog, 2, 'a_more');
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
      const vao = gl.createVertexArray();
      gl.bindVertexArray(vao);
      const pb = gl.createBuffer(), ub = gl.createBuffer(), ib = gl.createBuffer(), mb = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, mb);
      gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, pb);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, ub);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
      this.mesh = { prog, vao, pb, ub, ib, mb, res: gl.getUniformLocation(prog, 'u_res'), tex: gl.getUniformLocation(prog, 'u_tex') };
    }
    const m = this.mesh;
    gl.useProgram(m.prog);
    gl.bindVertexArray(m.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, m.pb);
    gl.bufferData(gl.ARRAY_BUFFER, pos, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, m.ub);
    gl.bufferData(gl.ARRAY_BUFFER, uv, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, m.ib);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.DYNAMIC_DRAW);
    if (more) {
      gl.bindBuffer(gl.ARRAY_BUFFER, m.mb);
      gl.bufferData(gl.ARRAY_BUFFER, more, gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(2);
    } else {
      gl.disableVertexAttribArray(2);
      gl.vertexAttrib2f(2, 1, 1);
    }
    const soft = smooth ? this.softTarget(w, h) : null;
    gl.bindFramebuffer(gl.FRAMEBUFFER, soft || fb);
    gl.clearColor(0, 0, 0, 0);
    gl.clearDepth(1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LESS);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.uniform1i(m.tex, 0);
    gl.uniform2f(m.res, w, h);
    gl.drawElements(gl.TRIANGLES, idx.length, gl.UNSIGNED_INT, 0);
    gl.disable(gl.DEPTH_TEST);
    if (soft) {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, soft);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, fb);
      gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    }
  }

  /** A framebuffer with 4 samples a pixel, as deep as the targets (32 bit can't be: null, no smoothing). */
  softTarget(w, h) {
    const gl = this.gl, { depth } = this.size;
    const key = `${w}x${h}x${depth}`;
    if (this.soft?.key === key) return this.soft.fb;
    if (this.soft) {
      gl.deleteFramebuffer(this.soft.fb);
      gl.deleteRenderbuffer(this.soft.color);
      gl.deleteRenderbuffer(this.soft.depth);
      this.soft = null;
    }
    if (this.float && depth >= 32) return null;
    const color = gl.createRenderbuffer(), z = gl.createRenderbuffer(), fb = gl.createFramebuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, color);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, 4, this.float && depth > 8 ? gl.RGBA16F : gl.RGBA8, w, h);
    gl.bindRenderbuffer(gl.RENDERBUFFER, z);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, 4, gl.DEPTH_COMPONENT16, w, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, color);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, z);
    this.soft = { key, fb, color, depth: z };
    return fb;
  }

  bind(uniforms, name, unit, tex) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    const loc = uniforms.get(name);
    if (loc) gl.uniform1i(loc, unit);
  }

  blit(tex, fb) {
    const gl = this.gl;
    const { prog, uniforms } = this.program(COPY);
    gl.useProgram(prog);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    this.bind(uniforms, 'u_tex', 0, tex);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}

function set(gl, uniforms, name, v) {
  const loc = uniforms.get(name);
  if (!loc) return;
  if (Array.isArray(v)) {
    if (v.length === 2) gl.uniform2f(loc, v[0], v[1]);
    else if (v.length === 3) gl.uniform3f(loc, v[0], v[1], v[2]);
    else gl.uniform4f(loc, v[0], v[1], v[2], v[3]);
  } else gl.uniform1f(loc, v);
}

/**
 * What the rest of the studio calls "the effect engine": a WebGPU engine and a WebGL engine behind
 * one run(). A layer's stack goes to WebGPU when every effect in it has WGSL and its pipelines are
 * built (gpu/fxEngine.js), otherwise to WebGL, so a frame is never missing an effect and nothing
 * waits for WebGPU to start or compile. Fields the GPU guard reads (ran, fresh, gl, waiting) are
 * the WebGL engine's: the guard only runs on phones, which use WebGL unless the user picks WebGPU.
 */
class EffectRouter {
  constructor() {
    this.webgl = null;
    this.webgpu = null;
    this.glMissing = false;
    this.backend = null; // the engine the last run() used: 'webgpu' | 'webgl'
    this.webgpuRuns = 0;
    this.webglRuns = 0;
  }

  glEngine() {
    if (this.webgl || this.glMissing) return this.webgl;
    try {
      this.webgl = new GfxEngine(this);
    } catch (e) {
      console.warn('[effects] WebGL effects are off:', e.message);
      this.glMissing = true;
    }
    return this.webgl;
  }

  gpuEngine() {
    if (!gpuStatus().on && !this.webgpu) {
      makeGpuFxEngine(); // asks for the device the first time
      return null;
    }
    // (also an engine on a device that was lost and replaced)
    if (!gpuStatus().on || this.webgpu?.broken || (this.webgpu && this.webgpu.device !== gpuDevice()?.device)) {
      this.webgpu?.dispose();
      this.webgpu = null;
      return null;
    }
    this.webgpu ||= makeGpuFxEngine();
    return this.webgpu;
  }

  /** Is there any engine to run effects on (WebGL, or a WebGPU device that is up)? */
  usable() {
    return !!(this.glEngine() || this.gpuEngine());
  }

  get lost() {
    return !!this.webgl?.lost;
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
  get waiting() {
    return !!this.webgl?.waiting;
  }
  set waiting(v) {
    if (this.webgl) this.webgl.waiting = v;
  }

  /** Can this effect run now without waiting for shaders (on the engine it would run on)? */
  ready(def) {
    const g = this.gpuEngine();
    if (g && g.state(def) === 'ready') return true;
    const w = this.glEngine();
    return w ? w.ready(def) : false;
  }

  /** The engine this stack would run on: 'webgpu' | 'webgl' | null. */
  pick(items, depth = 8) {
    const g = this.gpuEngine();
    if (g && g.canRun(items, depth)) return 'webgpu';
    return this.glEngine() ? 'webgl' : null;
  }

  run(source, items, opts = {}) {
    const which = opts.force || this.pick(items, opts.depth);
    if (which === 'webgpu' && this.gpuEngine()) {
      this.backend = 'webgpu';
      this.webgpuRuns++;
      return this.webgpu.run(source, items, opts);
    }
    const w = this.glEngine();
    if (!w) throw new Error('no GPU effect engine');
    this.backend = 'webgl';
    this.webglRuns++;
    return w.run(source, items, opts);
  }

  /** Build the WebGPU pipelines of these effects ahead (export, RAM preview). Never throws. */
  async prepare(defs, depth = 8) {
    try {
      if (!(await whenGpuReady())) return;
      await this.gpuEngine()?.prepare(defs.filter(Boolean), depth);
    } catch (e) {
      console.warn('[webgpu] prepare failed:', e.message);
    }
  }

  dispose() {
    this.webgl?.gl.getExtension('WEBGL_lose_context')?.loseContext();
    this.webgpu?.dispose();
    this.webgl = this.webgpu = null;
  }
}

/** Every effect definition a project uses (pre-comps included), for prepare(). */
export function effectDefsOf(doc, byType) {
  const types = new Set();
  const custom = new Map(); // a Custom Shader per source: its passes come from the source
  const seen = new Set();
  const walk = (o) => {
    if (!o || typeof o !== 'object' || seen.has(o)) return;
    seen.add(o);
    if (Array.isArray(o)) return o.forEach(walk);
    if (Array.isArray(o.gfx)) {
      for (const e of o.gfx) {
        if (!e?.type || e.enabled === false) continue;
        if (byType[e.type]?.wgslFor) custom.set(e.params?.source, e);
        else types.add(e.type);
      }
    }
    for (const k in o) if (k !== 'keyframes') walk(o[k]);
  };
  walk(doc);
  const shaders = [...custom.values()].map((e) => {
    const def = byType[e.type];
    return { ...def, wgsl: def.wgslFor(e.params), wgslFor: undefined };
  });
  return [...[...types].map((t) => byType[t]).filter(Boolean), ...shaders];
}

let engine = null;
/** The preview's engine (null where neither WebGL2 nor WebGPU is there). Rebuilt after a lost context. */
export function gfxEngine() {
  if (engine?.lost) engine = null;
  if (typeof document === 'undefined') return null;
  engine ||= new EffectRouter();
  return engine.usable() ? engine : null;
}

/**
 * An engine of its own (export, RAM preview), so its frame size doesn't fight the preview's.
 * Returns a getter that also survives a lost context.
 */
export function createGfxEngine() {
  let own = null;
  const get = () => {
    if (own?.lost) own = null;
    if (!own && typeof document !== 'undefined') own = new EffectRouter();
    return own?.usable() ? own : null;
  };
  get.dispose = () => {
    own?.dispose();
    own = null;
  };
  return get;
}
