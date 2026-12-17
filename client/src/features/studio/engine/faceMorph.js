/*
 * Face morph: the classic landmark morph, for the AI morph transition pack (engine/morph.js).
 *
 *  1. MediaPipe Face Landmarker (478-point face mesh, ~4 MB, on-device; engine/ai.js) finds the
 *     main face in both shots.
 *  2. The face points plus a ring of points on the frame border become one triangle mesh
 *     (Delaunay, on the in-between shape so no triangle folds over).
 *  3. The GPU draws that mesh once: every triangle takes its picture from where it sits in shot A
 *     and from where it sits in shot B, at the in-between position, and mixes the two. Eyes travel
 *     to eyes, the mouth to the mouth, the jaw line to the jaw line; the rest of the frame follows.
 *
 * Returns null when either shot has no face (or the model is still loading): the caller then uses
 * the optical-flow morph.
 */
import { faceLandmarks } from './ai';

/* ---- Delaunay (Bowyer-Watson), on a few hundred points ------------------------------------- */

/** Triangles (index triples) of a Delaunay triangulation of pts ([x, y][]). */
export function delaunay(pts) {
  const n = pts.length;
  // a triangle that holds every point
  const big = 1e3;
  const P = [...pts, [-big, -big], [big * 2, -big], [0.5, big * 2]];
  let tris = [[n, n + 1, n + 2]];
  const circ = (t) => {
    const [ax, ay] = P[t[0]], [bx, by] = P[t[1]], [cx, cy] = P[t[2]];
    const d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
    if (Math.abs(d) < 1e-12) return { x: 0, y: 0, r: Infinity };
    const a2 = ax * ax + ay * ay, b2 = bx * bx + by * by, c2 = cx * cx + cy * cy;
    const x = (a2 * (by - cy) + b2 * (cy - ay) + c2 * (ay - by)) / d;
    const y = (a2 * (cx - bx) + b2 * (ax - cx) + c2 * (bx - ax)) / d;
    return { x, y, r: (x - ax) ** 2 + (y - ay) ** 2 };
  };
  let circles = tris.map(circ);
  for (let i = 0; i < n; i++) {
    const [px, py] = P[i];
    const bad = [];
    const keep = [], keepC = [];
    for (let k = 0; k < tris.length; k++) {
      const c = circles[k];
      if ((px - c.x) ** 2 + (py - c.y) ** 2 < c.r) bad.push(tris[k]);
      else {
        keep.push(tris[k]);
        keepC.push(c);
      }
    }
    // the hole's outline: edges used by exactly one bad triangle
    const edges = new Map();
    for (const t of bad) {
      for (const [a, b] of [[t[0], t[1]], [t[1], t[2]], [t[2], t[0]]]) {
        const key = a < b ? `${a},${b}` : `${b},${a}`;
        edges.set(key, edges.has(key) ? null : [a, b]);
      }
    }
    for (const e of edges.values()) {
      if (!e) continue;
      const t = [e[0], e[1], i];
      keep.push(t);
      keepC.push(circ(t));
    }
    tris = keep;
    circles = keepC;
  }
  return tris.filter((t) => t[0] < n && t[1] < n && t[2] < n);
}

/* ---- GPU mesh warp -------------------------------------------------------------------------- */

const VERT = `#version 300 es
in vec2 a_pos;   // in-between position, 0..1 of the frame
in vec2 a_ua;    // where this point is in shot A
in vec2 a_ub;    // and in shot B
out vec2 v_ua;
out vec2 v_ub;
void main() {
  v_ua = a_ua;
  v_ub = a_ub;
  gl_Position = vec4(a_pos.x * 2.0 - 1.0, 1.0 - a_pos.y * 2.0, 0.0, 1.0);
}`;
const FRAG = `#version 300 es
precision highp float;
uniform sampler2D u_a, u_b;
uniform float u_t;
in vec2 v_ua;
in vec2 v_ub;
out vec4 o;
void main() {
  vec4 a = texture(u_a, clamp(v_ua, 0.0, 1.0));
  vec4 b = texture(u_b, clamp(v_ub, 0.0, 1.0));
  o = mix(a, b, u_t);
}`;

