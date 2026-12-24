/*
 * The GPU transitions, both engines and all packs. Loaded when the first one is needed
 * (engine/gpuTransitions.js), so projects without them do not carry the shaders.
 */
import { gpuDevice, onGpuChange, whenGpuReady } from '../gpu/device';
import { isMobileDevice, perfProfile } from '../perf';
import { WebGlTransitions } from './runWebGl';
import { WebGpuTransitions } from './runWebGpu';
import { DEFS } from './packs';

let gl = null, glFailed = false, webgpu = null;

function glEngine() {
  if (gl?.lost) gl = null;
  if (!gl && !glFailed) {
    try {
      gl = new WebGlTransitions();
    } catch (e) {
      glFailed = true;
      console.warn('[transitions]', e.message);
    }
  }
  return gl;
}
function gpuEngine() {
  const device = gpuDevice()?.device;
  if (!device) return null;
  if (webgpu?.device !== device) webgpu = new WebGpuTransitions(device);
  return webgpu;
}

let onReady = () => {};
export function setOnReady(fn) {
  onReady = fn;
  onGpuChange(fn);
}

let polling = false;
function poll(def) {
  if (polling) return;
  polling = true;
  setTimeout(() => {
    polling = false;
    if (gl && !gl.lost && gl.state(def) === 'building') poll(def);
    else onReady();
  }, 60);
}

const phone = () => isMobileDevice();

/** The picture at p as { canvas, x, y }, or null while its shader is being made (or nothing can draw it). */
export function render(type, A, B, p, W, H, o) {
  const def = DEFS.get(type);
  if (!def) return null;
  // how many pieces and particles: fewer while a phone plays, all of them in an export of a good one
  const tier = perfProfile()?.tier;
  const small = phone() ? (tier === 'low' ? 0.4 : !o.live ? 1 : tier === 'medium' ? 0.55 : 0.75) : o.live && tier === 'low' ? 0.5 : 1;
  const w = gpuEngine();
  if (w) {
    const state = w.state(type);
    if (state === 'ready') return w.draw(def, A, B, p, W, H, o, small);
    if (state !== 'failed') {
      if (state === 'new') w.build(def).then(() => onReady());
      return null;
    }
  }
  const g = glEngine();
  if (!g) return null;
  const state = g.state(def);
  if (state === 'building') poll(def);
  return state === 'ready' ? g.draw(def, A, B, p, W, H, o, small) : null;
}

/** Make the shaders of these types now (export): nothing falls back to a dissolve afterwards. */
export async function prepare(types) {
  await whenGpuReady();
  const w = gpuEngine();
  for (const type of types) {
    const def = DEFS.get(type);
    if (!def || (w && (await w.build(def)))) continue;
    glEngine()?.state(def, true);
  }
}
