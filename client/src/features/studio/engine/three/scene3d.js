/*
 * Advanced mode 3D (After Effects' 3D layers, cameras and lights), rendered with Three.js.
 *
 * Spaces: After Effects measures in comp pixels with x right, y DOWN and z INTO the screen; the
 * layer at z = 0 seen by the default camera is exactly its 2D self. Three.js has y up and z
 * towards the viewer, so an AE point (x, y, z) is (x - W/2, H/2 - y, -z) here, and rotations
 * about Y and Z change sign.
 *
 * A 3D layer is a plane carrying the layer's own picture (drawn untransformed, masks and effects
 * included) as its texture; extruded layers get real geometry traced from that picture's
 * outline; model layers load glTF, OBJ, FBX, USD, STL and PLY. Three.js is loaded only when a project uses 3D.
 */
import { movesAt } from '@framity/shared/studio/moves';
import { clipEnd, valueAt } from '../../model';
import { liveCamera } from '@framity/shared/studio/layers';
import { turnOf } from '../layerMath';
import { getBlob } from '../../media';
import { glPowerPreference } from '../perf';
import { gpuStatus, whenGpuReady } from '../gpu/device';
import { Swarm } from './swarm';

let THREE = null;
let loaders = null;
let loading = null;
const readyListeners = new Set();

export const threeReady = () => !!THREE;
const ready = () => readyListeners.forEach((fn) => fn());
export const on3DReady = (fn) => (readyListeners.add(fn), () => readyListeners.delete(fn));

export function load3D() {
  if (!loading) {
    loading = Promise.all([import('three'), import('three/addons/loaders/GLTFLoader.js'), import('three/addons/loaders/OBJLoader.js'), import('three/addons/utils/SkeletonUtils.js')])
      .then(([t, g, o, skeleton]) => {
        THREE = t;
        loaders = { GLTFLoader: g.GLTFLoader, OBJLoader: o.OBJLoader, clone: skeleton.clone };
        ready();
        // the WebGPU renderer comes along when the effects run on WebGPU (WebGL draws meanwhile)
        load3DGpu();
      })
      .catch((e) => {
        console.error('[3d] Three.js failed to load', e);
        loading = null;
      });
  }
  return loading;
}

/*
 * 3D on WebGPU: while the effect engine runs on WebGPU, 3D layers are drawn by three.js's
 * WebGPURenderer (one shared by every scene of the page: each scene's picture is copied out as
 * soon as it is drawn). Everywhere else (WebGL picked, slower phones, the server renderer, a lost
 * device) the classic WebGLRenderer draws, as before. Both draw the same scene; the WebGPU one
 * adds what needs its node post-processing: ambient occlusion and the lens depth of field.
 */
let GPU = null; // { w (three/webgpu), tsl, ao, renderer }
let gpuLoading = null;
let gpuLost = false;

/** Start (once) the WebGPU 3D renderer; resolves with it, or null when 3D stays on WebGL. */
export function load3DGpu() {
  if (!gpuLoading) {
    gpuLoading = (async () => {
      if (!(await whenGpuReady())) return null;
      const [w, tsl, gtao] = await Promise.all([import('three/webgpu'), import('three/tsl'), import('three/addons/tsl/display/GTAONode.js')]);
      const renderer = new w.WebGPURenderer({ canvas: document.createElement('canvas'), alpha: true, antialias: true, powerPreference: glPowerPreference() });
      await renderer.init();
      if (renderer.backend?.isWebGPUBackend !== true) {
        renderer.dispose();
        return null;
      }
      renderer.setPixelRatio(1);
      renderer.setClearColor(0x000000, 0);
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = w.PCFShadowMap;
      renderer.onDeviceLost = () => {
        console.warn('[3d] WebGPU device lost: 3D draws on WebGL from now on');
        gpuLost = true;
        GPU = null;
        ready();
      };
      GPU = { w, tsl, ao: gtao.ao, renderer };
      ready();
      return GPU;
    })().catch((e) => {
      console.warn('[3d] the WebGPU renderer failed to start: 3D draws on WebGL', e);
      return null;
    });
  }
  return gpuLoading;
}

/** The WebGPU 3D renderer when it should draw now, else null (WebGL). */
const gpu3D = () => (GPU && !gpuLost && gpuStatus().on ? GPU : null);
/** Which renderer draws 3D right now: 'webgpu' or 'webgl'. */
export const backend3D = () => (gpu3D() ? 'webgpu' : 'webgl');

/** Does this set of layers need the 3D renderer? */
export const is3D = (c) => !!c.threeD || c.kind === 'model';
export const needs3D = (clips) => clips.some((c) => is3D(c) || c.kind === 'camera' || (c.nested && needs3D(c.nested.clips)));

// dofMode: 'layers' blurs each layer's picture by its distance (any renderer); 'lens' blurs the
// rendered scene by its depth, models and extrusions included (WebGPU; 'layers' elsewhere)
export const CAMERA_DEFAULTS = { zoom: null, poiX: null, poiY: null, poiZ: 0, twoNode: 1, dof: 0, dofMode: 'layers', focus: null, aperture: 25, blur: 100, stereo: 'off', stereoDepth: 3 };
// environment lights light the scene from a layer's picture (an equirectangular panorama):
// source = that layer's id; ao = ambient occlusion amount (environment and ambient lights, WebGPU)
export const LIGHT_DEFAULTS = { type: 'point', color: '#ffffff', intensity: 100, cone: 90, feather: 50, shadows: 0, darkness: 100, diffusion: 0, source: null, envRotation: 0, envBackground: 0, ao: 0 };
// reflection / sharpness: how the layer mirrors an environment light (as After Effects' Reflection
// Intensity and Sharpness)
export const MATERIAL_DEFAULTS = { castsShadows: 0, acceptsShadows: 1, acceptsLights: 1, ambient: 100, diffuse: 50, specular: 50, shininess: 5, metal: 100, reflection: 0, sharpness: 50 };
// bevelColor '' = the side colour; backFace 'picture' = the layer's picture on the back too
export const EXTRUDE_DEFAULTS = { depth: 0, bevel: 0, sideColor: '#7a7a7a', bevelSegments: 2, bevelColor: '', backFace: 'picture', backColor: '#ffffff', letters: 0 };
/** Does each letter of this title stand on its own in the scene (its animators move it for real)? */
export const freeLetters = (c) => c.kind === 'text' && !!c.threeD && !!c.extrude?.letters && !(c.text?.path && c.text.path !== 'none') && !c.glass?.on;

/** AE's default comp camera: a 50 mm lens, which for a 1920 wide comp is a zoom of 2666.7 px. */
export const defaultZoom = (W) => W * 1.38889;

// ---- 3D model files ------------------------------------------------------------------------

const models = new Map(); // mediaId -> { scene, animations } | 'loading' | 'failed'

/** Which format a model file is, from what is in it (names get lost on the way): gltf, obj, fbx, stl, ply or usd. */
export async function modelFormat(blob) {
  const b = new Uint8Array(await blob.slice(0, 1024).arrayBuffer());
  const text = new TextDecoder('latin1').decode(b);
  if (text.startsWith('glTF') || text.trimStart().startsWith('{')) return 'gltf';
  if (text.startsWith('Kaydara FBX') || /^\s*;.*FBX/.test(text) || /FBXHeaderExtension/.test(text)) return 'fbx';
  if (/^ply[\r\n]/.test(text)) return 'ply';
  if (text.startsWith('PXR-USDC') || text.startsWith('#usda') || text.startsWith('PK\x03\x04')) return 'usd';
  // (some binary STL files start with "solid" too: their size gives them away)
  const tris = blob.size >= 84 ? new DataView(b.buffer).getUint32(80, true) : 0;
  if (blob.size === 84 + tris * 50 || /^\s*solid[\s\S]*facet/.test(text)) return 'stl';
  return 'obj';
}

/** The older kind of material (OBJ, FBX) as one that an environment can light. */
function physicalOf(m) {
  if (!m.isMeshPhongMaterial && !m.isMeshLambertMaterial) return m;
  const std = new THREE.MeshStandardMaterial({ name: m.name, color: m.color, map: m.map, normalMap: m.normalMap, normalScale: m.normalScale, bumpMap: m.bumpMap, bumpScale: m.bumpScale, aoMap: m.aoMap, alphaMap: m.alphaMap, emissive: m.emissive, emissiveMap: m.emissiveMap, emissiveIntensity: m.emissiveIntensity, opacity: m.opacity, transparent: m.transparent, alphaTest: m.alphaTest, side: m.side, vertexColors: m.vertexColors, flatShading: m.flatShading });
  std.roughness = m.shininess ? Math.sqrt(2 / (m.shininess + 2)) : 0.8;
  std.metalness = 0;
  return std;
}
const physicalScene = (scene) => scene.traverse((o) => {
  if (o.isMesh) o.material = Array.isArray(o.material) ? o.material.map(physicalOf) : physicalOf(o.material);
});

/** One plain part (STL, PLY) as a scene: upright (those formats have z up), grey unless it has colours. */
function plainPart(geometry) {
  // (many STL writers leave the normals at zero)
  if (!geometry.attributes.normal?.array.some((v) => v)) {
    geometry.deleteAttribute('normal');
    geometry.computeVertexNormals();
  }
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: geometry.attributes.color ? '#ffffff' : '#b8bcc4', vertexColors: !!geometry.attributes.color, roughness: 0.55, metalness: 0.05, side: THREE.DoubleSide }));
  mesh.rotation.x = -Math.PI / 2;
  const scene = new THREE.Group();
  scene.add(mesh);
  return { scene, animations: [] };
}
// loaded when a file needs them; pictures these files only point to (not inside them) stay out
const OTHER_MODELS = {
  fbx: async (buf) => {
    const { FBXLoader } = await import('three/addons/loaders/FBXLoader.js');
    const scene = new FBXLoader().parse(buf, '');
    // the file's own lights and cameras don't belong in this scene
    const extra = [];
    scene.traverse((o) => (o.isLight || o.isCamera) && extra.push(o));
    for (const o of extra) o.removeFromParent();
    physicalScene(scene);
    return { scene, animations: scene.animations || [] };
  },
  usd: async (buf) => {
    const { USDLoader } = await import('three/addons/loaders/USDLoader.js');
    const scene = await new Promise((done, failed) => new USDLoader().parse(buf, '', done, failed));
    return { scene, animations: scene.animations || [] };
  },
  stl: async (buf) => plainPart(new (await import('three/addons/loaders/STLLoader.js')).STLLoader().parse(buf)),
  ply: async (buf) => plainPart(new (await import('three/addons/loaders/PLYLoader.js')).PLYLoader().parse(buf)),
};

