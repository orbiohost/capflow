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
 * outline; model layers load glTF / OBJ. Three.js is loaded only when a project uses 3D.
 */
import { clipEnd, valueAt } from '../../model';
import { limbTurn } from '../layerMath';
import { getBlob } from '../../media';
import { glPowerPreference } from '../perf';

let THREE = null;
let loaders = null;
let loading = null;
const readyListeners = new Set();

export const threeReady = () => !!THREE;
export const on3DReady = (fn) => (readyListeners.add(fn), () => readyListeners.delete(fn));

export function load3D() {
  if (!loading) {
    loading = Promise.all([import('three'), import('three/addons/loaders/GLTFLoader.js'), import('three/addons/loaders/OBJLoader.js')])
      .then(([t, g, o]) => {
        THREE = t;
        loaders = { GLTFLoader: g.GLTFLoader, OBJLoader: o.OBJLoader };
        readyListeners.forEach((fn) => fn());
      })
      .catch((e) => {
        console.error('[3d] Three.js failed to load', e);
        loading = null;
      });
  }
  return loading;
}

/** Does this set of layers need the 3D renderer? */
export const is3D = (c) => !!c.threeD || c.kind === 'model';
export const needs3D = (clips) => clips.some((c) => is3D(c) || c.kind === 'camera' || (c.nested && needs3D(c.nested.clips)));

export const CAMERA_DEFAULTS = { zoom: null, poiX: null, poiY: null, poiZ: 0, twoNode: 1, dof: 0, focus: null, aperture: 25, blur: 100 };
export const LIGHT_DEFAULTS = { type: 'point', color: '#ffffff', intensity: 100, cone: 90, feather: 50, shadows: 0, darkness: 100, diffusion: 0 };
export const MATERIAL_DEFAULTS = { castsShadows: 0, acceptsShadows: 1, acceptsLights: 1, ambient: 100, diffuse: 50, specular: 50, shininess: 5, metal: 100 };
export const EXTRUDE_DEFAULTS = { depth: 0, bevel: 0, sideColor: '#7a7a7a' };

/** AE's default comp camera: a 50 mm lens, which for a 1920 wide comp is a zoom of 2666.7 px. */
export const defaultZoom = (W) => W * 1.38889;

// ---- 3D model files ------------------------------------------------------------------------

const models = new Map(); // mediaId -> { scene, animations } | 'loading' | 'failed'