class MeshWarper {
  constructor() {
    this.canvas = document.createElement('canvas');
    const gl = this.canvas.getContext('webgl2', { premultipliedAlpha: true, preserveDrawingBuffer: true, antialias: true, alpha: true });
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
    const sh = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    };
    const p = gl.createProgram();
    gl.attachShader(p, sh(gl.VERTEX_SHADER, VERT));
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    this.p = p;
    this.loc = { pos: gl.getAttribLocation(p, 'a_pos'), ua: gl.getAttribLocation(p, 'a_ua'), ub: gl.getAttribLocation(p, 'a_ub') };
    this.u = { a: gl.getUniformLocation(p, 'u_a'), b: gl.getUniformLocation(p, 'u_b'), t: gl.getUniformLocation(p, 'u_t') };
    this.buf = gl.createBuffer();
    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    const stride = 6 * 4;
    for (const [name, off] of [['pos', 0], ['ua', 2], ['ub', 4]]) {
      gl.enableVertexAttribArray(this.loc[name]);
      gl.vertexAttribPointer(this.loc[name], 2, gl.FLOAT, false, stride, off * 4);
    }
    const tex = () => {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return t;
    };
    this.texA = tex();
    this.texB = tex();
  }

  upload(tex, img) {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
  }

  /** Draw the morph of A -> B at t; ptsA / ptsB / tris describe the shared mesh. */
  render(A, B, ptsA, ptsB, tris, t, w, h) {
    const gl = this.gl;
    if (gl.isContextLost()) return null;
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.upload(this.texA, A);
    this.upload(this.texB, B);
    const data = new Float32Array(tris.length * 3 * 6);
    let o = 0;
    for (const tri of tris) {
      for (const i of tri) {
        const a = ptsA[i], b = ptsB[i];
        data[o++] = a[0] + (b[0] - a[0]) * t;
        data[o++] = a[1] + (b[1] - a[1]) * t;
        data[o++] = a[0];
        data[o++] = a[1];
        data[o++] = b[0];
        data[o++] = b[1];
      }
    }
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(this.p);
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texA);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.texB);
    gl.uniform1i(this.u.a, 0);
    gl.uniform1i(this.u.b, 1);
    gl.uniform1f(this.u.t, t);
    gl.drawArrays(gl.TRIANGLES, 0, tris.length * 3);
    return this.canvas;
  }
}

let warper; // undefined: not tried yet, null: unavailable
function getWarper() {
  if (warper?.lost) warper = undefined;
  if (warper === undefined) {
    try {
      warper = new MeshWarper();
    } catch (e) {
      console.warn('[studio] face morph disabled:', e);
      warper = null;
    }
  }
  return warper;
}

/* ---- the morph -------------------------------------------------------------------------------- */

// the frame border, 5 points per side: the mesh covers the whole picture and the edges stay put
const BORDER = [];
for (let i = 0; i <= 4; i++) {
  const s = i / 4;
  BORDER.push([s, 0], [s, 1]);
  if (i > 0 && i < 4) BORDER.push([0, s], [1, s]);
}

/**
 * The face-morphed in-between of A and B at t (0..1), or null when either shot has no face (or the
 * face model hasn't finished loading). The returned canvas is reused: draw it right away.
 */
export function faceMorphFrame(A, B, t) {
  if (!A || !B) return null;
  const fa = faceLandmarks(A);
  if (!fa) return null;
  const fb = faceLandmarks(B);
  if (!fb || fb.length !== fa.length) return null;
  const w = A.width, h = A.height;
  const ptsA = [...fa, ...BORDER];
  const ptsB = [...fb, ...BORDER];
  // triangulate the in-between shape (points that land on top of each other are dropped)
  const mid = ptsA.map((a, i) => [a[0] + (ptsB[i][0] - a[0]) * t, a[1] + (ptsB[i][1] - a[1]) * t]);
  const seen = new Set();
  const keep = [];
  mid.forEach((p, i) => {
    const key = `${Math.round(p[0] * 4000)},${Math.round(p[1] * 4000)}`;
    if (!seen.has(key)) {
      seen.add(key);
      keep.push(i);
    }
  });
  const tris = delaunay(keep.map((i) => mid[i])).map((tri) => tri.map((j) => keep[j]));
  if (!tris.length) return null;
  return getWarper()?.render(A, B, ptsA, ptsB, tris, t, w, h) || null;
}