export async function loadModel(mediaId) {
  if (models.has(mediaId) && models.get(mediaId) !== 'failed') return models.get(mediaId);
  models.set(mediaId, 'loading');
  try {
    await load3D();
    const blob = await getBlob(mediaId);
    if (!blob) throw new Error('model file missing');
    let result;
    const kind = await modelFormat(blob);
    if (kind === 'gltf') {
      const gltf = await new loaders.GLTFLoader().parseAsync(await blob.arrayBuffer(), '');
      result = { scene: gltf.scene, animations: gltf.animations || [] };
    } else if (kind === 'obj') result = { scene: new loaders.OBJLoader().parse(await blob.text()), animations: [] };
    else result = await OTHER_MODELS[kind](await blob.arrayBuffer());
    // fit the model to about half the comp height, standing on its base, centred
    const box = new THREE.Box3().setFromObject(result.scene);
    const size = box.getSize(new THREE.Vector3());
    const centre = box.getCenter(new THREE.Vector3());
    result.fit = { scale: 1 / Math.max(1e-6, size.y || size.x || 1), centre, size };
    result.scene.traverse((o) => {
      if (o.isMesh) o.castShadow = o.receiveShadow = true;
    });
    models.set(mediaId, result);
    readyListeners.forEach((fn) => fn());
    return result;
  } catch (e) {
    console.error(`[3d] model ${mediaId} failed`, e);
    models.set(mediaId, 'failed');
    return null;
  }
}

/** Is this layer a built-in 3D shape (no model file)? */
const isMesh = (c) => c.kind === 'model' && !!c.model?.primitive;
// built-in shapes are made one unit big and scaled to the layer's size
const MESH_FIT = { fit: { scale: 1, centre: { x: 0, y: 0, z: 0 }, size: { x: 1, y: 1, z: 1 } }, animations: [] };
function meshGeometry(shape, tube) {
  switch (shape) {
    case 'sphere': return new THREE.SphereGeometry(0.5, 64, 40);
    case 'cylinder': return new THREE.CylinderGeometry(0.5, 0.5, 1, 72);
    case 'cone': return new THREE.ConeGeometry(0.5, 1, 72);
    case 'plane': return new THREE.PlaneGeometry(1, 1);
    case 'torus': {
      // tube: how thick the ring is, % of the whole radius
      const r = (0.5 * tube) / 100 / 2;
      return new THREE.TorusGeometry(0.5 - r, r, 32, 96);
    }
    default: return new THREE.BoxGeometry(1, 1, 1);
  }
}

/** Load every model a doc uses (the export waits for this before frame one). */
export async function ensureModels(clips) {
  const ids = new Set();
  const walk = (list) => list.forEach((c) => (c.kind === 'model' && c.mediaId && ids.add(c.mediaId), c.nested && walk(c.nested.clips)));
  walk(clips);
  await Promise.all([...ids].map(loadModel));
}

// ---- outline tracing (extrusion) ----------------------------------------------------------

/**
 * Closed outlines of where `alpha` (w x h, 0..255) is above half, as polygons in grid units.
 * Marching squares, then Douglas-Peucker.
 */
export function traceOutlines(alpha, w, h) {
  const at = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : alpha[y * w + x] > 127 ? 1 : 0);
  const segs = new Map(); // "x,y" start -> [end] (edges between cell-edge midpoints)
  const key = (p) => `${p[0]},${p[1]}`;
  const add = (a, b) => {
    const k = key(a);
    if (!segs.has(k)) segs.set(k, []);
    segs.get(k).push(b);
  };
  for (let y = -1; y < h; y++) {
    for (let x = -1; x < w; x++) {
      const tl = at(x, y), tr = at(x + 1, y), br = at(x + 1, y + 1), bl = at(x, y + 1);
      const idx = tl * 8 + tr * 4 + br * 2 + bl;
      if (idx === 0 || idx === 15) continue;
      const T = [x + 1, y + 0.5], R = [x + 1.5, y + 1], B = [x + 1, y + 1.5], L = [x + 0.5, y + 1];
      // edges oriented with the filled side on the left
      switch (idx) {
        case 1: add(L, B); break;
        case 2: add(B, R); break;
        case 3: add(L, R); break;
        case 4: add(R, T); break;
        case 5: add(L, T); add(R, B); break;
        case 6: add(B, T); break;
        case 7: add(L, T); break;
        case 8: add(T, L); break;
        case 9: add(T, B); break;
        case 10: add(T, R); add(B, L); break;
        case 11: add(T, R); break;
        case 12: add(R, L); break;
        case 13: add(R, B); break;
        case 14: add(B, L); break;
        default:
      }
    }
  }
  const loops = [];
  for (const [startKey] of segs) {
    while (segs.get(startKey)?.length) {
      const start = startKey.split(',').map(Number);
      const loop = [start];
      let cur = segs.get(startKey).pop();
      for (let guard = 0; guard < 200000 && key(cur) !== startKey; guard++) {
        loop.push(cur);
        const next = segs.get(key(cur));
        if (!next?.length) break;
        cur = next.pop();
      }
      if (loop.length > 3) loops.push(simplify(loop, 0.7));
    }
  }
  return loops.filter((l) => l.length > 2);
}

function simplify(pts, eps) {
  if (pts.length < 4) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    let max = 0, idx = -1;
    const [ax, ay] = pts[a], [bx, by] = pts[b];
    const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy) || 1;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((pts[i][0] - ax) * dy - (pts[i][1] - ay) * dx) / len;
      if (d > max) (max = d), (idx = i);
    }
    if (max > eps && idx > 0) {
      keep[idx] = 1;
      stack.push([a, idx], [idx, b]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}

const area = (p) => p.reduce((s, q, i) => s + (p[(i + 1) % p.length][0] - q[0]) * (p[(i + 1) % p.length][1] + q[1]), 0) / 2;
function inside(pt, poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if (yi > pt[1] !== yj > pt[1] && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi || 1e-9) + xi) c = !c;
  }
  return c;
}

// ---- the renderer --------------------------------------------------------------------------

const TRANSFORM_KEYS = ['x', 'y', 'z', 'scale', 'scaleY', 'rotation', 'rx', 'ry', 'opacity', 'ax', 'ay'];

/**
 * A copy of a layer drawn as itself, untransformed (its 3D transform is applied by the scene).
 * Masks and effects stay: they work in the layer's own space, as in After Effects.
 */
export function flatLayer(clip) {
  const kf = {};
  for (const [k, v] of Object.entries(clip.keyframes || {})) if (!TRANSFORM_KEYS.includes(k)) kf[k] = v;
  const expr = clip.expr ? Object.fromEntries(Object.entries(clip.expr).filter(([k]) => !['position', 'anchor', 'scale', 'rotation', 'opacity', 'z', 'rx', 'ry'].includes(k))) : null;
  // particles that fly through the scene are drawn there (three/swarm.js)
  const swarm = clip.gfx?.some(inScene);
  return {
    ...clip,
    ...(swarm ? { gfx: clip.gfx.filter((e) => !inScene(e)) } : {}),
    transform: { ...clip.transform, x: 0, y: 0, scale: 1, scaleY: undefined, rotation: 0, opacity: 1, ax: 0, ay: 0, flipH: false, flipV: false },
    keyframes: kf,
    expr,
    parentId: null,
    matte: null,
    motionBlur: false,
    threeD: false,
    kenBurns: null,
    movesFlat: true,
  };
}

/** A Particle World effect whose particles fly through the 3D scene. */
export const inScene = (e) => e.type === 'particles' && !!e.params?.in3d && e.enabled !== false;

export class Renderer3D {
  constructor() {
    this.renderer = null;
    this.items = new Map(); // clip id -> { mesh, texture, material, kind, geoKey }
    this.lights = new Map(); // clip id -> three light
    this.textures = new Map(); // clip id -> canvas
    this.rects = new Map(); // clip id -> where its content is in that canvas (canvas px), or null
    this.lastLayout = [];
    this.projection = null;
  }

  /** A canvas to draw layer `id`'s picture into (kept between frames). */
  texture(id, W, H) {
    let c = this.textures.get(id);
    if (!c) {
      c = document.createElement('canvas');
      this.textures.set(id, c);
    }
    if (c.width !== W || c.height !== H) {
      c.width = W;
      c.height = H;
    }
    const ctx = c.getContext('2d', { willReadFrequently: false });
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.filter = 'none';
    ctx.clearRect(0, 0, W, H);
    return { canvas: c, ctx };
  }

  /** Forget everything uploaded to the current renderer (it is changing). */
  dropScene() {
    for (const it of this.items.values()) disposeItem(it);
    this.items.clear();
    for (const l of this.lights.values()) l.shadow?.map?.dispose();
    this.lights.clear();
    this.post?.dispose();
    this.post = null;
    this.env?.texture.dispose();
    this.env = null;
    this.dropPanes();
    this.scene = new THREE.Scene();
  }