export async function loadModel(mediaId) {
  if (models.has(mediaId) && models.get(mediaId) !== 'failed') return models.get(mediaId);
  models.set(mediaId, 'loading');
  try {
    await load3D();
    const blob = await getBlob(mediaId);
    if (!blob) throw new Error('model file missing');
    let result;
    const head = new Uint8Array(await blob.slice(0, 4).arrayBuffer());
    const isGlb = head[0] === 0x67 && head[1] === 0x6c && head[2] === 0x54 && head[3] === 0x46; // "glTF"
    const text = isGlb ? null : await blob.text();
    if (isGlb || (text && text.trim().startsWith('{'))) {
      const gltf = await new loaders.GLTFLoader().parseAsync(isGlb ? await blob.arrayBuffer() : text, '');
      result = { scene: gltf.scene, animations: gltf.animations || [] };
    } else {
      result = { scene: new loaders.OBJLoader().parse(text), animations: [] };
    }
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
  return {
    ...clip,
    transform: { ...clip.transform, x: 0, y: 0, scale: 1, scaleY: undefined, rotation: 0, opacity: 1, ax: 0, ay: 0, flipH: false, flipV: false },
    keyframes: kf,
    expr,
    parentId: null,
    matte: null,
    motionBlur: false,
    threeD: false,
    kenBurns: null,
  };
}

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

  ensure(W, H) {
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
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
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
    const nodeOf = (c, depth = 0) => {
      if (nodes.has(c.id)) return nodes.get(c.id);
      const lt = local(c);
      const box = c.box || { x: 0, y: 0, w: 1, h: 1 };
      const restX = (box.x + box.w / 2) * PW, restY = (box.y + box.h / 2) * PH;
      const outer = new THREE.Object3D();
      const px = restX + valueAt(c, 'x', lt) * PW, py = restY + valueAt(c, 'y', lt) * PH;
      outer.position.copy(P(px, py, c.threeD || c.kind === 'camera' || c.kind === 'light' || c.kind === 'model' ? valueAt(c, 'z', lt) : 0));
      const is3 = c.threeD || c.kind === 'model' || c.kind === 'camera' || c.kind === 'light';
      outer.rotation.set(is3 ? rad(valueAt(c, 'rx', lt)) : 0, is3 ? -rad(valueAt(c, 'ry', lt)) : 0, -rad(limbTurn(all, c, t, PW, PH) ?? valueAt(c, 'rotation', lt)), 'XYZ');
      const s = c.kind === 'camera' || c.kind === 'light' ? 1 : valueAt(c, 'scale', lt);
      const sy = c.kind === 'camera' || c.kind === 'light' ? 1 : valueAt(c, 'scaleY', lt);
      outer.scale.set(s * (c.transform.flipH ? -1 : 1), sy * (c.transform.flipV ? -1 : 1), s);
      const inner = new THREE.Object3D();
      inner.position.set(-(valueAt(c, 'ax', lt) * PW) - (restX - PW / 2), valueAt(c, 'ay', lt) * PH + (restY - PH / 2), 0);
      outer.add(inner);
      const parent = c.parentId && depth < 16 && all.find((x) => x.id === c.parentId);
      if (parent) nodeOf(parent, depth + 1).inner.add(outer);
      else scene.add(outer);
      const n = { outer, inner };
      nodes.set(c.id, n);
      return n;
    };

    // ---- camera: the top live camera layer, or AE's default one ----
    const camLayer = all.find((c) => c.kind === 'camera' && live(c) && !c.hidden);
    let camera;
    let camInfo;
    const view = spec.view && spec.view.kind !== 'active' ? spec.view : null;
    if (view) camera = this.viewCamera(view, PW, PH);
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
      camInfo = { layer: camLayer, lt, zoom };
    } else {
      const zoom = defaultZoom(PW);
      camera = new THREE.PerspectiveCamera((2 * Math.atan(PH / 2 / zoom) * 180) / Math.PI, PW / PH, 1, 1e6);
      camera.position.set(0, 0, zoom);
      scene.add(camera);
      camInfo = { zoom };
    }
    scene.updateMatrixWorld(true);
    camera.updateMatrixWorld(true);

    // ---- lights ----
    const lightLayers = all.filter((c) => c.kind === 'light' && live(c) && !c.hidden);
    const lit = lightLayers.length > 0;
    const seenLights = new Set();
    for (const c of lightLayers) {
      seenLights.add(c.id);
      const lt = local(c);
      const o = { ...LIGHT_DEFAULTS, ...(c.light || {}) };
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
            l.shadow.camera.near = 1;
            l.shadow.camera.far = 50000;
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
    for (const c of layers) {
      seen.add(c.id);
      const lt = local(c);
      const n = nodeOf(c);
      const mat = { ...MATERIAL_DEFAULTS, ...(c.material || {}) };
      const opacity = Math.max(0, Math.min(1, valueAt(c, 'opacity', lt)));
      if (c.kind === 'model') {
        const m = models.get(c.mediaId);
        if (!m || typeof m === 'string') {
          if (!m) loadModel(c.mediaId);
          continue;
        }
        const it = this.modelItem(c, m);
        // embedded animation, at the layer's own time
        if (it.mixer) it.mixer.setTime(lt * (c.speed || 1));
        it.root.scale.setScalar((PH * 0.5) * m.fit.scale);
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
        continue;
      }
      const tex = spec.texture(c);
      if (!tex) continue;
      // depth of field: blur this layer's picture by how far it is from the focus plane
      if (camInfo?.layer && (camInfo.layer.cam?.dof ?? 0) && spec.blur) {
        scene.updateMatrixWorld(true);
        const p = new THREE.Vector3();
        n.outer.getWorldPosition(p);
        p.applyMatrix4(camera.matrixWorldInverse);
        const d = Math.max(1, -p.z);
        const focus = Math.max(1, camValue(camInfo.layer, 'focus', camInfo.lt) ?? camInfo.zoom);
        const aperture = Math.max(0, camValue(camInfo.layer, 'aperture', camInfo.lt) ?? 25);
        const level = Math.max(0, camValue(camInfo.layer, 'blur', camInfo.lt) ?? 100) / 100;
        const coc = (aperture * camInfo.zoom * Math.abs(d - focus)) / (d * focus) * level * (W / PW);
        if (coc > 0.4) spec.blur(tex, coc);
      }
      const it = this.planeItem(c, tex, lit && mat.acceptsLights, mat, spec, PW, PH);
      it.material.opacity = opacity;
      for (const m of it.extraMaterials || []) m.opacity = opacity;
      it.mesh.castShadow = !!mat.castsShadows;
      it.mesh.receiveShadow = !!mat.acceptsShadows;
      n.inner.add(it.mesh);
      layout.push({ id: c.id, node: n.outer, inner: n.inner });
    }
    for (const [id, it] of this.items) {
      if (!seen.has(id)) {
        disposeItem(it);
        this.items.delete(id);
      }
    }

    scene.updateMatrixWorld(true);
    r.render(scene, camera);

    // hit boxes and gizmo axes for the viewer, in canvas pixels
    const project = (v) => {
      const q = v.clone().project(camera);
      return [((q.x + 1) / 2) * W, ((1 - q.y) / 2) * H, q.z];
    };
    this.lastLayout = layout.map(({ id, node, inner }) => {
      // the content's own rectangle on the plane (canvas px -> plane units); the whole plane if unknown
      const r = this.rects.get(id);
      const k = PW / W;
      const box = r ? [r.x0 * k - PW / 2, PH / 2 - r.y0 * k, r.x1 * k - PW / 2, PH / 2 - r.y1 * k] : [-PW / 2, PH / 2, PW / 2, -PH / 2];
      const corners = [[box[0], box[1]], [box[2], box[1]], [box[2], box[3]], [box[0], box[3]]].map(([x, y]) => project(new THREE.Vector3(x, y, 0).applyMatrix4(inner.matrixWorld)));
      const origin = new THREE.Vector3();
      node.getWorldPosition(origin);
      const o = project(origin);
      const axis = (dx, dy, dz) => project(origin.clone().add(new THREE.Vector3(dx, -dy, -dz)));
      // only what is in front of the camera can be picked
      const front = corners.filter((p) => p[2] < 1);
      const xs = front.map((p) => p[0]), ys = front.map((p) => p[1]);
      const bounds = front.length ? { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) } : null;
      return { id, bounds, quad: front.length === 4 ? corners.map((p) => [p[0], p[1]]) : null, origin: o, axes: { x: axis(150, 0, 0), y: axis(0, 150, 0), z: axis(0, 0, 150) } };
    });
    this.projection = { project: (x, y, z) => project(P(x, y, z)), W, H };
    return r.domElement;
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

  planeItem(c, tex, lit, mat, spec, PW, PH) {
    const ex = { ...EXTRUDE_DEFAULTS, ...(c.extrude || {}) };
    const depth = Math.max(0, valueAt(c, 'ex.depth', Math.max(0, Math.min(c.duration, spec.t - c.start))));
    // the geometry only changes when the outline does: a cheap fingerprint of the alpha decides
    const geoKey = depth > 0.5 ? `ex:${Math.round(depth)}:${ex.bevel}:${alphaPrint(tex)}` : 'plane';
    const matKey = `${lit ? 'lit' : 'flat'}:${mat.shininess}:${mat.specular}:${mat.diffuse}:${ex.sideColor}`;
    let it = this.items.get(c.id);
    if (it && (it.geoKey !== geoKey || it.matKey !== matKey || it.kind !== 'plane')) {
      disposeItem(it);
      it = null;
    }
    if (!it) {
      const texture = new THREE.CanvasTexture(tex);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = 4;
      const common = { map: texture, transparent: true, alphaTest: 0.02, side: THREE.DoubleSide };
      const material = lit
        ? new THREE.MeshPhongMaterial({ ...common, color: new THREE.Color().setScalar(Math.min(1, 0.5 + mat.diffuse / 100)), specular: new THREE.Color().setScalar(mat.specular / 200), shininess: Math.max(1, mat.shininess * 1.28) })
        : new THREE.MeshBasicMaterial(common);
      let geometry;
      let extraMaterials = [];
      if (geoKey === 'plane') geometry = new THREE.PlaneGeometry(PW, PH);
      else {
        geometry = extrudeFromAlpha(tex, PW, PH, depth, ex.bevel);
        const side = lit ? new THREE.MeshPhongMaterial({ color: ex.sideColor, shininess: Math.max(1, mat.shininess * 1.28), transparent: true }) : new THREE.MeshBasicMaterial({ color: ex.sideColor, transparent: true });
        extraMaterials = [side];
      }
      const mesh = new THREE.Mesh(geometry, extraMaterials.length ? [material, ...extraMaterials] : material);
      // shadows follow the picture's alpha, not the whole rectangle
      mesh.customDepthMaterial = new THREE.MeshDepthMaterial({ map: texture, alphaTest: 0.5, depthPacking: THREE.RGBADepthPacking });
      mesh.customDistanceMaterial = new THREE.MeshDistanceMaterial({ map: texture, alphaTest: 0.5 });
      it = { kind: 'plane', mesh, material, texture, extraMaterials, geoKey, matKey };
      this.items.set(c.id, it);
    }
    if (it.texture.image !== tex) it.texture.image = tex;
    it.texture.needsUpdate = true;
    return it;
  }

  modelItem(c, m) {
    let it = this.items.get(c.id);
    if (it && (it.kind !== 'model' || it.mediaId !== c.mediaId || it.animIndex !== (c.model?.anim ?? 0))) {
      disposeItem(it);
      it = null;
    }
    if (!it) {
      const group = new THREE.Group();
      const root = m.scene.clone(true);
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
      const catcher = new THREE.Mesh(new THREE.PlaneGeometry(1e4, 1e4), new THREE.ShadowMaterial({ opacity: 0.45 }));
      catcher.rotation.x = -Math.PI / 2;
      catcher.receiveShadow = true;
      catcher.visible = false;
      group.add(catcher);
      let mixer = null;
      const anim = m.animations[c.model?.anim ?? 0];
      if (anim) {
        mixer = new THREE.AnimationMixer(root);
        mixer.clipAction(anim).play();
      }
      it = { kind: 'model', group, root, catcher, mixer, mediaId: c.mediaId, animIndex: c.model?.anim ?? 0 };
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

function disposeItem(it) {
  if (it.kind === 'plane') {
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
        if (o === it.catcher) o.geometry.dispose();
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

function extrudeFromAlpha(tex, PW, PH, depth, bevel) {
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
  const geo = new THREE.ExtrudeGeometry(shapes, { depth, curveSegments: 1, bevelEnabled: b > 0, bevelThickness: b, bevelSize: b * 0.6, bevelSegments: 2, UVGenerator: uv });
  // AE extrudes away from the viewer: the front face stays where the flat layer was
  geo.translate(0, 0, -depth);
  return geo;
}
