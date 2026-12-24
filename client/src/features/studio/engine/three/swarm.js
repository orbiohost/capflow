/*
 * Particle World in the 3D scene: every particle is a small square facing the camera, in the
 * layer's own space, so the camera flies among them and solid things hide them. Each is placed
 * from its birth time alone (as in 2D), so any frame can be drawn on its own.
 */
import { rand } from '../gfx/effects';
import { liveParticles } from '../gpu/particles';

const hex = (s) => {
  const n = parseInt(String(s || '#fff').replace('#', '').padEnd(6, '0').slice(0, 6), 16) || 0;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => v / 255);
};
const linear = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);

/** Where the particles of `v` are at `time`: flat list of x, y, z (px, as on the layer: y down, z away), size, k (0 born .. 1 gone). */
export function swarmAt(v, time, cap) {
  const { first, every, count } = liveParticles(v, time, cap);
  const out = [], life = Math.max(0.05, v.life), dir = ((v.direction - 90) * Math.PI) / 180, TAU = Math.PI * 2;
  for (let q = 0, i = first; q < count; q++, i += every) {
    const age = time - i / v.rate;
    if (age < 0 || age > life) continue;
    const k = age / life, r = Math.sqrt(rand(v.seed, i, 1)) * v.radius, ra = rand(v.seed, i, 2) * TAU;
    const a = dir + (rand(v.seed, i, 3) - 0.5) * ((v.spread * Math.PI) / 180), e = (rand(v.seed, i, 5) - 0.5) * (((v.spreadZ ?? 360) * Math.PI) / 180);
    const sp = v.velocity * (0.6 + rand(v.seed, i, 4) * 0.8) * age, flat = Math.cos(e);
    const size = Math.max(0, v.size + (v.sizeEnd - v.size) * k);
    if (size > 0.05) out.push(v.emitterX + Math.cos(ra) * r + Math.cos(a) * flat * sp, v.emitterY + Math.sin(ra) * r + Math.sin(a) * flat * sp + 0.5 * v.gravity * age * age, (rand(v.seed, i, 6) * 2 - 1) * (v.radiusZ ?? 0) + Math.sin(e) * sp, size, k);
  }
  return out;
}

function lookPicture(look) {
  const c = document.createElement('canvas'), n = (c.width = c.height = 64), x = c.getContext('2d');
  if (look === 3) {
    x.fillStyle = '#fff';
    x.fillRect(4, 4, n - 8, n - 8);
  } else if (look === 2) {
    // a bright middle with four rays
    x.fillStyle = '#fff';
    x.filter = 'blur(1px)';
    x.beginPath();
    for (let i = 0; i < 8; i++) {
      const r = i % 2 ? 5 : 30, a = (i * Math.PI) / 4;
      x.lineTo(n / 2 + Math.cos(a) * r, n / 2 + Math.sin(a) * r);
    }
    x.fill();
  } else {
    const g = x.createRadialGradient(n / 2, n / 2, look ? 0 : n / 2 - 3, n / 2, n / 2, n / 2 - 1);
    g.addColorStop(0, '#fff');
    if (look) g.addColorStop(0.4, 'rgba(255,255,255,0.45)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g;
    x.fillRect(0, 0, n, n);
  }
  return c;
}

export class Swarm {
  constructor(THREE) {
    this.kind = 'swarm';
    this.THREE = THREE;
    this.material = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, vertexColors: true, side: THREE.DoubleSide });
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1; // after the solid things, which hide what is behind them
    this.look = -1;
    this.room = 0;
  }

  update(v, time, { camera, inner, opacity, PW, PH, cap }) {
    const T = this.THREE, look = Math.round(v.look3d || 0);
    if (look !== this.look) {
      this.material.map?.dispose();
      this.material.map = new T.CanvasTexture(lookPicture(look));
      this.material.needsUpdate = true;
      this.look = look;
    }
    const blending = v.add3d ? T.AdditiveBlending : T.NormalBlending;
    if (this.material.blending !== blending) Object.assign(this.material, { blending, needsUpdate: true });
    const list = swarmAt(v, time, cap), n = list.length / 5;
    // the camera as the layer sees it
    const m = inner.matrixWorld.clone().invert().multiply(camera.matrixWorld);
    const right = new T.Vector3().setFromMatrixColumn(m, 0).normalize(), up = new T.Vector3().setFromMatrixColumn(m, 1).normalize(), back = new T.Vector3().setFromMatrixColumn(m, 2);
    const at = (i) => [list[i * 5] - PW / 2, PH / 2 - list[i * 5 + 1], -list[i * 5 + 2]];
    const far = new Float32Array(n), order = new Uint32Array(n);
    for (let i = 0; i < n; i++) {
      const [x, y, z] = at(i);
      far[i] = x * back.x + y * back.y + z * back.z;
      order[i] = i;
    }
    if (!v.add3d) order.sort((a, b) => far[a] - far[b]);
    const g = this.mesh.geometry;
    if (n > this.room || !this.room) {
      // (a new geometry: the size of a buffer can't change once it is in use)
      this.room = Math.max(64, Math.ceil(n * 1.5));
      this.mesh.geometry = new T.BufferGeometry();
      g.dispose();
      const uv = new Float32Array(this.room * 8), idx = new Uint32Array(this.room * 6);
      for (let i = 0; i < this.room; i++) {
        uv.set([0, 0, 1, 0, 1, 1, 0, 1], i * 8);
        idx.set([0, 1, 2, 0, 2, 3].map((k) => i * 4 + k), i * 6);
      }
      this.mesh.geometry.setAttribute('position', new T.BufferAttribute(new Float32Array(this.room * 12), 3));
      this.mesh.geometry.setAttribute('color', new T.BufferAttribute(new Float32Array(this.room * 16), 4));
      this.mesh.geometry.setAttribute('uv', new T.BufferAttribute(uv, 2));
      this.mesh.geometry.setIndex(new T.BufferAttribute(idx, 1));
    }
    const { position, color } = this.mesh.geometry.attributes, c0 = hex(v.color), c1 = hex(v.colorEnd);
    for (let q = 0; q < n; q++) {
      const i = order[q], [x, y, z] = at(i), s = list[i * 5 + 3] / 2, k = list[i * 5 + 4];
      const rgba = [0, 1, 2].map((j) => linear(c0[j] + (c1[j] - c0[j]) * k));
      rgba.push(Math.min(1, (1 - k) * 1.4) * opacity);
      [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([a, b], j) => {
        position.array.set([x + (right.x * a + up.x * b) * s, y + (right.y * a + up.y * b) * s, z + (right.z * a + up.z * b) * s], (q * 4 + j) * 3);
        color.array.set(rgba, (q * 4 + j) * 4);
      });
    }
    position.needsUpdate = color.needsUpdate = true;
    this.mesh.geometry.setDrawRange(0, n * 6);
    // what the viewer outlines
    const b = new T.Box3();
    for (let i = 0; i < n * 4; i += 4) b.expandByPoint(new T.Vector3().fromBufferAttribute(position, i));
    this.mesh.geometry.boundingBox = n ? b : new T.Box3(new T.Vector3(), new T.Vector3());
  }

  dispose() {
    this.material.map?.dispose();
    this.material.dispose();
    this.mesh.geometry.dispose();
  }
}