  ensure(W, H) {
    const gpu = gpu3D();
    const backend = gpu ? 'webgpu' : 'webgl';
    if (backend !== this.backend) {
      this.dropScene();
      if (gpu && this.renderer) {
        this.renderer.dispose();
        this.renderer.forceContextLoss?.();
        this.renderer = null;
      }
      this.backend = backend;
    }
    if (gpu) {
      const size = gpu.renderer.getSize(new THREE.Vector2());
      if (size.x !== W || size.y !== H) gpu.renderer.setSize(W, H, false);
      return gpu.renderer;
    }
    if (!this.renderer || this.lost) {
      const canvas = document.createElement('canvas');
      this.lost = false;
      canvas.addEventListener('webglcontextlost', (e) => {
        e.preventDefault();
        this.lost = true;
      });
      this.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, premultipliedAlpha: true, preserveDrawingBuffer: true, powerPreference: glPowerPreference() });
      this.renderer.setPixelRatio(1);
      this.renderer.setClearColor(0x000000, 0);
      this.renderer.localClippingEnabled = true; // layers that cross a pane of glass (drawPanes)
      this.renderer.shadowMap.enabled = true;
      // PCF filters by each light's shadow radius (Shadow Diffusion); PCFSoft is gone from three
      this.renderer.shadowMap.type = THREE.PCFShadowMap;
      this.scene = new THREE.Scene();
      this.items.clear();
      this.lights.clear();
    }
    const size = this.renderer.getSize(new THREE.Vector2());
    if (size.x !== W || size.y !== H) this.renderer.setSize(W, H, false);
    return this.renderer;
  }

  dispose() {
    for (const it of this.items.values()) disposeItem(it);
    this.items.clear();
    for (const l of this.lights.values()) l.shadow?.map?.dispose();
    this.lights.clear();
    this.post?.dispose();
    this.post = null;
    this.env?.texture.dispose();
    this.env = null;
    this.dropPanes();
    this.backend = null;
    this.renderer?.dispose();
    this.renderer?.forceContextLoss?.();
    this.renderer = null;
    for (const c of this.textures.values()) c.width = c.height = 0;
    this.textures.clear();
    this.rects.clear();
  }

  /**
   * Render a block of 3D layers.
   * spec: { layers: [clip], all: [clip] (the whole comp: parents, camera, lights), t, W, H (canvas
   *   px), PW, PH (project px), view (preview override), blur(canvas, px) for depth of field }
   */
  render(spec) {
    const { layers, all, t, W, H, PW, PH } = spec;
    const r = this.ensure(W, H);
    const scene = this.scene;
    scene.clear();
    const local = (c) => Math.max(0, Math.min(c.duration, t - c.start));
    const live = (c) => t >= c.start && t < clipEnd(c);

    // AE space -> three space
    const P = (x, y, z) => new THREE.Vector3(x - PW / 2, PH / 2 - y, -z);
    const rad = (d) => (d * Math.PI) / 180;

    // one node per layer, parented as in the comp: node = T(position) R S, then an inner node
    // that undoes the anchor (and the rest position), where the content and children hang
    const nodes = new Map();
    let eye = null; // where the camera is, once known: layers that face it need it
    const nodeOf = (c, depth = 0) => {
      if (nodes.has(c.id)) return nodes.get(c.id);
      const lt = local(c);
      const box = c.box || { x: 0, y: 0, w: 1, h: 1 };
      const restX = (box.x + box.w / 2) * PW, restY = (box.y + box.h / 2) * PH;
      const outer = new THREE.Object3D();
      const mv = c.moves ? movesAt(c, lt, { W: PW, H: PH }) || {} : {};
      const px = restX + (valueAt(c, 'x', lt) + (mv.x || 0)) * PW, py = restY + (valueAt(c, 'y', lt) + (mv.y || 0)) * PH;
      outer.position.copy(P(px, py, c.threeD || c.kind === 'camera' || c.kind === 'light' || c.kind === 'model' ? valueAt(c, 'z', lt) : 0));
      const is3 = c.threeD || c.kind === 'model' || c.kind === 'camera' || c.kind === 'light';
      outer.rotation.set(is3 ? rad(valueAt(c, 'rx', lt) + (mv.rx || 0)) : 0, is3 ? -rad(valueAt(c, 'ry', lt) + (mv.ry || 0)) : 0, -rad((turnOf(all, c, t, PW, PH) ?? valueAt(c, 'rotation', lt)) + (mv.r || 0)), 'XYZ');
      const s = c.kind === 'camera' || c.kind === 'light' ? 1 : valueAt(c, 'scale', lt) * (mv.sx ?? 1);
      const sy = c.kind === 'camera' || c.kind === 'light' ? 1 : valueAt(c, 'scaleY', lt) * (mv.sy ?? 1);
      outer.scale.set(s * (c.transform.flipH ? -1 : 1), sy * (c.transform.flipV ? -1 : 1), s);
      const inner = new THREE.Object3D();
      inner.position.set(-(valueAt(c, 'ax', lt) * PW) - (restX - PW / 2), valueAt(c, 'ay', lt) * PH + (restY - PH / 2), 0);
      outer.add(inner);
      const parent = c.parentId && depth < 16 && all.find((x) => x.id === c.parentId);
      if (parent) nodeOf(parent, depth + 1).inner.add(outer);
      else scene.add(outer);
      if (eye && c.orient === 'camera' && is3) {
        // faces the camera, its own rotation on top
        outer.updateWorldMatrix(true, false);
        const look = new THREE.Matrix4().lookAt(eye, outer.getWorldPosition(new THREE.Vector3()), new THREE.Vector3(0, 1, 0));
        const own = outer.quaternion.clone();
        outer.quaternion.copy(outer.parent.getWorldQuaternion(new THREE.Quaternion()).invert()).multiply(new THREE.Quaternion().setFromRotationMatrix(look)).multiply(own);
      }
      const n = { outer, inner };
      nodes.set(c.id, n);
      return n;
    };

    // ---- camera: the top live camera layer, or AE's default one ----
    const camLayer = liveCamera(all, t);
    let camera;
    let camInfo;
    const view = spec.view && spec.view.kind !== 'active' ? spec.view : null;
    if (view) {
      camera = this.viewCamera(view, PW, PH);
      // seen from the side, layers still face the composition's own camera
      if (camLayer) {
        const n = nodeOf(camLayer);
        scene.updateMatrixWorld(true);
        eye = n.inner.getWorldPosition(new THREE.Vector3());
      }
    }
    else if (camLayer) {
      const lt = local(camLayer);
      const zoom = Math.max(1, camValue(camLayer, 'zoom', lt) ?? defaultZoom(PW));
      camera = new THREE.PerspectiveCamera((2 * Math.atan(PH / 2 / zoom) * 180) / Math.PI, PW / PH, 1, 1e6);
      const n = nodeOf(camLayer);
      n.inner.add(camera);
      camera.position.set(0, 0, 0);
      scene.updateMatrixWorld(true);
      if ((camLayer.cam?.twoNode ?? 1) !== 0) {
        // two-node camera: aim at the point of interest, then roll by its Z rotation
        const poi = P(camValue(camLayer, 'poiX', lt) ?? PW / 2, camValue(camLayer, 'poiY', lt) ?? PH / 2, camValue(camLayer, 'poiZ', lt) ?? 0);
        const world = new THREE.Vector3();
        camera.getWorldPosition(world);
        const m = new THREE.Matrix4().lookAt(world, poi, new THREE.Vector3(0, 1, 0));
        const parentWorld = new THREE.Quaternion();
        n.inner.getWorldQuaternion(parentWorld);
        camera.quaternion.setFromRotationMatrix(m).premultiply(parentWorld.invert());
      } else {
        // a one-node camera looks down its own +z (AE) = -z (three): its rotations already turned it
        camera.rotation.set(0, 0, 0);
      }
      camera.updateWorldMatrix(true, false);
      eye = camera.getWorldPosition(new THREE.Vector3());
      if (spec.eye) {
        // one eye of a stereo picture: a step to the side, with the window slid back so that what
        // the camera looks at lies on the screen (nearer things come out, farther ones go in)
        const poi = P(camValue(camLayer, 'poiX', lt) ?? PW / 2, camValue(camLayer, 'poiY', lt) ?? PH / 2, camValue(camLayer, 'poiZ', lt) ?? 0);
        const dist = Math.max(1, (camLayer.cam?.twoNode ?? 1) !== 0 ? eye.distanceTo(poi) : zoom);
        const step = (spec.eye * PW * valueAt(camLayer, 'cam.stereoDepth', lt)) / 200;
        camera.translateX(step);
        camera.setViewOffset(PW, PH, (-step * zoom) / dist, 0, PW, PH);
      }
      camInfo = { layer: camLayer, lt, zoom };
    } else {
      const zoom = defaultZoom(PW);
      camera = new THREE.PerspectiveCamera((2 * Math.atan(PH / 2 / zoom) * 180) / Math.PI, PW / PH, 1, 1e6);
      camera.position.set(0, 0, zoom);
      scene.add(camera);
      camInfo = { zoom };
    }
    eye ||= new THREE.Vector3(0, 0, defaultZoom(PW));
    scene.updateMatrixWorld(true);
    camera.updateMatrixWorld(true);

    // ---- lights ----
    const lightLayers = all.filter((c) => c.kind === 'light' && live(c) && !c.hidden);
    const lit = lightLayers.length > 0;
    const seenLights = new Set();
    let env = null;
    let ao = 0;
    for (const c of lightLayers) {
      seenLights.add(c.id);
      const lt = local(c);
      const o = { ...LIGHT_DEFAULTS, ...(c.light || {}) };
      if (o.type === 'ambient' || o.type === 'environment') ao = Math.max(ao, Math.max(0, Math.min(100, o.ao || 0)) / 100);
      if (o.type === 'environment') {
        // the first environment light wins, as in After Effects
        if (!env) env = { c, o, intensity: Math.max(0, valueAt(c, 'light.intensity', lt)) / 100 };
        continue;
      }
      let l = this.lights.get(c.id);
      if (!l || l.userData.type !== o.type) {
        if (l) l.shadow?.map?.dispose();
        l = o.type === 'ambient' ? new THREE.AmbientLight() : o.type === 'parallel' ? new THREE.DirectionalLight() : o.type === 'spot' ? new THREE.SpotLight() : new THREE.PointLight();
        l.userData.type = o.type;
        this.lights.set(c.id, l);
      }
      l.color.set(o.color);
      l.intensity = (Math.max(0, valueAt(c, 'light.intensity', lt)) / 100) * Math.PI;
      if (o.type !== 'ambient') {
        const n = nodeOf(c);
        n.inner.add(l);
        l.position.set(0, 0, 0);
        if (l.isPointLight || l.isSpotLight) l.decay = 0;
        if (l.isSpotLight) {
          l.angle = rad(Math.max(1, Math.min(179, valueAt(c, 'light.cone', lt))) / 2);
          l.penumbra = Math.max(0, Math.min(1, valueAt(c, 'light.feather', lt) / 100));
        }
        if (l.target) {
          l.target.position.copy(P(camValue(c, 'poiX', lt) ?? PW / 2, camValue(c, 'poiY', lt) ?? PH / 2, camValue(c, 'poiZ', lt) ?? 0));
          scene.add(l.target);
        }
        l.castShadow = !!o.shadows;
        if (l.castShadow) {
          l.shadow.mapSize.set(2048, 2048);
          l.shadow.intensity = Math.max(0, Math.min(1, o.darkness / 100));
          l.shadow.radius = Math.max(1, o.diffusion / 4);
          l.shadow.bias = -0.0005;
          if (l.isDirectionalLight) {
            const ext = Math.max(PW, PH) * 1.2;
            Object.assign(l.shadow.camera, { left: -ext, right: ext, top: ext, bottom: -ext, near: 1, far: 50000 });
            l.shadow.camera.updateProjectionMatrix();
          } else {
            // these shadow maps hold perspective depth: with the near plane at 1 px a bias of
            // -0.0005 is worth hundreds of pixels at a normal distance and no shadow ever lands.
            // A near plane at 1/50 of the distance to the target (a point light: the middle of the
            // frame) keeps the bias about 0.5% of it.
            scene.updateMatrixWorld(true);
            const d = l.getWorldPosition(new THREE.Vector3()).distanceTo(l.target?.position || new THREE.Vector3());
            l.shadow.camera.near = Math.max(1, d / 50);
            l.shadow.camera.far = 50000;
            l.shadow.camera.updateProjectionMatrix();
            l.shadow.bias = -0.0001;
          }
        }
      } else scene.add(l);
    }
    for (const [id, l] of this.lights) {
      if (!seenLights.has(id)) {
        l.shadow?.map?.dispose();
        this.lights.delete(id);
      }
    }
    // the environment: the source layer's picture, wrapped around the scene
    scene.environment = null;
    scene.background = null;
    const envSrc = env && env.o.source && all.find((c) => c.id === env.o.source);
    const light = envSrc && spec.envLight?.(envSrc);
    const envTex = light ? this.envLight(light) : envSrc && spec.envTexture ? this.envTexture(spec.envTexture(envSrc)) : null;
    if (envTex) {
      scene.environment = envTex;
      scene.environmentIntensity = env.intensity;
      scene.environmentRotation.set(0, rad(env.o.envRotation || 0), 0);
      if (env.o.envBackground) {
        scene.background = envTex;
        scene.backgroundIntensity = env.intensity;
        scene.backgroundRotation.set(0, rad(env.o.envRotation || 0), 0);
      }
    }
    const pbr = !!envTex;
    // the lens depth of field and ambient occlusion are post passes of the WebGPU renderer
    const gpu = this.backend === 'webgpu' ? gpu3D() : null;
    const lens = !!(gpu && !view && camInfo?.layer && (camInfo.layer.cam?.dof ?? 0) && camInfo.layer.cam?.dofMode === 'lens');

    // models need light to be seen: a soft default rig when the comp has no light layers
    if (!lit && layers.some((c) => c.kind === 'model')) {
      scene.add(new THREE.HemisphereLight(0xffffff, 0x444444, 2.2));
      const key = new THREE.DirectionalLight(0xffffff, 2.4);
      key.position.set(-PW * 0.4, PH * 0.8, PW);
      key.castShadow = layers.some((c) => c.model?.shadowCatcher);
      if (key.castShadow) {
        key.shadow.mapSize.set(2048, 2048);
        const ext = Math.max(PW, PH);
        Object.assign(key.shadow.camera, { left: -ext, right: ext, top: ext, bottom: -ext, near: 1, far: 50000 });
      }
      scene.add(key);
    }

    // ---- the layers ----
    const seen = new Set();
    const layout = [];
    const entries = []; // what drawPanes sorts: { c, obj, inner, depth, sees, coc }
    for (const c of layers) {
      seen.add(c.id);
      const lt = local(c);
      const n = nodeOf(c);
      const mat = { ...MATERIAL_DEFAULTS, ...(c.material || {}) };
      const opacity = Math.max(0, Math.min(1, valueAt(c, 'opacity', lt))) * (c.moves ? movesAt(c, lt)?.o ?? 1 : 1) * (c.dim ?? 1);
      if (c.kind === 'model') {
        const m = isMesh(c) ? MESH_FIT : models.get(c.mediaId);
        if (!m || typeof m === 'string') {
          if (!m) loadModel(c.mediaId);
          continue;
        }
        const it = isMesh(c) ? this.meshItem(c, lt, mat) : this.modelItem(c, m, pbr && !this.lights.size);
        // embedded animation, at the layer's own time
        if (it.mixer) it.mixer.setTime(lt * (c.speed || 1));
        if (isMesh(c)) {
          const [w, h, d] = ['w', 'h', 'd'].map((k) => Math.max(0.01, valueAt(c, `mesh.${k}`, lt)));
          it.root.scale.set(w, h, c.model.primitive === 'torus' ? (w + h) / 2 : d);
        } else it.root.scale.setScalar((PH * 0.5) * m.fit.scale);
        it.root.position.set(-m.fit.centre.x * it.root.scale.x, -m.fit.centre.y * it.root.scale.y, -m.fit.centre.z * it.root.scale.z);
        n.inner.add(it.group);
        it.group.traverse((o) => {
          if (o.isMesh) {
            o.castShadow = !!(mat.castsShadows || c.model?.shadowCatcher);
            o.receiveShadow = !!mat.acceptsShadows;
            const ms = Array.isArray(o.material) ? o.material : [o.material];
            for (const x of ms) {
              x.transparent = opacity < 1 || x.userData.wasTransparent;
              x.opacity = opacity * (x.userData.baseOpacity ?? 1);
            }
          }
        });
        if (c.model?.shadowCatcher) {
          it.catcher.visible = true;
          it.catcher.position.y = -m.fit.size.y * 0.5 * it.root.scale.y - 1;
        } else it.catcher.visible = false;
        entries.push({ c, obj: it.group, box: it.root });
        layout.push({ id: c.id, node: n.outer, box: it.root });
        continue;
      }
      for (const e of c.gfx || []) if (inScene(e)) {
        // (its place in the order of slices is the layer's; what it passes behind hides it by depth)
        const key = `${c.id}/${e.id}`;
        seen.add(key);
        const values = Object.fromEntries(Object.entries(e.params).map(([k, v]) => [k, typeof v === 'number' ? valueAt(c, `gfx.${e.id}.${k}`, lt) : v]));
        const it = this.items.get(key) || new Swarm(THREE);
        this.items.set(key, it);
        scene.updateMatrixWorld(true);
        it.update(values, lt, { camera, inner: n.inner, opacity, PW, PH, cap: spec.lite ? 2500 : 20000 });
        n.inner.add(it.mesh);
        entries.push({ c, obj: it.mesh, box: it.mesh });
      }
      if (c.gfx?.some((e) => inScene(e) && !e.params.composite)) {
        layout.push({ id: c.id, node: n.outer, inner: n.inner });
        continue;
      }
      if (freeLetters(c)) {
        const { canvas, list } = spec.letters(c);
        seen.add(`${c.id}/back`);
        const it = this.lettersItem(c, canvas, list, { lit: lit && mat.acceptsLights, mat, pbr, opacity, t, PW, PH, k: PW / W });
        n.inner.add(it.group);
        entries.push({ c, obj: it.group, box: it.group });
        layout.push({ id: c.id, node: n.outer, inner: n.inner });
        continue;
      }
      const tex = spec.texture(c);
      if (!tex) continue;
      // depth of field: blur this layer's picture by how far it is from the focus plane
      let coc = 0;
      if (!lens && camInfo?.layer && (camInfo.layer.cam?.dof ?? 0) && spec.blur) {
        scene.updateMatrixWorld(true);
        const p = new THREE.Vector3();
        n.outer.getWorldPosition(p);
        p.applyMatrix4(camera.matrixWorldInverse);
        const d = Math.max(1, -p.z);
        const focus = Math.max(1, camValue(camInfo.layer, 'focus', camInfo.lt) ?? camInfo.zoom);
        const aperture = Math.max(0, camValue(camInfo.layer, 'aperture', camInfo.lt) ?? 25);
        const level = Math.max(0, camValue(camInfo.layer, 'blur', camInfo.lt) ?? 100) / 100;
        coc = (aperture * camInfo.zoom * Math.abs(d - focus)) / (d * focus) * level * (W / PW);
        if (coc > 0.4) spec.blur(tex, coc);
      }
      const sees = spec.sees?.(c);
      // extruded glass takes its outline from the solid pane: its own fill is nearly see-through
      const pane = sees === 'glass' ? spec.pane(c) : null;
      const it = this.planeItem(c, tex, pane || tex, lit && mat.acceptsLights, mat, spec, PW, PH, pbr);
      it.material.opacity = opacity;
      for (const m of it.extraMaterials || []) m.opacity = opacity;
      it.mesh.castShadow = !!mat.castsShadows;
      it.mesh.receiveShadow = !!mat.acceptsShadows;
      n.inner.add(it.mesh);
      entries.push({ c, obj: it.mesh, it, inner: n.inner, depth: Math.max(0, valueAt(c, 'ex.depth', lt)), sees, pane, coc });
      layout.push({ id: c.id, node: n.outer, inner: n.inner });
    }
    for (const [id, it] of this.items) {
      if (!seen.has(id)) {
        disposeItem(it);
        this.items.delete(id);
      }
    }

    scene.updateMatrixWorld(true);
    const draw = () => {
      if (!(gpu && !view && (lens || ao > 0))) return r.render(scene, camera);
      const cl = camInfo.layer, lt = camInfo.lt;
      this.renderPost(gpu, scene, camera, {
        ao,
        dof: lens ? {
          focus: Math.max(1, (cl && camValue(cl, 'focus', lt)) ?? camInfo.zoom),
          // the blur (canvas px) at distance d is k * |d - focus| / d, as in the per-layer blur
          k: ((Math.max(0, (cl && camValue(cl, 'aperture', lt)) ?? 25) * camInfo.zoom) / Math.max(1, (cl && camValue(cl, 'focus', lt)) ?? camInfo.zoom)) * (Math.max(0, (cl && camValue(cl, 'blur', lt)) ?? 100) / 100) * (W / PW),
        } : null,
        W, H, PW,
      });
    };
    const panes = entries.some((e) => e.sees);
    if (panes) this.drawPanes(spec, entries, { r, scene, camera, draw, gpu });
    else draw();

    // hit boxes and gizmo axes for the viewer, in canvas pixels
    const project = (v) => {
      const q = v.clone().project(camera);
      return [((q.x + 1) / 2) * W, ((1 - q.y) / 2) * H, q.z];
    };
    this.lastLayout = layout.map(({ id, node, inner, box: solid }) => {
      // the content's own rectangle on the plane (canvas px -> plane units); the whole plane if unknown
      const r = this.rects.get(id);
      const k = PW / W;
      const box = r ? [r.x0 * k - PW / 2, PH / 2 - r.y0 * k, r.x1 * k - PW / 2, PH / 2 - r.y1 * k] : [-PW / 2, PH / 2, PW / 2, -PH / 2];
      let corners;
      if (solid) {
        // a model or 3D shape: the eight corners of the box around it
        const b = new THREE.Box3().setFromObject(solid);
        corners = [0, 1, 2, 3, 4, 5, 6, 7].map((n) => project(new THREE.Vector3(n & 1 ? b.max.x : b.min.x, n & 2 ? b.max.y : b.min.y, n & 4 ? b.max.z : b.min.z)));
      } else corners = [[box[0], box[1]], [box[2], box[1]], [box[2], box[3]], [box[0], box[3]]].map(([x, y]) => project(new THREE.Vector3(x, y, 0).applyMatrix4(inner.matrixWorld)));
      const origin = new THREE.Vector3();
      node.getWorldPosition(origin);
      const o = project(origin);
      const axis = (dx, dy, dz) => project(origin.clone().add(new THREE.Vector3(dx, -dy, -dz)));
      // only what is in front of the camera can be picked
      const front = corners.filter((p) => p[2] < 1);
      const xs = front.map((p) => p[0]), ys = front.map((p) => p[1]);
      const bounds = front.length ? { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) } : null;
      return { id, bounds, quad: !solid && front.length === 4 ? corners.map((p) => [p[0], p[1]]) : null, origin: o, axes: { x: axis(150, 0, 0), y: axis(0, 150, 0), z: axis(0, 0, 150) } };
    });
    // the camera and the lights, for the views that look at the scene from outside
    this.marks = view ? all.filter((c) => (c.kind === 'camera' || (c.kind === 'light' && !['ambient', 'environment'].includes(c.light?.type))) && !c.hidden && live(c)).map((c) => {
      const at = nodeOf(c).inner.getWorldPosition(new THREE.Vector3()), lt = local(c);
      const aimed = c.kind === 'camera' ? (c.cam?.twoNode ?? 1) !== 0 : ['spot', 'parallel'].includes(c.light?.type);
      return { id: c.id, kind: c.kind, at: project(at), aim: aimed ? project(P(camValue(c, 'poiX', lt) ?? PW / 2, camValue(c, 'poiY', lt) ?? PH / 2, camValue(c, 'poiZ', lt) ?? 0)) : null };
    }) : [];
    this.projection = { project: (x, y, z) => project(P(x, y, z)), W, H };
    return panes ? null : r.domElement;
  }

  dropPanes() {
    for (const p of this.panes?.values() || []) disposePane(p);
    this.panes = new Map();
  }

  /**
   * Draw a scene that has glass in it, straight into the composition. Glass needs the picture behind
   * it first, so the scene is drawn in slices, far to near: everything behind the farthest pane, that
   * pane, everything up to the next one, and so on. A layer that crosses a pane is cut along it, half
   * in each slice. A pre-comp with glass inside is a "pane" too: it is redrawn over what is behind it.
   */
  drawPanes(spec, entries, { r, scene, camera, draw, gpu }) {
    const { W, PW, PH } = spec;
    const eye = camera.getWorldPosition(new THREE.Vector3());
    const ahead = camera.getWorldDirection(new THREE.Vector3());
    const EPS = 0.5; // layers this close (px) count as lying in the pane: the layer order decides
    entries.forEach((e, i) => {
      e.order = i;
      if (e.inner) {
        const q = this.rects.get(e.c.id), k = PW / W;
        const [x0, y0, x1, y1] = q ? [q.x0 * k - PW / 2, PH / 2 - q.y0 * k, q.x1 * k - PW / 2, PH / 2 - q.y1 * k] : [-PW / 2, PH / 2, PW / 2, -PH / 2];
        const at = (x, y, z) => new THREE.Vector3(x, y, z).applyMatrix4(e.inner.matrixWorld);
        e.points = (e.depth > 0.5 ? [0, -e.depth] : [0]).flatMap((z) => [at(x0, y0, z), at(x1, y0, z), at(x1, y1, z), at(x0, y1, z)]);
        e.mid = at((x0 + x1) / 2, (y0 + y1) / 2, 0);
      } else {
        const b = new THREE.Box3().setFromObject(e.box);
        e.points = [0, 1, 2, 3, 4, 5, 6, 7].map((n) => new THREE.Vector3(n & 1 ? b.max.x : b.min.x, n & 2 ? b.max.y : b.min.y, n & 4 ? b.max.z : b.min.z));
        e.mid = b.getCenter(new THREE.Vector3());
      }
    });
    const panes = entries.filter((e) => e.sees);
    for (const p of panes) {
      const normal = new THREE.Vector3().setFromMatrixColumn(p.inner.matrixWorld, 0).cross(new THREE.Vector3().setFromMatrixColumn(p.inner.matrixWorld, 1)).normalize();
      // the plane's positive side is the viewer's
      if (normal.dot(camera.isPerspectiveCamera ? eye.clone().sub(p.mid) : ahead.clone().negate()) < 0) normal.negate();
      p.plane = new THREE.Plane().setFromNormalAndCoplanarPoint(normal, p.mid);
      p.far = p.mid.clone().sub(eye).dot(ahead);
    }
    panes.sort((a, b) => (Math.abs(a.far - b.far) > EPS ? b.far - a.far : a.order - b.order));
    /** Which side of a pane something is on: 'front' (the viewer's), 'behind' or 'cross'. */
    const side = (e, p) => {
      const d = e.points.map((v) => p.plane.distanceToPoint(v));
      const lo = Math.min(...d), hi = Math.max(...d);
      if (lo >= -EPS && hi <= EPS) return e.order > p.order ? 'front' : 'behind';
      return lo >= -EPS ? 'front' : hi <= EPS ? 'behind' : 'cross';
    };
    const materials = (e) => {
      const out = new Set();
      e.obj.traverse((o) => o.isMesh && [o.material].flat().forEach((m) => out.add(m)));
      return out;
    };
    const slice = (k) => {
      const undo = [];
      let any = k === 0 && !!scene.background;
      for (const e of entries) {
        const own = panes.indexOf(e);
        let show = own < 0 || own === k - 1;
        const cuts = [];
        if (own < 0) {
          panes.slice(0, k + 1).forEach((p, j) => {
            const s = side(e, p), want = j < k ? 'front' : 'behind';
            if (s === 'cross') cuts.push(want === 'front' ? p.plane : p.plane.clone().negate());
            else if (s !== want) show = false;
          });
        }
        any ||= show;
        for (const m of materials(e)) {
          const { colorWrite, depthWrite } = m;
          if (!show) {
            // unseen in this slice, but it still casts its shadow
            m.colorWrite = m.depthWrite = false;
          } else if (cuts.length && !gpu) m.clippingPlanes = cuts;
          undo.push(() => Object.assign(m, { colorWrite, depthWrite, clippingPlanes: null }));
        }
        if (show && cuts.length && gpu) {
          // the WebGPU renderer clips by group
          const { parent } = e.obj;
          const group = new gpu.w.ClippingGroup();
          group.clippingPlanes = cuts;
          parent.add(group);
          group.add(e.obj);
          undo.push(() => {
            parent.add(e.obj);
            parent.remove(group);
          });
        }
      }
      if (any) {
        scene.updateMatrixWorld(true);
        draw();
        spec.composite(r.domElement);
      }
      for (const fn of undo) fn();
    };
    slice(0);
    scene.background = null; // in the first slice only: it is behind everything
    const seen = new Set();
    panes.forEach((p, i) => {
      if (p.pane) {
        seen.add(p.c.id);
        this.drawPane(spec, p, entries, r, scene, camera);
      }
      if (p.c.kind === 'compound' && p.c.nested) {
        const tex = spec.texture(p.c, this.unproject(p, spec.backs(), camera, spec));
        if (p.coc > 0.4) spec.blur(tex, p.coc);
        p.it.texture.needsUpdate = true;
      }
      slice(i + 1);
    });
    for (const [id, p] of this.panes || []) {
      if (!seen.has(id)) {
        disposePane(p);
        this.panes.delete(id);
      }
    }
  }

  /** One pane of glass: its outline as the camera sees it, handed over to be frosted. */
  drawPane(spec, p, entries, r, scene, camera) {
    const canvas = p.pane;
    if (p.coc > 0.4) spec.blur(canvas, p.coc);
    let pane = (this.panes ||= new Map()).get(p.c.id);
    if (!pane) {
      const texture = new THREE.CanvasTexture(canvas);
      const none = new THREE.MeshBasicMaterial();
      none.visible = false;
      pane = { texture, none, material: new THREE.MeshBasicMaterial({ map: texture, transparent: true, side: THREE.DoubleSide }) };
      this.panes.set(p.c.id, pane);
    }
    pane.texture.needsUpdate = true;
    const { geometry } = p.it.mesh;
    // an extruded layer: only its front is glass, the sides are solid
    const mesh = new THREE.Mesh(geometry, geometry.groups.length ? [pane.material, pane.none, pane.none, pane.none] : pane.material);
    p.inner.add(mesh);
    for (const e of entries) e.obj.visible = false;
    scene.updateMatrixWorld(true);
    r.render(scene, camera);
    for (const e of entries) e.obj.visible = true;
    p.inner.remove(mesh);
    spec.frost(p.c, r.domElement);
  }

  /**
   * The composition's picture as it lies behind a layer, in that layer's own flat space (what a
   * pre-comp with glass inside sees through itself). A 2D canvas only does affine transforms, so
   * the perspective is made of small triangles.
   */
  unproject(p, pictures, camera, { W, H, PW, PH }) {
    const { canvas, ctx } = this.texture(`under:${p.c.id}`, W, H);
    const N = 10, k = PW / W, pts = [];
    for (let j = 0; j <= N; j++) {
      for (let i = 0; i <= N; i++) {
        const u = (i / N) * W, v = (j / N) * H;
        const q = new THREE.Vector3(u * k - PW / 2, PH / 2 - v * k, 0).applyMatrix4(p.inner.matrixWorld).project(camera);
        pts.push({ u, v, x: ((q.x + 1) / 2) * W, y: ((1 - q.y) / 2) * H, ok: q.z < 1 });
      }
    }
    const tri = (a, b, c) => {
      if (!a.ok || !b.ok || !c.ok) return;
      const x1 = b.x - a.x, y1 = b.y - a.y, x2 = c.x - a.x, y2 = c.y - a.y;
      const det = x1 * y2 - x2 * y1;
      if (Math.abs(det) < 1e-3) return;
      const u1 = b.u - a.u, v1 = b.v - a.v, u2 = c.u - a.u, v2 = c.v - a.v;
      const A = (u1 * y2 - u2 * y1) / det, C = (u2 * x1 - u1 * x2) / det, B = (v1 * y2 - v2 * y1) / det, D = (v2 * x1 - v1 * x2) / det;
      ctx.save();
      // a little over its edges, so no seams show between triangles
      const mu = (a.u + b.u + c.u) / 3, mv = (a.v + b.v + c.v) / 3;
      ctx.beginPath();
      for (const t of [a, b, c]) ctx.lineTo(t.u + Math.sign(t.u - mu) * 1.5, t.v + Math.sign(t.v - mv) * 1.5);
      ctx.clip();
      ctx.setTransform(A, B, C, D, a.u - A * a.x - C * a.y, a.v - B * a.x - D * a.y);
      for (const pic of pictures) ctx.drawImage(pic, 0, 0);
      ctx.restore();
    };
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const a = pts[j * (N + 1) + i], b = pts[j * (N + 1) + i + 1], c = pts[(j + 1) * (N + 1) + i], d = pts[(j + 1) * (N + 1) + i + 1];
        tri(a, b, d);
        tri(a, d, c);
      }
    }
    return canvas;
  }

  /** The environment from an HDR file's real light values (engine/hdr.js). */
  envLight(light) {
    if (this.env?.print === light) return this.env.texture;
    this.env?.texture.dispose();
    const { w, h, half } = light, row = w * 4, flipped = new Uint16Array(half.length);
    for (let y = 0; y < h; y++) flipped.set(half.subarray(y * row, (y + 1) * row), (h - 1 - y) * row);
    const texture = new THREE.DataTexture(flipped, w, h, THREE.RGBAFormat, THREE.HalfFloatType);
    texture.mapping = THREE.EquirectangularReflectionMapping;
    texture.minFilter = texture.magFilter = THREE.LinearFilter;
    texture.wrapS = THREE.RepeatWrapping;
    texture.needsUpdate = true;
    this.env = { print: light, texture };
    return texture;
  }

  /**
   * The environment texture from the source layer's picture. A new texture only when the
   * picture changed (a cheap fingerprint), since its prefiltered (PMREM) copy is made per texture.
   */
  envTexture(canvas) {
    if (!canvas) return null;
    const small = (this.envPrint ||= document.createElement('canvas'));
    small.width = 64;
    small.height = 32;
    const x = small.getContext('2d', { willReadFrequently: true });
    x.clearRect(0, 0, 64, 32);
    x.drawImage(canvas, 0, 0, 64, 32);
    const d = x.getImageData(0, 0, 64, 32).data;
    let h = 2166136261;
    for (let i = 0; i < d.length; i += 4) h = Math.imul(h ^ d[i] ^ (d[i + 1] << 8) ^ (d[i + 2] << 16) ^ (i << 7), 16777619);
    if (this.env && this.env.print === h) return this.env.texture;
    this.env?.texture.dispose();
    const copy = document.createElement('canvas');
    copy.width = 1024;
    copy.height = 512;
    copy.getContext('2d').drawImage(canvas, 0, 0, 1024, 512);
    const texture = new THREE.CanvasTexture(copy);
    texture.mapping = THREE.EquirectangularReflectionMapping;
    texture.colorSpace = THREE.SRGBColorSpace;
    this.env = { print: h, texture };
    return texture;
  }

  /**
   * Draw the scene through the WebGPU node post-processing: ambient occlusion (GTAO) and a
   * depth-based lens blur. The pipeline is built once per combination and kept; it sees the
   * frame's camera through a copy (the scene's camera objects are rebuilt every frame).
   */
  renderPost(gpu, scene, camera, o) {
    const { w, tsl } = gpu;
    const key = `${o.ao > 0 ? 'ao' : ''}|${o.dof ? 'dof' : ''}`;
    if (!this.post || this.post.key !== key || this.post.scene !== scene) {
      this.post?.dispose();
      const { Fn, Loop, float, mix, mrt, normalView, output, pass, perspectiveDepthToViewZ, smoothstep, uniform, uv, vec2, vec4 } = tsl;
      const cam = new THREE.PerspectiveCamera();
      const U = { ao: uniform(0), focus: uniform(1), k: uniform(0), near: uniform(1), far: uniform(1e6), size: uniform(new THREE.Vector2(1, 1)) };
      const scenePass = pass(scene, cam, { samples: 4 });
      if (o.ao > 0) scenePass.setMRT(mrt({ output, normal: normalView }));
      const color = scenePass.getTextureNode('output');
      const depth = scenePass.getTextureNode('depth');
      const aoNode = o.ao > 0 ? gpu.ao(depth, scenePass.getTextureNode('normal'), cam) : null;
      const aoTex = aoNode?.getTextureNode();
      const shade = (p) => {
        const c = color.sample(p);
        return aoTex ? vec4(c.rgb.mul(mix(float(1), aoTex.sample(p).r, U.ao)), c.a) : c;
      };
      let out;
      if (o.dof) {
        const N = 48;
        // the circle of confusion (canvas px) at a point of the picture, from its depth; empty
        // pixels are at the far plane (fully blurred)
        const cocAt = (q) => {
          const d = perspectiveDepthToViewZ(depth.sample(q), U.near, U.far).negate().max(1);
          return U.k.mul(d.sub(U.focus).abs()).div(d).mul(1.6).min(96);
        };
        out = Fn(() => {
          const p = uv();
          const r = cocAt(p);
          const acc = vec4(0).toVar();
          const sum = float(0).toVar();
          // a disc of taps the size of this pixel's blur; a tap counts only when its own blur
          // reaches this far (scatter as gather), so sharp things don't bleed into blurry ones
          Loop(N, ({ i }) => {
            const fi = float(i);
            const a = fi.mul(2.39996323);
            const rr = fi.add(0.5).div(N).sqrt().mul(r);
            const q = p.add(vec2(a.cos(), a.sin()).mul(rr).div(U.size));
            const wt = smoothstep(rr.sub(1), rr.add(1), cocAt(q)).max(i.equal(0).select(1, 0));
            acc.addAssign(shade(q).mul(wt));
            sum.addAssign(wt);
          });
          return acc.div(sum.max(1e-4));
        })();
      } else out = shade(uv());
      const pipe = new w.RenderPipeline(gpu.renderer);
      pipe.outputNode = out;
      this.post = {
        key, scene, cam, U, pipe, aoNode,
        dispose: () => {
          pipe.dispose();
          aoNode?.dispose();
          scenePass.dispose();
        },
      };
    }
    const { cam, U, pipe, aoNode } = this.post;
    if (aoNode) {
      // GTAO measures in world units: here those are comp pixels
      aoNode.radius.value = o.PW * 0.05;
      aoNode.thickness.value = o.PW * 0.02;
    }
    if (camera.isPerspectiveCamera) {
      cam.fov = camera.fov;
      cam.aspect = camera.aspect;
      cam.view = camera.view ? { ...camera.view } : null; // a stereo eye's window
    }
    cam.near = camera.near;
    cam.far = camera.far;
    cam.updateProjectionMatrix();
    camera.matrixWorld.decompose(cam.position, cam.quaternion, cam.scale);
    cam.updateMatrixWorld(true);
    U.near.value = cam.near;
    U.far.value = cam.far;
    U.ao.value = o.ao;
    if (o.dof) {
      U.focus.value = o.dof.focus;
      U.k.value = o.dof.k;
    }
    U.size.value.set(o.W, o.H);
    pipe.render();
  }

  /** Orthographic views (Front, Top, Left…) and the orbiting Custom view, for the viewer only. */
  viewCamera(view, PW, PH) {
    const ext = Math.max(PW, PH) * (view.zoom || 1.4);
    const ortho = (pos, up) => {
      const c = new THREE.OrthographicCamera(-ext / 2, ext / 2, (ext / 2) * (PH / PW), (-ext / 2) * (PH / PW), 1, 1e6);
      c.position.copy(pos);
      c.up.copy(up);
      c.lookAt(0, 0, 0);
      return c;
    };
    const d = 1e5;
    switch (view.kind) {
      case 'front': return ortho(new THREE.Vector3(0, 0, d), new THREE.Vector3(0, 1, 0));
      case 'back': return ortho(new THREE.Vector3(0, 0, -d), new THREE.Vector3(0, 1, 0));
      case 'left': return ortho(new THREE.Vector3(-d, 0, 0), new THREE.Vector3(0, 1, 0));
      case 'right': return ortho(new THREE.Vector3(d, 0, 0), new THREE.Vector3(0, 1, 0));
      case 'top': return ortho(new THREE.Vector3(0, d, 0), new THREE.Vector3(0, 0, -1));
      case 'bottom': return ortho(new THREE.Vector3(0, -d, 0), new THREE.Vector3(0, 0, 1));
      default: {
        // custom: orbit around the comp centre
        const yaw = ((view.yaw ?? -30) * Math.PI) / 180, pitch = ((view.pitch ?? 20) * Math.PI) / 180;
        const dist = defaultZoom(PW) * (view.dist ?? 1.6);
        const c = new THREE.PerspectiveCamera(39.6, PW / PH, 1, 1e6);
        c.position.set(Math.sin(yaw) * Math.cos(pitch) * dist, Math.sin(pitch) * dist, Math.cos(yaw) * Math.cos(pitch) * dist);
        c.lookAt(0, 0, 0);
        return c;
      }
    }
  }

  planeItem(c, tex, outline, lit, mat, spec, PW, PH, pbr) {
    const ex = { ...EXTRUDE_DEFAULTS, ...(c.extrude || {}) };
    if (ex.backFace !== 'color') ex.backColor = '';
    const depth = Math.max(0, valueAt(c, 'ex.depth', Math.max(0, Math.min(c.duration, spec.t - c.start))));
    const segs = Math.max(1, Math.min(12, Math.round(ex.bevelSegments || 2)));
    // the geometry only changes when the outline does: a cheap fingerprint of the alpha decides
    const geoKey = depth > 0.5 ? `ex:${Math.round(depth)}:${ex.bevel}:${segs}:${alphaPrint(outline)}` : 'plane';
    // lit layers under an environment light use the physical material (it reflects the environment)
    const kind = lit ? (pbr ? 'pbr' : 'lit') : 'flat';
    const matKey = `${kind}:${mat.shininess}:${mat.specular}:${mat.diffuse}:${mat.reflection}:${mat.sharpness}:${ex.sideColor}:${ex.bevelColor}:${ex.backColor}`;
    let it = this.items.get(c.id);
    if (it && (it.geoKey !== geoKey || it.matKey !== matKey || it.kind !== 'plane')) {
      disposeItem(it);
      it = null;
    }
    if (!it) {
      it = { kind: 'plane', ...layerMesh(tex, outline, PW, PH, { flat: geoKey === 'plane', depth, ex, segs, kind, mat }), geoKey, matKey };
      this.items.set(c.id, it);
    }
    if (it.texture.image !== tex) it.texture.image = tex;
    it.texture.needsUpdate = true;
    return it;
  }

  /**
   * A title whose letters each stand in the scene: one mesh per letter (its picture is kept while it
   * looks the same), and the title's background behind them.
   */
  lettersItem(c, back, list, { lit, mat, pbr, opacity, t, PW, PH, k }) {
    let it = this.items.get(c.id);
    if (it && it.kind !== 'letters') {
      disposeItem(it);
      it = null;
    }
    if (!it) this.items.set(c.id, (it = { kind: 'letters', group: new THREE.Group(), slots: [] }));
    const { group, slots } = it;
    group.clear();
    if (c.text?.background || c.text?.list) {
      const plate = this.planeItem({ ...c, id: `${c.id}/back`, extrude: null, keyframes: {} }, back, back, lit, mat, { t }, PW, PH, pbr);
      plate.material.opacity = opacity;
      plate.mesh.position.z = -1;
      group.add(plate.mesh);
    }
    const ex = { ...EXTRUDE_DEFAULTS, ...(c.extrude || {}) };
    if (ex.backFace !== 'color') ex.backColor = '';
    const depth = Math.round(Math.max(0, valueAt(c, 'ex.depth', Math.max(0, Math.min(c.duration, t - c.start))))) || 0;
    const segs = Math.max(1, Math.min(12, Math.round(ex.bevelSegments || 2)));
    const kind = lit ? (pbr ? 'pbr' : 'lit') : 'flat';
    const matKey = [kind, mat.shininess, mat.specular, mat.diffuse, mat.reflection, mat.sharpness, ex.sideColor, ex.bevelColor, ex.backColor, depth, ex.bevel, segs].join();
    const rad = Math.PI / 180;
    list.forEach((l, i) => {
      let s = slots[i];
      if (!s || s.key !== l.key || s.matKey !== matKey) {
        if (s) disposeItem(s);
        // twice as sharp as on the screen: letters come nearer, too
        const res = Math.min(2, 1024 / Math.max(l.w, l.h));
        const pic = document.createElement('canvas');
        pic.width = Math.max(2, Math.ceil(l.w * res));
        pic.height = Math.max(2, Math.ceil(l.h * res));
        const x = pic.getContext('2d');
        x.setTransform(res, 0, 0, res, pic.width / 2, pic.height / 2);
        l.paint(x);
        s = slots[i] = { kind: 'plane', ...layerMesh(pic, pic, (pic.width / res) * k, (pic.height / res) * k, { flat: depth < 1, depth, ex, segs, kind, mat }), key: l.key, matKey, turn: new THREE.Group() };
        // thick letters are their own outline: their shadow needs no picture
        if (depth >= 1) {
          s.mesh.customDepthMaterial.dispose();
          s.mesh.customDistanceMaterial.dispose();
          s.mesh.customDepthMaterial = s.mesh.customDistanceMaterial = undefined;
        }
        s.turn.add(s.mesh);
      }
      s.turn.position.set(l.x * k - PW / 2, PH / 2 - l.y * k, -l.z * k);
      s.turn.rotation.set(l.rx * rad, -l.ry * rad, -l.rotation * rad, 'XYZ');
      s.mesh.matrixAutoUpdate = false;
      // about its anchor, slanted, then sized
      s.mesh.matrix.makeTranslation(-l.ax * k, l.ay * k, 0);
      if (l.skew) s.mesh.matrix.premultiply(new THREE.Matrix4().set(1, Math.tan(l.skew * rad), 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1));
      s.mesh.matrix.premultiply(new THREE.Matrix4().makeScale(l.sx, l.sy, Math.max(0.01, (l.sx + l.sy) / 2)));
      for (const m of [s.material, ...s.extraMaterials]) m.opacity = opacity * l.alpha;
      s.mesh.castShadow = !!mat.castsShadows;
      s.mesh.receiveShadow = !!mat.acceptsShadows;
      group.add(s.turn);
    });
    for (const s of slots.splice(list.length)) disposeItem(s);
    return it;
  }

  /** A built-in 3D shape: remade when its shape changes, the rest is set on the way. */
  meshItem(c, lt, mat) {
    const shape = c.model.primitive;
    const tube = shape === 'torus' ? Math.max(1, Math.min(100, Math.round(valueAt(c, 'mesh.tube', lt) * 4) / 4)) : 0;
    const key = `${shape}:${tube}:${mat.acceptsLights ? 1 : 0}`;
    let it = this.items.get(c.id);
    if (it && it.meshKey !== key) {
      disposeItem(it);
      it = null;
    }
    if (!it) {
      const material = mat.acceptsLights ? new THREE.MeshStandardMaterial() : new THREE.MeshBasicMaterial();
      if (shape === 'plane') material.side = THREE.DoubleSide;
      const root = new THREE.Mesh(meshGeometry(shape, tube), material);
      const group = new THREE.Group();
      const catcher = shadowGround();
      group.add(root, catcher);
      it = { kind: 'model', own: true, meshKey: key, group, root, catcher, mixer: null };
      this.items.set(c.id, it);
    }
    const m = it.root.material;
    m.color.set(c.model.color || '#4f8cff');
    if (m.isMeshStandardMaterial) {
      m.roughness = 1 - Math.max(0, Math.min(100, mat.sharpness)) / 100;
      m.metalness = Math.max(0, Math.min(100, mat.reflection)) / 100;
    }
    return it;
  }

  /** envOnly: nothing but an environment lights the scene, which plain materials (OBJ) don't see. */
  modelItem(c, m, envOnly = false) {
    let it = this.items.get(c.id);
    if (it && (it.kind !== 'model' || it.mediaId !== c.mediaId || it.animIndex !== (c.model?.anim ?? 0) || it.envOnly !== envOnly)) {
      disposeItem(it);
      it = null;
    }
    if (!it) {
      const group = new THREE.Group();
      const root = loaders.clone(m.scene); // (keeps characters on their own bones)
      if (envOnly) physicalScene(root);
      root.traverse((o) => {
        if (!o.isMesh) return;
        o.material = Array.isArray(o.material) ? o.material.map((x) => x.clone()) : o.material.clone();
        for (const x of Array.isArray(o.material) ? o.material : [o.material]) {
          x.userData.baseOpacity = x.opacity;
          x.userData.wasTransparent = x.transparent;
        }
      });
      group.add(root);
      // a ground plane that only shows shadows (the shadow catcher)
      const catcher = shadowGround();
      group.add(catcher);
      let mixer = null;
      const anim = m.animations[c.model?.anim ?? 0];
      if (anim) {
        mixer = new THREE.AnimationMixer(root);
        mixer.clipAction(anim).play();
      }
      it = { kind: 'model', group, root, catcher, mixer, mediaId: c.mediaId, animIndex: c.model?.anim ?? 0, envOnly };
      this.items.set(c.id, it);
    }
    return it;
  }
}

