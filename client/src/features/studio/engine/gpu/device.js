/*
 * The WebGPU device the studio's effects run on, shared by every WebGPU engine of the page.
 *
 * Which engine draws effects is a per-device setting (View > Graphics engine, kept with the
 * performance settings in perf.js):
 *   'auto'   WebGPU where the browser gives a real GPU adapter: on computers, and on phones that
 *            are fast enough and pass a short test (phoneCheck.js). WebGL everywhere else
 *            (slower phones, Firefox, software adapters). WebGL is what the server renderer has too.
 *   'webgpu' WebGPU wherever the browser has it (phones included).
 *   'webgl'  never WebGPU.
 * Getting a device is asynchronous: until it is there (and after it is lost) WebGL draws, so
 * nothing ever waits for it. A lost device turns WebGPU off for the rest of the session.
 */
import { glPowerPreference, isMobileDevice, perfProfile, perfSettings, reportContextLost, setPerfSettings } from '../perf';
import { checkPhone, phoneVerdict, setPhoneVerdict } from './phoneCheck';

let state = null; // { device, adapter, info, features } once ready
let pending = null;
let off = false; // lost, failed or not wanted: WebGL from now on (until the setting changes)
let reason = '';
let needed = false; // the open project has effects only WebGPU draws: take any adapter ('auto')
const listeners = new Set();

/** The engine the setting asks for: 'auto' | 'webgpu' | 'webgl'. */
export const engineSetting = () => perfSettings().engine || 'auto';

/** Why WebGPU is or isn't drawing, for the performance panel and the Lab page. */
export const gpuStatus = () => ({ on: !!state && !off, reason, adapter: state?.info || null, features: state ? [...state.features] : [] });

/** fn() when the WebGPU device becomes ready or goes away. Returns unsubscribe(). */
export function onGpuChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
const changed = () => listeners.forEach((fn) => fn());

function wanted() {
  if (typeof navigator === 'undefined' || !navigator.gpu) return 'this browser has no WebGPU';
  const mode = engineSetting();
  if (mode === 'webgl') return 'WebGL picked in View > Graphics engine';
  if (mode === 'auto' && !needed) {
    if (isMobileDevice()) {
      if (perfProfile().tier === 'low') return 'WebGL is the better choice for this phone';
      const v = phoneVerdict();
      if (v?.trying) return 'WebGPU did not start well on this phone last time';
      if (v && !v.ok) return `WebGPU is not used on this phone: ${v.why}`;
    }
    if (/Firefox\//.test(navigator.userAgent)) return 'Firefox uses WebGL for now';
  }
  return '';
}

/**
 * The device, or null when WebGPU is not (yet) usable. Starts asking for one on the first call;
 * call again later (or listen with onGpuChange) to get it.
 */
export function gpuDevice() {
  if (off) return null;
  if (state) return state;
  if (!pending) {
    const no = wanted();
    if (no) {
      reason = no;
      off = true;
      return null;
    }
    pending = open().catch((e) => {
      reason = `WebGPU failed to start: ${e?.message || e}`;
      off = true;
      console.warn('[webgpu]', reason);
      changed();
    });
  }
  return null;
}

/** Resolves with the device (or null) once the first request has settled. */
export async function whenGpuReady() {
  gpuDevice();
  if (pending) await pending;
  return off ? null : state;
}

/** 'auto' on a phone: WebGPU is on trial here. */
const onTrial = () => isMobileDevice() && engineSetting() === 'auto' && !needed;

async function open() {
  const trial = onTrial();
  // still there at the next visit: the page died on the way
  if (trial && !phoneVerdict()?.ok) setPhoneVerdict({ trying: true });
  try {
    return await start(trial);
  } catch (e) {
    if (trial && phoneVerdict()?.trying) setPhoneVerdict(null);
    throw e;
  }
}

async function start(trial) {
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: glPowerPreference() });
  if (!adapter) throw new Error('no adapter');
  const info = adapter.info || (await adapter.requestAdapterInfo?.()) || {};
  // a software adapter (SwiftShader, WARP) is slower than WebGL on the same machine
  if ((info.isFallbackAdapter || adapter.isFallbackAdapter) && engineSetting() === 'auto' && !needed) throw new Error('only a software adapter');
  const optional = ['float32-filterable', 'float32-blendable', 'timestamp-query', 'shader-f16'].filter((f) => adapter.features.has(f));
  const device = await adapter.requestDevice({
    requiredFeatures: optional,
    requiredLimits: {
      maxTextureDimension2D: adapter.limits.maxTextureDimension2D,
      maxBufferSize: adapter.limits.maxBufferSize,
      maxStorageBufferBindingSize: adapter.limits.maxStorageBufferBindingSize,
    },
  });
  if (trial && !phoneVerdict()?.ok) {
    const v = await checkPhone(device);
    if (!off) setPhoneVerdict(v); // (off: blamed meanwhile, that stays)
    if (!v.ok) {
      device.destroy();
      throw new Error(v.why);
    }
  }
  device.lost.then((e) => {
    if (state?.device !== device) return;
    // phones take the GPU from pages in the background: that says nothing about WebGPU here
    const away = document.hidden || performance.now() - shownAt < 3000;
    if (isMobileDevice()) {
      if (away) whenShown(recoverGpu);
      else setPhoneVerdict({ ok: false, why: 'it stopped while drawing' });
    }
    console.warn('[webgpu] device lost:', e.message || e.reason);
    reason = `the GPU device was lost (${e.reason || 'unknown'}); WebGL until the page reloads`;
    off = true;
    state = null;
    reportContextLost(device);
    for (const fn of lostHooks) {
      try {
        fn(device, e);
      } catch {}
    }
    changed();
  });
  if (off) {
    device.destroy();
    return null;
  }
  device.addEventListener?.('uncapturederror', (e) => console.error('[webgpu]', e.error?.message || e.error));
  state = {
    device,
    adapter,
    info: { vendor: info.vendor || '', architecture: info.architecture || '', device: info.device || '', description: info.description || '' },
    features: new Set(optional),
    format: navigator.gpu.getPreferredCanvasFormat(),
  };
  reason = 'WebGPU';
  changed();
  return state;
}

