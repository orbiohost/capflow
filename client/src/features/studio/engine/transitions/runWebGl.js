/* Draws a GPU transition with WebGL 2: phones, Firefox, the server, and wherever WebGPU is not there. */
import { BACK_END, GLSL_HEAD, KIT, KIT3D, PICTURE_END, U_FLOATS, isPieces, needsMips, toGlsl, uniformsOf } from './kit';

const FULL_VS = `#version 300 es
out vec2 v_uv;
void main() { vec2 c = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); gl_Position = vec4(c * 2.0 - 1.0, 0.99999, 1.0); v_uv = vec2(c.x, 1.0 - c.y); }`;
const FULL_FS = `
in vec2 v_uv; out vec4 o_col;
void main() { o_col = whole(v_uv); }`;
const PIECES_VS = `
out vec4 v_a; out vec4 v_b;
void main() { int k = gl_VertexID; vec2 c = vec2(k == 1 || k == 2 || k == 4 ? 1.0 : 0.0, k == 2 || k == 4 || k == 5 ? 1.0 : 0.0);
  V v = vert(gl_InstanceID, c); gl_Position = vec4(v.pos.xy, v.pos.z * 2.0 - v.pos.w, v.pos.w); v_a = v.a; v_b = v.b; }`;
const PIECES_FS = `
in vec4 v_a; in vec4 v_b; out vec4 o_col;
void main() { vec4 c = clamp(frag(v_a, v_b), vec4(0.0), vec4(1.0)); if (c.a + c.r + c.g + c.b < 0.02) discard; o_col = vec4(c.rgb, max(c.a, max(c.r, max(c.g, c.b)))); }`;

const body = (src) => GLSL_HEAD + toGlsl(src);
/** [vertex, fragment] of the picture, and of the pieces when it has them. */
export function glslOf(def) {
  if (!isPieces(def)) return { full: [FULL_VS, body(KIT + def.src + PICTURE_END) + FULL_FS] };
  const all = body(KIT + KIT3D + def.src + BACK_END);
  return { full: [FULL_VS, all + FULL_FS], pieces: [all + PIECES_VS, all + PIECES_FS] };
}

export class WebGlTransitions {
  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.canvas.height = 16;
    const gl = this.gl = this.canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: true, depth: true, preserveDrawingBuffer: false });
    if (!gl) throw new Error('no WebGL 2');
    this.canvas.addEventListener('webglcontextlost', () => (this.lost = true));
    this.parallel = gl.getExtension('KHR_parallel_shader_compile');
    this.progs = new Map();
    this.vao = gl.createVertexArray();
    this.ubo = gl.createBuffer();
    gl.bindBuffer(gl.UNIFORM_BUFFER, this.ubo);
    gl.bufferData(gl.UNIFORM_BUFFER, U_FLOATS * 4, gl.DYNAMIC_DRAW);
    this.tex = [0, 1].map(() => {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return t;
    });
  }

  start(def) {
    if (this.progs.has(def.id)) return this.progs.get(def.id);
    const { gl } = this, entry = { list: [], ready: false, failed: false };
    this.progs.set(def.id, entry);
    for (const [vs, fs] of Object.values(glslOf(def))) {
      const prog = gl.createProgram();
      const shaders = [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]].map(([type, src]) => {
        const s = gl.createShader(type);
        gl.shaderSource(s, src);
        gl.compileShader(s);
        gl.attachShader(prog, s);
        return s;
      });
      gl.linkProgram(prog);
      entry.list.push({ prog, shaders });
    }
    return entry;
  }

  /** 'ready' | 'building' | 'failed'. `wait`: finish it now. */
  state(def, wait = false) {
    const { gl } = this, e = this.start(def);
    if (e.ready) return 'ready';
    if (e.failed) return 'failed';
    if (!wait && this.parallel && !e.list.every((x) => gl.getProgramParameter(x.prog, this.parallel.COMPLETION_STATUS_KHR))) return 'building';
    for (const { prog, shaders } of e.list) {
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
        e.failed = !this.lost;
        e.error = shaders.map((s) => gl.getShaderInfoLog(s)).filter(Boolean).join('\n') || gl.getProgramInfoLog(prog);
        if (!this.lost) console.warn(`[transitions] ${def.id} does not run on WebGL:`, e.error);
        return 'failed';
      }
      gl.uniformBlockBinding(prog, gl.getUniformBlockIndex(prog, 'Uni'), 0);
      gl.useProgram(prog);
      gl.uniform1i(gl.getUniformLocation(prog, 'texA'), 0);
      gl.uniform1i(gl.getUniformLocation(prog, 'texB'), 1);
      shaders.forEach((s) => gl.deleteShader(s));
    }
    e.ready = true;
    return 'ready';
  }

  draw(def, A, B, p, W, H, opts, quality) {
    const { gl, canvas } = this, e = this.progs.get(def.id);
    // it only grows: a thumbnail beside the preview does not make it anew each time
    if (canvas.width < W || canvas.height < H) {
      canvas.width = Math.max(canvas.width, W);
      canvas.height = Math.max(canvas.height, H);
    }
    const { data, count } = uniformsOf(def, p, W, H, opts, quality);
    gl.bindBuffer(gl.UNIFORM_BUFFER, this.ubo);
    gl.bufferSubData(gl.UNIFORM_BUFFER, 0, data);
    gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, this.ubo);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    const mips = needsMips(def);
    [A, B].forEach((img, i) => {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, this.tex[i]);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
      if (mips) gl.generateMipmap(gl.TEXTURE_2D);
    });
    gl.bindVertexArray(this.vao);
    gl.viewport(0, 0, W, H);
    gl.depthMask(true);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    gl.useProgram(e.list[0].prog);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (e.list[1]) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, def.add ? gl.ONE : gl.ONE_MINUS_SRC_ALPHA);
      if (!def.add) gl.enable(gl.DEPTH_TEST);
      gl.useProgram(e.list[1].prog);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, count);
    }
    return { canvas, x: 0, y: canvas.height - H };
  }
}