const camValue = (c, key, lt) => {
  const base = c.cam?.[key];
  if (base == null && !c.keyframes?.[`cam.${key}`]?.length) return null;
  return valueAt(c, `cam.${key}`, lt);
};

/** A picture as a mesh PW x PH big: a plane, or extruded along its outline. kind: 'flat' | 'lit' | 'pbr'. */
function layerMesh(tex, outline, PW, PH, { flat, depth, ex, segs, kind, mat }) {
  const texture = new THREE.CanvasTexture(tex);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  const common = { map: texture, transparent: true, alphaTest: 0.02, side: THREE.DoubleSide };
  const physical = (extra) => new THREE.MeshStandardMaterial({ ...extra, roughness: 1 - Math.max(0, Math.min(100, mat.sharpness)) / 100, metalness: Math.max(0, Math.min(100, mat.reflection)) / 100 });
  const plain = (color) => (kind === 'pbr' ? physical({ color, transparent: true }) : kind === 'lit' ? new THREE.MeshPhongMaterial({ color, shininess: Math.max(1, mat.shininess * 1.28), transparent: true }) : new THREE.MeshBasicMaterial({ color, transparent: true }));
  const tint = new THREE.Color().setScalar(Math.min(1, 0.5 + mat.diffuse / 100));
  const material = kind === 'pbr'
    ? physical({ ...common, color: tint })
    : kind === 'lit'
      ? new THREE.MeshPhongMaterial({ ...common, color: tint, specular: new THREE.Color().setScalar(mat.specular / 200), shininess: Math.max(1, mat.shininess * 1.28) })
      : new THREE.MeshBasicMaterial(common);
  let geometry;
  let extraMaterials = [];
  let materials = material;
  if (flat) geometry = new THREE.PlaneGeometry(PW, PH);
  else {
    geometry = extrudeFromAlpha(outline, PW, PH, depth, ex.bevel, segs);
    // per face: front (the picture), sides, bevel, back
    const side = plain(ex.sideColor);
    const bevel = ex.bevelColor ? plain(ex.bevelColor) : side;
    const back = ex.backColor ? plain(ex.backColor) : material;
    extraMaterials = [...new Set([side, bevel, back])].filter((m) => m !== material);
    materials = [material, side, bevel, back];
  }
  const mesh = new THREE.Mesh(geometry, materials);
  // shadows follow the picture's alpha, not the whole rectangle
  mesh.customDepthMaterial = new THREE.MeshDepthMaterial({ map: texture, alphaTest: 0.5, depthPacking: THREE.RGBADepthPacking });
  mesh.customDistanceMaterial = new THREE.MeshDistanceMaterial({ map: texture, alphaTest: 0.5 });
  return { mesh, material, texture, extraMaterials };
}