let shownAt = -1e6;
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (!document.hidden) shownAt = performance.now(); });
function whenShown(fn) {
  if (!document.hidden) return setTimeout(fn, 500);
  document.addEventListener('visibilitychange', () => setTimeout(fn, 500), { once: true });
}

/** The page died while WebGPU was drawing (gpuGuard.js): this phone goes back to WebGL. */
export function blameGpu() {
  if (!onTrial()) return;
  setPhoneVerdict({ ok: false, why: 'the page closed while it was drawing' });
  reason = 'WebGPU is not used on this phone: the page closed while it was drawing';
  off = true;
  const old = state;
  state = null;
  changed();
  old?.device.destroy();
}

/** The user picked an engine: 'auto' | 'webgpu' | 'webgl'. What was remembered about this phone goes. */
export function pickEngine(engine) {
  setPerfSettings({ engine });
  setPhoneVerdict(null);
  resetGpu();
  gpuDevice();
}

/**
 * The open project has effects only WebGPU can draw (or no longer has). 'auto' then takes WebGPU
 * where it would have stayed on WebGL (a software adapter, a phone, Firefox): slower, but the
 * effects show. Asks again if WebGPU was refused for one of those reasons.
 */
export function needWebGPU(on) {
  if (needed === !!on) return;
  needed = !!on;
  if (needed && off && !state && engineSetting() === 'auto' && !/lost|WebGL picked|no WebGPU/.test(reason)) {
    off = false;
    pending = null;
    reason = '';
    gpuDevice();
    changed();
  }
}

const lostHooks = new Set();
/** Call `fn(device, info)` when a device is lost (before the engines hear of it). */
export function onDeviceLost(fn) {
  lostHooks.add(fn);
  return () => lostHooks.delete(fn);
}

let recoveries = 0;
/**
 * After a device was lost because of something we can leave out from now on (a user's shader
 * that hung the GPU): ask for a new device. At most a few times a session.
 */
export function recoverGpu() {
  if (recoveries >= 3 || wanted()) return false;
  recoveries++;
  off = false;
  pending = null;
  reason = '';
  gpuDevice();
  changed();
  return true;
}

/** After the setting changed: forget the decision (a running device is kept unless WebGL was picked). */
export function resetGpu() {
  const no = wanted();
  if (no) {
    off = true;
    reason = no;
  } else {
    off = false;
    if (!state) pending = null;
    reason = state ? 'WebGPU' : '';
  }
  changed();
}