/** A ground plane that shows nothing but shadows. */
function shadowGround() {
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(1e4, 1e4), new THREE.ShadowMaterial({ opacity: 0.45 }));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  ground.visible = false;
  return ground;
}

function disposePane(p) {
  p.texture.dispose();
  p.material.dispose();
  p.none.dispose();
}

function disposeItem(it) {
  if (it.kind === 'letters') it.slots.forEach(disposeItem);
  else if (it.kind === 'swarm') it.dispose();
  else if (it.kind === 'plane') {
    it.mesh.geometry.dispose();
    it.material.dispose();
    it.texture.dispose();
    for (const m of it.extraMaterials || []) m.dispose();
    it.mesh.customDepthMaterial?.dispose();
    it.mesh.customDistanceMaterial?.dispose();
  } else if (it.kind === 'model') {
    it.group.traverse((o) => {
      if (o.isMesh) {
        for (const x of Array.isArray(o.material) ? o.material : [o.material]) x.dispose();
        // a model file's geometry is shared by every layer that shows it
        if (o === it.catcher || it.own) o.geometry.dispose();
      }
    });
  }
}

// ---- extrusion from a layer's picture ------------------------------------------------------

const printCanvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
/** A small grid of the picture's alpha: reused for tracing and as a change fingerprint. */
function alphaGrid(tex, maxSide = 320) {
  const k = Math.min(1, maxSide / Math.max(tex.width, tex.height));
  const w = Math.max(2, Math.round(tex.width * k)), h = Math.max(2, Math.round(tex.height * k));
  printCanvas.width = w;
  printCanvas.height = h;
  const ctx = printCanvas.getContext('2d', { willReadFrequently: true });
  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(tex, 0, 0, w, h);
  const d = ctx.getImageData(0, 0, w, h).data;
  const a = new Uint8Array(w * h);
  for (let i = 0; i < a.length; i++) a[i] = d[i * 4 + 3];
  return { a, w, h };
}

function alphaPrint(tex) {
  const g = alphaGrid(tex, 96);
  let h = 2166136261;
  for (let i = 0; i < g.a.length; i += 3) h = Math.imul(h ^ (g.a[i] > 127 ? 1 : 0) ^ i, 16777619);
  return (h >>> 0).toString(36);
}

function extrudeFromAlpha(tex, PW, PH, depth, bevel, bevelSegments = 2) {
  const { a, w, h } = alphaGrid(tex);
  const loops = traceOutlines(a, w, h);
  const sx = PW / w, sy = PH / h;
  const toV = ([x, y]) => new THREE.Vector2(x * sx - PW / 2, PH / 2 - y * sy);
  // outer loops and the holes inside them (letters like o, e, a)
  const polys = loops.map((l) => ({ pts: l, area: Math.abs(area(l)) })).sort((p, q) => q.area - p.area);
  const shapes = [];
  for (const p of polys) {
    const parents = polys.filter((q) => q !== p && q.area > p.area && inside(p.pts[0], q.pts));
    if (parents.length % 2 === 0) {
      const s = new THREE.Shape(p.pts.map(toV));
      s.userData = p;
      shapes.push(s);
    } else {
      const owner = shapes.filter((s) => inside(p.pts[0], s.userData.pts)).sort((x, y) => x.userData.area - y.userData.area)[0];
      if (owner) owner.holes.push(new THREE.Path(p.pts.map(toV)));
    }
  }
  const uv = {
    generateTopUV: (g, v, ia, ib, ic) => [ia, ib, ic].map((i) => new THREE.Vector2((v[i * 3] + PW / 2) / PW, (v[i * 3 + 1] + PH / 2) / PH)),
    generateSideWallUV: () => [new THREE.Vector2(0, 0), new THREE.Vector2(1, 0), new THREE.Vector2(1, 1), new THREE.Vector2(0, 1)],
  };
  const b = Math.max(0, bevel || 0);
  const geo = new THREE.ExtrudeGeometry(shapes, { depth, curveSegments: 1, bevelEnabled: b > 0, bevelThickness: b, bevelSize: b * 0.6, bevelSegments, UVGenerator: uv });
  // AE extrudes away from the viewer: the front face stays where the flat layer was
  geo.translate(0, 0, -depth);
  return faceGroups(geo, depth);
}

/**
 * Split an extrusion's two groups (caps, walls) into four: 0 front cap, 1 side wall, 2 bevel,
 * 3 back cap, so each can take its own material. The walls span z in [-depth, 0]; bevel faces
 * stick out past either end.
 */
function faceGroups(geo, depth) {
  const pos = geo.attributes.position;
  const names = Object.keys(geo.attributes);
  const tris = pos.count / 3;
  const cls = new Uint8Array(tris);
  const inGroup = new Uint8Array(tris);
  for (const g of geo.groups) for (let i = g.start / 3; i < (g.start + g.count) / 3; i++) inGroup[i] = g.materialIndex;
  const eps = 1e-3;
  for (let t = 0; t < tris; t++) {
    const z = (pos.getZ(t * 3) + pos.getZ(t * 3 + 1) + pos.getZ(t * 3 + 2)) / 3;
    if (inGroup[t] === 0) cls[t] = z > -depth / 2 ? 0 : 3;
    else cls[t] = z > eps || z < -depth - eps ? 2 : 1;
  }
  const out = new THREE.BufferGeometry();
  const arrays = names.map((n) => new Float32Array(geo.attributes[n].array.length));
  let at = 0;
  for (let k = 0; k < 4; k++) {
    const start = at;
    for (let t = 0; t < tris; t++) {
      if (cls[t] !== k) continue;
      names.forEach((n, j) => {
        const a = geo.attributes[n], size = a.itemSize;
        arrays[j].set(a.array.subarray(t * 3 * size, (t + 1) * 3 * size), at * size);
      });
      at += 3;
    }
    if (at > start) out.addGroup(start, at - start, k);
  }
  names.forEach((n, j) => out.setAttribute(n, new THREE.BufferAttribute(arrays[j], geo.attributes[n].itemSize)));
  geo.dispose();
  return out;
}
